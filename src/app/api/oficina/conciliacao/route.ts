import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { oficinaCharges, oficinaEnrollments, oficinaPayerAliases, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { json, readBody, str } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import { displayName } from "@/lib/member-utils";
import {
  analisarTransacoes,
  normalizarNome,
  parseExtrato,
  type ExtratoTransacao,
  type PayerAliasView,
} from "@/lib/oficina-conciliacao";
import { buscarBaixaExistente, descreverDuplicata } from "@/lib/portal-dedup";

export const dynamic = "force-dynamic";

type DecisaoAplicar = {
  transacao: ExtratoTransacao;
  chargeIds: number[];
  lembrarPagador: boolean;
  ignorar?: boolean;
};

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user)) return null;
  return user;
}

/** Pagadores lembrados, com o nome do aluno. */
export async function GET() {
  const user = await requireAdmin();
  if (!user) return json({ error: "Apenas administradores." }, 401);
  const [aliasRows, memberRows] = await Promise.all([
    db.select().from(oficinaPayerAliases).orderBy(asc(oficinaPayerAliases.payerName)),
    db
      .select({
        memberId: users.memberId,
        firstName: users.firstName,
        lastName: users.lastName,
        stageName: users.stageName,
      })
      .from(users),
  ]);
  const names = new Map(memberRows.map((m) => [m.memberId, displayName(m) || m.memberId]));
  const aliases: PayerAliasView[] = aliasRows.map((row) => ({
    id: row.id,
    payerName: row.payerName,
    memberId: row.memberId,
    studentName: names.get(row.memberId) ?? row.memberId,
  }));
  return json({ aliases });
}

