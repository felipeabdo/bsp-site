/**
 * Portal Financeiro do bloco — backend (server only).
 *
 * Compras do bloco, distribuição do valor entre integrantes, inadimplentes
 * e estatísticas (entradas, saídas, lucro, sobra e taxa de inadimplência).
 * Todos os valores são em centavos.
 *
 * Tabelas (migração drizzle/0015, definições em src/db/schema.ts):
 * - bloco_compras
 * - bloco_compra_distribuicoes
 *
 * Reaproveita os dados da Oficina (oficina_charges, oficina_enrollments)
 * nas estatísticas e na inadimplência, e os filtros de naipe/ano/vínculo
 * de src/lib/members.ts (só leitura) para distribuir por grupo.
 *
 * PORTÃO DA INADIMPLÊNCIA (regra dura): enquanto os pagamentos não
 * estiverem ativos (COBRANCA_ATIVA=false, src/lib/oficina-financeiro.ts),
 * NINGUÉM está inadimplente. O cálculo real existe
 * (calcularInadimplenciaPorPessoa), mas listarInadimplentes() devolve lista
 * vazia com o motivo, e relatorioInadimplente() devolve o cálculo real
 * marcado com o aviso do portão — para validar só com dados de teste
 * locais. Nada aqui cria status de suspenso para integrantes do bloco.
 */
import { and, asc, count, desc, eq, gte, inArray, lt, lte } from "drizzle-orm";
import { db } from "@/db";
import { oficinaCharges, oficinaEnrollments, users, blocoCompraDistribuicoes, blocoCompras } from "@/db/schema";
import { COBRANCA_ATIVA, todayYMD } from "@/lib/oficina-financeiro";
import { buscarBaixaExistente, descreverDuplicata } from "@/lib/portal-dedup";
import { displayName } from "@/lib/member-utils";
import { listMembers } from "@/lib/members";

type CompraRow = typeof blocoCompras.$inferSelect;
type DistribuicaoRow = typeof blocoCompraDistribuicoes.$inferSelect;

export const COMPRA_CATEGORIAS = [
  "instrumento",
  "figurino",
  "transporte",
  "evento",
  "manutencao",
  "outro",
] as const;
export type CompraCategoria = (typeof COMPRA_CATEGORIAS)[number];

export const COMPRA_CATEGORIA_LABELS: Record<string, string> = {
  instrumento: "Instrumento",
  figurino: "Figurino",
  transporte: "Transporte",
  evento: "Evento",
  manutencao: "Manutenção",
  outro: "Outro",
};

export type DistribuicaoView = {
  id: number;
  compraId: number;
  memberId: string;
  nome: string;
  valorCents: number;
  status: string; // pendente | pago
  pagoEm: string | null;
  baixaId: string | null;
};

export type CompraView = {
  id: number;
  descricao: string;
  valorTotalCents: number;
  data: string; // YYYY-MM-DD
  categoria: string;
  comprovante: string | null;
  imagem: string | null; // data URL base64 da foto do item
  local: string | null; // onde foi feita
  motivo: string | null; // motivo da compra
  criadoPor: string;
  criadoPorNome: string;
  criadoEm: string;
  distribuicoes: DistribuicaoView[];
  totalDistribuidoCents: number;
  totalPagoCents: number;
  totalPendenteCents: number;
};

/** Filtro de grupo para distribuir uma compra: naipe, ano de entrada, vínculo, aluno da oficina. */
export type FiltroGrupo = {
  instrumento?: string; // naipe (ex.: "Surdo")
  joinYear?: number; // ano de entrada
  category?: string; // vínculo: fundador | atual | ex
  isOficinaStudent?: boolean; // aluno da oficina
};

export type DistribuicaoInput =
  | { tipo: "membros"; memberIds: string[] }
  | { tipo: "grupo"; filtro: FiltroGrupo }
  | { tipo: "valores"; partes: { memberId: string; valorCents: number }[] };

export type CriarCompraInput = {
  descricao: string;
  valorTotalCents: number;
  data: string; // YYYY-MM-DD
  categoria?: string;
  comprovante?: string | null;
  imagem?: string | null; // data URL base64 da foto do item
  local?: string | null; // onde foi feita
  motivo?: string | null; // motivo da compra
  distribuicao?: DistribuicaoInput | null;
};

export type ItemInadimplencia = {
  tipo: string; // mensalidade | matricula | outro | compra
  descricao: string;
  valorCents: number;
  vencimento: string; // YYYY-MM-DD
  origem: "oficina" | "compra";
  referenciaId: number;
};

