/**
 * Gravação, transcrição com quem fala e avaliação por IA das chamadas de
 * vídeo (Jitsi Meet gratuito).
 *
 * Regra de privacidade que atravessa tudo aqui: nada de áudio ou vídeo
 * passa pelo servidor do bloco nem fica nele. O vídeo fica no aparelho de
 * quem gravou; o áudio só sai do aparelho para a AssemblyAI quando o
 * usuário pede a transcrição; o texto da transcrição só vai para a Groq
 * quando o usuário pede a avaliação. A transcrição e o resumo ficam
 * guardados só no aparelho (IndexedDB próprio, separado do cofre cifrado
 * do chat) e podem ser baixados como .txt ou apagados.
 *
 * Limites reais que o código respeita (e a interface explica):
 * - A rota do site no Vercel aceita no máximo ~4,5 MB por envio, então o
 *   áudio é enviado em pedaços de 4 MB; cada pedaço vira um trabalho
 *   separado na AssemblyAI e os rótulos de quem fala (Participante A, B…)
 *   valem dentro de cada pedaço.
 * - A gravação local do Jitsi só existe em navegador Chromium de
 *   computador; no celular, o site grava só a própria pessoa (MediaRecorder).
 */

export type RecordingSource = "jitsi" | "self";

/** O que o modal da chamada devolve ao sair (o vídeo nunca vem junto). */
export interface CallEndedInfo {
  /** "jitsi": o vídeo foi salvo pelo navegador; "self": blobs na memória. */
  source: RecordingSource | null;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  /** Vídeo da própria pessoa (só quando source === "self"). */
  selfVideoBlob?: Blob;
  /** Áudio da própria pessoa, Opus a 16 kbps (só "self"; fonte da transcrição). */
  selfAudioBlob?: Blob;
  /** "self" sem vídeo (só áudio): a câmera não pôde ser usada junto. */
  selfAudioOnly?: boolean;
}

export interface TranscriptTurn {
  /** Rótulo da diarização, ex. "Participante A" (não é o nome da pessoa). */
  speaker: string;
  /** Início e fim em milissegundos, desde o começo da gravação. */
  start: number;
  end: number;
  text: string;
  /** Em qual pedaço do envio este turno foi transcrito (0 quando foi um só). */
  chunkIndex: number;
}

export interface CallTranscript {
  callId: number;
  turns: TranscriptTurn[];
  speakers: string[];
  createdAt: string;
}

export interface CallSummary {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  evaluation: string;
  createdAt: string;
}

export interface CallRecord {
  callId: number;
  conversationId: number;
  title: string;
  endedAt: string;
  source: RecordingSource | null;
  status: "recorded" | "discarded";
  transcript?: CallTranscript;
  summary?: CallSummary;
  /** Nome atribuído pelo usuário a cada rótulo ("Participante A" → "Felipe"). */
  speakerNames?: Record<string, string>;
}

/** Tamanho máximo de cada envio à rota do site (limite do Vercel: ~4,5 MB). */
export const TRANSCRIBE_CHUNK_BYTES = 4_000_000;

/** Quantos pedaços um áudio vira (o áudio é WAV 16 kHz mono: 32 KB por segundo). */
export function wavChunkCount(durationMs: number): number {
  return Math.max(1, Math.ceil((durationMs / 1000) * 32000 / TRANSCRIBE_CHUNK_BYTES));
}

/** "04:32" ou "1:12:05". */
export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Nome do rótulo que aparece na tela (com o nome atribuído, se houver). */
export function speakerDisplayName(
  speaker: string,
  speakerNames?: Record<string, string>,
): string {
  return speakerNames?.[speaker] ?? speaker;
}

// ---------------------------------------------------------------------------
// Suporte do navegador (só roda no cliente; no servidor devolve "não").
// ---------------------------------------------------------------------------

/**
 * A gravação local do Jitsi só funciona em navegador Chromium de computador
 * (Chrome/Edge). Não funciona no celular nem no Firefox/Safari — limitação
 * do próprio Jitsi, não do site.
 */
