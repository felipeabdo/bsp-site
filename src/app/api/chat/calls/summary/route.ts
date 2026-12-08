import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { getConversationForParticipant, parsePositiveInt } from "@/lib/communications";
import {
  mergeSummaries,
  parseSummary,
  splitTranscriptIntoChunks,
  type CallSummaryData,
} from "@/lib/call-summary";

export const dynamic = "force-dynamic";

/**
 * Avaliação/resumo da reunião (Groq, plano gratuito, sem cartão).
 *
 * A rota só repassa: recebe o texto da transcrição, envia para o modelo
 * openai/gpt-oss-120b da Groq e devolve o resumo. Nada é gravado em disco,
 * no banco ou em storage — nem a transcrição, nem o resumo.
 *
 * A transcrição inteira é avaliada, sem cortar o fim: o texto é dividido
 * em trechos de até 12 mil caracteres (sempre cortando entre as falas,
 * nunca no meio de uma frase) e cada trecho é resumido separadamente;
 * depois os resumos parciais são juntados numa avaliação final com os
 * pontos mais importantes, as decisões e a avaliação geral. Uma reunião
 * de 1 hora tem cerca de 50 mil caracteres — uns 5 trechos — e cada
 * chamada gasta poucos milhares de tokens. Se a junção final falhar, a
 * rota devolve os resumos parciais juntados, para nunca perder o que já
 * foi avaliado.
 *
 * Limites do plano gratuito da Groq (confirmados na página de limites):
 * 200 mil tokens por dia no gpt-oss-120b (30 pedidos por minuto, 1.000 por
 * dia). Uma avaliação gasta poucos milhares de tokens; quando o limite do
 * dia acaba, a Groq responde 429 e a rota avisa para tentar no dia seguinte.
 *
 * Sem a chave (GROQ_API_KEY nas variáveis de ambiente), a rota responde
 * 503 com o passo a passo para criar a chave gratuita.
 *
 * - GET → { configured: boolean }.
 * - POST { conversationId, transcriptText } → { summary }.
 */

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const SETUP_STEPS = [
  "Abrir console.groq.com e criar a conta gratuita (sem cartão).",
  "Em API Keys, criar uma chave e copiar.",
  "Colocar GROQ_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
];

class GroqError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function groqChat(
  apiKey: string,
  system: string,
  user: string,
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        temperature: 0.3,
        max_tokens: 2000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
  } catch {
    throw new GroqError(502, "Não foi possível falar com a Groq.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new GroqError(502, "A chave da Groq foi recusada. Confira a GROQ_API_KEY.");
    }
    if (res.status === 429) {
      throw new GroqError(
        429,
        "O limite gratuito do dia da Groq acabou (200 mil tokens por dia). Tente de novo amanhã.",
      );
    }
    throw new GroqError(
      502,
      `A Groq respondeu com erro: ${data.error?.message ?? "erro desconhecido"}`,
    );
  }
  const content = data.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) {
    throw new GroqError(502, "A Groq devolveu uma avaliação vazia. Tente de novo.");
  }
  return content;
}

const SUMMARY_SYSTEM =
  "Você avalia reuniões do Bloco Santo Pecado. Responda em português, só com JSON válido, neste formato exato: {\"resumo\": \"...\", \"pontos_principais\": [\"...\"], \"decisoes\": [\"...\"], \"avaliacao\": \"...\"}. O resumo conta o que aconteceu em 3 a 6 frases. Os pontos principais são os assuntos mais importantes. As decisões são o que ficou combinado (se não houve nenhuma, deixe a lista vazia). A avaliação diz, em 2 a 4 frases, se a reunião foi produtiva e o que poderia melhorar — seja direto e honesto, sem elogio vazio. Se a transcrição tiver marcadores de tela compartilhada ('Fulano começou a compartilhar a tela' e 'Fulano parou de compartilhar a tela'), o resumo menciona o que estava sendo apresentado, a partir do que foi falado durante o compartilhamento.";

