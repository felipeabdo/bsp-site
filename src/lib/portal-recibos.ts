/**
 * Recibos do Portal Financeiro (Fase 2) — server only.
 *
 * Intake: o admin sobe a foto/PDF do comprovante (ou ele chega pelo
 * webhook do WhatsApp) e o recibo entra na FILA como "pendente". Nada
 * dá baixa sozinho: o admin confere os campos (com a prévia do arquivo
 * ao lado) e só então confirma — aí sim a baixa acontece, uma única
 * vez, pelo motor de dedup (src/lib/portal-dedup.ts).
 *
 * O QUE É EXTRAÍDO DE VERDADE (sem dependência pesada de servidor):
 * - PDF com texto legível: o texto é lido do arquivo e dele saem valor
 *   (maior "R$ X,XX" encontrado), data (primeira DD/MM/AAAA), pagador
 *   ("Recebemos de ...", "Pagador: ...") e referência (TxId/NSU/
 *   autenticação). Tudo marcado como "extraído do arquivo" na tela, e
 *   o admin pode corrigir antes de confirmar.
 * - Imagem (JPEG/PNG/WebP): o texto é lido por OCR NO NAVEGADOR
 *   (Tesseract.js, src/lib/recibo-ocr.ts, em português) e enviado
 *   junto no upload; o servidor passa esse texto pelo MESMO extrator
 *   do PDF e marca os campos como fonte "ocr" ("lido da foto —
 *   confira"). A leitura de foto pode errar — o admin sempre confere
 *   antes de confirmar. Se o OCR falhar ou não achar texto, o recibo
 *   entra na fila mesmo assim, com os campos "a preencher".
 * - PDF escaneado (só imagem, sem texto): igual à imagem quando o OCR não lê nada —
 *   sem texto extraível, tudo manual.
 *
 * Armazenamento: o arquivo vai para a coluna arquivo_data como data URL
 * base64 — o MESMO padrão das fotos de perfil do integrante
 * (src/app/api/me/photos/route.ts). Nenhum serviço novo de arquivos,
 * nenhum disco novo: o recibo vive no banco, como a foto. Limite de
 * ~2 MB por arquivo.
 *
 * Tabela: bloco_recibos (migração drizzle/0016).
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  blocoCompraDistribuicoes,
  blocoCompras,
  blocoRecibos,
  oficinaCharges,
  users,
} from "@/db/schema";
import { displayName } from "@/lib/member-utils";
import { buscarBaixaExistente, descreverDuplicata, type BaixaExistente } from "@/lib/portal-dedup";
import { validYMD } from "@/lib/portal-financeiro";

export const RECIBO_TIPOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const RECIBO_MAX_CHARS = 2_800_000; // ~2 MB de arquivo em base64
export const RECIBO_ORIGENS = ["upload", "whatsapp"] as const;
export const RECIBO_STATUS = ["pendente", "confirmado", "ja-baixado", "descartado"] as const;

export type ReciboStatus = (typeof RECIBO_STATUS)[number];

export type CamposExtraidos = {
  valorCents: number | null;
  data: string | null;
  pagador: string | null;
  referencia: string | null;
  /** De onde veio cada campo: "arquivo" (extraído) ou "manual". */
  fontes: { valor: string; data: string; pagador: string; referencia: string };
};

export type ReciboView = {
  id: number;
  origem: string;
  status: ReciboStatus;
  memberId: string | null;
  nome: string | null;
  pagadorNome: string | null;
  valorCents: number | null;
  data: string | null;
  referencia: string | null;
  alvoTipo: string | null;
  alvoId: number | null;
  alvoDescricao: string | null;
  arquivoNome: string;
  arquivoTipo: string;
  arquivoData: string;
  textoExtraido: string | null;
  camposExtraidos: CamposExtraidos | null;
  observacao: string | null;
  criadoPor: string;
  criadoEm: string;
  confirmadoPor: string | null;
  confirmadoEm: string | null;
};

