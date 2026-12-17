/**
 * Cobrança mensal padrão da Oficina BSP — só servidor.
 *
 * Lê a configuração (linha id = 1 da tabela `oficina_cobranca_padrao`) e
 * gera as cobranças automáticas do mês (geração preguiçosa, sem cron).
 * Importado apenas por rotas/páginas do servidor — nunca por componente
 * cliente, porque importa o banco (pg).
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { oficinaCharges, oficinaCobrancaPadrao, oficinaEnrollments } from "@/db/schema";
import { todayYMD } from "./oficina-financeiro";
import {
  descricaoDaCobranca,
  partesData,
  referenciaMes,
  vencimentoDoMes,
  type OficinaCobrancaPadraoConfig,
} from "./oficina-cobranca-padrao";

/** Lê a configuração (linha id = 1) ou null quando ainda não existe. */
export async function lerCobrancaPadrao(): Promise<OficinaCobrancaPadraoConfig | null> {
  const rows = await db
    .select()
    .from(oficinaCobrancaPadrao)
    .where(eq(oficinaCobrancaPadrao.id, 1))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    amountCents: row.amountCents,
    dueDay: row.dueDay,
    kind: row.kind,
    descriptionTemplate: row.descriptionTemplate,
    ativa: row.ativa,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

export type GeracaoMensal = { geradas: number; motivo: string };

/**
 * Gera as cobranças automáticas do mês, se já passou do dia configurado.
 * Nunca quebra quem chamou: qualquer falha (ex.: migração 0014 ainda não
 * aplicada no banco) é registrada no log e devolvida como motivo "erro".
 */
export async function gerarCobrancasMensaisPadrao(hoje: string = todayYMD()): Promise<GeracaoMensal> {
  try {
    const config = await lerCobrancaPadrao();
    if (!config) return { geradas: 0, motivo: "sem-configuracao" };
    if (!config.ativa) return { geradas: 0, motivo: "pausada" };
    const { dia } = partesData(hoje);
    if (dia < config.dueDay) return { geradas: 0, motivo: "antes-do-dia" };

    const referencia = referenciaMes(hoje);
    const vencimento = vencimentoDoMes(hoje, config.dueDay);
    const descricao = descricaoDaCobranca(config.descriptionTemplate, hoje);

    const [enrolls, existentes] = await Promise.all([
      db.select().from(oficinaEnrollments),
      db
        .select({ memberId: oficinaCharges.memberId })
        .from(oficinaCharges)
        .where(
          and(
            eq(oficinaCharges.origem, "automatica"),
            eq(oficinaCharges.referenciaMes, referencia),
          ),
        ),
    ]);
    const jaTem = new Set(existentes.map((row) => row.memberId));

    let geradas = 0;
    for (const enroll of enrolls) {
      // Matrícula depois do dia do disparo: só entra no mês seguinte.
      const matricula = enroll.startedAt.toLocaleDateString("en-CA", {
        timeZone: "America/Sao_Paulo",
      });
      if (matricula > vencimento) continue;
      if (jaTem.has(enroll.memberId)) continue;
      try {
        await db
          .insert(oficinaCharges)
          .values({
            memberId: enroll.memberId,
            kind: config.kind,
            description: descricao,
            amountCents: config.amountCents,
            dueDate: vencimento,
            origem: "automatica",
            referenciaMes: referencia,
            createdBy: "sistema",
          })
          .onConflictDoNothing();
        geradas += 1;
      } catch {
        // Corrida com outra abertura da tela: o índice único barrou a
        // duplicata; segue para o próximo aluno.
      }
    }
    return { geradas, motivo: "ok" };
  } catch (error) {
    console.error("Geração da cobrança mensal padrão falhou:", error);
    return { geradas: 0, motivo: "erro" };
  }
}
