/**
 * Transcrição de reserva: Whisper da Groq (plano gratuito, sem cartão).
 *
 * Por que existe: a conta gratuita da AssemblyAI dá US$ 50 em créditos
 * uma única vez — os créditos não expiram, mas também não renovam. Quando
 * acabam, a AssemblyAI para de responder (402) e a transcrição morreria.
 * A Groq já é usada pelo site para a avaliação da reunião (mesma chave
 * GROQ_API_KEY, sem nenhuma chave nova) e o plano gratuito dela renova
 * todo dia: Whisper large-v3-turbo com 20 pedidos por minuto, 2.000 por
 * dia, 7.200 segundos de áudio por hora e 28.800 segundos de áudio por
 * dia (8 horas de áudio por dia). Limites lidos na página de limites da
 * Groq; a página avisa que os valores exatos de cada conta estão no
 * painel da Groq (console.groq.com → Limits).
 *
 * Diferença honesta em relação à AssemblyAI: o Whisper da Groq NÃO
 * separa quem fala (sem diarização) — ele devolve o texto com os tempos
 * de cada trecho. Os nomes de quem falou continuam aparecendo porque o
 * site identifica quem fala pela atividade de voz de quem gravou (ver
 * `attributeSpeakers` em chat-call-recording.ts); quando isso não é
 * possível, os trechos ficam como um só participante e a tela explica.
 *
 * Este módulo só fala com a Groq: recebe o áudio, envia e devolve os
 * trechos com início e fim. A rota (`transcribe/route.ts`) decide quando
 * usá-lo (AssemblyAI sem chave, sem créditos ou com falha) e converte
 * os trechos no formato de turnos que o site já usa.
 */

export const GROQ_TRANSCRIBE_URL =
  "https://api.groq.com/openai/v1/audio/transcriptions";
export const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";

/** Limites do plano gratuito da Groq para o Whisper (renovam todo dia). */
export const GROQ_WHISPER_FREE_LIMITS = {
  requestsPerMinute: 20,
  requestsPerDay: 2000,
  audioSecondsPerHour: 7200,
  audioSecondsPerDay: 28800,
} as const;

export interface GroqSpeechSegment {
  /** Início e fim em milissegundos, desde o começo do pedaço de áudio. */
  start: number;
  end: number;
  text: string;
}

export class GroqTranscribeError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Transcreve um pedaço de áudio com o Whisper da Groq. Devolve os
 * trechos com tempos (o `verbose_json` traz `segments` com início/fim
 * em segundos). Lança GroqTranscribeError com o status HTTP da Groq.
 */
export async function transcribeWithGroq(
  apiKey: string,
  audio: Blob,
  filename: string,
): Promise<GroqSpeechSegment[]> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", GROQ_WHISPER_MODEL);
  form.append("language", "pt");
  form.append("response_format", "verbose_json");
  let res: Response;
  try {
    res = await fetch(GROQ_TRANSCRIBE_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
    });
  } catch {
    throw new GroqTranscribeError(502, "Não foi possível falar com a Groq.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    segments?: { start?: number; end?: number; text?: string }[];
    text?: string;
    error?: { message?: string };
  };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new GroqTranscribeError(
        502,
        "A chave da Groq foi recusada. Confira a GROQ_API_KEY.",
      );
    }
    if (res.status === 429) {
      throw new GroqTranscribeError(
        429,
        "O limite gratuito do dia da Groq acabou (8 horas de áudio por dia). Tente de novo amanhã.",
      );
    }
    throw new GroqTranscribeError(
      502,
      `A Groq respondeu com erro: ${data.error?.message ?? "erro desconhecido"}`,
    );
  }
  const segments = Array.isArray(data.segments) ? data.segments : [];
  const turns = segments
    .filter((s) => typeof s.text === "string" && s.text.trim().length > 0)
    .map((s) => ({
      start: Math.max(0, Math.round((s.start ?? 0) * 1000)),
      end: Math.max(0, Math.round((s.end ?? 0) * 1000)),
      text: (s.text as string).trim(),
    }));
  if (turns.length === 0 && typeof data.text === "string" && data.text.trim()) {
    turns.push({ start: 0, end: 0, text: data.text.trim() });
  }
  return turns;
}
