import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getConversationForParticipant, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Transcrição com quem fala (AssemblyAI, conta gratuita, sem cartão).
 *
 * A rota só repassa: recebe o áudio do navegador, envia para a AssemblyAI
 * e devolve o que ela respondeu. Nada é gravado em disco, no banco ou em
 * storage — nem o áudio, nem a transcrição.
 *
 * Por que dois passos: a transcrição demora (a AssemblyAI ouve o áudio
 * inteiro), e uma função serverless não pode esperar minutos. O navegador
 * então (1) POST com o áudio → recebe um `transcriptId` e (2) GET
 * ?id=<transcriptId> de tempos em tempos até a transcrição ficar pronta.
 *
 * Limites: cada envio aceita no máximo 4,5 MB (limite de corpo do Vercel);
 * o navegador corta o áudio em pedaços de 4 MB e transcreve um por vez.
 * A conta gratuita da AssemblyAI dá US$ 50 em créditos, sem cartão: o
 * modelo assemblyai-stt-3-7 custa US$ 0,21 por hora de áudio e a diarização
 * (quem fala) soma US$ 0,02 por hora — cerca de 217 horas com os créditos.
 * Quando os créditos acabam, a AssemblyAI responde 402/402 e a rota avisa.
 *
 * Sem a chave (ASSEMBLYAI_API_KEY nas variáveis de ambiente), a rota
 * responde 503 com o passo a passo para criar a chave gratuita.
 *
 * - GET → { configured: boolean } (sem id) ou o estado da transcrição.
 * - POST (multipart: audio, conversationId, callId, chunkIndex, chunkCount)
 *   → { transcriptId }.
 */

const ASSEMBLYAI_BASE = "https://api.assemblyai.com/v2";
const MAX_UPLOAD_BYTES = 4_500_000;

const SETUP_STEPS = [
  "Abrir assemblyai.com e criar a conta gratuita (sem cartão: US$ 50 em créditos).",
  "No painel, copiar a chave de API.",
  "Colocar ASSEMBLYAI_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
];

function missingKey() {
  return json(
    {
      error:
        "A transcrição com IA ainda não está configurada: falta a chave gratuita da AssemblyAI.",
      setup: SETUP_STEPS,
    },
    503,
  );
}

function assemblyaiError(status: number, message: string): Response {
  if (status === 401 || status === 403) {
    return json(
      { error: "A chave da AssemblyAI foi recusada. Confira a ASSEMBLYAI_API_KEY." },
      502,
    );
  }
  if (status === 402) {
    return json(
      {
        error:
          "Os créditos gratuitos da AssemblyAI acabaram. Crie outra conta gratuita ou recarregue os créditos no painel da AssemblyAI.",
      },
      402,
    );
  }
  if (status === 429) {
    return json(
      { error: "A AssemblyAI pediu para esperar um pouco (limite de envios). Tente de novo em alguns minutos." },
      429,
    );
  }
  return json({ error: `A AssemblyAI respondeu com erro: ${message}` }, 502);
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para transcrever." }, 401);
  const apiKey = process.env.ASSEMBLYAI_API_KEY;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) return json({ configured: !!apiKey });
  if (!apiKey) return missingKey();
  let res: Response;
  try {
    res = await fetch(`${ASSEMBLYAI_BASE}/transcript/${encodeURIComponent(id)}`, {
      headers: { authorization: apiKey },
    });
  } catch {
    return json({ error: "Não foi possível falar com a AssemblyAI." }, 502);
  }
  const data = (await res.json().catch(() => ({}))) as {
    status?: string;
    text?: string;
    utterances?: { speaker?: string | number; start?: number; end?: number; text?: string }[];
    error?: string;
  };
  if (!res.ok) return assemblyaiError(res.status, data.error ?? "erro desconhecido");
  if (data.status === "completed") {
    const utterances = Array.isArray(data.utterances) ? data.utterances : [];
    const turns = utterances
      .filter((u) => typeof u.text === "string" && u.text.trim().length > 0)
      .map((u) => ({
        speaker: `Participante ${String(u.speaker ?? "?")}`,
        start: typeof u.start === "number" ? u.start : 0,
        end: typeof u.end === "number" ? u.end : 0,
        text: (u.text as string).trim(),
        chunkIndex: 0,
      }));
    if (turns.length === 0 && data.text) {
      turns.push({
        speaker: "Participante A",
        start: 0,
        end: 0,
        text: data.text.trim(),
        chunkIndex: 0,
      });
    }
    return json({ status: "completed", turns });
  }
  if (data.status === "error") {
    return json({ status: "error", error: data.error ?? "A transcrição falhou." });
  }
  return json({ status: data.status ?? "processing" });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para transcrever." }, 401);
  const apiKey = process.env.ASSEMBLYAI_API_KEY;
  if (!apiKey) return missingKey();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Não consegui ler o áudio enviado." }, 400);
  }
  const conversationId = parsePositiveInt(form.get("conversationId"));
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);
  const audio = form.get("audio");
  if (!(audio instanceof File) || audio.size === 0) {
    return json({ error: "Nenhum áudio foi enviado." }, 400);
  }
  if (audio.size > MAX_UPLOAD_BYTES) {
    return json(
      {
        error:
          "Este pedaço de áudio passou de 4,5 MB. Feche e tente de novo: o navegador corta o áudio em pedaços menores sozinho.",
      },
      413,
    );
  }
  let uploadRes: Response;
  try {
    uploadRes = await fetch(`${ASSEMBLYAI_BASE}/upload`, {
      method: "POST",
      headers: {
        authorization: apiKey,
        "content-type": "application/octet-stream",
      },
      body: new Uint8Array(await audio.arrayBuffer()),
    });
  } catch {
    return json({ error: "Não foi possível enviar o áudio para a AssemblyAI." }, 502);
  }
  const upload = (await uploadRes.json().catch(() => ({}))) as {
    upload_url?: string;
    error?: string;
  };
  if (!uploadRes.ok || !upload.upload_url) {
    return assemblyaiError(uploadRes.status, upload.error ?? "falha no envio");
  }
  let createRes: Response;
  try {
    createRes = await fetch(`${ASSEMBLYAI_BASE}/transcript`, {
      method: "POST",
      headers: { authorization: apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        audio_url: upload.upload_url,
        speech_model: "assemblyai-stt-3-7",
        language_code: "pt",
        speaker_labels: true,
      }),
    });
  } catch {
    return json({ error: "Não foi possível pedir a transcrição à AssemblyAI." }, 502);
  }
  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    error?: string;
  };
  if (!createRes.ok || !created.id) {
    return assemblyaiError(createRes.status, created.error ?? "falha ao criar");
  }
  return json({ transcriptId: created.id });
}