export async function POST(req: Request) {
  const user = await requireAdmin();
  if (!user) return json({ error: "Apenas administradores podem conciliar o extrato." }, 401);
  const body = await readBody(req);
  const action = str(body.action, 30);

  if (action === "analisar") {
    const texto = typeof body.texto === "string" ? body.texto : "";
    if (!texto.trim()) return json({ error: "Envie o extrato em CSV ou OFX." }, 400);
    if (texto.length > 2_000_000) return json({ error: "Arquivo muito grande (limite de 2 MB)." }, 400);
    let transacoes: ExtratoTransacao[];
    try {
      transacoes = parseExtrato(texto);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Não consegui ler o extrato." }, 400);
    }
    const [enrolls, charges, aliasRows, memberRows] = await Promise.all([
      db.select().from(oficinaEnrollments).orderBy(asc(oficinaEnrollments.createdAt)),
      db.select().from(oficinaCharges).where(eq(oficinaCharges.status, "pendente")),
      db.select().from(oficinaPayerAliases),
      db
        .select({
          memberId: users.memberId,
          firstName: users.firstName,
          lastName: users.lastName,
          stageName: users.stageName,
        })
        .from(users),
    ]);
    const names = new Map(memberRows.map((m) => [m.memberId, displayName(m) || m.memberId]));
    const alunos = enrolls.map((row) => ({
      memberId: row.memberId,
      nome: names.get(row.memberId) ?? row.memberId,
    }));
    const pendentes = charges.map((row) => ({
      id: row.id,
      memberId: row.memberId,
      kind: row.kind,
      description: row.description,
      amountCents: row.amountCents,
      dueDate: row.dueDate,
    }));
    const aliases = aliasRows.map((row) => ({
      payerKey: row.payerKey,
      payerName: row.payerName,
      memberId: row.memberId,
    }));
    const { sugestoes, ignoradas } = analisarTransacoes(transacoes, alunos, pendentes, aliases);
    // Dedup (Fase 2): o mesmo pagamento pode já ter entrado por recibo
    // (ou baixa manual). A sugestão automática vira "duplicata": ela não
    // pode ser aplicada daqui, porque a baixa única já existe.
    for (const sugestao of sugestoes) {
      // Qualquer sugestão com pagador identificado pode ser duplicata:
      // quando o recibo já pagou a cobrança, ela some dos pendentes e a
      // sugestão vira "sem-cobranca" — mas o pagamento já entrou. Só
      // "sem-pagador" (ninguém identificado) não tem o que verificar.
      if (sugestao.tipo === "sem-pagador") continue;
      for (const candidato of sugestao.candidatos) {
        const duplicata = await buscarBaixaExistente({
          memberId: candidato.memberId,
          valorCents: sugestao.transacao.valorCentavos,
          data: sugestao.transacao.data,
          referencia: sugestao.transacao.id,
        });
        if (duplicata) {
          sugestao.tipo = "duplicata";
          sugestao.cobrancaIds = [];
          sugestao.duplicataDe = { via: duplicata.via, descricao: descreverDuplicata(duplicata) };
          sugestao.motivo = `Pagamento já baixado: ${descreverDuplicata(duplicata)} Não aplique de novo.`;
          break;
        }
      }
    }
    return json({ sugestoes, ignoradas, total: transacoes.length });
  }

  if (action === "aplicar") {
    const decisoes = Array.isArray(body.decisoes) ? (body.decisoes as DecisaoAplicar[]) : [];
    if (!decisoes.length) return json({ error: "Nenhuma decisão para aplicar." }, 400);
    let aplicadas = 0;
    let aliasesCriados = 0;
    let ignoradas = 0;
    let duplicatas = 0;
    const erros: string[] = [];
    for (const decisao of decisoes) {
      if (decisao.ignorar) {
        ignoradas++;
        continue;
      }
      const tx = decisao.transacao;
      const chargeIds = Array.isArray(decisao.chargeIds)
        ? decisao.chargeIds.filter((n) => Number.isInteger(n))
        : [];
      if (!tx || typeof tx.valorCentavos !== "number" || !chargeIds.length) {
        erros.push("Uma decisão veio sem cobrança escolhida.");
        continue;
      }
      const rows = await db.select().from(oficinaCharges).where(inArray(oficinaCharges.id, chargeIds));
      // Dedup (Fase 2), ANTES de qualquer substituição: se este
      // pagamento já entrou por recibo (ou já foi baixado), pula a
      // duplicata em vez de pagar outra cobrança do mesmo valor.
      if (rows.length) {
        const duplicata = await buscarBaixaExistente({
          memberId: rows[0].memberId,
          valorCents: tx.valorCentavos,
          data: tx.data,
          referencia: tx.id,
        });
        if (duplicata) {
          duplicatas++;
          erros.push(
            `Pagamento de ${tx.data} (${tx.descricao.slice(0, 60)}): ${descreverDuplicata(duplicata)}`,
          );
          continue;
        }
      }
      // Se uma cobrança sugerida já foi baixada (ex.: o mesmo extrato
      // aplicado 2x), tenta substituir pela em aberto mais antiga do
      // mesmo aluno e do mesmo valor, em vez de falhar.
      const resolvidas: typeof rows = [];
      let semSubstituta = false;
      for (const id of chargeIds) {
        const original = rows.find((row) => row.id === id);
        if (original && original.status === "pendente") {
          if (!resolvidas.some((row) => row.id === original.id)) resolvidas.push(original);
          continue;
        }
        if (!original) {
          semSubstituta = true;
          break;
        }
        const substituta = await db
          .select()
          .from(oficinaCharges)
          .where(
            and(
              eq(oficinaCharges.memberId, original.memberId),
              eq(oficinaCharges.status, "pendente"),
              eq(oficinaCharges.amountCents, original.amountCents),
            ),
          )
          .orderBy(asc(oficinaCharges.dueDate))
          .limit(1);
        if (!substituta[0] || resolvidas.some((row) => row.id === substituta[0].id)) {
          semSubstituta = true;
          break;
        }
        resolvidas.push(substituta[0]);
      }
      if (semSubstituta) {
        erros.push(
          `Pagamento de ${tx.data} (${tx.descricao.slice(0, 60)}): uma das cobranças já foi baixada e não há outra igual em aberto.`,
        );
        continue;
      }
      const soma = resolvidas.reduce((total, row) => total + row.amountCents, 0);
      if (soma !== tx.valorCentavos) {
        erros.push(
          `Pagamento de ${tx.data}: o valor não bate com as cobranças escolhidas (R$ ${(tx.valorCentavos / 100).toFixed(2).replace(".", ",")} x R$ ${(soma / 100).toFixed(2).replace(".", ",")}).`,
        );
        continue;
      }
      const enrolled = await db
        .select({ memberId: oficinaEnrollments.memberId })
        .from(oficinaEnrollments)
        .where(
          inArray(
            oficinaEnrollments.memberId,
            [...new Set(resolvidas.map((row) => row.memberId))],
          ),
        );
      if (enrolled.length !== new Set(resolvidas.map((row) => row.memberId)).size) {
        erros.push(`Pagamento de ${tx.data}: um dos alunos não está mais matriculado.`);
        continue;
      }
      const paidAt = new Date(`${tx.data}T12:00:00Z`);
      for (const row of resolvidas) {
        await db
          .update(oficinaCharges)
          .set({
            status: "pago",
            paidAt,
            paidMethod: tx.origem,
            paidReference: `Extrato ${tx.data} — ${tx.descricao}`.slice(0, 200),
            updatedAt: new Date(),
          })
          .where(and(eq(oficinaCharges.id, row.id), eq(oficinaCharges.status, "pendente")));
        aplicadas++;
      }
      if (decisao.lembrarPagador && tx.pagador) {
        const chave = normalizarNome(tx.pagador);
        for (const memberId of [...new Set(resolvidas.map((row) => row.memberId))]) {
          const inserted = await db
            .insert(oficinaPayerAliases)
            .values({ memberId, payerName: tx.pagador, payerKey: chave, createdBy: user.memberId })
            .onConflictDoNothing()
            .returning({ id: oficinaPayerAliases.id });
          if (inserted.length) aliasesCriados++;
        }
      }
    }
    return json({ ok: true, aplicadas, aliasesCriados, ignoradas, duplicatas, erros });
  }

  if (action === "adicionar-alias") {
    const payerName = str(body.payerName, 120);
    const memberId = str(body.memberId, 20);
    if (!payerName || !memberId) return json({ error: "Informe o nome do pagador e o aluno." }, 400);
    const enroll = await db
      .select()
      .from(oficinaEnrollments)
      .where(eq(oficinaEnrollments.memberId, memberId))
      .limit(1);
    if (!enroll[0]) return json({ error: "Aluno não matriculado." }, 400);
    const inserted = await db
      .insert(oficinaPayerAliases)
      .values({ memberId, payerName, payerKey: normalizarNome(payerName), createdBy: user.memberId })
      .onConflictDoNothing()
      .returning({ id: oficinaPayerAliases.id });
    if (!inserted.length) return json({ error: "Esse pagador já está lembrado para esse aluno." }, 400);
    return json({ ok: true, id: inserted[0].id });
  }

  if (action === "remover-alias") {
    const id = typeof body.id === "number" && Number.isInteger(body.id) ? body.id : null;
    if (!id) return json({ error: "Pagador inválido." }, 400);
    await db.delete(oficinaPayerAliases).where(eq(oficinaPayerAliases.id, id));
    return json({ ok: true });
  }

  return json({ error: "Ação inválida." }, 400);
}
