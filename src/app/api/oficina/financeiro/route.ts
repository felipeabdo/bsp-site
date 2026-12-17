import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { oficinaCharges, oficinaCobrancaPadrao, oficinaEnrollments, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { json, readBody, str } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import { displayName } from "@/lib/member-utils";
import {
  gerarCobrancasMensaisPadrao,
  lerCobrancaPadrao,
} from "@/lib/oficina-cobranca-padrao-server";
import type { OficinaCobrancaPadraoConfig } from "@/lib/oficina-cobranca-padrao";
import {
  studentStatus,
  toChargeView,
  todayYMD,
  type OficinaChargeView,
  type OficinaStudentView,
} from "@/lib/oficina-financeiro";

export const dynamic = "force-dynamic";

const KINDS = ["matricula", "mensalidade", "outro"] as const;
const PAID_METHODS = ["pix", "boleto", "cartao", "dinheiro", "outro"] as const;
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDueDate(value: string): boolean {
  if (!DUE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00-03:00`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para ver sua área de aluno." }, 401);
  const today = todayYMD();
  const url = new URL(req.url);

  if (url.searchParams.get("todos") === "1") {
    if (!isMusicAdmin(user)) return json({ error: "Apenas administradores." }, 403);
    // Cobrança mensal padrão (geração preguiçosa): se já passou do dia
    // configurado, cria as cobranças do mês que ainda não existam. Nunca
    // quebra a listagem: falha silenciosa se a migração 0014 não foi aplicada.
    await gerarCobrancasMensaisPadrao(today);
    let config: OficinaCobrancaPadraoConfig | null = null;
    try {
      config = await lerCobrancaPadrao();
    } catch {
      config = null;
    }
    const [enrolls, charges, memberRows] = await Promise.all([
      db.select().from(oficinaEnrollments).orderBy(asc(oficinaEnrollments.createdAt)),
      db.select().from(oficinaCharges).orderBy(asc(oficinaCharges.dueDate)),
      db
        .select({ memberId: users.memberId, firstName: users.firstName, lastName: users.lastName, stageName: users.stageName })
        .from(users),
    ]);
    const names = new Map(memberRows.map((m) => [m.memberId, displayName(m) || m.memberId]));
    const byMember = new Map<string, OficinaChargeView[]>();
    for (const row of charges) {
      const view = toChargeView(row);
      const list = byMember.get(row.memberId) ?? [];
      list.push(view);
      byMember.set(row.memberId, list);
    }
    const students: OficinaStudentView[] = enrolls.map((row) => {
      const list = byMember.get(row.memberId) ?? [];
      return {
        memberId: row.memberId,
        name: names.get(row.memberId) ?? row.memberId,
        enrolledAt: row.startedAt.toISOString(),
        charges: list,
        status: studentStatus(list, today),
      };
    });
    return json({ students, config });
  }

  const enrollRows = await db
    .select()
    .from(oficinaEnrollments)
    .where(eq(oficinaEnrollments.memberId, user.memberId))
    .limit(1);
  const chargeRows = await db
    .select()
    .from(oficinaCharges)
    .where(eq(oficinaCharges.memberId, user.memberId))
    .orderBy(asc(oficinaCharges.dueDate));
  const charges = chargeRows.map(toChargeView);
  const enrollment = enrollRows[0]
    ? { memberId: enrollRows[0].memberId, startedAt: enrollRows[0].startedAt.toISOString() }
    : null;
  return json({ enrollment, charges, status: enrollment ? studentStatus(charges, today) : null });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user))
    return json({ error: "Apenas administradores podem mexer no financeiro da oficina." }, user ? 403 : 401);
  const body = await readBody(req);
  const action = str(body.action, 30);
  const memberId = str(body.memberId, 20);

  if (action === "matricular") {
    if (!memberId) return json({ error: "Escolha um integrante." }, 400);
    const target = await db.select().from(users).where(eq(users.memberId, memberId)).limit(1);
    if (!target[0]) return json({ error: "Integrante não encontrado." }, 404);
    if (target[0].isDemo) return json({ error: "Perfil de demonstração não pode ser aluno." }, 400);
    const existing = await db
      .select()
      .from(oficinaEnrollments)
      .where(eq(oficinaEnrollments.memberId, memberId))
      .limit(1);
    if (existing[0]) return json({ error: "Essa pessoa já é aluna da oficina." }, 400);
    await db.insert(oficinaEnrollments).values({ memberId, createdBy: user.memberId });
    return json({ ok: true });
  }

  if (action === "salvar-cobranca-padrao") {
    const amountCents =
      typeof body.amountCents === "number" && Number.isInteger(body.amountCents) ? body.amountCents : null;
    const dueDay =
      typeof body.dueDay === "number" && Number.isInteger(body.dueDay) ? body.dueDay : null;
    const kindRaw = typeof body.kind === "string" ? body.kind : "";
    const kind = (KINDS as readonly string[]).includes(kindRaw) ? kindRaw : null;
    const descriptionTemplate = str(body.descriptionTemplate, 200);
    const ativa = body.ativa === true;
    if (amountCents === null || amountCents <= 0 || amountCents > 10_000_000)
      return json({ error: "Valor inválido." }, 400);
    if (dueDay === null || dueDay < 1 || dueDay > 28)
      return json({ error: "O dia do mês vai de 1 a 28." }, 400);
    if (!kind) return json({ error: "Tipo de cobrança inválido." }, 400);
    if (!descriptionTemplate)
      return json({ error: "Descreva a cobrança (ex.: Mensalidade — {mes}/{ano})." }, 400);
    await db
      .insert(oficinaCobrancaPadrao)
      .values({
        id: 1,
        amountCents,
        dueDay,
        kind,
        descriptionTemplate,
        ativa,
        updatedBy: user.memberId,
      })
      .onConflictDoUpdate({
        target: oficinaCobrancaPadrao.id,
        set: {
          amountCents,
          dueDay,
          kind,
          descriptionTemplate,
          ativa,
          updatedBy: user.memberId,
          updatedAt: new Date(),
        },
      });
    return json({ ok: true });
  }

  if (action === "lancar") {
    if (!memberId) return json({ error: "Escolha um aluno." }, 400);
    const kindRaw = typeof body.kind === "string" ? body.kind : "";
    const kind = (KINDS as readonly string[]).includes(kindRaw) ? kindRaw : null;
    const description = str(body.description, 200);
    const amountCents =
      typeof body.amountCents === "number" && Number.isInteger(body.amountCents) ? body.amountCents : null;
    const dueDate = str(body.dueDate, 10);
    if (!kind) return json({ error: "Tipo de cobrança inválido." }, 400);
    if (!description) return json({ error: "Descreva a cobrança (ex.: Mensalidade — dezembro/2026)." }, 400);
    if (amountCents === null || amountCents <= 0 || amountCents > 10_000_000)
      return json({ error: "Valor inválido." }, 400);
    if (!dueDate || !validDueDate(dueDate)) return json({ error: "Data de vencimento inválida." }, 400);
    const enroll = await db
      .select()
      .from(oficinaEnrollments)
      .where(eq(oficinaEnrollments.memberId, memberId))
      .limit(1);
    if (!enroll[0]) return json({ error: "Essa pessoa não é aluna da oficina." }, 400);
    await db
      .insert(oficinaCharges)
      .values({ memberId, kind, description, amountCents, dueDate, origem: "manual", createdBy: user.memberId });
    return json({ ok: true });
  }

  if (action === "dar-baixa" || action === "cancelar") {
    const chargeId =
      typeof body.chargeId === "number" && Number.isInteger(body.chargeId) ? body.chargeId : null;
    if (!chargeId) return json({ error: "Cobrança não encontrada." }, 400);
    const rows = await db.select().from(oficinaCharges).where(eq(oficinaCharges.id, chargeId)).limit(1);
    if (!rows[0]) return json({ error: "Cobrança não encontrada." }, 404);
    if (rows[0].status !== "pendente") return json({ error: "Essa cobrança já foi resolvida." }, 400);
    if (action === "cancelar") {
      await db
        .update(oficinaCharges)
        .set({ status: "cancelado", updatedAt: new Date() })
        .where(eq(oficinaCharges.id, chargeId));
      return json({ ok: true });
    }
    const methodRaw = typeof body.paidMethod === "string" ? body.paidMethod : "";
    const paidMethod = (PAID_METHODS as readonly string[]).includes(methodRaw) ? methodRaw : null;
    const paidReference = str(body.paidReference, 120);
    if (!paidMethod) return json({ error: "Informe como foi pago (Pix, boleto, cartão, dinheiro)." }, 400);
    await db
      .update(oficinaCharges)
      .set({ status: "pago", paidAt: new Date(), paidMethod, paidReference, updatedAt: new Date() })
      .where(eq(oficinaCharges.id, chargeId));
    return json({ ok: true });
  }

  if (action === "desmatricular") {
    if (!memberId) return json({ error: "Escolha um aluno." }, 400);
    const open = await db
      .select()
      .from(oficinaCharges)
      .where(and(eq(oficinaCharges.memberId, memberId), eq(oficinaCharges.status, "pendente")))
      .limit(1);
    if (open[0])
      return json(
        { error: "Esse aluno tem cobranças em aberto. Dê baixa ou cancele antes de desmatricular." },
        400,
      );
    await db.delete(oficinaEnrollments).where(eq(oficinaEnrollments.memberId, memberId));
    return json({ ok: true });
  }

  return json({ error: "Ação inválida." }, 400);
}