export type InadimplenteView = {
  memberId: string;
  nome: string;
  mesesEmAtraso: number; // meses distintos (AAAA-MM) com item vencido
  valorVencidoCents: number;
  valorDevidoCents: number; // tudo pendente (vencido ou a vencer)
  itens: ItemInadimplencia[]; // só os vencidos não pagos
};

export const PORTAO_INADIMPLENCIA_MOTIVO =
  "Pagamentos ainda não ativos (COBRANCA_ATIVA=false): nenhuma cobrança ou parte de compra pode ser considerada inadimplência real, e ninguém é suspenso.";

// ---------------------------------------------------------------- datas

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validYMD(value: string): boolean {
  if (!YMD_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00-03:00`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** "2026-12-17" -> Date à meia-noite de Brasília. */
function ymdToDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00-03:00`);
}

function brasiliaYMD(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function addDays(ymd: string, days: number): string {
  const d = ymdToDate(ymd);
  d.setDate(d.getDate() + days);
  return brasiliaYMD(d);
}

export type PortalPreset = "dia" | "semana" | "mes" | "periodo";
export type PeriodoPortal = { de: string; ate: string; preset: PortalPreset };

/**
 * Resolve o período das estatísticas. Presets:
 * - dia: só hoje; semana: últimos 7 dias (hoje - 6 até hoje);
 * - mes: do dia 1 do mês corrente até hoje; periodo: de/ate explícitos.
 * Sem preset e sem de/ate, vale o mês corrente. de/ate sem preset valem
 * como periodo.
 */
export function resolvePeriodo(input: {
  de?: string | null;
  ate?: string | null;
  preset?: string | null;
}): PeriodoPortal {
  const hoje = todayYMD();
  const presetRaw = (input.preset ?? "").trim();
  let preset: PortalPreset;
  if (presetRaw === "dia" || presetRaw === "semana" || presetRaw === "mes" || presetRaw === "periodo") {
    preset = presetRaw;
  } else if (presetRaw === "") {
    preset = input.de || input.ate ? "periodo" : "mes";
  } else {
    throw new Error("Preset inválido: use dia, semana, mes ou periodo.");
  }
  if (preset === "dia") return { de: hoje, ate: hoje, preset };
  if (preset === "semana") return { de: addDays(hoje, -6), ate: hoje, preset };
  if (preset === "mes") return { de: `${hoje.slice(0, 7)}-01`, ate: hoje, preset };
  const de = input.de ?? "";
  const ate = input.ate ?? "";
  if (!validYMD(de) || !validYMD(ate)) throw new Error("Informe de e ate no formato AAAA-MM-DD.");
  if (de > ate) throw new Error("A data inicial não pode ser depois da final.");
  return { de, ate, preset };
}

// ---------------------------------------------------------------- compras

async function nomesPorMemberId(): Promise<Map<string, string>> {
  const rows = await db
    .select({
      memberId: users.memberId,
      firstName: users.firstName,
      lastName: users.lastName,
      stageName: users.stageName,
    })
    .from(users);
  return new Map(rows.map((m) => [m.memberId, displayName(m) || m.memberId]));
}

function toDistribuicaoView(row: DistribuicaoRow, nomes: Map<string, string>): DistribuicaoView {
  return {
    id: row.id,
    compraId: row.compraId,
    memberId: row.memberId,
    nome: nomes.get(row.memberId) ?? row.memberId,
    valorCents: row.valorCents,
    status: row.status,
    pagoEm: row.pagoEm ? row.pagoEm.toISOString() : null,
    baixaId: row.baixaId,
  };
}

function toCompraView(
  compra: CompraRow,
  dists: DistribuicaoRow[],
  nomes: Map<string, string>,
): CompraView {
  const distribuicoes = dists.map((d) => toDistribuicaoView(d, nomes));
  const totalDistribuidoCents = distribuicoes.reduce((acc, d) => acc + d.valorCents, 0);
  const totalPagoCents = distribuicoes
    .filter((d) => d.status === "pago")
    .reduce((acc, d) => acc + d.valorCents, 0);
  return {
    id: compra.id,
    descricao: compra.descricao,
    valorTotalCents: compra.valorTotalCents,
    data: compra.data,
    categoria: compra.categoria,
    comprovante: compra.comprovante,
    imagem: compra.imagem,
    local: compra.local,
    motivo: compra.motivo,
    criadoPor: compra.criadoPor,
    criadoPorNome: nomes.get(compra.criadoPor) ?? compra.criadoPor,
    criadoEm: compra.criadoEm.toISOString(),
    distribuicoes,
    totalDistribuidoCents,
    totalPagoCents,
    totalPendenteCents: totalDistribuidoCents - totalPagoCents,
  };
}

async function buscarCompra(id: number): Promise<CompraView | null> {
  const [compra] = await db.select().from(blocoCompras).where(eq(blocoCompras.id, id)).limit(1);
  if (!compra) return null;
  const dists = await db
    .select()
    .from(blocoCompraDistribuicoes)
    .where(eq(blocoCompraDistribuicoes.compraId, id))
    .orderBy(asc(blocoCompraDistribuicoes.id));
  return toCompraView(compra, dists, await nomesPorMemberId());
}

/** Divide o total em partes iguais; os centavos que sobram vão para os primeiros. */
function dividirIgual(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n);
  const resto = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));
}

