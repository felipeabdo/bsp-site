import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getConversationForParticipant, parsePositiveInt } from "@/lib/communications";
import {
  transcribeWithGroq,
  GroqTranscribeError,
} from "@/lib/call-transcribe-providers";

export const dynamic = "force-dynamic";

/**
 * Transcrição com quem fala (AssemblyAI primeiro; Groq Whisper de reserva).
 *
 * A rota só repassa: recebe o áudio do navegador, envia para a AssemblyAI
 * e devolve o que ela respondeu. Nada é gravado em disco, no banco ou em
 * storage — nem o áudio, nem a transcrição.
 *
 * Por que dois passos: a transcrição demora (a AssemblyAI ouve o áudio
 * inteiro), e uma função serverless não pode esperar minutos. O navegador
 * então (1) POST com o áudio → recebe um `transcriptId` e (2) GET
 * ?id=<transcriptId> de tempos em tempos até a transcrição ficar pronta.
 * A reserva da Groq é diferente: o Whisper responde na hora, então o POST
 * já devolve os turnos prontos (`{ status: "completed", turns }`), sem
 * precisar do GET.
 *
 * Créditos da AssemblyAI (confirmado na documentação de cobrança dela):
 * a conta gratuita dá US$ 50 em créditos uma única vez, sem cartão. Os
 * créditos não expiram, mas NÃO renovam — não tem cota mensal nem diária.
 * O modelo assemblyai-stt-3-7 custa US$ 0,21 por hora de áudio e a
 * diarização (quem fala) soma US$ 0,02 por hora — cerca de 217 horas com
 * os créditos. Quando acabam, o saldo chega a US$ 0 e a API para (402)
 * até recarregar. Para a transcrição nunca parar por isso, a rota usa
 * sozinha a reserva gratuita da Groq quando a AssemblyAI acaba, falha
 * ou não tem chave: Whisper large-v3-turbo, plano gratuito sem cartão,
 * com limite que renova todo dia (20 pedidos/min, 2.000/dia, 7.200
 * segundos de áudio/hora e 28.800/dia — 8 horas de áudio por dia). A
 * Groq usa a mesma chave GROQ_API_KEY da avaliação da reunião: nenhuma
 * chave nova. A resposta diz qual serviço foi usado (`provider`) e, na
 * reserva, por quê (`fallbackReason`), para a tela mostrar.
 *
 * Diferença honesta da reserva: o Whisper da Groq não separa quem fala.
 * Os turnos dela vêm todos como "Participante A" e os nomes são
 * identificados no navegador pela linha do tempo da chamada (o Jitsi
 * avisa quem é o falante dominante em cada momento) combinada com a
 * atividade de voz de quem gravou (ver `attributeSpeakers` em
 * chat-call-recording.ts). Sem a linha do tempo nem o áudio paralelo,
 * os nomes são um palpite pela ordem de entrada — e a tela pede para
 * conferir.
 *
 * Limites: cada envio aceita no máximo 4,5 MB (limite de corpo do Vercel);
 * o navegador corta o áudio em pedaços de 4 MB e transcreve um por vez.
 *
 * Sem nenhuma chave (nem ASSEMBLYAI_API_KEY nem GROQ_API_KEY), a rota
 * responde 503 com o passo a passo para criar as chaves gratuitas.
 *
 * - GET → { configured, provider, fallbackAvailable } (sem id) ou o
 *   estado da transcrição da AssemblyAI.
 * - POST (multipart: audio, conversationId, callId, chunkIndex, chunkCount)
 *   → { transcriptId, provider: "assemblyai" } ou
 *   { status: "completed", turns, provider: "groq", fallbackReason }.
 */

const ASSEMBLYAI_BASE = "https://api.assemblyai.com/v2";
const MAX_UPLOAD_BYTES = 4_500_000;

const SETUP_STEPS = [
  "Abrir assemblyai.com e criar a conta gratuita (sem cartão: US$ 50 em créditos, uma única vez — não renovam).",
  "No painel, copiar a chave de API.",
  "Colocar ASSEMBLYAI_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
  "Reserva automática: com a chave gratuita da Groq (GROQ_API_KEY, a mesma da avaliação da reunião), o site continua transcrevendo mesmo sem créditos da AssemblyAI — o limite dela renova todo dia.",
];

function missingKey() {
  return json(
    {
      error:
        "A transcrição com IA ainda não está configurada: faltam as chaves gratuitas da AssemblyAI e da Groq.",
      setup: SETUP_STEPS,
    },
    503,
  );
}

function assemblyaiErrorInfo(status: number, message: string): {
  status: number;
  message: string;
} {
  if (status === 401 || status === 403) {
    return {
      status: 502,
      message: "A chave da AssemblyAI foi recusada. Confira a ASSEMBLYAI_API_KEY.",
    };
  }
  if (status === 402) {
    return {
      status: 402,
      message:
        "Os créditos gratuitos da AssemblyAI acabaram (US$ 50 uma única vez, sem renovação).",
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message:
        "A AssemblyAI pediu para esperar um pouco (limite de envios). Tente de novo em alguns minutos.",
    };
  }
  return { status: 502, message: `A AssemblyAI respondeu com erro: ${message}` };
}

function assemblyaiError(status: number, message: string): Response {
  const info = assemblyaiErrorInfo(status, message);
  return json({ error: info.message }, info.status);
}

type Turn = {
  speaker: string;
  start: number;
  end: number;
  text: string;
  chunkIndex: number;
  provider: "assemblyai" | "groq";
};

