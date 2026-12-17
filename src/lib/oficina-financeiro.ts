/**
 * Financeiro da Oficina BSP — tipos, rótulos e regras de status.
 *
 * O status do aluno é derivado das cobranças, nunca guardado: o aluno
 * está "Suspenso" quando tem alguma cobrança vencida (vencimento passado
 * e não paga); em qualquer outro caso está "Ativo" (em dia). Isso vale
 * só para alunos da oficina — o status de integrante do bloco continua
 * sendo a categoria (fundador/atual/ex) e não muda aqui.
 */

export type OficinaChargeKind = "matricula" | "mensalidade" | "outro";
export type OficinaChargeStatus = "pendente" | "pago" | "cancelado";
export type OficinaPaidMethod = "pix" | "boleto" | "cartao" | "dinheiro" | "outro";

export type OficinaChargeView = {
  id: number;
  memberId: string;
  kind: string;
  description: string;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
  status: string; // pendente | pago | cancelado
  paidAt: string | null;
  paidMethod: string | null;
  paidReference: string | null;
  origin: string; // manual | automatica
  referenceMonth: string | null; // YYYY-MM da cobrança automática
  createdAt: string;
};

export type OficinaEnrollmentView = {
  memberId: string;
  startedAt: string;
};

export type OficinaStudentView = {
  memberId: string;
  name: string;
  enrolledAt: string;
  charges: OficinaChargeView[];
  status: "Ativo" | "Suspenso";
};

export const CHARGE_KIND_LABELS: Record<string, string> = {
  matricula: "Matrícula",
  mensalidade: "Mensalidade",
  outro: "Outro",
};

export const PAID_METHOD_LABELS: Record<string, string> = {
  pix: "Pix",
  boleto: "Boleto",
  cartao: "Cartão",
  dinheiro: "Dinheiro",
  outro: "Outro",
};

/** Data de hoje em Brasília (America/Sao_Paulo), formato YYYY-MM-DD. */
export function todayYMD(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** Estado de uma cobrança na data de hoje. */
export function chargeState(
  charge: Pick<OficinaChargeView, "status" | "dueDate">,
  today: string,
): "pago" | "cancelado" | "vencido" | "vence hoje" | "a vencer" {
  if (charge.status === "pago") return "pago";
  if (charge.status === "cancelado") return "cancelado";
  if (charge.dueDate < today) return "vencido";
  if (charge.dueDate === today) return "vence hoje";
  return "a vencer";
}

/** Enquanto não houver uma opção de pagamento integrada ao site,
 *  ninguém fica suspenso: o status do aluno é sempre "Ativo". Quando o
 *  provedor de pagamento for integrado, mude para `true` e o suspenso
 *  automático por inadimplência passa a valer. */
export const COBRANCA_ATIVA = false;

/** Status do aluno: "Suspenso" se há cobrança vencida; "Ativo" caso contrário. */
export function studentStatus(
  charges: Pick<OficinaChargeView, "status" | "dueDate">[],
  today: string,
): "Ativo" | "Suspenso" {
  if (!COBRANCA_ATIVA) return "Ativo";
  return charges.some((c) => chargeState(c, today) === "vencido") ? "Suspenso" : "Ativo";
}

/** Linha do banco (Drizzle) -> dado serializável para a tela e a API. */
export function toChargeView(row: {
  id: number;
  memberId: string;
  kind: string;
  description: string;
  amountCents: number;
  dueDate: string;
  status: string;
  paidAt: Date | null;
  paidMethod: string | null;
  paidReference: string | null;
  origem: string;
  referenciaMes: string | null;
  createdAt: Date;
}): OficinaChargeView {
  return {
    id: row.id,
    memberId: row.memberId,
    kind: row.kind,
    description: row.description,
    amountCents: row.amountCents,
    dueDate: row.dueDate,
    status: row.status,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    paidMethod: row.paidMethod,
    paidReference: row.paidReference,
    origin: row.origem,
    referenceMonth: row.referenciaMes,
    createdAt: row.createdAt.toISOString(),
  };
}

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

/** "2026-12-10" -> "10/12/2026". */
export function formatDueDate(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return y && m && d ? `${d}/${m}/${y}` : ymd;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