async function validarMembros(memberIds: string[]): Promise<void> {
  const unicos = [...new Set(memberIds)];
  if (unicos.length === 0) throw new Error("Escolha ao menos um integrante para a distribuição.");
  if (unicos.length !== memberIds.length)
    throw new Error("Há integrantes repetidos na distribuição.");
  const rows = await db
    .select({ memberId: users.memberId, isDemo: users.isDemo })
    .from(users)
    .where(inArray(users.memberId, unicos));
  if (rows.length !== unicos.length) throw new Error("Um ou mais integrantes não foram encontrados.");
  if (rows.some((r) => r.isDemo))
    throw new Error("Perfil de demonstração não entra na distribuição.");
}

/** Integrantes do grupo filtrado (naipe/ano/vínculo/aluno da oficina), só leitura. */
async function membrosDoGrupo(filtro: FiltroGrupo): Promise<string[]> {
  const todos = await listMembers();
  const filtrados = todos.filter((m) => {
    if (m.isDemo) return false;
    if (filtro.instrumento !== undefined && m.instrument !== filtro.instrumento) return false;
    if (filtro.joinYear !== undefined && m.joinYear !== filtro.joinYear) return false;
    if (filtro.category !== undefined && m.category !== filtro.category) return false;
    if (filtro.isOficinaStudent !== undefined && m.isOficinaStudent !== filtro.isOficinaStudent)
      return false;
    return true;
  });
  if (!filtrados.length) throw new Error("Nenhum integrante corresponde ao filtro do grupo.");
  return filtrados.map((m) => m.memberId);
}

/** Resolve a distribuição em partes explícitas (memberId + valor em centavos). */
async function resolverPartes(
  totalCents: number,
  distribuicao: DistribuicaoInput,
): Promise<{ memberId: string; valorCents: number }[]> {
  if (distribuicao.tipo === "valores") {
    const partes = distribuicao.partes;
    if (!partes.length) throw new Error("Informe ao menos uma parte na distribuição.");
    for (const p of partes) {
      if (!Number.isInteger(p.valorCents) || p.valorCents <= 0)
        throw new Error("Cada parte precisa de um valor maior que zero (em centavos).");
    }
    const soma = partes.reduce((acc, p) => acc + p.valorCents, 0);
    if (soma !== totalCents)
      throw new Error(`A soma das partes (${soma}) não fecha com o valor total (${totalCents}).`);
    await validarMembros(partes.map((p) => p.memberId));
    return partes;
  }
  const memberIds =
    distribuicao.tipo === "membros" ? distribuicao.memberIds : await membrosDoGrupo(distribuicao.filtro);
  await validarMembros(memberIds);
  const valores = dividirIgual(totalCents, memberIds.length);
  return memberIds.map((memberId, i) => ({ memberId, valorCents: valores[i] ?? 0 }));
}

/**
 * Valida a foto do item: data URL de imagem (JPEG, PNG ou WebP),
 * até ~2 MB em base64 — mesmo padrão dos recibos (src/lib/portal-recibos.ts).
 */
const COMPRA_IMAGEM_TIPOS = ["image/jpeg", "image/png", "image/webp"] as const;
const COMPRA_IMAGEM_MAX_CHARS = 2_800_000; // ~2 MB de arquivo em base64
function validarImagemCompra(dataUrl?: string | null): string | null {
  if (!dataUrl?.trim()) return null;
  const url = dataUrl.trim();
  const tipo = url.slice(5, url.indexOf(";base64,"));
  if (!(COMPRA_IMAGEM_TIPOS as readonly string[]).includes(tipo))
    throw new Error("A imagem da compra precisa ser JPEG, PNG ou WebP.");
  if (url.length > COMPRA_IMAGEM_MAX_CHARS)
    throw new Error("Imagem grande demais (limite de ~2 MB).");
  const base64 = url.slice(url.indexOf(";base64,") + 8);
  if (!/^[A-Za-z0-9+/=]+$/.test(base64) || !base64.length)
    throw new Error("Imagem inválida.");
  return url;
}

