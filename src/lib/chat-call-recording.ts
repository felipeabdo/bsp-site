/**
 * Gravação, transcrição com quem fala e avaliação por IA das chamadas de
 * vídeo (Jitsi Meet gratuito).
 *
 * Regra de privacidade que atravessa tudo aqui: nada de áudio ou vídeo
 * passa pelo servidor do bloco nem fica nele. O vídeo fica no aparelho de
 * quem gravou; o áudio só sai do aparelho para a AssemblyAI (ou para a
 * Groq, quando ela é a reserva) quando o usuário pede a transcrição; o
 * texto da transcrição só vai para a Groq quando o usuário pede a
 * avaliação. A transcrição e o resumo ficam guardados só no aparelho
 * (IndexedDB próprio, separado do cofre cifrado do chat) e podem ser
 * baixados como .txt ou apagados.
 *
 * Limites reais que o código respeita (e a interface explica):
 * - A rota do site no Vercel aceita no máximo ~4,5 MB por envio, então o
 *   áudio é enviado em pedaços de 4 MB; cada pedaço vira um trabalho
 *   separado na AssemblyAI e os rótulos de quem fala (Participante A, B…)
 *   valem dentro de cada pedaço.
 * - Os créditos gratuitos da AssemblyAI (US$ 50, uma única vez, sem
 *   renovação) acabam um dia. Quando acabam — ou a AssemblyAI falha — a
 *   rota usa sozinha a Groq (Whisper, reserva gratuita com limite diário
 *   que renova: 8 horas de áudio por dia), sem pedir nada ao usuário, e
 *   avisa na tela qual serviço foi usado. O Whisper não separa quem
 *   fala: os nomes vêm da atividade de voz de quem gravou (ver
 *   `attributeSpeakers`).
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
  /** Nome de quem gravou (displayName na chamada), para atribuir as falas. */
  recorderName?: string;
  /** Quem estava na chamada, na ordem em que entrou (nomes do Jitsi). */
  participants?: { name: string; joinedAt: number }[];
  /**
   * Áudio só do microfone de quem gravou, captado em paralelo à gravação
   * do Jitsi (Opus a 16 kbps). Nunca sai do aparelho: serve só para
   * identificar quem falou, comparando quando quem gravou estava falando
   * com os tempos da transcrição. Sem ele, os nomes são um palpite.
   */
  recorderAudioBlob?: Blob;
}

