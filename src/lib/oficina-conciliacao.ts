/**
 * Conciliação do financeiro da Oficina BSP por extrato bancário.
 *
 * Fluxo: o admin baixa o extrato do mês (CSV ou OFX do banco) e sobe no
 * painel. O site lê os recebimentos, casa valor + nome do pagador com as
 * cobranças em aberto e dá baixa automática. Quando o pagador não é
 * reconhecido, o admin escolhe o aluno uma vez e o pagador fica lembrado
 * para os próximos meses.
 *
 * Relações pagador → aluno suportadas:
 * - 1 para 1: um pagador paga para um aluno.
 * - 1 para N: uma pessoa paga para vários alunos (ex.: mãe de dois alunos).
 * - N para 1: várias pessoas pagam para um mesmo aluno (ex.: mãe e pai).
 *
 * Tudo aqui é função pura (sem acesso a banco), para poder testar sem
 * tocar no site. O arquivo do extrato é lido e descartado: só as baixas
 * e os pagadores lembrados ficam salvos.
 */

export type OrigemPagamento = "pix" | "boleto" | "outro";

export interface ExtratoTransacao {
  id: string;
  data: string; // YYYY-MM-DD
  descricao: string;
  valorCentavos: number; // > 0 recebimento, < 0 saída
  pagador: string | null;
  origem: OrigemPagamento;
}

export interface CobrancaPendente {
  id: number;
  memberId: string;
  kind: string;
  description: string;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
}

export interface CandidatoConciliacao {
  memberId: string;
  nome: string;
  cobrancas: CobrancaPendente[];
}

export type TipoSugestao =
  | "automatico"
  | "dividir"
  | "escolher-aluno"
  | "sem-pagador"
  | "sem-cobranca"
  | "duplicata"; // Fase 2: o pagamento já entrou por recibo ou baixa manual

export interface SugestaoConciliacao {
  transacao: ExtratoTransacao;
  tipo: TipoSugestao;
  candidatos: CandidatoConciliacao[];
  cobrancaIds: number[];
  motivo: string;
  /** Fase 2: quando tipo === "duplicata", onde o pagamento já foi baixado. */
  duplicataDe?: { via: string; descricao: string };
}

export interface PayerAliasView {
  id: number;
  payerName: string;
  memberId: string;
  studentName: string;
}

/** Normaliza um nome para comparação: sem acento, minúsculo, sem pontuação. */
export function normalizarNome(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(nome: string): string[] {
  return normalizarNome(nome)
    .split(" ")
    .filter((t) => t.length > 1);
}

function tokenCasa(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 3 && b.startsWith(a)) return true;
  if (b.length >= 3 && a.startsWith(b)) return true;
  return false;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = curr;
  }
  return prev[b.length];
}

function similaridade(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  if (max === 0) return 1;
  return 1 - levenshtein(a, b) / max;
}

/**
 * Dois nomes são "parecidos" quando são iguais após normalizar, quando
 * todos os sobrenomes/nomes do menor aparecem no maior (cobre "Maria S
 * Silva" x "Maria Silva" e "João Pedro" x "João Pedro Santos"), ou quando
 * a distância entre eles é pequena (erro de digitação).
 */
export function nomesParecidos(a: string, b: string): boolean {
  const na = normalizarNome(a);
  const nb = normalizarNome(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return false;
  const [menor, maior] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (menor.every((t) => maior.some((m) => tokenCasa(t, m)))) return true;
  return similaridade(na, nb) >= 0.85;
}

const PADROES_PAGADOR: RegExp[] = [
  /pix\s+recebido(?:\s+de)?\s*[·\-–:]\s*(.+)/i,
  /pix\s+recebido\s+(.+)/i,
  /boleto\s+(?:recebido|liquidado)(?:\s+de)?\s*[·\-–:]\s*(.+)/i,
  /ted\s+recebida(?:\s+de)?\s*[·\-–:]\s*(.+)/i,
  /transfer[eê]ncia\s+recebida(?:\s+de)?\s*[·\-–:]\s*(.+)/i,
  /dep[oó]sito\s+(?:recebido\s+)?(?:de\s+)?(.+)/i,
  /pagamento\s+recebido(?:\s+de)?\s*[·\-–:]\s*(.+)/i,
];

function limparNomeExtraido(texto: string): string | null {
  let nome = texto.split(/\s[-–·|]\s/)[0].split("|")[0].trim();
  nome = nome
    .replace(/\bcpf\b\s*\*?[\d.*-]+/gi, "")
    .replace(/\bcnpj\b\s*\*?[\d.*/-]+/gi, "")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "")
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (nome.length < 2 || !/[a-zA-ZÀ-ÿ]/.test(nome)) return null;
  return nome;
}

