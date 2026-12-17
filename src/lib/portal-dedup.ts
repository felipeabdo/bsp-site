/**
 * Motor de dedup do Portal Financeiro — UMA função compartilhada por
 * todas as vias de entrada de um pagamento.
 *
 * O mesmo pagamento pode chegar por três vias:
 * - recibo (upload na aba Financeiro ou WhatsApp),
 * - extrato (OFX/CSV, conciliação da Oficina),
 * - lançamento manual (botão "Dar baixa" numa parte de compra).
 *
 * O motor identifica o mesmo pagamento e garante UMA baixa só: a segunda
 * via que chega é marcada como "já baixado" e não duplica nada.
 *
 * Regras de casamento (nesta ordem, a primeira que casa decide):
 * 1. REFERÊNCIA: a mesma referência normalizada (txid, FITID, "Recibo #N",
 *    texto da baixa) nos dois registros -> mesmo pagamento. É a regra
 *    mais forte: referência igual não depende de data nem de valor.
 * 2. ALVO: o mesmo alvo (cobrança da oficina #id ou parte de compra #id)
 *    já pago -> mesmo pagamento. Uma cobrança/parta paga não se paga 2x.
 * 3. PAGADOR + VALOR + DATA: mesmo pagador, mesmo valor em centavos e
 *    mesma data (dia exato, em Brasília) já baixados em qualquer via ->
 *    mesmo pagamento. Escolha deliberada e conservadora: no bloco, a
 *    mesma pessoa pagar o valor exato no mesmo dia duas vezes é muito
 *    mais provável ser o mesmo pagamento chegando por duas vias do que
 *    dois pagamentos distintos. Se for mesmo um segundo pagamento real
 *    no mesmo dia e valor, o admin vê qual registro casou (a descrição
 *    diz via, alvo e data) e pode estornar a baixa original e refazer.
 *
 * Quem usa este motor (não há segunda lógica de dedup em nenhum lugar):
 * - src/lib/portal-recibos.ts (confirmarRecibo)
 * - src/lib/portal-financeiro.ts (darBaixaDistribuicao, baixa manual)
 * - src/app/api/oficina/conciliacao/route.ts ("analisar" marca a
 *   duplicata na sugestão; "aplicar" pula a duplicata)
 *
 * "Via" de uma baixa existente é deduzida da referência que ela guardou:
 * começa com "Recibo #" -> recibo; começa com "Extrato " -> extrato;
 * qualquer outra coisa (ou vazia) -> manual.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  blocoCompraDistribuicoes,
  blocoRecibos,
  oficinaCharges,
} from "@/db/schema";

export type ViaPagamento = "recibo" | "extrato" | "manual";

export type ChavePagamento = {
  memberId: string;
  valorCents: number;
  /** Data do pagamento, AAAA-MM-DD. */
  data: string;
  /** Referência (txid, FITID, nº do comprovante). Opcional. */
  referencia?: string | null;
};

export type AlvoPagamento = { alvoTipo: "oficina" | "compra"; alvoId: number };

export type BaixaExistente = {
  via: ViaPagamento;
  alvoTipo: "oficina" | "compra" | "recibo";
  alvoId: number;
  /** Descrição legível do que casou, ex.: "Recibo #12 (parte de compra #4)". */
  descricao: string;
  referencia: string | null;
  data: string;
  regra: "referencia" | "alvo" | "valor-data-pagador";
};