const PARTIAL_SYSTEM =
  "Você resume um trecho de uma reunião do Bloco Santo Pecado. Responda em português, só com JSON válido, neste formato exato: {\"resumo\": \"...\", \"pontos_principais\": [\"...\"], \"decisoes\": [\"...\"], \"avaliacao\": \"\"}. O resumo conta o que aconteceu neste trecho em 2 a 4 frases. Os pontos principais são os assuntos mais importantes do trecho. As decisões são o que ficou combinado neste trecho (se não houve nenhuma, deixe a lista vazia). Deixe a avaliação vazia: ela só vai na junção final. Se o trecho tiver marcadores de tela compartilhada ('Fulano começou a compartilhar a tela' e 'Fulano parou de compartilhar a tela'), o resumo menciona o que estava sendo apresentado, a partir do que foi falado durante o compartilhamento.";

const MERGE_SYSTEM =
  "Você junta os resumos de vários trechos de uma mesma reunião do Bloco Santo Pecado numa avaliação final. Responda em português, só com JSON válido, neste formato exato: {\"resumo\": \"...\", \"pontos_principais\": [\"...\"], \"decisoes\": [\"...\"], \"avaliacao\": \"...\"}. O resumo conta o que aconteceu na reunião inteira em 3 a 6 frases, sem repetir. Os pontos principais são os assuntos mais importantes da reunião inteira. As decisões são tudo o que ficou combinado (se não houve nenhuma, deixe a lista vazia). A avaliação diz, em 2 a 4 frases, se a reunião foi produtiva e o que poderia melhorar — seja direto e honesto, sem elogio vazio. Se algum trecho mencionar tela compartilhada, o resumo final menciona o que estava sendo apresentado.";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para avaliar." }, 401);
  return json({ configured: !!process.env.GROQ_API_KEY });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para avaliar." }, 401);
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return json(
      {
        error:
          "A avaliação por IA ainda não está configurada: falta a chave gratuita da Groq.",
        setup: SETUP_STEPS,
      },
      503,
    );
  }
  const body = await readBody(req);
  const conversationId = parsePositiveInt(body.conversationId);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);
  const transcriptText =
    typeof body.transcriptText === "string" ? body.transcriptText.trim() : "";
  if (transcriptText.length < 20) {
    return json({ error: "A transcrição está vazia ou curta demais para avaliar." }, 400);
  }
  const chunks = splitTranscriptIntoChunks(transcriptText);
  try {
    // Reunião curta: uma chamada só, como antes.
    if (chunks.length === 1) {
      const content = await groqChat(
        apiKey,
        SUMMARY_SYSTEM,
        `Transcrição da reunião (os nomes são as pessoas que falaram):\n\n${chunks[0]}`,
      );
      return json({ summary: parseSummary(content) });
    }
    // Reunião longa: resume cada trecho e junta os resumos, para a
    // avaliação cobrir a reunião inteira sem cortar o fim.
    const partials: CallSummaryData[] = [];
    for (let index = 0; index < chunks.length; index += 1) {
      const content = await groqChat(
        apiKey,
        PARTIAL_SYSTEM,
        `Trecho ${index + 1} de ${chunks.length} da transcrição da reunião (os nomes são as pessoas que falaram):\n\n${chunks[index]}`,
      );
      partials.push(parseSummary(content));
    }
    try {
      const mergedText = partials
        .map(
          (part, index) =>
            `Resumo do trecho ${index + 1}:\n${JSON.stringify({
              resumo: part.summary,
              pontos_principais: part.keyPoints,
              decisoes: part.decisions,
            })}`,
        )
        .join("\n\n");
      const content = await groqChat(
        apiKey,
        MERGE_SYSTEM,
        `Resumos dos trechos da reunião:\n\n${mergedText}`,
      );
      return json({ summary: parseSummary(content) });
    } catch {
      // A junção falhou, mas os trechos já foram avaliados: devolve os
      // resumos parciais juntados em vez de perder tudo.
      return json({ summary: mergeSummaries(partials) });
    }
  } catch (caught) {
    if (caught instanceof GroqError) {
      return json({ error: caught.message }, caught.status);
    }
    return json({ error: "Não foi possível gerar a avaliação." }, 502);
  }
}