export type AlvoOficina = {
  tipo: "oficina";
  id: number;
  memberId: string;
  nome: string;
  descricao: string;
  valorCents: number;
  vencimento: string;
};

export type AlvoCompra = {
  tipo: "compra";
  id: number;
  memberId: string;
  nome: string;
  descricao: string;
  valorCents: number;
  vencimento: string;
};

// ------------------------------------------------------- extração de PDF

/** Lê o texto legível de um PDF a partir das strings literais (Tj/TJ). */
export function extrairTextoPdf(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const partes: string[] = [];
  // Strings literais "(...)" com escapes e parênteses aninhados rasos.
  const literal = /\((?:[^()\\]|\\.|\(?:[^()\\]|\\.\)*\))*\)/g;
  let m: RegExpExecArray | null;
  while ((m = literal.exec(raw)) !== null) {
    const dentro = m[0]
      .slice(1, -1)
      .replace(/\\([nrtbf()\\])/g, (_x, c: string) =>
        c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c,
      )
      .replace(/\\(\d{1,3})/g, (_x, oct: string) => String.fromCharCode(parseInt(oct, 8)));
    if (/[A-Za-z0-9À-ÿ$]/.test(dentro)) partes.push(dentro);
  }
  // Strings hexadecimais <...> (alguns PDFs guardam o texto assim).
  const hex = /<([0-9a-fA-F\s]{4,})>/g;
  while ((m = hex.exec(raw)) !== null) {
    const limpo = m[1].replace(/\s/g, "");
    if (limpo.length % 2 !== 0) continue;
    let texto = "";
    for (let i = 0; i < limpo.length; i += 2) {
      const code = parseInt(limpo.slice(i, i + 2), 16);
      if (code >= 32 && code < 127) texto += String.fromCharCode(code);
    }
    if (texto.trim().length > 1) partes.push(texto);
  }
  return partes.join(" ").replace(/\s+/g, " ").trim().slice(0, 20_000);
}

function parseValorBr(valor: string): number | null {
  const v = valor.replace(/\./g, "").replace(",", ".");
  const num = Number(v);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

/**
 * Extrai valor, data, pagador e referência do texto legível de um PDF
 * (ou do texto lido por OCR de uma foto — `fonte` marca de onde veio).
 * Valor: o MAIOR "R$ X,XX" do texto (o total do comprovante costuma ser
 * o maior valor; tarifas e troco ficam abaixo). Data: a primeira
 * DD/MM/AAAA. Pagador: "Recebemos de ...", "Pagador: ..." ou "Nome: ...".
 * Referência: TxId, NSU, autenticação ou nº do comprovante/recibo.
 * Tudo pode (e deve) ser corrigido na tela antes de confirmar.
 */
export function extrairCamposRecibo(texto: string, fonte: "arquivo" | "ocr" = "arquivo"): CamposExtraidos {
  const campos: CamposExtraidos = {
    valorCents: null,
    data: null,
    pagador: null,
    referencia: null,
    fontes: { valor: "manual", data: "manual", pagador: "manual", referencia: "manual" },
  };
  if (!texto) return campos;

  const valores = [...texto.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/g)]
    .map((m) => parseValorBr(m[1]))
    .filter((v): v is number => v !== null);
  if (valores.length) {
    campos.valorCents = Math.max(...valores);
    campos.fontes.valor = fonte;
  }

  const dataMatch = texto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dataMatch) {
    const iso = `${dataMatch[3]}-${dataMatch[2]}-${dataMatch[1]}`;
    if (validYMD(iso)) {
      campos.data = iso;
      campos.fontes.data = fonte;
    }
  }

  const pagadorMatch =
    texto.match(/recebemos\s+de\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{2,60}?)(?:\s+[,.;]|\s+-\s+|\s+o valor|\s+cpf|\s+cnpj|\s+R\$|$)/i) ??
    texto.match(/pagador\s*:?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{2,60}?)(?:\s+[,.;]|\s+-\s+|\s+cpf|\s+cnpj|\s+R\$|$)/i) ??
    texto.match(/\bnome\s*:?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{2,60}?)(?:\s+[,.;]|\s+-\s+|\s+cpf|\s+cnpj|\s+R\$|$)/i);
  if (pagadorMatch?.[1]) {
    const nome = pagadorMatch[1].replace(/\s+/g, " ").trim();
    if (nome.length >= 3) {
      campos.pagador = nome;
      campos.fontes.pagador = fonte;
    }
  }

  // "tx[i1l]d" (e não só "txid"): o OCR confunde I com l ou 1 com
  // frequência ("Txld"), e um PDF nunca traz "Txld:" como rótulo real.
  const refMatch = texto.match(
    /(?:tx[i1l]d|nsu|autentica[cç][aã]o|n[ºo]\s*(?:do\s*)?(?:comprovante|recibo)|comprovante\s*n[ºo]?)\s*:?\s*([A-Za-z0-9][A-Za-z0-9\-./]{3,40})/i,
  );
  if (refMatch?.[1]) {
    campos.referencia = refMatch[1].trim();
    campos.fontes.referencia = fonte;
  }
  return campos;
}