export async function criarCompra(input: CriarCompraInput, criadoPor: string): Promise<CompraView> {
  const descricao = input.descricao?.trim();
  if (!descricao || descricao.length > 200)
    throw new Error("Descreva a compra (até 200 caracteres).");
  if (!Number.isInteger(input.valorTotalCents) || input.valorTotalCents <= 0 || input.valorTotalCents > 100_000_000)
    throw new Error("Valor inválido.");
  if (!validYMD(input.data)) throw new Error("Data da compra inválida (AAAA-MM-DD).");
  const categoria = (COMPRA_CATEGORIAS as readonly string[]).includes(input.categoria ?? "outro")
    ? (input.categoria as CompraCategoria)
    : "outro";
  const comprovante = input.comprovante?.trim() ? input.comprovante.trim().slice(0, 500) : null;
  const local = input.local?.trim() ? input.local.trim().slice(0, 200) : null;
  const motivo = input.motivo?.trim() ? input.motivo.trim().slice(0, 500) : null;
  const imagem = validarImagemCompra(input.imagem);
  const partes = input.distribuicao ? await resolverPartes(input.valorTotalCents, input.distribuicao) : [];
  const [compra] = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(blocoCompras)
      .values({
        descricao,
        valorTotalCents: input.valorTotalCents,
        data: input.data,
        categoria,
        comprovante,
        imagem,
        local,
        motivo,
        criadoPor,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("Não foi possível criar a compra.");
    if (partes.length) {
      await tx
        .insert(blocoCompraDistribuicoes)
        .values(partes.map((p) => ({ compraId: row.id, memberId: p.memberId, valorCents: p.valorCents })));
    }
    return [row];
  });
  const view = await buscarCompra(compra.id);
  if (!view) throw new Error("Não foi possível criar a compra.");
  return view;
}

/**
 * (Re)distribui uma compra existente. Só refaz a distribuição enquanto
 * nenhuma parte foi paga; se alguma parte já foi paga, recusa — a
 * distribuição paga é fato e não se reescreve.
 */
export async function distribuirCompra(
  compraId: number,
  distribuicao: DistribuicaoInput,
): Promise<CompraView> {
  const compra = await buscarCompra(compraId);
  if (!compra) throw new Error("Compra não encontrada.");
  if (compra.distribuicoes.some((d) => d.status === "pago"))
    throw new Error("Essa compra já tem partes pagas — a distribuição não pode ser refeita.");
  const partes = await resolverPartes(compra.valorTotalCents, distribuicao);
  await db.transaction(async (tx) => {
    await tx.delete(blocoCompraDistribuicoes).where(eq(blocoCompraDistribuicoes.compraId, compraId));
    await tx
      .insert(blocoCompraDistribuicoes)
      .values(partes.map((p) => ({ compraId, memberId: p.memberId, valorCents: p.valorCents })));
  });
  const view = await buscarCompra(compraId);
  if (!view) throw new Error("Compra não encontrada.");
  return view;
}

export async function listarCompras(filtro: {
  de?: string | null;
  ate?: string | null;
  categoria?: string | null;
} = {}): Promise<CompraView[]> {
  const conds = [];
  if (filtro.de && validYMD(filtro.de)) conds.push(gte(blocoCompras.data, filtro.de));
  if (filtro.ate && validYMD(filtro.ate)) conds.push(lte(blocoCompras.data, filtro.ate));
  if (filtro.categoria && (COMPRA_CATEGORIAS as readonly string[]).includes(filtro.categoria))
    conds.push(eq(blocoCompras.categoria, filtro.categoria));
  const compras = await db
    .select()
    .from(blocoCompras)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(blocoCompras.data), desc(blocoCompras.id));
  if (!compras.length) return [];
  const dists = await db
    .select()
    .from(blocoCompraDistribuicoes)
    .where(
      inArray(
        blocoCompraDistribuicoes.compraId,
        compras.map((c) => c.id),
      ),
    )
    .orderBy(asc(blocoCompraDistribuicoes.id));
  const nomes = await nomesPorMemberId();
  const porCompra = new Map<number, DistribuicaoRow[]>();
  for (const d of dists) {
    const list = porCompra.get(d.compraId) ?? [];
    list.push(d);
    porCompra.set(d.compraId, list);
  }
  return compras.map((c) => toCompraView(c, porCompra.get(c.id) ?? [], nomes));
}