/** Normaliza uma referência para comparação: sem acento, minúsculo, só [a-z0-9]. */
export function normalizarReferencia(ref: string): string {
  return ref
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function referenciasIguais(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const na = normalizarReferencia(a);
  const nb = normalizarReferencia(b);
  if (!na || !nb) return false;
  // "Recibo #12 — PIX 123" casa com "PIX 123": a referência curta
  // aparece dentro da referência guardada na baixa.
  return na === nb || na.includes(nb) || nb.includes(na);
}

function viaDeReferencia(ref: string | null | undefined): ViaPagamento {
  const r = (ref ?? "").trim();
  if (/^recibo\s*#\d+/i.test(r)) return "recibo";
  if (/^extrato\s/i.test(r)) return "extrato";
  return "manual";
}

/** "2026-12-17T12:00:00Z" -> "2026-12-17" (data em Brasília). */
function dataDeTimestamp(ts: Date | null): string | null {
  if (!ts) return null;
  return ts.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/**
 * Procura uma baixa que seja o MESMO pagamento da chave.
 * `ignorar` exclui um alvo da busca (a própria parte/cobrança que está
 * sendo baixada agora, que está pendente e portanto não casaria — mas a
 * exclusão deixa a intenção explícita e protege contra reuso).
 * Devolve null quando não há duplicata.
 */
export async function buscarBaixaExistente(
  chave: ChavePagamento,
  ignorar?: AlvoPagamento,
): Promise<BaixaExistente | null> {
  const ref = chave.referencia?.trim() ? chave.referencia.trim() : null;

  const [chargesPagas, partesPagas, recibosConfirmados] = await Promise.all([
    db
      .select()
      .from(oficinaCharges)
      .where(eq(oficinaCharges.status, "pago")),
    db
      .select()
      .from(blocoCompraDistribuicoes)
      .where(eq(blocoCompraDistribuicoes.status, "pago")),
    db.select().from(blocoRecibos).where(eq(blocoRecibos.status, "confirmado")),
  ]);

  // --- Regra 1: mesma referência -------------------------------------
  if (ref) {
    for (const c of chargesPagas) {
      if (referenciasIguais(c.paidReference, ref)) {
        return {
          via: viaDeReferencia(c.paidReference),
          alvoTipo: "oficina",
          alvoId: c.id,
          descricao: `Cobrança da oficina #${c.id} (${c.description})`,
          referencia: c.paidReference,
          data: dataDeTimestamp(c.paidAt) ?? c.dueDate,
          regra: "referencia",
        };
      }
    }
    for (const p of partesPagas) {
      if (referenciasIguais(p.baixaId, ref)) {
        return {
          via: viaDeReferencia(p.baixaId),
          alvoTipo: "compra",
          alvoId: p.id,
          descricao: `Parte de compra #${p.id}`,
          referencia: p.baixaId,
          data: dataDeTimestamp(p.pagoEm) ?? "",
          regra: "referencia",
        };
      }
    }
    for (const r of recibosConfirmados) {
      if (referenciasIguais(r.referencia, ref)) {
        return {
          via: "recibo",
          alvoTipo: "recibo",
          alvoId: r.id,
          descricao: `Recibo #${r.id}`,
          referencia: r.referencia,
          data: r.data ?? "",
          regra: "referencia",
        };
      }
    }
  }

  // --- Regra 2: mesmo alvo já pago ------------------------------------
  if (ignorar?.alvoTipo === "oficina") {
    const c = chargesPagas.find((row) => row.id === ignorar.alvoId);
    if (c) {
      return {
        via: viaDeReferencia(c.paidReference),
        alvoTipo: "oficina",
        alvoId: c.id,
        descricao: `Cobrança da oficina #${c.id} (${c.description})`,
        referencia: c.paidReference,
        data: dataDeTimestamp(c.paidAt) ?? c.dueDate,
        regra: "alvo",
      };
    }
  }
  if (ignorar?.alvoTipo === "compra") {
    const p = partesPagas.find((row) => row.id === ignorar.alvoId);
    if (p) {
      return {
        via: viaDeReferencia(p.baixaId),
        alvoTipo: "compra",
        alvoId: p.id,
        descricao: `Parte de compra #${p.id}`,
        referencia: p.baixaId,
        data: dataDeTimestamp(p.pagoEm) ?? "",
        regra: "alvo",
      };
    }
  }

  // --- Regra 3: mesmo pagador + valor + data --------------------------
  for (const c of chargesPagas) {
    if (
      c.memberId === chave.memberId &&
      c.amountCents === chave.valorCents &&
      dataDeTimestamp(c.paidAt) === chave.data
    ) {
      return {
        via: viaDeReferencia(c.paidReference),
        alvoTipo: "oficina",
        alvoId: c.id,
        descricao: `Cobrança da oficina #${c.id} (${c.description})`,
        referencia: c.paidReference,
        data: chave.data,
        regra: "valor-data-pagador",
      };
    }
  }
  for (const p of partesPagas) {
    if (
      p.memberId === chave.memberId &&
      p.valorCents === chave.valorCents &&
      dataDeTimestamp(p.pagoEm) === chave.data &&
      !(ignorar?.alvoTipo === "compra" && ignorar.alvoId === p.id)
    ) {
      return {
        via: viaDeReferencia(p.baixaId),
        alvoTipo: "compra",
        alvoId: p.id,
        descricao: `Parte de compra #${p.id}`,
        referencia: p.baixaId,
        data: chave.data,
        regra: "valor-data-pagador",
      };
    }
  }
  for (const r of recibosConfirmados) {
    if (
      r.memberId === chave.memberId &&
      r.valorCents === chave.valorCents &&
      r.data === chave.data
    ) {
      return {
        via: "recibo",
        alvoTipo: "recibo",
        alvoId: r.id,
        descricao: `Recibo #${r.id}`,
        referencia: r.referencia,
        data: r.data ?? "",
        regra: "valor-data-pagador",
      };
    }
  }

  return null;
}

/** Frase legível para mostrar ao admin quando a duplicata é encontrada. */
export function descreverDuplicata(duplicata: BaixaExistente): string {
  const via =
    duplicata.via === "recibo" ? "por recibo" : duplicata.via === "extrato" ? "pelo extrato" : "manualmente";
  const regra =
    duplicata.regra === "referencia"
      ? "mesma referência"
      : duplicata.regra === "alvo"
        ? "mesmo alvo já pago"
        : "mesmo pagador, valor e data";
  return `Já baixado ${via} — ${duplicata.descricao} (${regra}).`;
}
