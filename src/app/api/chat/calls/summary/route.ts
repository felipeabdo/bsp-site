import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { getConversationForParticipant, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Avaliação/resumo da reunião (Groq, plano gratuito, sem cartão).
 *
 * A rota só repassa: recebe o texto da transcrição, envia para o modelo
 * openai/gpt-oss-120b da Groq e devolve o resumo. Nada é gravado em disco,
 * no banco ou em storage — nem a transcrição, nem o resumo.
 *
 * Limites do plano gratuito da Groq (confirmados na página de limites):
 * 200 mil tokens por dia no gpt-oss-120b (30 pedidos por minuto, 1.000 por
 * dia). Uma avaliação gasta poucos milhares de tokens; quando o limite do
 * dia acaba, a Groq responde 429 e a rota avisa para tentar no dia seguinte.
 * A transcrição é cortada em 10 mil caracteres para caber com folga.
 *
 * Sem a chave (GROQ_API_KEY nas variáveis de ambiente), a rota responde
 * 503 com o passo a passo para criar a chave gratuita.
 *
 * - GET → { configured: boolean }.
 * - POST { conversationId, transcriptText } → { summary }.
 */

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_TRANSCRIPT_CHARS = 10_000;

const SETUP_STEPS = [
  "Abrir console.groq.com e criar a conta gratuita (sem cartão).",
  "Em API Keys, criar uma chave e copiar.",
  "Colocar GROQ_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
];

type Summary = {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  evaluation: string;
  createdAt: string;
};

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

function parseSummary(content: string): Summary {
  const createdAt = new Date().toISOString();
  const fallback: Summary = {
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
  const clipped = transcriptText.slice(0, MAX_TRANSCRIPT_CHARS);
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
          {
            role: "system",
            content:
              "Você avalia reuniões do Bloco Santo Pecado. Responda em português, só com JSON válido, neste formato exato: {\"resumo\": \"...\", \"pontos_principais\": [\"...\"], \"decisoes\": [\"...\"], \"avaliacao\": \"...\"}. O resumo conta o que aconteceu em 3 a 6 frases. Os pontos principais são os assuntos mais importantes. As decisões são o que ficou combinado (se não houve nenhuma, deixe a lista vazia). A avaliação diz, em 2 a 4 frases, se a reunião foi produtiva e o que poderia melhorar — seja direto e honesto, sem elogio vazio.",
          },
          {
            role: "user",
            content: `Transcrição da reunião (os rótulos Participante A, B… são quem falou):\n\n${clipped}`,
          },
        ],
      }),
    });
  } catch {
    return json({ error: "Não foi possível falar com a Groq." }, 502);
  }
  const data = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return json(
        { error: "A chave da Groq foi recusada. Confira a GROQ_API_KEY." },
        502,
      );
    }
    if (res.status === 429) {
      return json(
        {
          error:
            "O limite gratuito do dia da Groq acabou (200 mil tokens por dia). Tente de novo amanhã.",
        },
        429,
      );
    }
    return json(
      { error: `A Groq respondeu com erro: ${data.error?.message ?? "erro desconhecido"}` },
      502,
    );
  }
  const content = data.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) {
    return json({ error: "A Groq devolveu uma avaliação vazia. Tente de novo." }, 502);
  }
  return json({ summary: parseSummary(content) });
}