/** Dá baixa numa parte de compra (marca como paga). */
export async function darBaixaDistribuicao(
  distribuicaoId: number,
  baixaId?: string | null,
): Promise<DistribuicaoView> {
  const [row] = await db
    .select()
    .from(blocoCompraDistribuicoes)
    .where(eq(blocoCompraDistribuicoes.id, distribuicaoId))
    .limit(1);
  if (!row) throw new Error("Parte não encontrada.");
  if (row.status !== "pendente") throw new Error("Essa parte já foi resolvida.");
  // Dedup (Fase 2): a baixa manual é a terceira via — se esse pagamento
  // já entrou por recibo ou pelo extrato (mesmo pagador, mesmo valor e
  // mesma data de hoje, ou mesma referência), não duplica: avisa qual
  // baixa já existe e não baixa nada.
  const duplicata = await buscarBaixaExistente(
    {
      memberId: row.memberId,
      valorCents: row.valorCents,
      data: todayYMD(),
      referencia: baixaId ?? null,
    },
    { alvoTipo: "compra", alvoId: distribuicaoId },
  );
  if (duplicata) throw new Error(`${descreverDuplicata(duplicata)} Nada foi baixado.`);
  const [updated] = await db
    .update(blocoCompraDistribuicoes)
    .set({
      status: "pago",
      pagoEm: new Date(),
      baixaId: baixaId?.trim() ? baixaId.trim().slice(0, 120) : null,
    })
    .where(eq(blocoCompraDistribuicoes.id, distribuicaoId))
    .returning();
  if (!updated) throw new Error("Parte não encontrada.");
  return toDistribuicaoView(updated, await nomesPorMemberId());
}

/** Estorna a baixa de uma parte de compra (volta a pendente). */
export async function estornarBaixaDistribuicao(distribuicaoId: number): Promise<DistribuicaoView> {
  const [row] = await db
    .select()
    .from(blocoCompraDistribuicoes)
    .where(eq(blocoCompraDistribuicoes.id, distribuicaoId))
    .limit(1);
  if (!row) throw new Error("Parte não encontrada.");
  if (row.status !== "pago") throw new Error("Essa parte não está paga.");
  const [updated] = await db
    .update(blocoCompraDistribuicoes)
    .set({ status: "pendente", pagoEm: null, baixaId: null })
    .where(eq(blocoCompraDistribuicoes.id, distribuicaoId))
    .returning();
  if (!updated) throw new Error("Parte não encontrada.");
  return toDistribuicaoView(updated, await nomesPorMemberId());
}

// ------------------------------------------------------- inadimplência

type PessoaInadimplencia = {
  memberId: string;
  nome: string;
  mesesEmAtraso: number;
  valorVencidoCents: number;
  valorDevidoCents: number;
  valorPagoCents: number;
  itensVencidos: ItemInadimplencia[];
  itensPendentes: ItemInadimplencia[];
};

/**
 * Cálculo real da inadimplência, por pessoa. Item vencido = cobrança da
 * oficina pendente com vencimento anterior a hoje, ou parte de compra
 * pendente cuja compra tem data anterior a hoje (a parte vence na data da
 * compra). Cobrança cancelada não conta. Este cálculo existe e funciona —
 * o que o segura é o portão em listarInadimplentes() (ver abaixo).
 */