export function supportsJitsiLocalRecording(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return false;
  if (/Firefox|FxiOS/i.test(ua)) return false;
  if (!/Chrome|Chromium|Edg\//i.test(ua)) return false;
  return typeof MediaRecorder !== "undefined";
}

/** Por que a gravação do Jitsi não está disponível (null quando está). */
export function jitsiRecordingBlockReason(): string | null {
  if (typeof navigator === "undefined") return "Gravação indisponível.";
  const ua = navigator.userAgent || "";
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) {
    return "O Jitsi não grava no celular: a gravação local dele só funciona em navegador de computador (Chrome ou Edge).";
  }
  if (/Firefox|FxiOS/i.test(ua) || !/Chrome|Chromium|Edg\//i.test(ua)) {
    return "A gravação local do Jitsi só funciona no Chrome ou Edge de computador. Neste navegador, dá para gravar só a sua voz e imagem.";
  }
  if (typeof MediaRecorder === "undefined") {
    return "Este navegador não permite gravar.";
  }
  return null;
}

/** Dá para gravar a própria voz/imagem com o MediaRecorder do navegador? */
export function supportsSelfRecording(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    typeof MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

// ---------------------------------------------------------------------------
// Arquivo local da transcrição/resumo (IndexedDB próprio; nada vai ao servidor).
// ---------------------------------------------------------------------------

const DB_NAME = "bsp-call-records";
const STORE_NAME = "records";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Este navegador não permite guardar a transcrição no aparelho."));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "callId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Não foi possível abrir o arquivo local."));
  });
}

function dbPut(record: CallRecord): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error("Não foi possível guardar no aparelho."));
        };
      }),
  );
}

function dbDelete(callId: number): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(callId);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error("Não foi possível apagar do aparelho."));
        };
      }),
  );
}

export async function saveCallRecord(record: CallRecord): Promise<void> {
  await dbPut(record);
}

export async function loadCallRecord(callId: number): Promise<CallRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(callId);
    request.onsuccess = () => {
      db.close();
      resolve((request.result as CallRecord | undefined) ?? null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error("Não foi possível ler o arquivo local."));
    };
  });
}

export async function deleteCallRecord(callId: number): Promise<void> {
  await dbDelete(callId);
}

// ---------------------------------------------------------------------------
// Download e texto (.txt).
// ---------------------------------------------------------------------------

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename: string, text: string): void {
  downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), filename);
}