/** Tenta a AssemblyAI: envia o áudio e cria a transcrição. */
async function tryAssemblyAi(
  apiKey: string,
  audioBytes: Uint8Array<ArrayBuffer>,
): Promise<{ transcriptId: string } | { errorStatus: number; errorMessage: string }> {
  let uploadRes: Response;
  try {
    uploadRes = await fetch(`${ASSEMBLYAI_BASE}/upload`, {
      method: "POST",
      headers: {
        authorization: apiKey,
        "content-type": "application/octet-stream",
      },
      body: audioBytes,
    });
  } catch {
    return {
      errorStatus: 502,
      errorMessage: "Não foi possível enviar o áudio para a AssemblyAI.",
    };
  }
  const upload = (await uploadRes.json().catch(() => ({}))) as {
    upload_url?: string;
    error?: string;
  };
  if (!uploadRes.ok || !upload.upload_url) {
    const info = assemblyaiErrorInfo(uploadRes.status, upload.error ?? "falha no envio");
    return { errorStatus: info.status, errorMessage: info.message };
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
    return {
      errorStatus: 502,
      errorMessage: "Não foi possível pedir a transcrição à AssemblyAI.",
    };
  }
  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    error?: string;
  };
  if (!createRes.ok || !created.id) {
    const info = assemblyaiErrorInfo(createRes.status, created.error ?? "falha ao criar");
    return { errorStatus: info.status, errorMessage: info.message };
  }
  return { transcriptId: created.id };
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para transcrever." }, 401);
  const assemblyKey = process.env.ASSEMBLYAI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) {
    return json({
      configured: !!assemblyKey || !!groqKey,
      provider: assemblyKey ? "assemblyai" : groqKey ? "groq" : null,
      fallbackAvailable: !!assemblyKey && !!groqKey,
    });
  }
  if (id.startsWith("groq:")) {
    return json(
      { error: "A transcrição da Groq já vem pronta na resposta do envio." },
      400,
    );
  }
  if (!assemblyKey) return missingKey();
  let res: Response;
  try {
    res = await fetch(`${ASSEMBLYAI_BASE}/transcript/${encodeURIComponent(id)}`, {
      headers: { authorization: assemblyKey },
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
    const turns: Turn[] = utterances
      .filter((u) => typeof u.text === "string" && u.text.trim().length > 0)
      .map((u) => ({
        speaker: `Participante ${String(u.speaker ?? "?")}`,
        start: typeof u.start === "number" ? u.start : 0,
        end: typeof u.end === "number" ? u.end : 0,
        text: (u.text as string).trim(),
        chunkIndex: 0,
        provider: "assemblyai" as const,
      }));
    if (turns.length === 0 && data.text) {
      turns.push({
        speaker: "Participante A",
        start: 0,
        end: 0,
        text: data.text.trim(),
        chunkIndex: 0,
        provider: "assemblyai",
      });
    }
    return json({ status: "completed", turns, provider: "assemblyai" });
  }
  if (data.status === "error") {
    return json({ status: "error", error: data.error ?? "A transcrição falhou." });
  }
  return json({ status: data.status ?? "processing" });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para transcrever." }, 401);
  const assemblyKey = process.env.ASSEMBLYAI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  if (!assemblyKey && !groqKey) return missingKey();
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
  const audioBytes: Uint8Array<ArrayBuffer> = new Uint8Array(await audio.arrayBuffer());

  // 1) AssemblyAI primeiro (é a única com diarização: quem fala).
  let assemblyFailure: { errorStatus: number; errorMessage: string } | null = null;
  if (assemblyKey) {
    const attempt = await tryAssemblyAi(assemblyKey, audioBytes);
    if ("transcriptId" in attempt) {
      return json({ transcriptId: attempt.transcriptId, provider: "assemblyai" });
    }
    assemblyFailure = attempt;
  }

  // 2) Reserva gratuita da Groq: entra sozinha quando a AssemblyAI não
  // tem chave, acabou os créditos (402) ou falhou. O Whisper responde
  // na hora, então os turnos já voltam prontos neste POST.
  if (groqKey) {
    const filename =
      typeof audio.name === "string" && audio.name ? audio.name : "trecho.wav";
    try {
      const segments = await transcribeWithGroq(
        groqKey,
        new Blob([audioBytes], { type: audio.type || "audio/wav" }),
        filename,
      );
      const turns: Turn[] = segments.map((segment) => ({
        speaker: "Participante A",
        start: segment.start,
        end: segment.end,
        text: segment.text,
        chunkIndex: 0,
        provider: "groq" as const,
      }));
      const fallbackReason = !assemblyKey
        ? "A AssemblyAI não está configurada — a transcrição usou a Groq (reserva gratuita)."
        : assemblyFailure?.errorStatus === 402
          ? "Os créditos gratuitos da AssemblyAI acabaram — a transcrição usou a Groq (reserva gratuita)."
          : `A AssemblyAI falhou (${assemblyFailure?.errorMessage ?? "erro desconhecido"}) — a transcrição usou a Groq (reserva gratuita).`;
      return json({
        status: "completed",
        turns,
        provider: "groq",
        fallbackReason,
      });
    } catch (caught) {
      if (caught instanceof GroqTranscribeError) {
        return json({ error: caught.message }, caught.status);
      }
      return json({ error: "A transcrição de reserva (Groq) falhou." }, 502);
    }
  }

  // 3) Sem reserva: devolve o erro da AssemblyAI como antes.
  if (assemblyFailure) {
    return json({ error: assemblyFailure.errorMessage }, assemblyFailure.errorStatus);
  }
  return missingKey();
}