async function calcularInadimplenciaPorPessoa(): Promise<Map<string, PessoaInadimplencia>> {
  const hoje = todayYMD();
  const [charges, distRows, nomes] = await Promise.all([
    db.select().from(oficinaCharges),
    db
      .select({
        id: blocoCompraDistribuicoes.id,
        compraId: blocoCompraDistribuicoes.compraId,
        memberId: blocoCompraDistribuicoes.memberId,
        valorCents: blocoCompraDistribuicoes.valorCents,
        status: blocoCompraDistribuicoes.status,
        compraData: blocoCompras.data,
        compraDescricao: blocoCompras.descricao,
      })
      .from(blocoCompraDistribuicoes)
      .innerJoin(blocoCompras, eq(blocoCompras.id, blocoCompraDistribuicoes.compraId)),
    nomesPorMemberId(),
  ]);
  const mapa = new Map<string, PessoaInadimplencia>();
  const pegar = (memberId: string): PessoaInadimplencia => {
    let p = mapa.get(memberId);
    if (!p) {
      p = {
        memberId,
        nome: nomes.get(memberId) ?? memberId,
        mesesEmAtraso: 0,
        valorVencidoCents: 0,
        valorDevidoCents: 0,
        valorPagoCents: 0,
        itensVencidos: [],
        itensPendentes: [],
      };
      mapa.set(memberId, p);
    }
    return p;
  };
  for (const c of charges) {
    if (c.status === "cancelado") continue;
    const p = pegar(c.memberId);
    if (c.status === "pago") {
      p.valorPagoCents += c.amountCents;
      continue;
    }
    const item: ItemInadimplencia = {
      tipo: c.kind,
      descricao: c.description,
      valorCents: c.amountCents,
      vencimento: c.dueDate,
      origem: "oficina",
      referenciaId: c.id,
    };
    p.valorDevidoCents += c.amountCents;
    p.itensPendentes.push(item);
    if (c.dueDate < hoje) {
      p.valorVencidoCents += c.amountCents;
      p.itensVencidos.push(item);
    }
  }
  for (const d of distRows) {
    const p = pegar(d.memberId);
    if (d.status === "pago") {
      p.valorPagoCents += d.valorCents;
      continue;
    }
    const item: ItemInadimplencia = {
      tipo: "compra",
      descricao: d.compraDescricao,
      valorCents: d.valorCents,
      vencimento: d.compraData,
      origem: "compra",
      referenciaId: d.id,
    };
    p.valorDevidoCents += d.valorCents;
    p.itensPendentes.push(item);
    if (d.compraData < hoje) {
      p.valorVencidoCents += d.valorCents;
      p.itensVencidos.push(item);
    }
  }
  for (const p of mapa.values()) {
    p.mesesEmAtraso = new Set(p.itensVencidos.map((i) => i.vencimento.slice(0, 7))).size;
    p.itensVencidos.sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
    p.itensPendentes.sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
  }
  return mapa;
}

/**
 * Lista de inadimplentes — ATRÁS DO PORTÃO. Enquanto COBRANCA_ATIVA for
 * false, devolve lista vazia com o motivo: por hora ninguém está
 * inadimplente (não há pagamento real implementado) e a suspensão segue
 * pausada. Quando o pagamento for integrado e COBRANCA_ATIVA virar true,
 * esta mesma função passa a devolver o cálculo real, sem mudar a rota.
 */
export async function listarInadimplentes(): Promise<{
  portao: { cobrancaAtiva: boolean; motivo: string };
  inadimplentes: InadimplenteView[];
}> {
  if (!COBRANCA_ATIVA) {
    return {
      portao: { cobrancaAtiva: false, motivo: PORTAO_INADIMPLENCIA_MOTIVO },
      inadimplentes: [],
    };
  }
  const mapa = await calcularInadimplenciaPorPessoa();
  const lista = [...mapa.values()]
    .filter((p) => p.valorVencidoCents > 0)
    .map((p) => ({
      memberId: p.memberId,
      nome: p.nome,
      mesesEmAtraso: p.mesesEmAtraso,
      valorVencidoCents: p.valorVencidoCents,
      valorDevidoCents: p.valorDevidoCents,
      itens: p.itensVencidos,
    }))
    .sort((a, b) => b.valorVencidoCents - a.valorVencidoCents);
  return { portao: { cobrancaAtiva: true, motivo: "" }, inadimplentes: lista };
}

/**
 * Relatório de uma pessoa: o cálculo REAL (meses e valores vencidos),
 * mesmo com o portão fechado — mas marcado com o aviso do portão, para
 * validar só com dados de teste locais. NÃO caracteriza inadimplência
 * real enquanto COBRANCA_ATIVA for false e nunca suspende ninguém.
 * Retorna null se o integrante não existir.
 */