// ------------------------------------------------------------------ views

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

function toReciboView(
  row: typeof blocoRecibos.$inferSelect,
  nomes: Map<string, string>,
  alvoDescricao: string | null,
): ReciboView {
  return {
    id: row.id,
    origem: row.origem,
    status: row.status as ReciboStatus,
    memberId: row.memberId,
    nome: row.memberId ? (nomes.get(row.memberId) ?? row.memberId) : null,
    pagadorNome: row.pagadorNome,
    valorCents: row.valorCents,
    data: row.data,
    referencia: row.referencia,
    alvoTipo: row.alvoTipo,
    alvoId: row.alvoId,
    alvoDescricao,
    arquivoNome: row.arquivoNome,
    arquivoTipo: row.arquivoTipo,
    arquivoData: row.arquivoData,
    textoExtraido: row.textoExtraido,
    camposExtraidos: (row.camposExtraidos as CamposExtraidos | null) ?? null,
    observacao: row.observacao,
    criadoPor: row.criadoPor,
    criadoEm: row.criadoEm.toISOString(),
    confirmadoPor: row.confirmadoPor,
    confirmadoEm: row.confirmadoEm ? row.confirmadoEm.toISOString() : null,
  };
}

async function alvoDescricao(alvoTipo: string | null, alvoId: number | null): Promise<string | null> {
  if (!alvoTipo || !alvoId) return null;
  if (alvoTipo === "oficina") {
    const [c] = await db.select().from(oficinaCharges).where(eq(oficinaCharges.id, alvoId)).limit(1);
    return c ? `${c.description} — vence ${c.dueDate}` : `Cobrança #${alvoId}`;
  }
  const [d] = await db
    .select({ valorCents: blocoCompraDistribuicoes.valorCents, compraDescricao: blocoCompras.descricao, compraData: blocoCompras.data })
    .from(blocoCompraDistribuicoes)
    .innerJoin(blocoCompras, eq(blocoCompras.id, blocoCompraDistribuicoes.compraId))
    .where(eq(blocoCompraDistribuicoes.id, alvoId))
    .limit(1);
  return d ? `Parte de "${d.compraDescricao}" (${d.compraData})` : `Parte de compra #${alvoId}`;
}

export async function listarRecibos(): Promise<ReciboView[]> {
  const rows = await db.select().from(blocoRecibos).orderBy(desc(blocoRecibos.criadoEm), desc(blocoRecibos.id));
  const nomes = await nomesPorMemberId();
  const views: ReciboView[] = [];
  for (const row of rows) {
    views.push(toReciboView(row, nomes, await alvoDescricao(row.alvoTipo, row.alvoId)));
  }
  return views;
}

