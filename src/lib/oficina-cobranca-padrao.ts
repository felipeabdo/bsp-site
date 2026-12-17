/**
 * Cobrança mensal padrão da Oficina BSP — tipos e funções puras.
 *
 * Este arquivo NÃO importa o banco: pode ser usado pelo componente cliente
 * (formulário de configuração e selo Automática/Manual). A leitura da
 * configuração e a geração das cobranças vivem em
 * `oficina-cobranca-padrao-server.ts` (só servidor).
 *
 * Como funciona (resumo): não há cron nem worker. Quando a tela da Oficina
 * é aberta (ou a rota de listagem é chamada) em dia igual ou posterior ao
 * dia configurado, as cobranças daquele mês são criadas para todos os
 * alunos matriculados até o dia do disparo. Aluno matriculado depois do dia
 * configurado só entra no mês seguinte. Idempotência: uma cobrança
 * automática por aluno por mês (`origem='automatica'` + `referencia_mes`),
 * garantida também pelo índice único parcial `oficina_charges_auto_mes_idx`.
 * A suspensão continua pausada (COBRANCA_ATIVA=false): gerar a cobrança não
 * suspende ninguém.
 */
export type OficinaCobrancaPadraoConfig = {
  amountCents: number;
  dueDay: number; // 1 a 28, para não cair em mês curto
  kind: string; // mensalidade | matricula | outro
  descriptionTemplate: string; // ex.: "Mensalidade — {mes}/{ano}"
  ativa: boolean;
  updatedAt: string | null;
};

/** Valores iniciais da configuração (mensalidade atual de R$ 150,00, dia 10). */
export const DEFAULT_COBRANCA_PADRAO: OficinaCobrancaPadraoConfig = {
  amountCents: 15000,
  dueDay: 10,
  kind: "mensalidade",
  descriptionTemplate: "Mensalidade — {mes}/{ano}",
  ativa: true,
  updatedAt: null,
};

const MESES_PT = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/** "2026-12-17" -> { ano: 2026, mes: 12, dia: 17 }. */
export function partesData(ymd: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, dia] = ymd.split("-").map(Number);
  return { ano, mes, dia };
}

/** "2026-12" — mês de referência da cobrança automática. */
export function referenciaMes(hoje: string): string {
  const { ano, mes } = partesData(hoje);
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

/** Vencimento da cobrança do mês: o dia configurado, naquele mês. */
export function vencimentoDoMes(hoje: string, dueDay: number): string {
  const { ano, mes } = partesData(hoje);
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dueDay).padStart(2, "0")}`;
}

/** Troca {mes} pelo nome do mês e {ano} pelo ano no modelo de descrição. */
export function descricaoDaCobranca(template: string, hoje: string): string {
  const { ano, mes } = partesData(hoje);
  return template.replaceAll("{mes}", MESES_PT[mes - 1] ?? "").replaceAll("{ano}", String(ano));
}