export async function relatorioInadimplente(memberId: string): Promise<{
  memberId: string;
  nome: string;
  inadimplente: boolean;
  mesesEmAtraso: number;
  valorVencidoCents: number;
  valorDevidoCents: number;
  valorPagoCents: number;
  itensVencidos: ItemInadimplencia[];
  itensPendentes: ItemInadimplencia[];
  portao: { cobrancaAtiva: boolean; aviso: string };
} | null> {
  const [user] = await db.select().from(users).where(eq(users.memberId, memberId)).limit(1);
  if (!user) return null;
  const mapa = await calcularInadimplenciaPorPessoa();
  const p = mapa.get(memberId);
  const base = p ?? {
    mesesEmAtraso: 0,
    valorVencidoCents: 0,
    valorDevidoCents: 0,
    valorPagoCents: 0,
    itensVencidos: [] as ItemInadimplencia[],
    itensPendentes: [] as ItemInadimplencia[],
  };
  return {
    memberId,
    nome: displayName(user) || memberId,
    inadimplente: base.valorVencidoCents > 0,
    mesesEmAtraso: base.mesesEmAtraso,
    valorVencidoCents: base.valorVencidoCents,
    valorDevidoCents: base.valorDevidoCents,
    valorPagoCents: base.valorPagoCents,
    itensVencidos: base.itensVencidos,
    itensPendentes: base.itensPendentes,
    portao: {
      cobrancaAtiva: COBRANCA_ATIVA,
      aviso: COBRANCA_ATIVA
        ? ""
        : "Cálculo real, mas os pagamentos ainda não estão ativos: este relatório NÃO caracteriza inadimplência real e não suspende ninguém. Use só com dados de teste locais.",
    },
  };
}

// --------------------------------------------------------- estatísticas

export type EstatisticasPortal = {
  periodo: PeriodoPortal;
  entradasCents: number;
  saidasCents: number;
  lucroCents: number;
  sobraCents: number; // = lucro (negativo = déficit)
  sobraDisponivelCents: number; // max(lucro, 0)
  entradasPorOrigem: { mensalidade: number; matricula: number; outro: number; partesCompras: number };
  saidasPorCategoria: Record<string, number>;
  contagem: { compras: number; mensalidadesPagas: number; partesPagas: number };
  inadimplencia: {
    valorDevidoCents: number;
    valorVencidoNaoPagoCents: number;
    valorPagoCents: number;
    taxa: number; // 0..1 — fração do devido que está vencida e não paga
    taxaPercentual: number; // taxa * 100, 1 casa decimal
  };
};

/**
 * Estatísticas do período.
 * - Entradas: baixas de mensalidade/matrícula/outro da oficina com paid_at
 *   no período + partes de compras pagas com pago_em no período.
 * - Saídas: compras do bloco com data no período.
 * - Lucro: entradas − saídas. Sobra/dividendos: o lucro (sobraDisponivel
 *   zera quando há déficit).
 * - Taxa de inadimplência: valor vencido não pago ÷ valor total devido no
 *   período. Devido = cobranças com vencimento no período (exceto
 *   canceladas) + partes de compras com data no período. Vencido não pago =
 *   desse devido, o que está pendente com vencimento anterior a hoje.
 */