/** Alvos possíveis para a baixa: cobranças da oficina e partes de compras, só as pendentes. */
export async function listarAlvosPendentes(): Promise<{ oficina: AlvoOficina[]; compras: AlvoCompra[] }> {
  const [charges, partes, nomes] = await Promise.all([
    db.select().from(oficinaCharges).where(eq(oficinaCharges.status, "pendente")).orderBy(asc(oficinaCharges.dueDate)),
    db
      .select({
        id: blocoCompraDistribuicoes.id,
        memberId: blocoCompraDistribuicoes.memberId,
        valorCents: blocoCompraDistribuicoes.valorCents,
        compraDescricao: blocoCompras.descricao,
        compraData: blocoCompras.data,
      })
      .from(blocoCompraDistribuicoes)
      .innerJoin(blocoCompras, eq(blocoCompras.id, blocoCompraDistribuicoes.compraId))
      .where(eq(blocoCompraDistribuicoes.status, "pendente"))
      .orderBy(asc(blocoCompraDistribuicoes.id)),
    nomesPorMemberId(),
  ]);
  return {
    oficina: charges.map((c) => ({
      tipo: "oficina" as const,
      id: c.id,
      memberId: c.memberId,
      nome: nomes.get(c.memberId) ?? c.memberId,
      descricao: c.description,
      valorCents: c.amountCents,
      vencimento: c.dueDate,
    })),
    compras: partes.map((p) => ({
      tipo: "compra" as const,
      id: p.id,
      memberId: p.memberId,
      nome: nomes.get(p.memberId) ?? p.memberId,
      descricao: p.compraDescricao,
      valorCents: p.valorCents,
      vencimento: p.compraData,
    })),
  };
}

// ------------------------------------------------------------------ intake

export async function criarRecibo(
  input: {
    dataUrl: string;
    nome: string;
    origem?: string;
    pagadorNome?: string | null;
    /** Texto lido por OCR no navegador (só para imagem); vazio quando o OCR falhou. */
    textoOcr?: string | null;
  },
  criadoPor: string,
): Promise<ReciboView> {
  const tipo = input.dataUrl.slice(5, input.dataUrl.indexOf(";base64,"));
  if (!(RECIBO_TIPOS as readonly string[]).includes(tipo))
    throw new Error("O recibo precisa ser imagem (JPEG, PNG ou WebP) ou PDF.");
  if (input.dataUrl.length > RECIBO_MAX_CHARS)
    throw new Error("Arquivo grande demais (limite de ~2 MB).");
  const base64 = input.dataUrl.slice(input.dataUrl.indexOf(";base64,") + 8);
  if (!/^[A-Za-z0-9+/=]+$/.test(base64) || !base64.length)
    throw new Error("Arquivo inválido.");
  const nome = input.nome.trim().slice(0, 200) || "recibo";
  const origem = input.origem === "whatsapp" ? "whatsapp" : "upload";

  let textoExtraido: string | null = null;
  let campos: CamposExtraidos = {
    valorCents: null,
    data: null,
    pagador: null,
    referencia: null,
    fontes: { valor: "manual", data: "manual", pagador: "manual", referencia: "manual" },
  };
  if (tipo === "application/pdf") {
    textoExtraido = extrairTextoPdf(Buffer.from(base64, "base64")) || null;
    if (textoExtraido) campos = extrairCamposRecibo(textoExtraido);
  }
  // Foto: o texto já vem lido por OCR no navegador — passa pelo MESMO
  // extrator do PDF, marcado como fonte "ocr". Se o OCR falhou, o
  // recibo entra na fila mesmo assim, com os campos "a preencher".
  if (tipo !== "application/pdf" && input.textoOcr?.trim()) {
    textoExtraido = input.textoOcr.replace(/\s+/g, " ").trim().slice(0, 20_000) || null;
    if (textoExtraido) campos = extrairCamposRecibo(textoExtraido, "ocr");
  }
  if (input.pagadorNome?.trim()) {
    campos.pagador = input.pagadorNome.trim().slice(0, 120);
    campos.fontes.pagador = "manual";
  }

  const [row] = await db
    .insert(blocoRecibos)
    .values({
      origem,
      status: "pendente",
      pagadorNome: campos.pagador,
      valorCents: campos.valorCents,
      data: campos.data,
      referencia: campos.referencia,
      arquivoNome: nome,
      arquivoTipo: tipo,
      arquivoData: input.dataUrl,
      textoExtraido,
      camposExtraidos: campos,
      criadoPor,
    })
    .returning();
  if (!row) throw new Error("Não foi possível guardar o recibo.");
  return toReciboView(row, await nomesPorMemberId(), null);
}

