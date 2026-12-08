/**
 * Resumo da reunião: funções puras (sem rede) usadas pela rota
 * `api/chat/calls/summary`.
 *
 * A transcrição inteira é avaliada, sem cortar o fim: o texto é dividido
 * em trechos de até 12 mil caracteres (sempre cortando entre as falas,
 * nunca no meio de uma frase) e cada trecho é resumido separadamente;
 * depois os resumos parciais são juntados numa avaliação final. Juntando
 * os trechos, volta o texto inteiro — nada é descartado.
 */

export type CallSummaryData = {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  evaluation: string;
  createdAt: string;
};

/** Tamanho máximo de cada trecho enviado à Groq (~3 mil tokens). */
export const SUMMARY_CHUNK_CHARS = 12_000;

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

/** Extrai o resumo JSON que a Groq devolve (ou usa o texto cru). */
export function parseSummary(content: string): CallSummaryData {
  const createdAt = new Date().toISOString();
  const fallback: CallSummaryData = {
    summary: content.trim(),
    keyPoints: [],
    decisions: [],
    evaluation: "",
    createdAt,
  };
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return fallback;
  try {
    const parsed = JSON.parse(match[0]) as {
      resumo?: unknown;
      pontos_principais?: unknown;
      decisoes?: unknown;
      avaliacao?: unknown;
    };
    return {
      summary:
        typeof parsed.resumo === "string" && parsed.resumo.trim()
          ? parsed.resumo.trim()
          : content.trim(),
      keyPoints: cleanList(parsed.pontos_principais),
      decisions: cleanList(parsed.decisoes),
      evaluation:
        typeof parsed.avaliacao === "string" ? parsed.avaliacao.trim() : "",
      createdAt,
    };
  } catch {
    return fallback;
  }
}

/**
 * Divide a transcrição em trechos de até SUMMARY_CHUNK_CHARS, cortando
 * sempre entre as linhas (falas) para não partir uma frase no meio.
 * Nada é descartado: juntando os trechos, volta o texto inteiro.
 */
export function splitTranscriptIntoChunks(text: string): string[] {
  const lines = text.split("\n");
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > SUMMARY_CHUNK_CHARS && current) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

/** Junta resumos parciais num só (usado se a junção final pela IA falhar). */
export function mergeSummaries(parts: CallSummaryData[]): CallSummaryData {
  const keyPoints: string[] = [];
  const decisions: string[] = [];
  const summaries: string[] = [];
  for (const part of parts) {
    if (part.summary.trim()) summaries.push(part.summary.trim());
    for (const point of part.keyPoints) {
      if (!keyPoints.includes(point)) keyPoints.push(point);
    }
    for (const decision of part.decisions) {
      if (!decisions.includes(decision)) decisions.push(decision);
    }
  }
  return {
    summary: summaries.join(" "),
    keyPoints: keyPoints.slice(0, 20),
    decisions: decisions.slice(0, 20),
    evaluation: parts
      .map((part) => part.evaluation.trim())
      .filter(Boolean)
      .join(" "),
    createdAt: new Date().toISOString(),
  };
}