export async function estatisticasPortal(input: {
  de?: string | null;
  ate?: string | null;
  preset?: string | null;
} = {}): Promise<EstatisticasPortal> {
  const periodo = resolvePeriodo(input);
  const hoje = todayYMD();
  const inicio = ymdToDate(periodo.de);
  const fim = ymdToDate(addDays(periodo.ate, 1));

  const [paidCharges, dueCharges, compras, paidParts, dueParts] = await Promise.all([
    db
      .select()
      .from(oficinaCharges)
      .where(
        and(
          eq(oficinaCharges.status, "pago"),
          gte(oficinaCharges.paidAt, inicio),
          lt(oficinaCharges.paidAt, fim),
        ),
      ),
    db
      .select()
      .from(oficinaCharges)
      .where(and(gte(oficinaCharges.dueDate, periodo.de), lte(oficinaCharges.dueDate, periodo.ate))),
    db
      .select()
      .from(blocoCompras)
      .where(and(gte(blocoCompras.data, periodo.de), lte(blocoCompras.data, periodo.ate))),
    db
      .select({ valorCents: blocoCompraDistribuicoes.valorCents })
      .from(blocoCompraDistribuicoes)
      .where(
        and(
          eq(blocoCompraDistribuicoes.status, "pago"),
          gte(blocoCompraDistribuicoes.pagoEm, inicio),
          lt(blocoCompraDistribuicoes.pagoEm, fim),
        ),
      ),
    db
      .select({
        valorCents: blocoCompraDistribuicoes.valorCents,
        compraData: blocoCompras.data,
        status: blocoCompraDistribuicoes.status,
      })
      .from(blocoCompraDistribuicoes)
      .innerJoin(blocoCompras, eq(blocoCompras.id, blocoCompraDistribuicoes.compraId))
      .where(and(gte(blocoCompras.data, periodo.de), lte(blocoCompras.data, periodo.ate))),
  ]);

  const entradasPorOrigem = { mensalidade: 0, matricula: 0, outro: 0, partesCompras: 0 };
  for (const c of paidCharges) {
    if (c.kind === "mensalidade") entradasPorOrigem.mensalidade += c.amountCents;
    else if (c.kind === "matricula") entradasPorOrigem.matricula += c.amountCents;
    else entradasPorOrigem.outro += c.amountCents;
  }
  const partesPagasCents = paidParts.reduce((acc, p) => acc + p.valorCents, 0);
  entradasPorOrigem.partesCompras = partesPagasCents;
  const entradasCents =
    entradasPorOrigem.mensalidade +
    entradasPorOrigem.matricula +
    entradasPorOrigem.outro +
    partesPagasCents;

  const saidasPorCategoria: Record<string, number> = {};
  let saidasCents = 0;
  for (const c of compras) {
    saidasCents += c.valorTotalCents;
    saidasPorCategoria[c.categoria] = (saidasPorCategoria[c.categoria] ?? 0) + c.valorTotalCents;
  }

  const lucroCents = entradasCents - saidasCents;

  let valorDevidoCents = 0;
  let valorVencidoNaoPagoCents = 0;
  let valorPagoCents = 0;
  for (const c of dueCharges) {
    if (c.status === "cancelado") continue;
    valorDevidoCents += c.amountCents;
    if (c.status === "pago") valorPagoCents += c.amountCents;
    else if (c.dueDate < hoje) valorVencidoNaoPagoCents += c.amountCents;
  }
  for (const p of dueParts) {
    valorDevidoCents += p.valorCents;
    if (p.status === "pago") valorPagoCents += p.valorCents;
    else if (p.compraData < hoje) valorVencidoNaoPagoCents += p.valorCents;
  }
  const taxa = valorDevidoCents > 0 ? valorVencidoNaoPagoCents / valorDevidoCents : 0;

  return {
    periodo,
    entradasCents,
    saidasCents,
    lucroCents,
    sobraCents: lucroCents,
    sobraDisponivelCents: Math.max(lucroCents, 0),
    entradasPorOrigem,
    saidasPorCategoria,
    contagem: {
      compras: compras.length,
      mensalidadesPagas: paidCharges.length,
      partesPagas: paidParts.length,
    },
    inadimplencia: {
      valorDevidoCents,
      valorVencidoNaoPagoCents,
      valorPagoCents,
      taxa,
      taxaPercentual: Math.round(taxa * 1000) / 10,
    },
  };
}

export type ResumoPortal = {
  entradasCents: number;
  saidasCents: number;
  lucroCents: number;
  sobraDisponivelCents: number;
  compras: number;
  alunos: number;
  distribuicoesPendentes: number;
  valorPendenteCents: number;
  inadimplentes: { portao: { cobrancaAtiva: boolean; motivo: string }; total: number };
  ultimasCompras: CompraView[];
};

/** Resumo geral (sem filtro de período): totais de todos os tempos + últimas compras. */
export async function resumoPortal(): Promise<ResumoPortal> {
  const [paidCharges, allCompras, allParts, enrolls, ultimas, inadimplentes] = await Promise.all([
    db
      .select({ valorCents: oficinaCharges.amountCents })
      .from(oficinaCharges)
      .where(eq(oficinaCharges.status, "pago")),
    db.select({ valorTotalCents: blocoCompras.valorTotalCents }).from(blocoCompras),
    db
      .select({ valorCents: blocoCompraDistribuicoes.valorCents, status: blocoCompraDistribuicoes.status })
      .from(blocoCompraDistribuicoes),
    db.select({ n: count() }).from(oficinaEnrollments),
    listarCompras(),
    listarInadimplentes(),
  ]);
  const entradasCents =
    paidCharges.reduce((acc, c) => acc + c.valorCents, 0) +
    allParts
      .filter((p) => p.status === "pago")
      .reduce((acc, p) => acc + p.valorCents, 0);
  const saidasCents = allCompras.reduce((acc, c) => acc + c.valorTotalCents, 0);
  const lucroCents = entradasCents - saidasCents;
  const pendentes = allParts.filter((p) => p.status === "pendente");
  return {
    entradasCents,
    saidasCents,
    lucroCents,
    sobraDisponivelCents: Math.max(lucroCents, 0),
    compras: allCompras.length,
    alunos: Number(enrolls[0]?.n ?? 0),
    distribuicoesPendentes: pendentes.length,
    valorPendenteCents: pendentes.reduce((acc, p) => acc + p.valorCents, 0),
    inadimplentes: { portao: inadimplentes.portao, total: inadimplentes.inadimplentes.length },
    ultimasCompras: ultimas.slice(0, 5),
  };
}