export interface TranscriptTurn {
  /** Rótulo da diarização, ex. "Participante A" (não é o nome da pessoa). */
  speaker: string;
  /** Rótulo original da diarização (o `speaker` pode virar um nome). */
  label?: string;
  /** Qual serviço transcreveu este turno (a reserva Groq não tem diarização). */
  provider?: "assemblyai" | "groq";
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
  /** Qual serviço transcreveu ("mixed" quando os trechos se dividiram). */
  provider: "assemblyai" | "groq" | "mixed";
  /** Se algum trecho teve diarização (quem fala). A Groq não tem. */
  diarization: boolean;
  /** Por que a reserva entrou (só quando algum trecho usou a Groq). */
  providerNote?: string;
  /** Como os nomes foram atribuídos (null quando ainda não foi tentado). */
  autoAttribution?: {
    /** "voz": atividade de voz de quem gravou; "so-voce": só uma voz na
     * gravação; "palpite": ordem de entrada e primeira fala (pode errar). */
    method: "voz" | "so-voce" | "palpite";
    /** true quando o usuário deve conferir (a atribuição pode estar trocada). */
    needsConfirm: boolean;
    note: string;
  } | null;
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

/**
 * Nome que aparece na tela para um turno: o nome atribuído na mão ao
 * rótulo original (registros antigos), senão o `speaker` do turno — que
 * já é o nome da pessoa quando a atribuição automática identificou quem
 * falou, ou o rótulo ("Participante A") quando não identificou.
 */
export function turnDisplayName(
  turn: TranscriptTurn,
  speakerNames?: Record<string, string>,
): string {
  return speakerNames?.[turn.label ?? turn.speaker] ?? turn.speaker;
}

/** Quem aparece na transcrição (nomes identificados ou rótulos), sem repetir. */
export function deriveSpeakers(turns: TranscriptTurn[]): string[] {
  const speakers: string[] = [];
  for (const turn of turns) {
    if (!speakers.includes(turn.speaker)) speakers.push(turn.speaker);
  }
  return speakers;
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
  const providerName =
    transcript.provider === "groq"
      ? "Groq (reserva gratuita)"
      : transcript.provider === "mixed"
        ? "AssemblyAI e Groq (reserva gratuita)"
        : "AssemblyAI";
  lines.push(`Transcrita com ${providerName}.`);
  if (transcript.providerNote) lines.push(transcript.providerNote);
  if (transcript.autoAttribution) {
    lines.push(`Nomes: ${transcript.autoAttribution.note}`);
  } else if (transcript.turns.some((turn) => turn.speaker.startsWith("Participante "))) {
    lines.push(
      "Os rótulos (Participante A, B…) vêm da diarização automática e valem dentro de cada trecho; atribua cada um a uma pessoa na tela da gravação.",
    );
  }
  lines.push("");
  for (const turn of transcript.turns) {
    lines.push(
      `[${formatDurationMs(turn.start)}] ${turnDisplayName(turn, speakerNames)}: ${turn.text}`,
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
// Quem falou: atribuição automática dos nomes (sem cadastro de voz).
//
// O site não reconhece voz por nome — não há cadastro de voz nem modelo
// de identificação. O que ele faz, por baixo dos panos:
//
// 1) Atividade de voz (o melhor caso): durante a gravação do Jitsi, o
//    navegador grava em paralelo só o microfone de quem gravou. Comparando
//    quando quem gravou estava falando com os tempos de cada fala da
//    transcrição, dá para dizer com certeza quais falas são dele. Numa
//    chamada de 2 pessoas, o resto é da outra pessoa (também certo, por
//    exclusão). Com 3 ou mais, as outras falas ficam sem nome para
//    atribuir na mão. O áudio paralelo nunca sai do aparelho.
// 2) Só uma voz na gravação ("self" ou 1 participante): tudo é de quem
//    gravou, com certeza.
// 3) Palpite (sem o áudio paralelo): quem fala primeiro costuma ser quem
//    gravou e abriu a reunião; os outros seguem a ordem de entrada na
//    chamada. Pode errar — a tela pede para conferir e trocar num toque.
//
// Em todos os casos, a atribuição escreve o nome no turno e guarda o
// rótulo original em `turn.label`, para a correção manual continuar
// funcionando. Nada aqui é perfeito por voz: a tela sempre mostra como
// os nomes foram atribuídos e deixa corrigir.
// ---------------------------------------------------------------------------

export interface SpeechSegment {
  start: number;
  end: number;
}

/** Tamanho máximo do áudio paralelo para a análise de voz (~1h20 de áudio). */
const MAX_RECORDER_AUDIO_BYTES = 12_000_000;

/** Decodifica o áudio e devolve o PCM mono (canal 0) com a taxa de amostragem. */
export async function decodeAudioToPcm(
  audio: Blob,
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  if (typeof AudioContext === "undefined") {
    throw new Error("Este navegador não consegue ler áudio.");
  }
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    return { pcm: decoded.getChannelData(0), sampleRate: decoded.sampleRate };
  } finally {
    await context.close().catch(() => undefined);
  }
}

/**
 * Acha os trechos com voz no PCM: janelas de 100 ms com energia (RMS)
 * acima do limiar, juntando pausas curtas e descartando ruídos. O limiar
 * é relativo ao volume do próprio áudio (25% do percentil 90 da energia),
 * com um piso para não confundir ruído de fundo com voz.
 */
export function speechSegmentsFromPcm(
  pcm: Float32Array,
  sampleRate: number,
): SpeechSegment[] {
  const windowSamples = Math.max(1, Math.floor(sampleRate / 10));
  const windowCount = Math.floor(pcm.length / windowSamples);
  if (windowCount === 0) return [];
  const energy: number[] = new Array<number>(windowCount);
  for (let w = 0; w < windowCount; w += 1) {
    let sum = 0;
    const start = w * windowSamples;
    for (let i = 0; i < windowSamples; i += 1) {
      const value = pcm[start + i] ?? 0;
      sum += value * value;
    }
    energy[w] = Math.sqrt(sum / windowSamples);
  }
  const sorted = [...energy].sort((a, b) => a - b);
  const p90 = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const threshold = Math.max(0.015, p90 * 0.25);
  const raw: SpeechSegment[] = [];
  let segStart = -1;
  for (let w = 0; w < windowCount; w += 1) {
    const speaking = (energy[w] ?? 0) > threshold;
    if (speaking && segStart < 0) segStart = w;
    if (!speaking && segStart >= 0) {
      raw.push({
        start: (segStart * windowSamples) / sampleRate * 1000,
        end: (w * windowSamples) / sampleRate * 1000,
      });
      segStart = -1;
    }
  }
  if (segStart >= 0) {
    raw.push({
      start: (segStart * windowSamples) / sampleRate * 1000,
      end: (pcm.length / sampleRate) * 1000,
    });
  }
  const merged: SpeechSegment[] = [];
  for (const segment of raw) {
    const last = merged[merged.length - 1];
    if (last && segment.start - last.end <= 400) {
      last.end = segment.end;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged.filter((segment) => segment.end - segment.start >= 250);
}

/** Fração do intervalo [start, end] coberta pelos trechos de voz. */
export function speechOverlapFraction(
  start: number,
  end: number,
  segments: SpeechSegment[],
): number {
  if (end <= start) return 0;
  let covered = 0;
  for (const segment of segments) {
    covered += Math.max(0, Math.min(end, segment.end) - Math.max(start, segment.start));
  }
  return Math.min(1, covered / (end - start));
}

/**
 * O áudio de quem gravou e o vídeo do Jitsi começam juntos, mas pode
 * haver até ~2 s de diferença. Testa deslocamentos de -2 s a +2 s e fica
 * com o que mais alinha as falas da transcrição com a voz de quem gravou.
 * Entre os deslocamentos quase tão bons quanto o melhor, prefere o mais
 * perto de zero: as gravações começam juntas, então sem evidência forte
 * de desalinhamento, o alinhamento nominal vale.
 */
export function findBestOffsetMs(
  turns: TranscriptTurn[],
  segments: SpeechSegment[],
): number {
  const scores: { offset: number; score: number }[] = [];
  let bestScore = -1;
  for (let offset = -2000; offset <= 2000; offset += 250) {
    let score = 0;
    for (const turn of turns) {
      score +=
        speechOverlapFraction(turn.start + offset, turn.end + offset, segments) *
        Math.max(0, turn.end - turn.start);
    }
    scores.push({ offset, score });
    if (score > bestScore) bestScore = score;
  }
  const threshold = Math.max(0, bestScore * 0.95);
  let bestOffset = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const { offset, score } of scores) {
    if (score >= threshold && Math.abs(offset) < bestDistance) {
      bestDistance = Math.abs(offset);
      bestOffset = offset;
    }
  }
  return bestOffset;
}

export interface AttributionInput {
  recorderName: string;
  /** Nomes de quem estava na chamada, na ordem de entrada. */
  participants: string[];
  source: RecordingSource | null;
  /** Trechos com voz de quem gravou (ms, desde o começo da gravação). */
  recorderSegments?: SpeechSegment[];
}

/**
 * Atribui o nome de quem falou a cada turno da transcrição e devolve a
 * transcrição com os nomes no lugar dos rótulos, mais o registro de como
 * isso foi feito (`autoAttribution`) para a tela mostrar e pedir
 * confirmação quando for palpite.
 */
export function attributeSpeakers(
  transcript: CallTranscript,
  input: AttributionInput,
): CallTranscript {
  const turns = transcript.turns.map((turn) => ({
    ...turn,
    label: turn.label ?? turn.speaker,
  }));
  if (turns.length === 0) return { ...transcript, turns };
  const recorderName = input.recorderName.trim() || "Você";
  const participants = [...new Set(input.participants.map((name) => name.trim()).filter(Boolean))];
  if (!participants.includes(recorderName)) participants.unshift(recorderName);
  const others = participants.filter((name) => name !== recorderName);

  // Só uma voz na gravação: tudo é de quem gravou, com certeza.
  if (input.source === "self" || participants.length <= 1) {
    const mapped = turns.map((turn) => ({ ...turn, speaker: recorderName }));
    return {
      ...transcript,
      turns: mapped,
      speakers: [recorderName],
      autoAttribution: {
        method: "so-voce",
        needsConfirm: false,
        note: `Só ${recorderName} fala nesta gravação.`,
      },
    };
  }

  // Atividade de voz de quem gravou (áudio do microfone captado em paralelo).
  const segments = input.recorderSegments ?? [];
  if (segments.length > 0) {
    const offset = findBestOffsetMs(turns, segments);
    let alignedMs = 0;
    for (const turn of turns) {
      alignedMs +=
        speechOverlapFraction(turn.start + offset, turn.end + offset, segments) *
        Math.max(0, turn.end - turn.start);
    }
    if (alignedMs >= 500) {
      let unresolved = 0;
      const mapped = turns.map((turn) => {
        const overlap = speechOverlapFraction(
          turn.start + offset,
          turn.end + offset,
          segments,
        );
        if (overlap >= 0.4) return { ...turn, speaker: recorderName };
        if (others.length === 1) return { ...turn, speaker: others[0] };
        unresolved += 1;
        return turn;
      });
      return {
        ...transcript,
        turns: mapped,
        speakers: deriveSpeakers(mapped),
        autoAttribution: {
          method: "voz",
          needsConfirm: unresolved > 0,
          note:
            unresolved > 0
              ? `Nomes identificados pela voz de quem gravou; ${unresolved} ${unresolved === 1 ? "trecho ficou" : "trechos ficaram"} sem nome — confira e atribua na mão.`
              : others.length === 1
                ? `Nomes identificados pela voz de quem gravou (quem falou quando ${recorderName} estava em silêncio é ${others[0]}).`
                : "Nomes identificados pela voz de quem gravou.",
        },
      };
    }
  }

  // Palpite honesto: quem fala primeiro costuma ser quem gravou e abriu
  // a reunião; os outros seguem a ordem de entrada na chamada. Pode
  // errar — a tela pede confirmação.
  const firstSeen: string[] = [];
  for (const turn of turns) {
    const label = turn.label ?? turn.speaker;
    if (!firstSeen.includes(label)) firstSeen.push(label);
  }
  const guessByLabel = new Map<string, string>();
  firstSeen.forEach((label, index) => {
    if (index === 0) guessByLabel.set(label, recorderName);
    else if (others[index - 1]) guessByLabel.set(label, others[index - 1]);
  });
  const mapped = turns.map((turn) => {
    const guess = guessByLabel.get(turn.label ?? turn.speaker);
    return guess ? { ...turn, speaker: guess } : turn;
  });
  return {
    ...transcript,
    turns: mapped,
    speakers: deriveSpeakers(mapped),
    autoAttribution: {
      method: "palpite",
      needsConfirm: true,
      note: "Nomes atribuídos por palpite (quem falou primeiro é quem gravou; os outros seguem a ordem de entrada) — confira antes de guardar.",
    },
  };
}

/**
 * Atribui os nomes usando o áudio paralelo de quem gravou, quando ele
 * existe (e cabe na análise). Sem ele, cai no palpite. Nunca falha: se
 * a leitura do áudio der errado, usa o palpite.
 */
export async function attributeSpeakersWithAudio(
  transcript: CallTranscript,
  input: {
    recorderName: string;
    participants: string[];
    source: RecordingSource | null;
    recorderAudioBlob?: Blob;
  },
): Promise<CallTranscript> {
  let segments: SpeechSegment[] | undefined;
  if (input.recorderAudioBlob && input.recorderAudioBlob.size <= MAX_RECORDER_AUDIO_BYTES) {
    try {
      const { pcm, sampleRate } = await decodeAudioToPcm(input.recorderAudioBlob);
      segments = speechSegmentsFromPcm(pcm, sampleRate);
    } catch {
      segments = undefined;
    }
  }
  return attributeSpeakers(transcript, {
    recorderName: input.recorderName,
    participants: input.participants,
    source: input.source,
    recorderSegments: segments,
  });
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
      "Abrir assemblyai.com e criar a conta gratuita (sem cartão: US$ 50 em créditos, uma única vez — não renovam).",
      "No painel, copiar a chave de API.",
      "Colocar ASSEMBLYAI_API_KEY=<a chave> no .env.local do PC e nas variáveis de ambiente da Vercel, e reiniciar o servidor.",
      "Quando os créditos acabarem, o site usa sozinho a Groq (reserva gratuita, limite diário que renova) — não é preciso fazer nada.",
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

type PostChunkResult =
  | { kind: "poll"; transcriptId: string }
  | {
      kind: "ready";
      turns: TranscriptTurn[];
      provider: "groq";
      fallbackReason?: string;
    };

async function postAudioChunk(input: {
  conversationId: number;
  callId: number;
  chunkIndex: number;
  chunkCount: number;
  audio: Blob;
}): Promise<PostChunkResult> {
  const form = new FormData();
  form.append("conversationId", String(input.conversationId));
  form.append("callId", String(input.callId));
  form.append("chunkIndex", String(input.chunkIndex));
  form.append("chunkCount", String(input.chunkCount));
  form.append("audio", input.audio, `trecho-${input.chunkIndex + 1}.wav`);
  const res = await fetch("/api/chat/calls/transcribe", { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as {
    transcriptId?: string;
    status?: string;
    turns?: TranscriptTurn[];
    provider?: "assemblyai" | "groq";
    fallbackReason?: string;
    error?: string;
    setup?: string[];
  };
  if (!res.ok) {
    const error = new Error(data.error ?? "Não foi possível enviar o áudio para transcrever.");
    (error as Error & { setup?: string[] }).setup = data.setup;
    throw error;
  }
  // Reserva da Groq: o Whisper responde na hora, os turnos já vêm prontos.
  if (data.status === "completed" && Array.isArray(data.turns)) {
    return {
      kind: "ready",
      turns: data.turns,
      provider: "groq",
      fallbackReason: data.fallbackReason,
    };
  }
  if (!data.transcriptId) {
    throw new Error("Não foi possível enviar o áudio para transcrever.");
  }
  return { kind: "poll", transcriptId: data.transcriptId };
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

function buildTranscript(
  callId: number,
  turns: TranscriptTurn[],
  providers: Set<"assemblyai" | "groq">,
  providerNote?: string,
): CallTranscript {
  const provider: CallTranscript["provider"] =
    providers.size === 0
      ? "assemblyai"
      : providers.size === 1
        ? [...providers][0]!
        : "mixed";
  return {
    callId,
    turns,
    speakers: deriveSpeakers(turns),
    createdAt: new Date().toISOString(),
    provider,
    diarization: providers.has("assemblyai") && !providers.has("groq"),
    providerNote,
    autoAttribution: null,
  };
}

/**
 * Transcreve o áudio com diarização (quem fala). O áudio é enviado em
 * pedaços; os rótulos (Participante A, B…) valem dentro de cada pedaço.
 * Quando a AssemblyAI acaba os créditos ou falha, a rota usa sozinha a
 * Groq (reserva gratuita) e a transcrição registra qual serviço foi
 * usado em cada trecho. Se um trecho falhar depois de outros já terem
 * sido transcritos, o erro traz a transcrição parcial até ali, para não
 * perder o trabalho feito.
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
  const providers = new Set<"assemblyai" | "groq">();
  let providerNote: string | undefined;
  for (let index = 0; index < chunks.length; index += 1) {
    input.onProgress(
      chunks.length > 1
        ? `Enviando o trecho ${index + 1} de ${chunks.length}…`
        : "Enviando o áudio para transcrever…",
    );
    try {
      const posted = await postAudioChunk({
        conversationId: input.conversationId,
        callId: input.callId,
        chunkIndex: index,
        chunkCount: chunks.length,
        audio: chunks[index],
      });
      let chunkTurns: TranscriptTurn[];
      if (posted.kind === "ready") {
        chunkTurns = posted.turns;
        providers.add("groq");
        if (posted.fallbackReason) providerNote = posted.fallbackReason;
      } else {
        chunkTurns = await pollTranscript(posted.transcriptId, input.onProgress);
        providers.add("assemblyai");
      }
      const offset = chunkStartMs[index] ?? 0;
      for (const turn of chunkTurns) {
        turns.push({
          ...turn,
          label: turn.speaker,
          provider: turn.provider ?? (posted.kind === "ready" ? "groq" : "assemblyai"),
          start: turn.start + offset,
          end: turn.end + offset,
          chunkIndex: index,
        });
      }
    } catch (caught) {
      if (turns.length > 0) {
        const error =
          caught instanceof Error ? caught : new Error("Falha na transcrição.");
        (error as Error & { partial?: CallTranscript }).partial = buildTranscript(
          input.callId,
          turns,
          providers,
          providerNote,
        );
        throw error;
      }
      throw caught;
    }
  }
  turns.sort((a, b) => a.start - b.start);
  return buildTranscript(input.callId, turns, providers, providerNote);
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

export interface TranscribeConfigured {
  configured: boolean;
  /** Qual serviço vai transcrever (null quando nenhum está configurado). */
  provider: "assemblyai" | "groq" | null;
  /** true quando AssemblyAI e Groq estão configuradas (a Groq é a reserva). */
  fallbackAvailable: boolean;
}

/** Como a transcrição está configurada: serviço principal e reserva. */
export async function checkTranscribeConfigured(): Promise<TranscribeConfigured | null> {
  try {
    const res = await fetch("/api/chat/calls/transcribe");
    if (!res.ok) return null;
    const data = (await res.json()) as {
      configured?: boolean;
      provider?: "assemblyai" | "groq" | null;
      fallbackAvailable?: boolean;
    };
    return {
      configured: data.configured ?? false,
      provider: data.provider ?? null,
      fallbackAvailable: data.fallbackAvailable ?? false,
    };
  } catch {
    return null;
  }
}