// --------------------------------------------------------------- confirmar

export type ConfirmarReciboInput = {
  memberId: string;
  valorCents: number;
  data: string;
  referencia?: string | null;
  alvoTipo: "oficina" | "compra";
  alvoId: number;
};

/**
 * Confere e confirma um recibo: dá a baixa no alvo escolhido — UMA vez.
 * Antes de baixar, o motor de dedup verifica se esse pagamento já
 * entrou por outra via (extrato ou manual): se sim, o recibo vira
 * "ja-baixado", com o motivo, e NENHUMA baixa nova acontece.
 * Devolve { recibo, duplicata }: duplicata null = baixa feita agora;
 * duplicata preenchida = já estava baixado, recibo só marcado.
 */
export async function confirmarRecibo(
  reciboId: number,
  input: ConfirmarReciboInput,
  confirmadoPor: string,
): Promise<{ recibo: ReciboView; duplicata: BaixaExistente | null }> {
  const [recibo] = await db.select().from(blocoRecibos).where(eq(blocoRecibos.id, reciboId)).limit(1);
  if (!recibo) throw new Error("Recibo não encontrado.");
  if (recibo.status !== "pendente")
    throw new Error(
      recibo.status === "confirmado"
        ? "Esse recibo já foi confirmado."
        : recibo.status === "ja-baixado"
          ? "Esse recibo já foi marcado como já baixado."
          : "Esse recibo foi descartado.",
    );
  const [user] = await db.select().from(users).where(eq(users.memberId, input.memberId)).limit(1);
  if (!user || user.isDemo) throw new Error("Integrante não encontrado.");
  if (!Number.isInteger(input.valorCents) || input.valorCents <= 0)
    throw new Error("Informe um valor maior que zero.");
  if (!validYMD(input.data)) throw new Error("Data do pagamento inválida (AAAA-MM-DD).");
  const referencia = input.referencia?.trim() ? input.referencia.trim().slice(0, 120) : null;

  // Alvo: tem que existir, estar pendente, ser do mesmo integrante e ter
  // o mesmo valor do recibo. Sem alvo certo, não há baixa certa.
  if (input.alvoTipo === "oficina") {
    const [c] = await db.select().from(oficinaCharges).where(eq(oficinaCharges.id, input.alvoId)).limit(1);
    if (!c) throw new Error("Cobrança não encontrada.");
    if (c.status !== "pendente") throw new Error("Essa cobrança já foi resolvida.");
    if (c.memberId !== input.memberId) throw new Error("A cobrança não é desse integrante.");
    if (c.amountCents !== input.valorCents)
      throw new Error("O valor do recibo não bate com o valor da cobrança.");
  } else if (input.alvoTipo === "compra") {
    const [d] = await db
      .select()
      .from(blocoCompraDistribuicoes)
      .where(eq(blocoCompraDistribuicoes.id, input.alvoId))
      .limit(1);
    if (!d) throw new Error("Parte de compra não encontrada.");
    if (d.status !== "pendente") throw new Error("Essa parte já foi resolvida.");
    if (d.memberId !== input.memberId) throw new Error("A parte não é desse integrante.");
    if (d.valorCents !== input.valorCents)
      throw new Error("O valor do recibo não bate com o valor da parte.");
  } else {
    throw new Error("Alvo inválido.");
  }

  // Dedup ANTES de baixar: o mesmo pagamento pode já ter entrado pelo
  // extrato ou por baixa manual. O alvo escolhido está pendente, então
  // qualquer baixa encontrada aqui é de outra via (ou outro alvo).
  const duplicata = await buscarBaixaExistente(
    { memberId: input.memberId, valorCents: input.valorCents, data: input.data, referencia },
    { alvoTipo: input.alvoTipo, alvoId: input.alvoId },
  );
  const nomes = await nomesPorMemberId();
  if (duplicata) {
    const motivo = descreverDuplicata(duplicata);
    const [atualizado] = await db
      .update(blocoRecibos)
      .set({
        status: "ja-baixado",
        memberId: input.memberId,
        valorCents: input.valorCents,
        data: input.data,
        referencia,
        alvoTipo: input.alvoTipo,
        alvoId: input.alvoId,
        observacao: motivo,
        confirmadoPor,
        confirmadoEm: new Date(),
      })
      .where(eq(blocoRecibos.id, reciboId))
      .returning();
    if (!atualizado) throw new Error("Não foi possível marcar o recibo.");
    return {
      recibo: toReciboView(atualizado, nomes, await alvoDescricao(input.alvoTipo, input.alvoId)),
      duplicata,
    };
  }

  // Baixa única, numa transação só: alvo pago + recibo confirmado.
  // Se dois admins confirmarem o mesmo recibo ao mesmo tempo, o segundo
  // esbarra no alvo já pago (a condição status='pendente' do UPDATE).
  const pagoEm = new Date(`${input.data}T12:00:00Z`);
  const baixaRef = `Recibo #${reciboId}${referencia ? ` — ${referencia}` : ""}`.slice(0, 200);
  await db.transaction(async (tx) => {
    if (input.alvoTipo === "oficina") {
      const pagas = await tx
        .update(oficinaCharges)
        .set({
          status: "pago",
          paidAt: pagoEm,
          paidMethod: "recibo",
          paidReference: baixaRef,
          updatedAt: new Date(),
        })
        .where(and(eq(oficinaCharges.id, input.alvoId), eq(oficinaCharges.status, "pendente")))
        .returning({ id: oficinaCharges.id });
      if (!pagas.length) throw new Error("Essa cobrança já foi resolvida.");
    } else {
      const pagas = await tx
        .update(blocoCompraDistribuicoes)
        .set({ status: "pago", pagoEm, baixaId: baixaRef.slice(0, 120) })
        .where(
          and(
            eq(blocoCompraDistribuicoes.id, input.alvoId),
            eq(blocoCompraDistribuicoes.status, "pendente"),
          ),
        )
        .returning({ id: blocoCompraDistribuicoes.id });
      if (!pagas.length) throw new Error("Essa parte já foi resolvida.");
    }
    await tx
      .update(blocoRecibos)
      .set({
        status: "confirmado",
        memberId: input.memberId,
        valorCents: input.valorCents,
        data: input.data,
        referencia,
        alvoTipo: input.alvoTipo,
        alvoId: input.alvoId,
        confirmadoPor,
        confirmadoEm: new Date(),
      })
      .where(eq(blocoRecibos.id, reciboId));
  });

  const [final] = await db.select().from(blocoRecibos).where(eq(blocoRecibos.id, reciboId)).limit(1);
  if (!final) throw new Error("Não foi possível confirmar o recibo.");
  return {
    recibo: toReciboView(final, nomes, await alvoDescricao(input.alvoTipo, input.alvoId)),
    duplicata: null,
  };
}

export async function descartarRecibo(reciboId: number): Promise<ReciboView> {
  const [row] = await db.select().from(blocoRecibos).where(eq(blocoRecibos.id, reciboId)).limit(1);
  if (!row) throw new Error("Recibo não encontrado.");
  if (row.status !== "pendente") throw new Error("Só um recibo pendente pode ser descartado.");
  const [atualizado] = await db
    .update(blocoRecibos)
    .set({ status: "descartado" })
    .where(eq(blocoRecibos.id, reciboId))
    .returning();
  if (!atualizado) throw new Error("Não foi possível descartar o recibo.");
  return toReciboView(atualizado, await nomesPorMemberId(), await alvoDescricao(row.alvoTipo, row.alvoId));
}