export function transcriptToText(
  transcript: CallTranscript,
  speakerNames?: Record<string, string>,
  title?: string,
): string {
  const lines: string[] = [];
  if (title) lines.push(title, "");
  lines.push(`Transcrição gerada em ${new Date(transcript.createdAt).toLocaleString("pt-BR")}.`);
  lines.push(
    "Os rótulos (Participante A, B…) vêm da diarização automática e valem dentro de cada trecho; atribua cada um a uma pessoa na tela da gravação.",
    "",
  );
  for (const turn of transcript.turns) {
    lines.push(
      `[${formatDurationMs(turn.start)}] ${speakerDisplayName(turn.speaker, speakerNames)}: ${turn.text}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function summaryToText(summary: CallSummary, title?: string): string {
  const lines: string[] = [];
  if (title) lines.push(title, "");
  lines.push(`Avaliação gerada em ${new Date(summary.createdAt).toLocaleString("pt-BR")}.`, "");
  lines.push("Resumo", summary.summary || "—", "");
  lines.push("Pontos principais");
  for (const point of summary.keyPoints) lines.push(`- ${point}`);
  if (summary.keyPoints.length === 0) lines.push("- —");
  lines.push("", "Decisões");
  for (const decision of summary.decisions) lines.push(`- ${decision}`);
  if (summary.decisions.length === 0) lines.push("- —");
  lines.push("", "Avaliação geral", summary.evaluation || "—", "");
  return `${lines.join("\n")}\n`;
}

export function recordToText(
  record: CallRecord,
): string {
  const parts: string[] = [];
  if (record.transcript) {
    parts.push(
      transcriptToText(record.transcript, record.speakerNames, `Transcrição — ${record.title}`),
    );
  }
  if (record.summary) {
    parts.push(summaryToText(record.summary, `Avaliação — ${record.title}`));
  }
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// Áudio: decodifica qualquer gravação (vídeo WebM do Jitsi ou áudio Opus) e
// corta em pedaços WAV de 16 kHz mono, cada um um arquivo válido.
// ---------------------------------------------------------------------------

function wavBlobFromPcm(pcm: Int16Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i += 1) view.setInt16(44 + i * 2, pcm[i], true);
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Decodifica o arquivo e devolve os pedaços WAV e o início de cada um (ms).
 * Um áudio curto de até 4 MB volta como um único pedaço, sem decodificar.
 */
export async function audioToWavChunks(
  audio: Blob,
): Promise<{ chunks: Blob[]; chunkStartMs: number[]; durationMs: number }> {
  if (audio.type.startsWith("audio/") && audio.size <= TRANSCRIBE_CHUNK_BYTES) {
    return { chunks: [audio], chunkStartMs: [0], durationMs: 0 };
  }
  if (typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") {
    throw new Error(
      "Este navegador não consegue ler o áudio deste arquivo. Tente no Chrome de computador.",
    );
  }
  const audioContext = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await audioContext.decodeAudioData(await audio.arrayBuffer());
  } catch {
    throw new Error(
      "Não consegui ler o áudio deste arquivo neste navegador. Se for o vídeo do Jitsi, tente abrir no Chrome de computador.",
    );
  } finally {
    await audioContext.close().catch(() => undefined);
  }
  const sampleRate = 16000;
  const offline = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil((decoded.duration * sampleRate) / 1)),
    sampleRate,
  );
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  const channel = rendered.getChannelData(0);
  const pcm = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i += 1) {
    const value = Math.max(-1, Math.min(1, channel[i]));
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  const samplesPerChunk = Math.floor((TRANSCRIBE_CHUNK_BYTES - 44) / 2);
  const chunks: Blob[] = [];
  const chunkStartMs: number[] = [];
  for (let start = 0; start < pcm.length; start += samplesPerChunk) {
    chunks.push(wavBlobFromPcm(pcm.slice(start, start + samplesPerChunk), sampleRate));
    chunkStartMs.push(Math.round((start / sampleRate) * 1000));
  }
  return {
    chunks,
    chunkStartMs,
    durationMs: Math.round(decoded.duration * 1000),
  };
}

// ---------------------------------------------------------------------------
// Transcrição (AssemblyAI, via a rota do site) e avaliação (Groq).
// ---------------------------------------------------------------------------

export const KEY_SETUP = {
  assemblyai: {
    name: "AssemblyAI",
    url: "https://www.assemblyai.com/",
    env: "ASSEMBLYAI_API_KEY",
    steps: [
      "Abrir assemblyai.com e criar a conta gratuita (sem cartão: US$ 50 em créditos).",
      "No painel, copiar a chave de API.",
      "Colocar ASSEMBLYAI_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
    ],
  },
  groq: {
    name: "Groq",
    url: "https://console.groq.com/",
    env: "GROQ_API_KEY",
    steps: [
      "Abrir console.groq.com e criar a conta gratuita (sem cartão).",
      "Em API Keys, criar uma chave e copiar.",
      "Colocar GROQ_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
    ],
  },
} as const;

async function postAudioChunk(input: {
  conversationId: number;
  callId: number;
  chunkIndex: number;
  chunkCount: number;
  audio: Blob;
}): Promise<string> {
  const form = new FormData();
  form.append("conversationId", String(input.conversationId));
  form.append("callId", String(input.callId));
  form.append("chunkIndex", String(input.chunkIndex));
  form.append("chunkCount", String(input.chunkCount));
  form.append("audio", input.audio, `trecho-${input.chunkIndex + 1}.wav`);
  const res = await fetch("/api/chat/calls/transcribe", { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as {
    transcriptId?: string;
    error?: string;
    setup?: string[];
  };
  if (!res.ok || !data.transcriptId) {
    const error = new Error(data.error ?? "Não foi possível enviar o áudio para transcrever.");
    (error as Error & { setup?: string[] }).setup = data.setup;
    throw error;
  }
  return data.transcriptId;
}

async function pollTranscript(
  transcriptId: string,
  onProgress: (message: string) => void,
): Promise<CallTranscript["turns"]> {
  const startedAt = Date.now();
  for (;;) {
    const res = await fetch(
      `/api/chat/calls/transcribe?id=${encodeURIComponent(transcriptId)}`,
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      turns?: TranscriptTurn[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error ?? "Falha ao acompanhar a transcrição.");
    if (data.status === "completed") return data.turns ?? [];
    if (data.status === "error") {
      throw new Error(data.error ?? "A transcrição falhou na AssemblyAI.");
    }
    if (Date.now() - startedAt > 10 * 60 * 1000) {
      throw new Error("A transcrição demorou demais. Tente de novo em alguns minutos.");
    }
    onProgress("Transcrevendo… a AssemblyAI está ouvindo o áudio.");
    await new Promise((resolve) => window.setTimeout(resolve, 3000));
  }
}

/**
 * Transcreve o áudio com diarização (quem fala). O áudio é enviado em
 * pedaços; os rótulos (Participante A, B…) valem dentro de cada pedaço.
 */
export async function transcribeAudio(input: {
  conversationId: number;
  callId: number;
  audio: Blob;
  onProgress: (message: string) => void;
}): Promise<CallTranscript> {
  input.onProgress("Preparando o áudio para enviar…");
  const { chunks, chunkStartMs } = await audioToWavChunks(input.audio);
  const turns: TranscriptTurn[] = [];
  for (let index = 0; index < chunks.length; index += 1) {
    input.onProgress(
      chunks.length > 1
        ? `Enviando o trecho ${index + 1} de ${chunks.length}…`
        : "Enviando o áudio para transcrever…",
    );
    const transcriptId = await postAudioChunk({
      conversationId: input.conversationId,
      callId: input.callId,
      chunkIndex: index,
      chunkCount: chunks.length,
      audio: chunks[index],
    });
    const chunkTurns = await pollTranscript(transcriptId, input.onProgress);
    const offset = chunkStartMs[index] ?? 0;
    for (const turn of chunkTurns) {
      turns.push({
        ...turn,
        start: turn.start + offset,
        end: turn.end + offset,
        chunkIndex: index,
      });
    }
  }
  turns.sort((a, b) => a.start - b.start);
  const speakers: string[] = [];
  for (const turn of turns) {
    if (!speakers.includes(turn.speaker)) speakers.push(turn.speaker);
  }
  return {
    callId: input.callId,
    turns,
    speakers,
    createdAt: new Date().toISOString(),
  };
}

export async function summarizeTranscript(input: {
  conversationId: number;
  transcript: CallTranscript;
  speakerNames?: Record<string, string>;
}): Promise<CallSummary> {
  const res = await fetch("/api/chat/calls/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: input.conversationId,
      transcriptText: transcriptToText(input.transcript, input.speakerNames),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    summary?: CallSummary;
    error?: string;
    setup?: string[];
  };
  if (!res.ok || !data.summary) {
    const error = new Error(data.error ?? "Não foi possível gerar a avaliação.");
    (error as Error & { setup?: string[] }).setup = data.setup;
    throw error;
  }
  return data.summary;
}

/** A rota responde se a chave está configurada (precisa estar logado). */
export async function checkAiConfigured(
  kind: "transcribe" | "summary",
): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/chat/calls/${kind}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { configured?: boolean };
    return data.configured ?? null;
  } catch {
    return null;
  }
}