/** Extrai o nome de quem pagou da descrição do lançamento do extrato. */
export function extrairPagador(descricao: string): string | null {
  for (const padrao of PADROES_PAGADOR) {
    const m = descricao.match(padrao);
    if (m?.[1]) {
      const nome = limparNomeExtraido(m[1]);
      if (nome) return nome;
    }
  }
  return null;
}

export function origemDaDescricao(descricao: string): OrigemPagamento {
  if (/pix/i.test(descricao)) return "pix";
  if (/boleto/i.test(descricao)) return "boleto";
  return "outro";
}

function hashTexto(texto: string): string {
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

function normalizarCelula(valor: string): string {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function dividirLinhaCsv(linha: string, delimitador: string): string[] {
  const cels: string[] = [];
  let atual = "";
  let entreAspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '"') {
      if (entreAspas && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else {
        entreAspas = !entreAspas;
      }
    } else if (ch === delimitador && !entreAspas) {
      cels.push(atual.trim());
      atual = "";
    } else {
      atual += ch;
    }
  }
  cels.push(atual.trim());
  return cels.map((c) => c.replace(/^"|"$/g, "").trim());
}

function parseData(valor: string): string | null {
  const v = valor.trim();
  let m = v.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = v.match(/^(\d{4})[/.-](\d{2})[/.-](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = v.match(/^(\d{8})/);
  if (m) return `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}`;
  return null;
}

function parseValorBr(valor: string): number | null {
  let v = valor.trim().replace(/R\$\s*/i, "").replace(/\s/g, "");
  if (!v) return null;
  let negativo = false;
  if (v.startsWith("(") && v.endsWith(")")) {
    negativo = true;
    v = v.slice(1, -1);
  }
  if (v.startsWith("-")) {
    negativo = true;
    v = v.slice(1);
  }
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  const num = Number(v);
  if (!Number.isFinite(num)) return null;
  return Math.round((negativo ? -num : num) * 100);
}

export function parseExtratoCsv(texto: string): ExtratoTransacao[] {
  const linhas = texto.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  if (linhas.length < 2) throw new Error("O arquivo está vazio ou não tem lançamentos.");
  const amostra = linhas.slice(0, 5).join("\n");
  const delimitador = (amostra.match(/;/g) ?? []).length >= (amostra.match(/,/g) ?? []).length ? ";" : ",";
  let headerIdx = -1;
  let dataIdx = -1;
  let descIdx = -1;
  let valorIdx = -1;
  let creditoIdx = -1;
  let debitoIdx = -1;
  let pagadorIdx = -1;
  for (let i = 0; i < Math.min(linhas.length, 10); i++) {
    const cels = dividirLinhaCsv(linhas[i], delimitador).map(normalizarCelula);
    const d = cels.findIndex((c) => c === "data" || c.startsWith("data "));
    const de = cels.findIndex(
      (c) => c.includes("descric") || c.includes("historic") || c.includes("lancamento"),
    );
    const v = cels.findIndex((c) => c === "valor" || c.startsWith("valor "));
    // O CSV do Inter pode trazer Crédito e Débito em colunas separadas.
    const cr = cels.findIndex((c) => c.includes("credito"));
    const db = cels.findIndex((c) => c.includes("debito"));
    if (d >= 0 && de >= 0 && (v >= 0 || cr >= 0 || db >= 0)) {
      headerIdx = i;
      dataIdx = d;
      descIdx = de;
      valorIdx = v;
      creditoIdx = cr;
      debitoIdx = db;
      pagadorIdx = cels.findIndex(
        (c) => c.includes("pagador") || c.includes("remetente") || c === "nome" || c.includes("titular"),
      );
      break;
    }
  }
  if (headerIdx < 0)
    throw new Error(
      "Não encontrei as colunas Data, Descrição e Valor (ou Crédito/Débito) no CSV. Exporte o extrato com essas colunas.",
    );
  const transacoes: ExtratoTransacao[] = [];
  for (let i = headerIdx + 1; i < linhas.length; i++) {
    const cels = dividirLinhaCsv(linhas[i], delimitador);
    const data = parseData(cels[dataIdx] ?? "");
    let valor: number | null;
    if (valorIdx >= 0) {
      valor = parseValorBr(cels[valorIdx] ?? "");
    } else {
      const credito = creditoIdx >= 0 ? parseValorBr(cels[creditoIdx] ?? "") : null;
      const debito = debitoIdx >= 0 ? parseValorBr(cels[debitoIdx] ?? "") : null;
      if (credito === null && debito === null) continue;
      valor = (credito ?? 0) - (debito ?? 0);
    }
    const descricao = (cels[descIdx] ?? "").trim();
    if (!data || valor === null || !descricao) continue;
    const pagadorCol = pagadorIdx >= 0 ? (cels[pagadorIdx] ?? "").trim() : "";
    const pagador = pagadorCol || extrairPagador(descricao);
    transacoes.push({
      id: `tx-${hashTexto(`${data}|${valor}|${descricao}`)}`,
      data,
      descricao,
      valorCentavos: valor,
      pagador: pagador || null,
      origem: origemDaDescricao(descricao),
    });
  }
  if (!transacoes.length) throw new Error("Não consegui ler nenhum lançamento do arquivo.");
  return transacoes;
}

export function parseExtratoOfx(texto: string): ExtratoTransacao[] {
  const blocos = [...texto.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)];
  if (!blocos.length) throw new Error("Não encontrei lançamentos OFX no arquivo.");
  const transacoes: ExtratoTransacao[] = [];
  for (const [, bloco] of blocos) {
    const campo = (tag: string) => {
      const m = bloco.match(new RegExp(`<${tag}>([^<\\n]*)`, "i"));
      return m?.[1]?.trim() ?? "";
    };
    const valor = parseValorBr(campo("TRNAMT"));
    const data = parseData(campo("DTPOSTED"));
    const nome = campo("NAME");
    const memo = campo("MEMO");
    const descricao = memo ? `${nome} - ${memo}`.trim() : nome;
    // FITID é o identificador único que o Inter dá à transação: usá-lo
    // evita baixar o mesmo lançamento 2x se o extrato for subido de novo.
    const fitid = campo("FITID");
    if (!data || valor === null || !descricao) continue;
    transacoes.push({
      id: fitid ? `fitid-${fitid}` : `tx-${hashTexto(`${data}|${valor}|${descricao}`)}`,
      data,
      descricao,
      valorCentavos: valor,
      pagador: extrairPagador(descricao),
      origem: origemDaDescricao(descricao),
    });
  }
  if (!transacoes.length) throw new Error("Não consegui ler nenhum lançamento do arquivo.");
  return transacoes;
}

/** Detecta o formato (OFX ou CSV) e lê o extrato. */
export function parseExtrato(texto: string): ExtratoTransacao[] {
  const limpo = texto.replace(/^\uFEFF/, "").trim();
  if (!limpo) throw new Error("O arquivo está vazio.");
  if (/^OFXHEADER/i.test(limpo) || /^<OFX/i.test(limpo)) return parseExtratoOfx(limpo);
  return parseExtratoCsv(limpo);
}

/** Subconjuntos de cobranças que somam exatamente o valor (no máx. 8). */
function subconjuntosQueSomam(cobrancas: CobrancaPendente[], alvo: number): CobrancaPendente[][] {
  const ordenadas = [...cobrancas].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
  const resultados: CobrancaPendente[][] = [];
  const dfs = (inicio: number, resto: number, atual: CobrancaPendente[]) => {
    if (resultados.length >= 8) return;
    if (resto === 0) {
      resultados.push([...atual]);
      return;
    }
    if (resto < 0) return;
    for (let i = inicio; i < ordenadas.length; i++) {
      if (ordenadas[i].amountCents > resto) continue;
      atual.push(ordenadas[i]);
      dfs(i + 1, resto - ordenadas[i].amountCents, atual);
      atual.pop();
      if (resultados.length >= 8) return;
    }
  };
  dfs(0, alvo, []);
  return resultados;
}

export function analisarTransacoes(
  transacoes: ExtratoTransacao[],
  alunos: { memberId: string; nome: string }[],
  cobrancasPendentes: CobrancaPendente[],
  aliases: { payerKey: string; payerName: string; memberId: string }[],
): { sugestoes: SugestaoConciliacao[]; ignoradas: number } {
  const sugestoes: SugestaoConciliacao[] = [];
  let ignoradas = 0;
  const porAluno = new Map<string, CobrancaPendente[]>();
  for (const c of cobrancasPendentes) {
    const lista = porAluno.get(c.memberId) ?? [];
    lista.push(c);
    porAluno.set(c.memberId, lista);
  }
  for (const tx of transacoes) {
    if (tx.valorCentavos <= 0) {
      ignoradas++;
      continue;
    }
    const pagador = tx.pagador;
    const chavePagador = pagador ? normalizarNome(pagador) : "";
    const ids = new Set<string>();
    if (pagador) {
      for (const a of aliases) {
        if (a.payerKey === chavePagador || nomesParecidos(pagador, a.payerName)) ids.add(a.memberId);
      }
      for (const aluno of alunos) {
        if (nomesParecidos(pagador, aluno.nome)) ids.add(aluno.memberId);
      }
    }
    const candidatos: CandidatoConciliacao[] = [...ids].map((memberId) => {
      const aluno = alunos.find((a) => a.memberId === memberId);
      return {
        memberId,
        nome: aluno?.nome ?? memberId,
        cobrancas: [...(porAluno.get(memberId) ?? [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      };
    });
    if (!candidatos.length) {
      sugestoes.push({
        transacao: tx,
        tipo: "sem-pagador",
        candidatos: [],
        cobrancaIds: [],
        motivo: pagador
          ? `Pagador "${pagador}" não reconhecido: escolha o aluno e lembre o pagador para os próximos meses.`
          : "Não consegui identificar quem pagou: escolha o aluno.",
      });
      continue;
    }
    const todas = candidatos.flatMap((c) => c.cobrancas);
    const subsets = subconjuntosQueSomam(todas, tx.valorCentavos);
    if (!subsets.length) {
      sugestoes.push({
        transacao: tx,
        tipo: "sem-cobranca",
        candidatos,
        cobrancaIds: [],
        motivo:
          candidatos.length === 1
            ? `O valor não casa com nenhuma cobrança em aberto de ${candidatos[0].nome}.`
            : "O valor não casa com nenhuma cobrança em aberto desses alunos.",
      });
      continue;
    }
    const alunosPorSubset = subsets.map((s) => new Set(s.map((c) => c.memberId)));
    const primeiroAluno = [...alunosPorSubset[0]][0];
    const mesmoAluno = alunosPorSubset.every((s) => s.size === 1 && [...s][0] === primeiroAluno);
    if (!mesmoAluno) {
      sugestoes.push({
        transacao: tx,
        tipo: "escolher-aluno",
        candidatos,
        cobrancaIds: [],
        motivo: `O valor casa com cobranças de ${candidatos.length} alunos ligados a este pagador: escolha de quem é.`,
      });
      continue;
    }
    const escolhido = subsets[0];
    const nomeAluno = candidatos.find((c) => c.memberId === escolhido[0].memberId)?.nome ?? "";
    sugestoes.push({
      transacao: tx,
      tipo: escolhido.length === 1 ? "automatico" : "dividir",
      candidatos,
      cobrancaIds: escolhido.map((c) => c.id),
      motivo:
        escolhido.length === 1
          ? `Pagamento de ${pagador ?? "pagador identificado"} casa com a cobrança de ${nomeAluno}.`
          : `Pagamento cobre ${escolhido.length} cobranças de ${nomeAluno}.`,
    });
    // Reserva as cobranças sugeridas: os próximos lançamentos do extrato
    // já não as veem como em aberto (evita baixar a mesma cobrança 2x).
    for (const cobranca of escolhido) {
      const lista = porAluno.get(cobranca.memberId) ?? [];
      porAluno.set(
        cobranca.memberId,
        lista.filter((c) => c.id !== cobranca.id),
      );
    }
  }
  return { sugestoes, ignoradas };
}
