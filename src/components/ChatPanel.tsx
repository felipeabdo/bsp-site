"use client";

import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BackArrow } from "@/components/BackArrow";
import { normalizeSongArrangement, sectionTrackEntries } from "@/lib/music";
import {
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  GroupIcon,
  LockIcon,
  MicIcon,
  MusicNoteIcon,
  PauseIcon,
  PencilIcon,
  PhoneIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SmileIcon,
  StarIcon,
  StopIcon,
  UploadIcon,
  VideoIcon,
  VideoRecordIcon,
} from "@/components/BspIcons";
import {
  BSP_STICKERS,
  BSP_TRIDENT_REACTION,
  bspStickerById,
  parseStickerReaction,
  stickerReactionValue,
  type BspSticker,
} from "@/lib/stickers";
// Criador de figurinhas sob demanda: o MediaPipe e o editor só entram
// no pacote quando o usuário abre o criador, não ao abrir Conversas.
const StickerCreator = lazy(() => import("@/components/StickerCreator"));
import {
  computeStickerSyncKey,
  deletePersonalSticker,
  exportPersonalStickersForSync,
  getPersonalStickerBlob,
  getStickerDeviceId,
  getSyncedStickerKeys,
  listPersonalStickers,
  markStickersSynced,
  mergeSyncedStickers,
  personalStickerNameFromFile,
  savePersonalSticker,
  validateStickerFile,
  type PersonalSticker,
} from "@/lib/personal-stickers";
import {
  cancelStickerSyncPackage,
  confirmStickerSyncPackage,
  downloadStickerSyncPackage,
  formatSyncExpiry,
  getStickerSyncStatus,
  uploadStickerSyncPackage,
  type StickerSyncStatus,
} from "@/lib/sticker-sync";
// Figurinhas favoritas: só neste aparelho (localStorage), nunca viajam
// ao servidor nem aparecem para a outra pessoa — como no WhatsApp.
import {
  favoriteKeyForBsp,
  favoriteKeyForPersonal,
  isFavoriteKey,
  listFavorites,
  setFavoriteKey,
  toggleFavoriteKey,
  type FavoriteEntry,
} from "@/lib/sticker-favorites";
// Giphy: o cliente fala só com a rota do próprio site; a chave fica no
// servidor (GIPHY_API_KEY) e nunca vem para o navegador.
import { searchGiphy, type GiphyStickerResult } from "@/lib/giphy";
// Emojis do seletor e utilidades de arquivo: a mesma lista e as mesmas
// conferências na conversa completa e na janelinha.
import { EMOJI_CATEGORIES } from "@/lib/emoji";
import { baseMimeType, checkFileMagic } from "@/lib/chat-files";
// Criptografia de ponta a ponta + histórico local (IndexedDB): o conteúdo
// é cifrado no aparelho de quem envia e só decifrado no aparelho de quem
// recebe; o servidor vira correio temporário e o histórico principal vive
// aqui, no aparelho — por isso a conversa pinta na hora ao abrir.
import ChatBackupPanel from "@/components/ChatBackupPanel";
// Identidade visual do bloco: a espiral/onda oficial do manual (vetor
// original, não redesenhado) marca o botão de mídias da conversa.
import { Spiral } from "@/components/art";
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  exportConversationKey,
  generateConversationKey,
  generateDeviceIdentity,
  importConversationKey,
  importDevicePrivateKey,
  isCiphertextPayload,
  unwrapConversationKey,
  wrapConversationKey,
  type ChatKeyEnvelope,
} from "@/lib/chat-crypto";
import {
  countLocalChatData,
  getCachedAttachmentBlob,
  getStoredConversationKey,
  getStoredDeviceIdentity,
  putCachedAttachmentBlob,
  readCachedLists,
  readCachedThread,
  saveStoredConversationKey,
  saveStoredDeviceIdentity,
  writeCachedLists,
  writeCachedThread,
  type StoredChatMessage,
  type StoredDeviceIdentity,
} from "@/lib/chat-local-store";
// Menções com @ em grupos: lista ao digitar @, filtro por nome, destaque
// na bolha e aviso para quem foi mencionado. Funções puras, sem banco.
import {
  extractMentionedIds,
  filterMentionCandidates,
  findMentionQuery,
  insertMention,
  isMentionQueryLive,
  splitMessageMentions,
} from "@/lib/chat-mentions";
// Chamada de vídeo (Jitsi Meet gratuito): o convite é uma mensagem de texto
// comum (cifrada como as outras); a sala fica no Jitsi, e o servidor do
// bloco só guarda os metadados da chamada (qual conversa, qual sala, quem
// está dentro). Por isso a chamada não gasta a banda do site.
import VideoCallModal from "@/components/VideoCallModal";
import dynamic from "next/dynamic";
import { type CallEndedInfo } from "@/lib/chat-call-recording";

// Painel pós-reunião (baixar/descartar, transcrever, avaliar): carrega
// só quando uma chamada com gravação termina — nada dele entra no
// pacote inicial do chat.
const CallRecordingPanel = dynamic(() => import("@/components/CallRecordingPanel"), {
  ssr: false,
});
import {
  buildVideoCallInviteBody,
  displayPreviewText,
  parseVideoCallInvite,
  VIDEO_CALL_HEARTBEAT_MS,
  type ActiveVideoCall,
} from "@/lib/chat-video-calls";
// Redução de consumo (2026-12-21): polling adaptativo + dedupe + push Ably.
import {
  CHAT_FULL_RELOAD_MIN_MS,
  CHAT_POLL_FAST_MS,
  CHAT_POLL_IDLE_MS,
  CHAT_POLL_SLOW_MS,
  createAdaptivePoller,
  fetchJsonDeduped,
  isChatActive,
  markChatActivity,
  setConversationsSnapshot,
} from "@/lib/chat-poll";
import {
  CHAT_REALTIME_EVENT,
  CHAT_REALTIME_STATE,
  CHAT_REALTIME_TYPING,
  ensureChatRealtime,
  isRealtimeConnected,
  setRealtimeOpenConversation,
  setRealtimeTyping,
  syncRealtimeChannels,
  type ChatRealtimeEvent,
} from "@/lib/chat-realtime";
import { isMediaLabel, PreviewLabel } from "@/components/ChatPreview";
import {
  getAccountBackupStatus,
  scheduleAccountBackupUpload,
} from "@/lib/chat-account-backup";

type Person = {
  id: number;
  memberId: string;
  displayName: string;
  category: string;
  instrument: string | null;
  silhouette: string;
  bodyPhotoType: string;
  hasBody: boolean;
  hasPortrait: boolean;
  photoVersion: number;
};

type ChatReaction = {
  emoji: string;
  count: number;
  userIds: number[];
  reactedByMe: boolean;
};

/** Mensagem como o aparelho mostra: o corpo já vem decifrado localmente. */
type ChatMessage = StoredChatMessage;

type SavedArrangement = {
  id: number;
  title: string;
  bpm: number;
  arrangement: { sections?: unknown[] };
  updatedAt: string;
};

type ArrangementShare = {
  shareId: number;
  conversationId: number;
  title: string;
  bpm: number;
  arrangement: {
    sections: {
      id: string;
      name: string;
      bars: number;
      tracks: Record<string, { composition?: { chords?: string[] } } | undefined>;
    }[];
    mixer?: unknown;
  };
  sender: Person | null;
  recipient: Person | null;
  createdAt: string;
};

type ConversationSummary = {
  id: number;
  kind: "direct" | "group";
  other: Person | null;
  /** Nome do grupo (só kind = 'group'). */
  name: string | null;
  /** Foto do grupo em data URL (só kind = 'group'). */
  photoData: string | null;
  /** Membros do grupo (só kind = 'group'). */
  members: Person[];
  /** true quando a pessoa é admin do grupo. */
  isGroupAdmin: boolean;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  updatedAt: string;
};

/** Grupo aberto: nome, foto, membros (com papel) e o que posso fazer nele. */
type GroupInfo = {
  id: number;
  name: string;
  photoData: string | null;
  members: (Person & { role: "admin" | "member" })[];
  isGroupAdmin: boolean;
  canManage: boolean;
};

/** Item de mídia da conversa, para a aba de fotos/vídeos/figurinhas/arquivos. */
type MediaItem = {
  messageId: number;
  kind: "photo" | "video" | "sticker" | "file";
  label: string;
  message: ChatMessage;
};

const CATEGORY_LABEL: Record<string, string> = {
  fundador: "Fundador(a)",
  atual: "Integrante atual",
  ex: "Ex-integrante",
};

// Polling adaptativo (redução de consumo, 2026-12-21): rápido (5 s) com
// atividade recente, lento (30 s) parado, e rede de segurança de 5 min
// enquanto o push Ably está ligado. Os valores vivem em src/lib/chat-poll.ts.
// Pessoas: a lista só muda com novo cadastro/edição de perfil.
const PEOPLE_POLL_MS = 300000;
const BODY_MAX = 2000;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const VIDEO_MAX_BYTES = 15 * 1024 * 1024;
const AUDIO_MAX_BYTES = 5 * 1024 * 1024;
/** Gravação de voz/vídeo: até 2 minutos (o vídeo para sozinho no limite). */
const RECORD_MAX_SECONDS = 120;
/** Saídas do MediaRecorder, na ordem de preferência (o navegador escolhe). */
const AUDIO_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
];
const VIDEO_MIME_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];
/** Chave do sessionStorage que diz à janelinha qual conversa está aberta. */
const OPEN_CONVERSATION_KEY = "bsp:chat-open-conversation";


const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"];

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function personSubtitle(person: Person) {
  const parts = [person.instrument, CATEGORY_LABEL[person.category] ?? person.category];
  return parts.filter(Boolean).join(" · ");
}

/** Busca sem diferenciar acentos nem maiúsculas ("jessica" acha "Jéssica"). */
function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Letras com acento para a busca: "jessica" tem que destacar "Jéssica" e
 * "opa" tem que destacar "Opaaa". Cada letra vira uma classe com as suas
 * variantes acentuadas (só vogais, c e n têm variantes em pt-BR).
 */
const ACCENT_CLASS: Record<string, string> = {
  a: "aàáâãäå",
  e: "eèéêë",
  i: "iìíîï",
  o: "oòóôõö",
  u: "uùúûü",
  c: "cç",
  n: "nñ",
};

/** Padrão de regex que acha o termo sem diferenciar acentos nem maiúsculas. */
function accentInsensitivePattern(term: string): string {
  return [...term]
    .map((char) => {
      const variants = ACCENT_CLASS[char.toLowerCase()];
      if (variants) return `[${variants}${variants.toUpperCase()}]`;
      return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
}

/**
 * Texto de explicação do chat: só na primeira vez. Depois da primeira
 * mensagem enviada ou recebida, some para sempre — guardado no aparelho,
 * por pessoa (localStorage). Quem nunca mandou nada continua vendo.
 */
function introSeenKey(userId: number) {
  return `bsp:chat:intro-seen:${userId}`;
}

function readIntroSeen(userId: number): boolean {
  try {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(introSeenKey(userId)) === "1";
  } catch {
    return false;
  }
}

function writeIntroSeen(userId: number) {
  try {
    window.localStorage.setItem(introSeenKey(userId), "1");
  } catch {
    // Sem armazenamento: o texto volta na próxima visita.
  }
}

function formatWhen(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return new Intl.DateTimeFormat("pt-BR", {
    ...(sameDay ? {} : { day: "2-digit", month: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || "Algo deu errado. Tente de novo.");
  }
  return data;
}

// ---------------------------------------------------------------------------
// Cache local (sessionStorage, só nesta aba): a abertura de Conversas
// mostrava "Carregando conversas…" até as duas listas chegarem do
// servidor, e abrir uma conversa apagava as mensagens até o histórico
// inteiro (100) voltar — em toda visita, sem exceção. O cache faz a
// tela pintar na hora com o que já existe; a rede atualiza em segundo
// plano. É só um atalho de exibição: a verdade continua vindo do
// servidor a cada abertura (e o polling de 5 s corrige o resto).
// ---------------------------------------------------------------------------

function readSessionJson<T>(key: string): T | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeSessionJson(key: string, value: unknown) {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento cheio ou bloqueado: o chat segue sem cache.
  }
}

type ListsCache = { people: Person[]; conversations: ConversationSummary[] };

function listsCacheKey(userId: number) {
  return `bsp:chat:lists:${userId}`;
}

function readListsCache(userId: number): ListsCache | null {
  const cached = readSessionJson<ListsCache>(listsCacheKey(userId));
  if (!cached || !Array.isArray(cached.people) || !Array.isArray(cached.conversations)) {
    return null;
  }
  return cached;
}

function writeListsCache(userId: number, patch: Partial<ListsCache>) {
  const current = readListsCache(userId) ?? { people: [], conversations: [] };
  const next = { ...current, ...patch };
  writeSessionJson(listsCacheKey(userId), next);
  // Persistente (IndexedDB): o sessionStorage morre ao fechar a aba e
  // no celular quase toda visita é uma aba nova — sem isto a lista só
  // pintava depois da rede. Em segundo plano, sem travar a tela.
  void writeCachedLists(userId, next);
}

function threadCacheKey(conversationId: number) {
  return `bsp:chat:thread:${conversationId}`;
}

/** Só mensagens confirmadas vão para o cache (nunca otimista/falha). */
function readThreadCache(conversationId: number): ChatMessage[] | null {
  const cached = readSessionJson<ChatMessage[]>(threadCacheKey(conversationId));
  if (!cached || !Array.isArray(cached)) return null;
  return cached.filter((item) => item && item.id > 0 && !item.pending && !item.failed);
}

function writeThreadCache(conversationId: number, list: ChatMessage[]) {
  writeSessionJson(
    threadCacheKey(conversationId),
    list.filter((item) => item.id > 0 && !item.pending && !item.failed),
  );
}

/**
 * Escreve o histórico nos dois caches: sessionStorage (pintura síncrona
 * nesta aba) e IndexedDB (persistente — sobrevive a fechar a aba, trocar
 * de aba e reabrir o site; é ele que faz a conversa pintar na hora com o
 * histórico já conhecido, sem esperar a rede).
 */
function writeCaches(conversationId: number, list: ChatMessage[]) {
  writeThreadCache(conversationId, list);
  void writeCachedThread(conversationId, list);
}

/**
 * Mescla o que o servidor devolveu com as mensagens otimistas locais
 * (o polling pode trazer a confirmada antes do POST resolver, e a
 * otimista viraria duplicata). Na recarga completa, troca o histórico
 * confirmado; no incremental, soma só as novas.
 *
 * Gêmea por clientId: a mensagem otimista é texto claro e a confirmada
 * pode ser cifrada (base64 opaco) — comparar só o corpo não casaria as
 * duas. O clientId viaja no envio e volta na confirmada.
 */
function mergeServerMessages(
  previous: ChatMessage[],
  fetched: ChatMessage[],
  fullReload: boolean,
): ChatMessage[] {
  const fetchedIds = new Set(fetched.map((item) => item.id));
  const keptLocal = previous.filter((local) => {
    if (fetchedIds.has(local.id)) return false;
    if (!local.pending && !local.failed) return false;
    if (local.failed) return true;
    const hasTwin = fetched.some((server) => {
      if (server.id <= 0) return false;
      // Mesmo envio, confirmado: o clientId casa otimista e confirmada
      // mesmo quando o corpo mudou (texto claro -> cifrado).
      if (local.clientId && server.clientId && local.clientId === server.clientId) {
        return true;
      }
      return (
        server.senderId === local.senderId &&
        server.kind === local.kind &&
        server.body === local.body &&
        Math.abs(
          new Date(server.createdAt).getTime() - new Date(local.createdAt).getTime(),
        ) < 120_000
      );
    });
    return !hasTwin;
  });
  if (fullReload) return [...fetched, ...keptLocal];
  const confirmedPrev = previous.filter(
    (message) => !message.pending && !message.failed && !fetchedIds.has(message.id),
  );
  return [...confirmedPrev, ...fetched, ...keptLocal];
}

/**
 * Identidade deste aparelho (ECDH P-256). A privada fica no IndexedDB e
 * nunca sai do aparelho (só dentro do backup, cifrada com a senha); a
 * pública é registrada no servidor para os outros aparelhos cifrare
 * envelopes para este.
 */
type ChatIdentity = {
  deviceId: string;
  publicJwk: JsonWebKey;
  privateKey: CryptoKey;
};

let identityPromise: Promise<ChatIdentity | null> | null = null;

/** Carrega (ou cria) a identidade e registra a chave pública no servidor. */
function loadChatIdentity(): Promise<ChatIdentity | null> {
  if (!identityPromise) {
    identityPromise = (async (): Promise<ChatIdentity | null> => {
      try {
        const deviceId = getStickerDeviceId();
        let stored: StoredDeviceIdentity | null = await getStoredDeviceIdentity();
        if (!stored) {
          const keys = await generateDeviceIdentity();
          stored = { deviceId, publicJwk: keys.publicJwk, privateJwk: keys.privateJwk };
          await saveStoredDeviceIdentity(stored);
        }
        const privateKey = await importDevicePrivateKey(stored.privateJwk);
        const identity: ChatIdentity = {
          deviceId: stored.deviceId || deviceId,
          publicJwk: stored.publicJwk,
          privateKey,
        };
        // Registra a pública (upsert): o outro lado precisa dela para
        // cifrar envelopes para este aparelho.
        await fetchJson("/api/chat/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: identity.deviceId,
            publicKeyJwk: JSON.stringify(identity.publicJwk),
          }),
        });
        return identity;
      } catch {
        // Sem WebCrypto ou sem armazenamento: o chat segue sem cifra
        // (legado), e a interface avisa.
        return null;
      }
    })();
  }
  return identityPromise;
}

/** Chaves das conversas em memória (o IndexedDB é a cópia persistente). */
const convKeyMemory = new Map<number, CryptoKey>();

async function getConvKeyFromStore(conversationId: number): Promise<CryptoKey | null> {
  const cached = convKeyMemory.get(conversationId);
  if (cached) return cached;
  const stored = await getStoredConversationKey(conversationId);
  if (!stored) return null;
  try {
    const key = await importConversationKey(stored.keyBase64);
    convKeyMemory.set(conversationId, key);
    return key;
  } catch {
    return null;
  }
}

async function storeConvKey(conversationId: number, key: CryptoKey): Promise<string> {
  const keyBase64 = await exportConversationKey(key);
  convKeyMemory.set(conversationId, key);
  await saveStoredConversationKey({ conversationId, keyBase64, createdAtMs: Date.now() });
  return keyBase64;
}

type DeviceKeyEntry = { deviceId: string; publicKeyJwk: string };

async function fetchDeviceKeys(userId: number): Promise<DeviceKeyEntry[]> {
  try {
    const data = await fetchJson<{ keys: DeviceKeyEntry[] }>(
      `/api/chat/keys?userId=${userId}`,
    );
    return Array.isArray(data.keys) ? data.keys : [];
  } catch {
    return [];
  }
}

/**
 * Embala a chave da conversa para os aparelhos de uma pessoa (e para os
 * meus outros aparelhos, para eu ler a conversa neles também).
 */
async function envelopeConvKeyForUser(
  identity: ChatIdentity,
  conversationId: number,
  keyBase64: string,
  recipientUserId: number,
  currentUserId: number,
): Promise<number> {
  const devices = await fetchDeviceKeys(recipientUserId);
  let sent = 0;
  for (const device of devices) {
    // Meus outros aparelhos recebem o envelope; o aparelho atual já
    // tem a chave (ele mesmo a criou ou abriu o envelope).
    if (recipientUserId === currentUserId && device.deviceId === identity.deviceId) {
      continue;
    }
    let recipientPublicJwk: JsonWebKey;
    try {
      recipientPublicJwk = JSON.parse(device.publicKeyJwk) as JsonWebKey;
    } catch {
      continue;
    }
    try {
      const envelope: ChatKeyEnvelope = await wrapConversationKey({
        conversationKeyBase64: keyBase64,
        senderPrivateKey: identity.privateKey,
        senderDeviceId: identity.deviceId,
        senderPublicJwk: identity.publicJwk,
        recipientPublicJwk,
      });
      await fetchJson("/api/chat/keys/envelopes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          recipientUserId,
          recipientDeviceId: device.deviceId,
          envelope: JSON.stringify(envelope),
        }),
      });
      sent += 1;
    } catch {
      // Um aparelho inalcançável não bloqueia os outros.
    }
  }
  return sent;
}


/**
 * Identifica o conteúdo real de uma gravação pelos primeiros bytes
 * (assinatura do arquivo), sem confiar no MIME que o navegador declarou.
 * Cobre o que os gravadores de celular e computador produzem: WebM/Opus
 * (Chrome/Android e Chrome no PC), MP4/AAC e M4A (Safari/iPhone),
 * Ogg/Opus (Firefox), 3GP (alguns Android), WAV, MP3, FLAC e AAC puro.
 * O `mode` desempata o contêiner quando áudio e vídeo usam a mesma
 * assinatura (WebM e MP4). Devolve o MIME base ou null se irreconhecível.
 */
function sniffRecordedMime(
  head: Uint8Array,
  mode: "audio" | "video",
  declared: string,
): string | null {
  const ascii = (start: number, length: number) =>
    new TextDecoder("ascii").decode(head.subarray(start, start + length));
  const isAudio = mode === "audio";
  // WebM/Matroska (EBML): o mesmo início serve a áudio e vídeo.
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return isAudio ? "audio/webm" : "video/webm";
  }
  // MP4/M4A/MOV/3GP: "ftyp" no byte 4; a marca diz se é 3GP.
  if (ascii(4, 4) === "ftyp") {
    if (ascii(8, 4).startsWith("3gp")) return isAudio ? "audio/3gpp" : "video/3gpp";
    return isAudio ? "audio/mp4" : "video/mp4";
  }
  if (ascii(0, 4) === "OggS") return "audio/ogg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "audio/wav";
  // AAC puro (ADTS) ANTES do MP3: o quadro ADTS começa com 0xFF 0xF1/0xF9,
  // que também passa na sincronia de quadro do MP3. O que distingue é que
  // no ADTS os bits de "layer" são sempre 00 (reservado no MP3).
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return "audio/aac";
  if (
    ascii(0, 3) === "ID3" ||
    (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0x00)
  ) {
    return "audio/mpeg";
  }
  if (ascii(0, 4) === "fLaC") return "audio/flac";
  // Assinatura irreconhecível: confia no declarado só se for um tipo
  // conhecido (ex. um contêiner novo que ainda não mapeamos).
  const base = baseMimeType(declared);
  const known = [
    "audio/webm",
    "audio/mp4",
    "audio/ogg",
    "audio/3gpp",
    "audio/3gpp2",
    "audio/x-m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/mpeg",
    "audio/flac",
    "audio/aac",
    "video/webm",
    "video/mp4",
    "video/quicktime",
    "video/3gpp",
    "video/x-matroska",
  ];
  return known.includes(base) ? base : null;
}

/** Extensão que combina com o MIME base (o nome do arquivo é só rótulo). */
function extensionForMime(mimeType: string): string {
  switch (baseMimeType(mimeType)) {
    case "audio/mp4":
    case "video/mp4":
      return "mp4";
    case "audio/ogg":
      return "ogg";
    case "audio/3gpp":
    case "video/3gpp":
      return "3gp";
    case "audio/3gpp2":
      return "3g2";
    case "audio/x-m4a":
      return "m4a";
    case "audio/wav":
    case "audio/x-wav":
      return "wav";
    case "audio/mpeg":
      return "mp3";
    case "audio/flac":
      return "flac";
    case "audio/aac":
      return "aac";
    case "video/quicktime":
      return "mov";
    case "video/x-matroska":
      return "mkv";
    case "audio/webm":
    case "video/webm":
    default:
      return "webm";
  }
}


const AVATAR_COLORS = [
  "bg-lago text-creme",
  "bg-sol text-white",
  "bg-[#2E7D6B] text-white",
  "bg-[#7A4E9E] text-white",
  "bg-[#B5533C] text-white",
  "bg-[#38618C] text-white",
];

function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0] ?? "?";
  const last = words.length > 1 ? words[words.length - 1][0] ?? "" : "";
  return `${first}${last}`.toLocaleUpperCase("pt-BR");
}

/**
 * Foto de perfil redonda, como Facebook/Instagram. Sem foto (ou se a imagem
 * falhar ao carregar), mostra avatar de reserva com as iniciais da pessoa,
 * nunca imagem quebrada.
 */
function Avatar({
  person,
  className = "h-11 w-11",
  initialsClassName = "text-sm leading-none",
}: {
  person: Person;
  className?: string;
  initialsClassName?: string;
}) {
  const src = person.hasPortrait
    ? `/api/photo/${person.memberId}/portrait?v=${person.photoVersion}`
    : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = src !== null && failedSrc !== src;
  const color = AVATAR_COLORS[Math.abs(person.id) % AVATAR_COLORS.length];
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#0E2E3E]/15 font-extrabold ${showPhoto ? "bg-lago-100" : color} ${className}`}
      aria-hidden="true"
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="block h-full w-full object-cover object-center"
          loading="lazy"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span className={initialsClassName}>{initialsOf(person.displayName)}</span>
      )}
    </span>
  );
}

/** Foto do grupo, ou iniciais do nome do grupo num círculo colorido. */
function GroupAvatar({
  group,
  className = "h-11 w-11",
}: {
  group: { id: number; name: string; photoData: string | null };
  className?: string;
}) {
  const color = AVATAR_COLORS[Math.abs(group.id) % AVATAR_COLORS.length];
  if (group.photoData) {
    return (
      <span
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#0E2E3E]/15 ${className}`}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={group.photoData}
          alt=""
          className="block h-full w-full object-cover object-center"
          loading="lazy"
        />
      </span>
    );
  }
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#0E2E3E]/15 font-extrabold ${color} ${className}`}
      aria-hidden="true"
    >
      <span className="text-sm leading-none">{initialsOf(group.name)}</span>
    </span>
  );
}

/**
 * Checks de entrega estilo WhatsApp, só nas mensagens que eu enviei:
 * ✓ cinza = saiu do aparelho (chegou ao servidor), ✓✓ cinza = entregue
 * ao outro lado, ✓✓ azul = lida. Enquanto envia, um reloginho; se
 * falhar, um ponto de atenção (o botão "Tentar de novo" fica na bolha).
 */
function DeliveryTicks({
  status,
  pending,
  failed,
  onLight,
}: {
  status: "sent" | "delivered" | "read";
  pending?: boolean;
  failed?: boolean;
  /** Fundo claro (figurinha sem bolha): checks escuros em vez de claros. */
  onLight?: boolean;
}) {
  const label = pending
    ? "Enviando…"
    : failed
      ? "Não enviada"
      : status === "read"
        ? "Lida"
        : status === "delivered"
          ? "Entregue"
          : "Enviada";
  const color =
    status === "read"
      ? onLight
        ? "text-lago"
        : "text-sky-300"
      : onLight
        ? "text-tinta/60"
        : "text-creme/70";
  if (pending) {
    return (
      <span role="img" aria-label={label} title={label} className={`inline-flex items-center ${onLight ? "text-tinta/60" : "text-creme/70"}`}>
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 4.8V8l2.2 1.4" />
        </svg>
      </span>
    );
  }
  if (failed) {
    return (
      <span role="img" aria-label={label} title={label} className="inline-flex items-center text-[#FFB4A2]">
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 4.8v3.4" />
          <circle cx="8" cy="11.4" r="0.4" fill="currentColor" stroke="none" />
        </svg>
      </span>
    );
  }
  if (status === "sent") {
    return (
      <span aria-label={label} title={label} className={`inline-flex items-center ${color}`}>
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 8.5l3.5 3.5 7-8" />
        </svg>
      </span>
    );
  }
  return (
    <span aria-label={label} title={label} className={`inline-flex items-center ${color}`}>
      <svg viewBox="0 0 20 16" className="h-4 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1.5 8.5l3.5 3.5L11 5" />
        <path d="M7 8.5l3.5 3.5L16.5 5" />
      </svg>
    </span>
  );
}

/**
 * Figurinha do bloco. Quando existe variante para fundo escuro (tridente
 * creme), mostra a laranja no claro e a creme no escuro (.dark no <html>).
 */
function StickerImg({
  sticker,
  className,
  alt,
}: {
  sticker: BspSticker;
  className?: string;
  alt?: string;
}) {
  const label = alt ?? sticker.name;
  const hidden = alt === "";
  if (!sticker.darkFile) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={sticker.file}
        alt={label}
        aria-hidden={hidden || undefined}
        className={className}
        loading="lazy"
        draggable={false}
      />
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={sticker.file}
        alt={label}
        aria-hidden={hidden || undefined}
        className={`${className ?? ""} dark:hidden`}
        loading="lazy"
        draggable={false}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={sticker.darkFile}
        alt=""
        aria-hidden="true"
        className={`${className ?? ""} hidden dark:block`}
        loading="lazy"
        draggable={false}
      />
    </>
  );
}

/** Seta de voltar: agora é o componente compartilhado BackArrow
 * (src/components/BackArrow.tsx), desenhado a partir da imagem enviada
 * pelo Felipe — ponta em losango para a esquerda, corpo reto e comprido,
 * sem fundo. */

/** Ícone de maximizar: quatro cantos apontando para fora. */
function ExpandIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V4h5" />
      <path d="M20 9V4h-5" />
      <path d="M20 15v5h-5" />
      <path d="M4 15v5h5" />
    </svg>
  );
}

/** Ícone de voltar ao tamanho normal: quatro cantos apontando para dentro. */
function CompressIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4v5H4" />
      <path d="M15 4v5h5" />
      <path d="M20 15v5h-5" />
      <path d="M4 15v5h5" />
    </svg>
  );
}

/**
 * Ícones das abas da janela "Mídia da conversa", desenhados com a
 * identidade visual do bloco (manual BSP 2026): laranja #F9834E,
 * azul-petróleo #28799F, creme e traço arredondado. O traço herda a cor
 * do texto da aba (currentColor), então o ícone acompanha a aba
 * selecionada e o modo claro/escuro sozinho; só o detalhe em laranja é
 * fixo, porque o laranja é o acento oficial nos dois temas. O traço é
 * 2.2 em vez de 2.4 para a espiral da lente não se fundir em 16px.
 */
function MediaPhotoIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* Câmera: a lente é a espiral/onda do manual, e o ponto laranja é o flash. */}
      <path d="M4 8.5h2.2l1.4-2.3a1 1 0 0 1 .9-.5h7a1 1 0 0 1 .9.5l1.4 2.3H20a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5Z" />
      <path d="M12.00 13.00 L12.13 12.93 L12.28 12.89 L12.46 12.90 L12.65 12.96 L12.83 13.07 L12.98 13.24 L13.10 13.45 L13.17 13.71 L13.18 13.99 L13.11 14.28 L12.98 14.57 L12.77 14.83 L12.49 15.04 L12.15 15.20 L11.77 15.28 L11.36 15.26 L10.94 15.16 L10.55 14.95 L10.20 14.65 L9.91 14.26 L9.71 13.80 L9.61 13.29 L9.63 12.75 L9.78 12.22 L10.04 11.71 L10.43 11.26 L10.92 10.89 L11.49 10.63 L12.13 10.51 L12.80 10.52 L13.46 10.69 L14.09 11.01 L14.65 11.47 L15.11 12.05 L15.43 12.74 L15.60 13.50" />
      <circle cx="18.4" cy="11" r="1.2" fill="#F9834E" stroke="none" />
    </svg>
  );
}

function MediaVideoIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* Moldura arredondada como as pílulas do site e o play em laranja. */}
      <rect x="2.5" y="6" width="19" height="12" rx="3.5" />
      <path d="M10.2 9.8v4.4c0 .8.9 1.3 1.6.9l3.8-2.2c.6-.4.6-1.4 0-1.8l-3.8-2.2c-.7-.4-1.6.1-1.6.9Z" fill="#F9834E" stroke="none" />
    </svg>
  );
}

function MediaStickerIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* O símbolo do bloco simplificado para 16px: tridente alado com a auréola em laranja. */}
      <ellipse cx="12" cy="4" rx="3.6" ry="1.1" stroke="#F9834E" />
      <path d="M7.5 7.8v2.7c0 1.9 2 3 4.5 3s4.5-1.1 4.5-3V7.8" />
      <path d="M12 6.8V20.5" />
      <path d="M7.2 12.4C5.2 11.8 3.8 10.6 3.3 8.6" />
      <path d="M16.8 12.4c2-.6 3.4-1.8 3.9-3.8" />
    </svg>
  );
}

/**
 * Ícones das abas do painel de figurinhas (identidade do bloco, manual
 * BSP 2026). Só a aba ativa mostra o nome; as outras mostram só o ícone
 * (ver o tablist do painel). Cores fixas oficiais, legíveis no claro e
 * no escuro: o laranja #F9834E é o acento oficial nos dois temas, o
 * azul-petróleo #28799F é o lago do modo claro e o vermelho #FD0100 é o
 * do coração anexado pelo Felipe.
 */
function StickerTabBlocoIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="164 158 266 220" className={className} aria-hidden="true">
      {/* Tridente alado oficial do bloco (public/brand/vectors/
          symbol-winged-trident-mask.svg), só recolorido em laranja. */}
      <path transform="matrix(1,0,0,-1,297.6401,169.2384)" d="M0 0C18.834 0 34.103-3.486 34.103-7.785 34.103-12.085 18.834-15.57 0-15.57-18.834-15.57-34.102-12.085-34.102-7.785-34.102-3.486-18.834 0 0 0M0-18.264C27.809-18.264 50.352-13.572 50.352-7.785 50.352-1.998 27.809 2.693 0 2.693-27.809 2.693-50.352-1.998-50.352-7.785-50.352-13.572-27.809-18.264 0-18.264" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,272.8073,315.07679)" d="M0 0C-8.649 1.698-31.502-4.668-39.53-9.385-49.011-14.956-59.728-13.075-65.299-11.448-66.092-11.216-66.625-12.244-65.971-12.75-61.221-16.429-51.69-22.638-41.485-22.638-24.897-22.638-2.433-6.635 .569-4.442 .78-4.287 .891-4.033 .868-3.772 .762-2.562 .673-1.476 .58-.647 .544-.328 .315-.062 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,234.3961,316.5537)" d="M0 0C16.217 8.201 33.733 4.657 37.941 3.618 38.418 3.501 38.873 3.871 38.86 4.363 38.833 5.436 38.797 7.138 38.81 8.222 38.812 8.457 38.704 8.682 38.518 8.826 30.137 15.301 17.384 16.15 10.521 14.971 3.576 13.778-5.734 9.821-23.185 9.638-37.145 9.492-42.75 12.922-46.352 16.751-46.926 17.362-47.903 16.682-47.567 15.915-44.049 7.872-35.615 1.601-35.201 1.296-35.187 1.286-35.178 1.28-35.163 1.271-34.496 .85-18.205-9.207 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,229.8289,297.3883)" d="M0 0C26.256 3.689 38.696-3.524 42.27-6.185 42.748-6.542 43.428-6.207 43.454-5.612 43.481-4.995 43.51-4.419 43.547-3.739 43.557-3.559 43.508-3.377 43.398-3.234 40.066 1.086 31.159 6.482 25.333 8.75 16.827 12.062-4.577 12.275-4.577 12.275-4.577 12.275-20.673 12.569-30.413 16.288-46.869 22.395-50.669 33.313-54.613 42.377-54.963 43.182-56.179 42.815-56.036 41.948-53.525 26.713-49.516 17.539-47.407 14.985-45.077 12.163-36.741-5.162 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,265.3827,273.53529)" d="M0 0C-7.655 4.126-17.136 5.68-23.731 6.359-34.533 7.47-51.498 7.939-67.882 15.489-82.134 22.056-88.601 41.157-92.264 52.468-92.531 53.29-93.753 53.069-93.724 52.204-92.956 29.45-82.179 14.173-77.653 9.092-66.994-2.876-36.086-6.312-22.361-7.287-7.133-8.37 .589-15.47 6.262-22.666 6.948-23.536 8.349-23.125 8.467-22.023 8.737-19.502 9.182-15.862 9.787-12.626 9.808-12.513 9.804-12.398 9.774-12.287 8.384-7.163 4.92-2.652 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,304.2517,270.54176)" d="M0 0C3.875 .03 7.483 .12 10.241 .174 19.858 .366 24.937 1.333 28.729 4.81 31.261 7.13 34.071 10.625 34.484 19.664 34.821 27.038 34.516 51.431 34.486 53.727 34.485 53.846 34.5 53.959 34.533 54.074L36.903 62.486C36.994 62.811 36.95 63.159 36.78 63.45L31.45 72.581C30.97 73.403 29.781 73.403 29.301 72.581L23.971 63.45C23.801 63.159 23.757 62.811 23.848 62.486L26.221 54.065C26.251 53.956 26.267 53.849 26.267 53.735 26.274 49.687 26.267 25.169 26.267 19.822 26.267 8.55 17.115 7.285 12.007 7.285 8.313 7.285 4.045 7.255-.194 7.229-.874 7.225-1.431 7.767-1.445 8.446L-2.499 57.576C-2.502 57.7-2.486 57.823-2.452 57.942L-.085 66.301C.007 66.626-.037 66.975-.208 67.267L-5.537 76.397C-6.017 77.22-7.206 77.22-7.686 76.397L-13.015 67.267C-13.186 66.975-13.23 66.626-13.138 66.301L-10.771 57.942C-10.737 57.823-10.721 57.7-10.724 57.576L-11.778 8.446C-11.793 7.767-12.349 7.225-13.029 7.229-17.268 7.255-21.536 7.285-25.23 7.285-30.338 7.285-39.49 8.55-39.49 19.822-39.49 25.169-39.498 49.687-39.491 53.735-39.49 53.849-39.475 53.956-39.444 54.065L-37.071 62.486C-36.98 62.811-37.024 63.159-37.194 63.45L-42.524 72.581C-43.004 73.403-44.193 73.403-44.673 72.581L-50.003 63.45C-50.173 63.159-50.218 62.811-50.126 62.486L-47.756 54.074C-47.724 53.959-47.708 53.846-47.709 53.727-47.739 51.431-48.044 27.038-47.707 19.664-47.294 10.625-44.484 7.13-41.952 4.81-38.16 1.333-33.082 .366-23.464 .174-20.706 .12-17.098 .03-13.223 0-12.528-.005-11.971-.576-11.986-1.271L-14.105-100.057C-14.12-100.754-13.559-101.328-12.862-101.328H-.362C.336-101.328 .897-100.754 .882-100.057L-1.237-1.271C-1.252-.576-.695-.005 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,387.7719,326.52455)" d="M0 0C-5.571-1.627-16.288-3.508-25.769 2.063-33.797 6.78-56.65 13.145-65.299 11.448-65.614 11.386-65.843 11.12-65.879 10.801-65.973 9.971-66.061 8.886-66.167 7.675-66.19 7.415-66.079 7.16-65.868 7.006-62.866 4.812-40.402-11.19-23.814-11.19-13.609-11.19-4.078-4.981 .672-1.303 1.326-.797 .793 .232 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,407.2362,299.80226)" d="M0 0C-3.602-3.829-9.207-7.26-23.167-7.114-40.618-6.93-49.928-2.973-56.873-1.78-63.736-.601-76.489-1.45-84.87-7.926-85.056-8.069-85.164-8.294-85.162-8.529-85.149-9.613-85.185-11.315-85.212-12.389-85.225-12.88-84.77-13.251-84.293-13.133-80.085-12.095-62.569-8.55-46.352-16.751-28.147-25.958-11.856-15.901-11.189-15.481-11.174-15.472-11.165-15.466-11.152-15.456-10.737-15.151-2.303-8.88 1.215-.837 1.551-.069 .574 .61 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,420.0642,255.01172)" d="M0 0C-3.944-9.063-7.743-19.981-24.2-26.089-33.94-29.807-50.036-30.102-50.036-30.102-50.036-30.102-71.44-30.315-79.946-33.626-85.772-35.894-94.679-41.291-98.011-45.611-98.121-45.754-98.17-45.935-98.16-46.115-98.123-46.796-98.094-47.372-98.067-47.988-98.041-48.584-97.361-48.918-96.883-48.562-93.309-45.901-80.869-38.688-54.613-42.377-17.872-47.538-9.536-30.213-7.206-27.391-5.097-24.837-1.088-15.664 1.423-.428 1.566 .438 .35 .805 0 0" fill="#F9834E"/>
      <path transform="matrix(1,0,0,-1,323.6358,296.20094)" d="M0 0C5.673 7.195 13.395 14.296 28.623 15.378 42.348 16.354 73.256 19.79 83.915 31.758 88.441 36.839 99.218 52.116 99.986 74.87 100.015 75.734 98.792 75.956 98.526 75.134 94.863 63.823 88.396 44.722 74.144 38.154 57.759 30.604 40.795 30.136 29.993 29.025 23.398 28.346 13.916 26.792 6.262 22.666 1.342 20.014-2.123 15.502-3.513 10.379-3.543 10.268-3.547 10.153-3.526 10.04-2.92 6.804-2.475 3.164-2.205 .643-2.087-.46-.687-.871 0 0" fill="#F9834E"/>
    </svg>
  );
}

function StickerTabMinhasIcon({ className = "" }: { className?: string }) {
  // O clipPath precisa de id único por instância (o ":" do useId não
  // vale dentro de url(#...), então é removido).
  const clipId = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      {/* Estrela laranja da imagem anexada, sem a auréola: faixa
          azul-petróleo na diagonal e o tridente oficial em branco. */}
      <defs>
        <clipPath id={clipId}>
          <polygon points="50,2 61.5,34.2 95.6,35.2 68.5,56 78.2,88.8 50,69.5 21.8,88.8 31.5,56 4.4,35.2 38.5,34.2" />
        </clipPath>
      </defs>
      <polygon
        points="50,2 61.5,34.2 95.6,35.2 68.5,56 78.2,88.8 50,69.5 21.8,88.8 31.5,56 4.4,35.2 38.5,34.2"
        fill="#F9834E"
      />
      <g clipPath={`url(#${clipId})`}>
        <rect x="-30" y="37" width="160" height="26" fill="#28799F" transform="rotate(-30 50 50)" />
      </g>
      <g transform="rotate(-30 50 50)">
        <svg x="35" y="37" width="30" height="25" viewBox="164 158 266 220">
          <path transform="matrix(1,0,0,-1,297.6401,169.2384)" d="M0 0C18.834 0 34.103-3.486 34.103-7.785 34.103-12.085 18.834-15.57 0-15.57-18.834-15.57-34.102-12.085-34.102-7.785-34.102-3.486-18.834 0 0 0M0-18.264C27.809-18.264 50.352-13.572 50.352-7.785 50.352-1.998 27.809 2.693 0 2.693-27.809 2.693-50.352-1.998-50.352-7.785-50.352-13.572-27.809-18.264 0-18.264" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,272.8073,315.07679)" d="M0 0C-8.649 1.698-31.502-4.668-39.53-9.385-49.011-14.956-59.728-13.075-65.299-11.448-66.092-11.216-66.625-12.244-65.971-12.75-61.221-16.429-51.69-22.638-41.485-22.638-24.897-22.638-2.433-6.635 .569-4.442 .78-4.287 .891-4.033 .868-3.772 .762-2.562 .673-1.476 .58-.647 .544-.328 .315-.062 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,234.3961,316.5537)" d="M0 0C16.217 8.201 33.733 4.657 37.941 3.618 38.418 3.501 38.873 3.871 38.86 4.363 38.833 5.436 38.797 7.138 38.81 8.222 38.812 8.457 38.704 8.682 38.518 8.826 30.137 15.301 17.384 16.15 10.521 14.971 3.576 13.778-5.734 9.821-23.185 9.638-37.145 9.492-42.75 12.922-46.352 16.751-46.926 17.362-47.903 16.682-47.567 15.915-44.049 7.872-35.615 1.601-35.201 1.296-35.187 1.286-35.178 1.28-35.163 1.271-34.496 .85-18.205-9.207 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,229.8289,297.3883)" d="M0 0C26.256 3.689 38.696-3.524 42.27-6.185 42.748-6.542 43.428-6.207 43.454-5.612 43.481-4.995 43.51-4.419 43.547-3.739 43.557-3.559 43.508-3.377 43.398-3.234 40.066 1.086 31.159 6.482 25.333 8.75 16.827 12.062-4.577 12.275-4.577 12.275-4.577 12.275-20.673 12.569-30.413 16.288-46.869 22.395-50.669 33.313-54.613 42.377-54.963 43.182-56.179 42.815-56.036 41.948-53.525 26.713-49.516 17.539-47.407 14.985-45.077 12.163-36.741-5.162 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,265.3827,273.53529)" d="M0 0C-7.655 4.126-17.136 5.68-23.731 6.359-34.533 7.47-51.498 7.939-67.882 15.489-82.134 22.056-88.601 41.157-92.264 52.468-92.531 53.29-93.753 53.069-93.724 52.204-92.956 29.45-82.179 14.173-77.653 9.092-66.994-2.876-36.086-6.312-22.361-7.287-7.133-8.37 .589-15.47 6.262-22.666 6.948-23.536 8.349-23.125 8.467-22.023 8.737-19.502 9.182-15.862 9.787-12.626 9.808-12.513 9.804-12.398 9.774-12.287 8.384-7.163 4.92-2.652 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,304.2517,270.54176)" d="M0 0C3.875 .03 7.483 .12 10.241 .174 19.858 .366 24.937 1.333 28.729 4.81 31.261 7.13 34.071 10.625 34.484 19.664 34.821 27.038 34.516 51.431 34.486 53.727 34.485 53.846 34.5 53.959 34.533 54.074L36.903 62.486C36.994 62.811 36.95 63.159 36.78 63.45L31.45 72.581C30.97 73.403 29.781 73.403 29.301 72.581L23.971 63.45C23.801 63.159 23.757 62.811 23.848 62.486L26.221 54.065C26.251 53.956 26.267 53.849 26.267 53.735 26.274 49.687 26.267 25.169 26.267 19.822 26.267 8.55 17.115 7.285 12.007 7.285 8.313 7.285 4.045 7.255-.194 7.229-.874 7.225-1.431 7.767-1.445 8.446L-2.499 57.576C-2.502 57.7-2.486 57.823-2.452 57.942L-.085 66.301C.007 66.626-.037 66.975-.208 67.267L-5.537 76.397C-6.017 77.22-7.206 77.22-7.686 76.397L-13.015 67.267C-13.186 66.975-13.23 66.626-13.138 66.301L-10.771 57.942C-10.737 57.823-10.721 57.7-10.724 57.576L-11.778 8.446C-11.793 7.767-12.349 7.225-13.029 7.229-17.268 7.255-21.536 7.285-25.23 7.285-30.338 7.285-39.49 8.55-39.49 19.822-39.49 25.169-39.498 49.687-39.491 53.735-39.49 53.849-39.475 53.956-39.444 54.065L-37.071 62.486C-36.98 62.811-37.024 63.159-37.194 63.45L-42.524 72.581C-43.004 73.403-44.193 73.403-44.673 72.581L-50.003 63.45C-50.173 63.159-50.218 62.811-50.126 62.486L-47.756 54.074C-47.724 53.959-47.708 53.846-47.709 53.727-47.739 51.431-48.044 27.038-47.707 19.664-47.294 10.625-44.484 7.13-41.952 4.81-38.16 1.333-33.082 .366-23.464 .174-20.706 .12-17.098 .03-13.223 0-12.528-.005-11.971-.576-11.986-1.271L-14.105-100.057C-14.12-100.754-13.559-101.328-12.862-101.328H-.362C.336-101.328 .897-100.754 .882-100.057L-1.237-1.271C-1.252-.576-.695-.005 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,387.7719,326.52455)" d="M0 0C-5.571-1.627-16.288-3.508-25.769 2.063-33.797 6.78-56.65 13.145-65.299 11.448-65.614 11.386-65.843 11.12-65.879 10.801-65.973 9.971-66.061 8.886-66.167 7.675-66.19 7.415-66.079 7.16-65.868 7.006-62.866 4.812-40.402-11.19-23.814-11.19-13.609-11.19-4.078-4.981 .672-1.303 1.326-.797 .793 .232 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,407.2362,299.80226)" d="M0 0C-3.602-3.829-9.207-7.26-23.167-7.114-40.618-6.93-49.928-2.973-56.873-1.78-63.736-.601-76.489-1.45-84.87-7.926-85.056-8.069-85.164-8.294-85.162-8.529-85.149-9.613-85.185-11.315-85.212-12.389-85.225-12.88-84.77-13.251-84.293-13.133-80.085-12.095-62.569-8.55-46.352-16.751-28.147-25.958-11.856-15.901-11.189-15.481-11.174-15.472-11.165-15.466-11.152-15.456-10.737-15.151-2.303-8.88 1.215-.837 1.551-.069 .574 .61 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,420.0642,255.01172)" d="M0 0C-3.944-9.063-7.743-19.981-24.2-26.089-33.94-29.807-50.036-30.102-50.036-30.102-50.036-30.102-71.44-30.315-79.946-33.626-85.772-35.894-94.679-41.291-98.011-45.611-98.121-45.754-98.17-45.935-98.16-46.115-98.123-46.796-98.094-47.372-98.067-47.988-98.041-48.584-97.361-48.918-96.883-48.562-93.309-45.901-80.869-38.688-54.613-42.377-17.872-47.538-9.536-30.213-7.206-27.391-5.097-24.837-1.088-15.664 1.423-.428 1.566 .438 .35 .805 0 0" fill="#ffffff"/>
          <path transform="matrix(1,0,0,-1,323.6358,296.20094)" d="M0 0C5.673 7.195 13.395 14.296 28.623 15.378 42.348 16.354 73.256 19.79 83.915 31.758 88.441 36.839 99.218 52.116 99.986 74.87 100.015 75.734 98.792 75.956 98.526 75.134 94.863 63.823 88.396 44.722 74.144 38.154 57.759 30.604 40.795 30.136 29.993 29.025 23.398 28.346 13.916 26.792 6.262 22.666 1.342 20.014-2.123 15.502-3.513 10.379-3.543 10.268-3.547 10.153-3.526 10.04-2.92 6.804-2.475 3.164-2.205 .643-2.087-.46-.687-.871 0 0" fill="#ffffff"/>
        </svg>
      </g>
    </svg>
  );
}

function StickerTabFavoritasIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 121 100" className={className} aria-hidden="true">
      {/* Coração vermelho da imagem nova anexada pelo Felipe (só o
          coração, sem fundo): as duas espirais do manual, traçadas do
          arquivo original — contorno externo + interior em fill-rule
          evenodd — na cor vermelha da imagem (#FD0100). */}
      <path d="M31.19,1.97 L28.23,2.22 L23.29,3.39 L20.62,4.44 L17.23,6.2 L12.86,9.4 L9.84,12.44 L7.05,16.38 L5.08,20.19 L3.67,24.0 L2.79,27.24 L2.08,31.47 L1.93,33.73 L2.08,39.37 L3.39,45.86 L5.56,51.5 L7.9,55.45 L11.25,59.82 L14.48,63.06 L17.33,65.46 L23.01,69.44 L43.74,81.37 L49.81,85.57 L53.82,89.01 L57.2,92.68 L59.85,96.63 L62.06,101.56 L62.36,101.75 L64.79,96.63 L66.73,93.63 L68.78,91.13 L73.78,86.41 L76.74,84.19 L83.37,79.96 L97.47,72.12 L103.26,68.59 L109.46,63.97 L113.2,60.38 L115.16,58.13 L117.39,55.03 L119.72,50.79 L121.47,46.28 L122.63,41.35 L123.07,37.12 L123.07,33.73 L122.77,30.49 L121.61,24.99 L119.44,19.21 L116.82,14.69 L114.89,12.15 L112.14,9.41 L109.36,7.22 L105.94,5.14 L103.26,3.95 L99.73,2.82 L94.09,1.94 L89.29,2.08 L84.5,2.96 L79.85,4.64 L77.31,5.92 L74.87,7.5 L71.1,10.82 L67.55,15.54 L65.3,19.91 L63.75,24.28 L62.5,30.47 L61.4,24.85 L59.29,18.92 L56.72,14.37 L54.52,11.59 L52.06,9.13 L49.71,7.22 L47.69,5.92 L43.18,3.81 L37.82,2.37 L33.87,1.93 L31.19,1.97 Z M32.11,12.44 L35.56,12.52 L38.53,13.12 L41.35,14.09 L44.87,16.18 L47.47,18.64 L49.83,22.03 L51.38,25.41 L52.54,29.5 L52.98,32.46 L53.11,36.55 L52.23,41.21 L51.04,44.03 L49.31,46.28 L47.55,47.45 L45.44,48.17 L42.19,48.47 L39.09,48.03 L36.55,47.29 L34.29,46.25 L32.46,45.08 L30.49,43.39 L28.63,40.92 L27.5,38.53 L27.03,36.41 L27.05,32.88 L27.5,30.77 L28.2,29.22 L28.94,28.16 L30.35,26.94 L31.76,26.37 L33.87,26.06 L36.47,26.68 L38.45,28.09 L39.69,29.92 L40.67,32.46 L41.26,35.85 L41.33,38.53 L41.91,38.73 L44.03,38.64 L45.07,34.72 L45.21,30.35 L44.75,28.09 L43.99,26.12 L42.92,24.28 L41.91,23.09 L39.65,21.29 L36.41,19.88 L34.58,19.56 L30.63,19.74 L27.24,20.86 L24.42,22.81 L22.28,25.41 L21.01,27.95 L19.85,32.46 L19.7,34.44 L19.85,38.1 L20.31,40.36 L21.16,42.9 L22.99,46.28 L26.05,49.95 L30.21,53.08 L35.0,55.33 L40.5,56.63 L45.01,56.79 L48.68,56.18 L52.06,54.92 L54.81,53.05 L57.42,50.27 L59.64,46.56 L61.4,41.91 L62.5,36.41 L62.67,36.55 L63.32,40.78 L64.31,44.17 L65.57,46.99 L67.13,49.67 L70.22,53.05 L72.23,54.49 L75.33,55.9 L77.73,56.49 L80.69,56.79 L84.08,56.63 L87.6,56.04 L91.13,54.91 L94.51,53.22 L97.19,51.42 L99.73,49.17 L102.58,45.44 L103.7,43.18 L104.55,40.78 L105.3,36.97 L105.15,32.46 L103.99,27.95 L102.72,25.41 L101.91,24.28 L99.59,22.0 L97.62,20.8 L95.64,20.03 L93.24,19.56 L89.44,19.71 L86.47,20.65 L83.9,22.31 L82.08,24.28 L80.67,26.82 L79.93,29.36 L79.65,32.18 L80.07,35.56 L80.88,38.53 L81.26,38.73 L83.51,38.71 L83.72,38.38 L83.88,34.58 L84.48,32.04 L85.6,29.36 L86.9,27.74 L88.59,26.64 L90.14,26.19 L93.24,26.34 L95.08,27.22 L96.41,28.51 L96.95,29.5 L97.64,31.47 L97.97,33.31 L97.97,36.69 L97.78,37.68 L96.59,40.5 L95.22,42.54 L92.58,45.01 L89.29,46.95 L86.05,48.03 L82.67,48.47 L79.71,48.17 L77.17,47.3 L74.99,45.58 L73.46,43.04 L72.77,41.21 L72.17,38.67 L71.88,33.87 L72.46,29.36 L73.61,25.27 L75.59,21.32 L77.73,18.47 L80.09,16.24 L83.09,14.4 L86.47,13.12 L90.99,12.37 L95.78,12.8 L100.15,14.25 L103.44,16.24 L105.72,18.36 L108.08,21.6 L110.05,25.55 L110.9,28.23 L111.63,32.32 L111.79,35.42 L111.49,39.09 L110.75,42.62 L109.63,46.0 L108.07,49.24 L106.1,52.35 L103.68,55.38 L98.88,59.88 L95.36,62.53 L79.67,73.08 L75.47,76.4 L71.74,79.85 L69.07,82.81 L66.14,86.9 L64.37,90.0 L62.36,94.99 L62.05,94.65 L60.69,90.71 L59.14,87.74 L56.64,84.08 L53.47,80.34 L50.09,77.1 L45.33,73.22 L41.21,70.23 L30.35,63.09 L24.36,58.41 L21.4,55.45 L18.61,51.92 L16.95,49.31 L14.95,44.87 L13.65,40.08 L13.21,36.55 L13.21,34.15 L13.51,31.05 L14.25,27.81 L15.37,24.56 L16.56,22.17 L17.94,20.01 L19.63,18.01 L23.29,15.09 L27.53,13.26 L30.77,12.52 L32.11,12.44 Z" fill="#FD0100" fillRule="evenodd" />
    </svg>
  );
}

function StickerTabGiphyIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* Moldura de GIF com o play em laranja, no mesmo traço dos
          ícones da janela de mídia. */}
      <rect x="2.5" y="5" width="19" height="14" rx="4" />
      <path d="M10.2 9.3v5.4c0 .8.9 1.3 1.6.9l4.4-2.7c.6-.4.6-1.4 0-1.8l-4.4-2.7c-.7-.4-1.6.1-1.6.9Z" fill="#F9834E" stroke="none" />
    </svg>
  );
}

function MediaFileIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* Folha com a dobra em laranja e as linhas de texto como a onda do manual. */}
      <path d="M13 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9A1.5 1.5 0 0 0 18 19.5V8L13 3Z" />
      <path d="M13 3 18 8h-5V3Z" fill="#F9834E" stroke="none" />
      <path d="M8.5 13.2c1.2-1.2 2.4 1.2 3.6 0s2.4 1.2 3.4 0" />
      <path d="M8.5 17c1.2-1.2 2.4 1.2 3.6 0s2.4 1.2 3.4 0" />
    </svg>
  );
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Player da mensagem de áudio: tocar/pausar, barra de progresso (toque
 * para pular) e duração. A duração exata vem decodificando o blob — o
 * WebM do gravador nem sempre traz a duração no cabeçalho; sem ela, vale
 * o que o <audio> ler dos metadados, ou "--:--".
 */
function AudioMessagePlayer({ src, mine }: { src: string | null; mine: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    if (!src || duration !== null) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(src);
        const buffer = await response.arrayBuffer();
        const Ctx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        try {
          const decoded = await ctx.decodeAudioData(buffer);
          if (!cancelled && Number.isFinite(decoded.duration)) {
            setDuration(decoded.duration);
          }
        } finally {
          void ctx.close().catch(() => undefined);
        }
      } catch {
        // Sem duração exata: o <audio> mostra o que tiver nos metadados.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [src, duration]);

  function toggle() {
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }

  function seek(clientX: number) {
    const audio = audioRef.current;
    const bar = barRef.current;
    if (!audio || !bar || duration === null || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    audio.currentTime = ratio * duration;
    setCurrent(audio.currentTime);
  }

  if (!src) {
    return (
      <span className="flex items-center gap-2 py-1 text-xs font-bold text-tinta/60">
        <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando áudio…
      </span>
    );
  }
  const progress = duration && duration > 0 ? Math.min(current / duration, 1) : 0;
  return (
    <span className="flex min-w-0 items-center gap-2 py-1">
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pausar áudio" : "Ouvir áudio"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sol text-base text-white transition hover:-translate-y-0.5"
      >
        {playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
      </button>
      <span
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label="Progresso do áudio"
        aria-valuemin={0}
        aria-valuemax={duration === null ? 0 : Math.round(duration)}
        aria-valuenow={Math.round(current)}
        onClick={(event) => seek(event.clientX)}
        onKeyDown={(event) => {
          const audio = audioRef.current;
          if (!audio || duration === null) return;
          if (event.key === "ArrowRight") audio.currentTime = Math.min(duration, audio.currentTime + 5);
          if (event.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 5);
        }}
        className="relative h-2 min-w-0 flex-1 cursor-pointer rounded-full bg-tinta/15"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-sol"
          style={{ width: `${progress * 100}%` }}
        />
      </span>
      <span
        className={`shrink-0 text-xs font-bold tabular-nums ${
          mine ? "text-creme/80" : "text-tinta/60"
        }`}
      >
        {formatAudioTime(current)} / {duration !== null ? formatAudioTime(duration) : "--:--"}
      </span>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={() => {
          const audio = audioRef.current;
          if (audio) setCurrent(audio.currentTime);
        }}
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration)) {
            setDuration((current) => current ?? audio.duration);
          }
        }}
        className="hidden"
      />
    </span>
  );
}

export default function ChatPanel({
  currentUserId,
  initialUserId,
  initialConversationId,
}: {
  currentUserId: number;
  initialUserId?: number | null;
  initialConversationId?: number | null;
}) {
  const router = useRouter();
  const [people, setPeople] = useState<Person[]>([]);
  // A própria pessoa logada (a lista de pessoas exclui quem está logado):
  // alimenta o avatar de "Você" nos resultados da busca.
  const [myPerson, setMyPerson] = useState<Person | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  // A lista de conversas não espera mais as pessoas (só o seletor de
  // nova conversa precisa delas); este estado alimenta o "Carregando
  // pessoas…" do seletor enquanto elas não chegam.
  const [peopleLoading, setPeopleLoading] = useState(true);
  // Erros separados: falha nas conversas nunca esconde a busca de pessoas,
  // e falha nas pessoas nunca finge que não há ninguém cadastrado.
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Só administradores do site podem criar grupos (vem da lista).
  const [isSiteAdmin, setIsSiteAdmin] = useState(false);
  // Texto de explicação: some para sempre depois da primeira mensagem
  // enviada ou recebida nesta conta/aparelho.
  const [introSeen, setIntroSeen] = useState<boolean>(() => readIntroSeen(currentUserId));
  // Seletor de "Nova conversa": busca por nome + filtro por instrumento.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [instrumentFilter, setInstrumentFilter] = useState("all");

  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);

  // A janelinha global (ChatPopups) lê este sessionStorage para não abrir
  // janelinha da conversa que já está aberta aqui — a URL (?conversa=) é
  // a reserva quando o armazenamento não está disponível.
  useEffect(() => {
    try {
      if (activeConversationId === null) {
        window.sessionStorage.removeItem(OPEN_CONVERSATION_KEY);
      } else {
        window.sessionStorage.setItem(
          OPEN_CONVERSATION_KEY,
          String(activeConversationId),
        );
      }
    } catch {
      // Sem armazenamento: a janelinha usa a URL como reserva.
    }
    return () => {
      try {
        window.sessionStorage.removeItem(OPEN_CONVERSATION_KEY);
      } catch {
        // Sem armazenamento: nada para limpar.
      }
    };
  }, [activeConversationId]);
  const [activePerson, setActivePerson] = useState<Person | null>(null);
  /** Grupo aberto (null = conversa direta ou nenhuma conversa). */
  const [activeGroup, setActiveGroup] = useState<GroupInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // Menção com @ no grupo aberto: o "@..." digitado (posição + consulta)
  // e qual candidato está destacado no teclado. Só em grupos — na
  // conversa direta não há lista, pois só há uma pessoa do outro lado.
  const [mentionQuery, setMentionQuery] = useState<{
    start: number;
    query: string;
  } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  /** Participantes do grupo que batem com o que vem depois do @. */
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery || !activeGroup) return [] as Person[];
    return filterMentionCandidates(
      activeGroup.members,
      mentionQuery.query,
      currentUserId,
    );
  }, [mentionQuery, activeGroup, currentUserId]);
  const mentionOpen = mentionQuery !== null && activeGroup !== null;
  // Busca por texto dentro da conversa aberta (com destaque e pulo).
  // Ela vive dentro da janela de mídia (um só botão no cabeçalho abre
  // a janela); o cabeçalho da conversa não tem mais botão de busca.
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState("");
  const [threadSearchIndex, setThreadSearchIndex] = useState(0);
  const [threadSearchFocusId, setThreadSearchFocusId] = useState<number | null>(null);
  // Modal "Ver como lista" da busca (estilo Telegram): tela cheia com os
  // achados. Fecha voltando para a janela de mídia ou para a conversa.
  const [searchListOpen, setSearchListOpen] = useState(false);
  // Mídia da conversa separada por tipo (fotos, vídeos, figurinhas, arquivos).
  const [mediaOpen, setMediaOpen] = useState(false);
  // Chamada de vídeo (Jitsi Meet gratuito): a chamada ativa da conversa
  // aberta (para o botão, o aviso e o convite) e o modal com a sala quando
  // estou dentro dela. O ref espelha o estado para os intervalos e para o
  // sair da chamada não ler um valor antigo.
  const [activeCall, setActiveCall] = useState<ActiveVideoCall | null>(null);
  const activeCallRef = useRef<ActiveVideoCall | null>(null);
  const [videoCall, setVideoCall] = useState<{ room: string; callId: number } | null>(null);
  const videoCallRef = useRef<{ room: string; callId: number } | null>(null);
  const [videoCallBusy, setVideoCallBusy] = useState(false);
  const [videoCallError, setVideoCallError] = useState<string | null>(null);
  // Chamada que acabou com gravação: mostra o painel pós-reunião.
  const [endedCall, setEndedCall] = useState<{
    callId: number;
    conversationId: number;
    title: string;
    ended: CallEndedInfo;
    participantNames: string[];
  } | null>(null);
  const [myDisplayName, setMyDisplayName] = useState("Você");
  // Janela maximizada: ocupa o canvas todo (tela cheia); o mesmo botão
  // (ou Esc) volta ao tamanho normal.
  const [maximized, setMaximized] = useState(false);
  // Referência do painel para medir a altura real da janela (ver o efeito
  // de ajuste logo abaixo de `fixedMode`).
  const panelRef = useRef<HTMLDivElement | null>(null);
  // True depois da primeira medição: só então a rolagem da página é
  // travada, para nunca prender a página com a altura antiga.
  const [panelFitted, setPanelFitted] = useState(false);
  const [mediaTab, setMediaTab] = useState<"photo" | "video" | "sticker" | "file">("photo");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiSearch, setEmojiSearch] = useState("");
  const [emojiTab, setEmojiTab] = useState<"emojis" | "bloco">("emojis");
  /** Painel próprio de figurinhas (botão 🔱 no compositor). */
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerSearch, setStickerSearch] = useState("");
  /** Aba do painel: figurinhas do bloco, biblioteca pessoal, favoritas ou Giphy. */
  const [stickerTab, setStickerTab] = useState<"bloco" | "minhas" | "favoritas" | "giphy">("bloco");
  /** Biblioteca pessoal: vive no IndexedDB deste aparelho, nunca no servidor. */
  const [personalStickers, setPersonalStickers] = useState<PersonalSticker[]>([]);
  /** Favoritas deste aparelho (localStorage): nunca viajam ao outro lado. */
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => listFavorites());
  /** Figurinha recebida (anexo) sendo favoritada — o hash leva um instante. */
  const [favoriteBusy, setFavoriteBusy] = useState<string | null>(null);
  /** Chave de favorita de cada figurinha recebida como anexo, por mensagem. */
  const [attachmentFavKeys, setAttachmentFavKeys] = useState<Record<number, string>>({});
  /** Giphy: busca em português, com prévia animada e envio como figurinha. */
  const [giphyQuery, setGiphyQuery] = useState("");
  const [giphyResults, setGiphyResults] = useState<GiphyStickerResult[]>([]);
  const [giphyTotal, setGiphyTotal] = useState(0);
  const [giphyLoading, setGiphyLoading] = useState(false);
  const [giphyLoaded, setGiphyLoaded] = useState(false);
  const [giphyConfigured, setGiphyConfigured] = useState<boolean | null>(null);
  const [giphyError, setGiphyError] = useState<string | null>(null);
  const [giphySendingId, setGiphySendingId] = useState<string | null>(null);
  const [personalUrls, setPersonalUrls] = useState<Record<string, string>>({});
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalNote, setPersonalNote] = useState<string | null>(null);
  /**
   * Sincronização entre aparelhos: o servidor é só uma caixa de correio
   * temporária (no máximo 7 dias). `syncStatus` diz se há pacote esperando;
   * `syncedKeys` diz quais figurinhas locais já viajaram (ou chegaram).
   */
  const [syncStatus, setSyncStatus] = useState<StickerSyncStatus | null>(null);
  const [syncedKeys, setSyncedKeys] = useState<Set<string>>(new Set());
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  /** Prévia da figurinha externa que está sendo importada. */
  const [importPreview, setImportPreview] = useState<{
    file: File;
    url: string;
    name: string;
  } | null>(null);
  const [importName, setImportName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savingReceivedId, setSavingReceivedId] = useState<number | null>(null);
  /** Foto escolhida para o criador de figurinhas (estilo WhatsApp). */
  const [creatorFile, setCreatorFile] = useState<File | null>(null);
  const stickerImportInputRef = useRef<HTMLInputElement>(null);
  const creatorInputRef = useRef<HTMLInputElement>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [reactionFor, setReactionFor] = useState<number | null>(null);
  /** Mensagem aguardando confirmação de apagar (modal). */
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reactionAnchor, setReactionAnchor] = useState<{ top: number; placeAbove: boolean } | null>(null);
  const [reactionFullOpen, setReactionFullOpen] = useState(false);
  const [reactionEmojiSearch, setReactionEmojiSearch] = useState("");
  const messageRefs = useRef(new Map<number, HTMLDivElement>());
  const tempIdRef = useRef(-1);
  const readInFlightRef = useRef(false);
  const pendingTextsRef = useRef(new Set<string>());

  /**
   * Marca como lida no servidor, mas só com a conversa aberta e a aba
   * visível — nunca por polling em segundo plano ou pela lista de conversas.
   */
  const markThreadRead = useCallback(async (conversationId: number) => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (readInFlightRef.current) return;
    readInFlightRef.current = true;
    try {
      await fetch(`/api/chat/conversations/${conversationId}/read`, {
        method: "POST",
        cache: "no-store",
      });
      // O servidor também limpa as notificações dessa conversa no sino.
      window.dispatchEvent(new Event("bsp:notifications-changed"));
    } catch {
      // Silencioso; o próximo ciclo tenta de novo.
    } finally {
      readInFlightRef.current = false;
    }
  }, []);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    url: string;
    kind: "photo" | "video" | "audio";
    /** Gravação de voz/vídeo (sem legenda: o envio usa só o arquivo). */
    recorded?: boolean;
  } | null>(null);
  // Gravação de voz/vídeo (MediaRecorder): a permissão só é pedida quando
  // a pessoa toca para gravar; o arquivo vai pelo mesmo upload cifrado em
  // pedaços de foto/vídeo, com prévia antes de enviar.
  const [recording, setRecording] = useState<{
    mode: "audio" | "video";
    elapsedSec: number;
    stream: MediaStream;
  } | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordCancelledRef = useRef(false);
  const livePreviewRef = useRef<HTMLVideoElement | null>(null);

  // Stream ao vivo da câmera enquanto grava vídeo. O estado `recording`
  // muda de identidade a cada tick do cronômetro (elapsedSec), então ele
  // não pode ser dependência do efeito: antes, a cada segundo o cleanup
  // soltava o srcObject e o efeito religava o stream, e a prévia piscava
  // preta no celular. O stream é estável durante a gravação, então a
  // prévia é ligada uma só vez e só é solta quando a gravação termina.
  const liveStream = recording?.mode === "video" ? recording.stream : null;
  useEffect(() => {
    const el = livePreviewRef.current;
    if (!el || !liveStream) return;
    if (el.srcObject !== liveStream) el.srcObject = liveStream;
    void el.play().catch(() => undefined);
    return () => {
      if (el.srcObject === liveStream) el.srcObject = null;
    };
  }, [liveStream]);

  // Ao sair da página no meio de uma gravação, solta microfone/câmera.
  useEffect(() => {
    return () => {
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Já parado: nada para fazer.
        }
      }
      const stream = recordStreamRef.current;
      if (stream) for (const track of stream.getTracks()) track.stop();
    };
  }, []);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<ChatMessage | null>(null);
  const [savedPickerOpen, setSavedPickerOpen] = useState(false);
  const [savedArrangements, setSavedArrangements] = useState<SavedArrangement[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [arrangementShare, setArrangementShare] = useState<ArrangementShare | null>(null);
  const [arrangementLoading, setArrangementLoading] = useState(false);
  const [arrangementPlaying, setArrangementPlaying] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const arrangementStopRef = useRef<(() => void) | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);
  // Polling adaptativo: última recarga completa e nº do ciclo (o ciclo de
  // chaves e o de chamadas espaçam quando parado — ver pollTick).
  const lastFullReloadRef = useRef(0);
  const pollTickRef = useRef(0);
  const pollerRef = useRef<ReturnType<typeof createAdaptivePoller> | null>(null);
  // Quem está digitando na conversa aberta (via presença do Ably).
  const [typingUserIds, setTypingUserIds] = useState<number[]>([]);
  const activeIdRef = useRef<number | null>(null);
  // Espelho do grupo aberto para os envios (que leem refs, não estado).
  const activeGroupRef = useRef<GroupInfo | null>(null);
  // --- Criptografia de ponta a ponta + histórico local ---
  // Identidade deste aparelho (null = sem WebCrypto/armazenamento: o chat
  // segue sem cifra, legado, e a interface avisa).
  const identityRef = useRef<ChatIdentity | null>(null);
  const [identityReady, setIdentityReady] = useState(false);
  // Conversas com chave neste aparelho (dá para cifrar/decifrar).
  const [e2eeByConv, setE2eeByConv] = useState<Record<number, boolean>>({});
  const e2eeByConvRef = useRef<Record<number, boolean>>({});
  // Aviso quando uma mensagem precisou ir sem criptografia.
  const [cryptoNotice, setCryptoNotice] = useState<string | null>(null);
  // Anexos cifrados já decifrados: attachmentId -> URL de blob local.
  const [decryptedUrls, setDecryptedUrls] = useState<Record<number, string>>({});
  const objectUrlsRef = useRef(new Map<number, string>());
  // Prévia decifrada da última mensagem de cada conversa (lista).
  const [previewTexts, setPreviewTexts] = useState<Record<number, string>>({});
  const previewForRef = useRef<Record<number, number>>({});
  // Criação de grupo (só admin do site) e gestão do grupo aberto.
  const [groupCreateOpen, setGroupCreateOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPhoto, setGroupPhoto] = useState<string | null>(null);
  const [groupPicked, setGroupPicked] = useState<number[]>([]);
  const [groupSearch, setGroupSearch] = useState("");
  const [groupCreating, setGroupCreating] = useState(false);
  const [groupCreateError, setGroupCreateError] = useState<string | null>(null);
  const [groupManageOpen, setGroupManageOpen] = useState(false);
  const [groupManageError, setGroupManageError] = useState<string | null>(null);
  const [groupBusy, setGroupBusy] = useState<string | null>(null);
  const [groupEditName, setGroupEditName] = useState("");
  const [groupAddSearch, setGroupAddSearch] = useState("");
  const groupPhotoInputRef = useRef<HTMLInputElement>(null);
  const groupManagePhotoInputRef = useRef<HTMLInputElement>(null);
  // Painel de backup e privacidade.
  const [backupOpen, setBackupOpen] = useState(false);
  // Aviso de backup da conta num aparelho novo: há backup na conta, mas
  // este aparelho ainda não tem chaves nem histórico.
  const [accountBackupBanner, setAccountBackupBanner] = useState(false);
  // Tempo até a última conversa pintar do armazenamento local.
  const [lastPaintMs, setLastPaintMs] = useState<number | null>(null);
  // Pedidos de chave já feitos nesta sessão (um por conversa).
  const keyRequestSentRef = useRef(new Set<number>());
  // Conversas cuja chave guardada neste aparelho NÃO abre as mensagens
  // (chave errada, criada aqui por engano ao abrir a conversa num
  // aparelho novo, antes do resgate existir). Enquanto a conversa está
  // aqui: a chave não é usada para enviar, não é repassada a pedidos e
  // nenhum envelope é ignorado — o resgate automático traz a chave
  // verdadeira e substitui esta. Some quando uma mensagem decifra.
  const suspectConvKeysRef = useRef(new Set<number>());
  // Trava do ciclo de envelopes/pedidos (não sobrepor o polling de 5 s).
  const keyCycleBusyRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialOpenedRef = useRef(false);
  // Última conversa refletida na URL (?conversa=<id>): o botão voltar
  // do celular e o voltar/avançar do navegador mudam a URL, e a prop
  // initialConversationId (lida no servidor) traz a mudança para cá.
  const urlConversationIdRef = useRef<number | null>(initialConversationId ?? null);
  // Listas espelhadas em refs para abrir uma conversa a partir da URL
  // (voltar/avançar) sem depender do estado do render.
  const conversationsRef = useRef<ConversationSummary[]>([]);
  const peopleRef = useRef<Person[]>([]);
  // Valores da URL na primeira montagem: o efeito inicial lê os refs
  // (não as props), para não rodar de novo a cada voltar/avançar.
  const initialConversationIdRef = useRef<number | null>(initialConversationId ?? null);
  const initialUserIdRef = useRef<number | null>(initialUserId ?? null);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    peopleRef.current = people;
  }, [people]);

  // Lista de pessoas (nome, naipe, foto): com centenas de pessoas o
  // JSON dela vira o maior custo do polling, e ela quase nunca muda —
  // por isso tem o próprio ciclo (5 min + abrir o seletor), separado
  // do ciclo de 5 s das conversas.
  // --- Criptografia de ponta a ponta (callbacks do componente) ---

  /** Garante a identidade deste aparelho (uma vez por sessão). */
  const ensureIdentity = useCallback(async (): Promise<ChatIdentity | null> => {
    if (identityRef.current) return identityRef.current;
    const identity = await loadChatIdentity();
    identityRef.current = identity;
    setIdentityReady(identity !== null);
    return identity;
  }, []);

  /**
   * Chave da conversa, se este aparelho já tem. Não cria: criar é papel
   * de prepareEncryption (só ao enviar — abrir a conversa nunca cria
   * chave, para não apagar o acesso às mensagens antigas). Usado para
   * decifrar o que chega e para saber se dá para decifrar.
   */
  const getConvKey = useCallback(
    async (conversationId: number): Promise<CryptoKey | null> => {
      return getConvKeyFromStore(conversationId);
    },
    [],
  );

  /** Marca a conversa como cifrável neste aparelho (painel de backup). */
  const markE2eeReady = useCallback((conversationId: number, ready: boolean) => {
    setE2eeByConv((previous) => {
      if (previous[conversationId] === ready) return previous;
      const next = { ...previous, [conversationId]: ready };
      e2eeByConvRef.current = next;
      return next;
    });
  }, []);

  /**
   * O texto de explicação some para sempre: guarda no aparelho, por
   * pessoa, e esconde na hora. Chamado ao enviar ou ao receber a
   * primeira mensagem — e o próprio histórico já carregado também some
   * com ele (ver showIntro), sem esperar o próximo envio.
   */
  const dismissIntro = useCallback(() => {
    writeIntroSeen(currentUserId);
    setIntroSeen(true);
  }, [currentUserId]);

  /**
   * Prepara a cifra de uma conversa (só ao ENVIAR — abrir a conversa
   * nunca cria chave): cria a chave se não existe, guarda no aparelho
   * e entrega envelopes para os aparelhos do outro lado (e para os
   * meus outros aparelhos). Devolve a chave, ou null quando não dá
   * para cifrar (sem identidade, sem chave porque o resgate ainda não
   * trouxe a verdadeira, ou o outro lado ainda não tem nenhum aparelho
   * com chave registrada — aí o envio cai para o legado, com aviso,
   * até a pessoa abrir o chat uma vez).
   */
  const prepareEncryption = useCallback(
    async (
      conversationId: number,
      otherUserId: number,
    ): Promise<CryptoKey | null> => {
      const identity = await ensureIdentity();
      if (!identity) return null;
      // Chave suspeita: este aparelho já viu mensagens cifradas que ela
      // não abre — então existe uma chave verdadeira noutro aparelho.
      // Não usar, não repassar e, principalmente, NÃO criar outra: uma
      // chave nova aqui apagaria o acesso às mensagens antigas. O
      // resgate automático já está correndo em segundo plano; sem a
      // chave, o envio cai para o legado com aviso, até ela chegar.
      if (suspectConvKeysRef.current.has(conversationId)) return null;
      let key = await getConvKeyFromStore(conversationId);
      let keyBase64: string | null = null;
      if (!key) {
        key = await generateConversationKey();
        keyBase64 = await storeConvKey(conversationId, key);
      } else {
        keyBase64 = await exportConversationKey(key);
      }
      const toOther = await envelopeConvKeyForUser(
        identity,
        conversationId,
        keyBase64,
        otherUserId,
        currentUserId,
      );
      // Meus outros aparelhos também precisam da chave para ler a
      // conversa neles (o aparelho atual já tem).
      await envelopeConvKeyForUser(
        identity,
        conversationId,
        keyBase64,
        currentUserId,
        currentUserId,
      );
      const ready = toOther > 0;
      markE2eeReady(conversationId, ready);
      return ready ? key : null;
    },
    [currentUserId, ensureIdentity, markE2eeReady],
  );

  /**
   * Prepara a cifra de um grupo: a mesma chave para todo mundo — cada
   * membro recebe a chave do grupo por envelope no próprio aparelho.
   * Quem entra depois não tem a chave das mensagens antigas: só lê o
   * que chega depois de entrar (e pede a chave atual com um pedido, que
   * qualquer membro com a chave responde). Sem nenhum aparelho
   * registrado no grupo, o envio cai para o legado, com aviso.
   */
  const prepareGroupEncryption = useCallback(
    async (conversationId: number, memberIds: number[]): Promise<CryptoKey | null> => {
      const identity = await ensureIdentity();
      if (!identity) return null;
      // Chave suspeita: mesma regra da direta — não usar, não repassar
      // e não criar outra enquanto o resgate não trouxer a verdadeira.
      if (suspectConvKeysRef.current.has(conversationId)) return null;
      let key = await getConvKeyFromStore(conversationId);
      let keyBase64: string | null = null;
      if (!key) {
        key = await generateConversationKey();
        keyBase64 = await storeConvKey(conversationId, key);
      } else {
        keyBase64 = await exportConversationKey(key);
      }
      let sent = 0;
      const recipients = [...new Set([...memberIds, currentUserId])];
      for (const recipientId of recipients) {
        sent += await envelopeConvKeyForUser(
          identity,
          conversationId,
          keyBase64,
          recipientId,
          currentUserId,
        );
      }
      const ready = sent > 0;
      markE2eeReady(conversationId, ready);
      return ready ? key : null;
    },
    [currentUserId, ensureIdentity, markE2eeReady],
  );

  /**
   * Cifra para a conversa aberta, direta ou grupo: os envios (texto,
   * foto, vídeo, figurinha pessoal, recado de estudo) chamam só este.
   */
  const prepareEncryptionFor = useCallback(
    async (conversationId: number): Promise<CryptoKey | null> => {
      const group = activeGroupRef.current;
      if (group && group.id === conversationId) {
        return prepareGroupEncryption(
          conversationId,
          group.members.map((member) => member.id),
        );
      }
      const summary = conversationsRef.current.find((item) => item.id === conversationId);
      if (summary?.kind === "group") {
        return prepareGroupEncryption(
          conversationId,
          summary.members.map((member) => member.id),
        );
      }
      // Direta: a outra pessoa (a aberta agora, ou a da lista).
      const otherId = activePerson?.id ?? summary?.other?.id ?? null;
      return otherId ? prepareEncryption(conversationId, otherId) : null;
    },
    [activePerson, prepareEncryption, prepareGroupEncryption],
  );

  /**
   * Baixa os envelopes endereçados a este aparelho e abre as chaves de
   * conversa que ainda não tenho — ou que tenho mas estão suspeitas (a
   * chave guardada não abre as mensagens: o envelope traz a verdadeira
   * e substitui a errada). Devolve as conversas que ganharam chave
   * agora (para decifrar de novo o que estava travado).
   */
  const fetchMyEnvelopes = useCallback(async (): Promise<number[]> => {
    const identity = identityRef.current;
    if (!identity) return [];
    let learned: number[] = [];
    try {
      const data = await fetchJson<{
        envelopes: { conversationId: number; envelope: string }[];
      }>(`/api/chat/keys/envelopes?deviceId=${encodeURIComponent(identity.deviceId)}`);
      for (const item of data.envelopes ?? []) {
        const hasKey = await getConvKeyFromStore(item.conversationId);
        // Com chave boa, o envelope é ignorado (a chave da conversa não
        // muda); com chave suspeita, o envelope é o resgate — aceita.
        if (hasKey && !suspectConvKeysRef.current.has(item.conversationId)) continue;
        let envelope: ChatKeyEnvelope;
        try {
          envelope = JSON.parse(item.envelope) as ChatKeyEnvelope;
        } catch {
          continue;
        }
        try {
          const keyBase64 = await unwrapConversationKey({
            envelope,
            recipientPrivateKey: identity.privateKey,
          });
          const key = await importConversationKey(keyBase64);
          convKeyMemory.set(item.conversationId, key);
          await saveStoredConversationKey({
            conversationId: item.conversationId,
            keyBase64,
            createdAtMs: Date.now(),
          });
          // A chave abriu o envelope: deixa de ser suspeita — o próximo
          // decifrar confirma, e o envio volta a usá-la.
          suspectConvKeysRef.current.delete(item.conversationId);
          learned = [...learned, item.conversationId];
          markE2eeReady(item.conversationId, true);
        } catch {
          // Envelope para outro aparelho com o mesmo id, ou corrompido.
        }
      }
    } catch {
      // Silencioso; o próximo ciclo tenta de novo.
    }
    return learned;
  }, [markE2eeReady]);

  /**
   * Responde aos pedidos de chave: envelope + apaga o pedido.
   *
   * Resgate automático: o pedido dos meus outros aparelhos (mesma
   * conta) é aprovado sozinho, sem eu precisar aprovar nada — o pedido
   * é da própria conta. O pedido do outro lado (ou de outro membro do
   * grupo) continua sendo atendido como antes, porque quem participa
   * da conversa já tem direito à chave dela. Quem não participa nem
   * aparece na lista (o servidor só lista pedidos das minhas
   * conversas), então um pedido de outra conta não chega aqui.
   * Nunca respondo com uma chave suspeita (não verificada) nem com o
   * meu próprio pedido.
   */
  const fulfillKeyRequests = useCallback(async (): Promise<void> => {
    const identity = identityRef.current;
    if (!identity || keyCycleBusyRef.current) return;
    keyCycleBusyRef.current = true;
    try {
      const data = await fetchJson<{
        requests: {
          id: number;
          conversationId: number;
          requesterUserId: number;
          requesterDeviceId: string;
          requesterPublicKeyJwk: string;
        }[];
      }>("/api/chat/keys/requests");
      for (const request of data.requests ?? []) {
        // Meu próprio pedido, visto por mim mesmo: não tenho a chave
        // (foi por isso que pedi); outro aparelho meu responde.
        if (request.requesterDeviceId === identity.deviceId) continue;
        // Chave suspeita (não abre as mensagens): não repasso uma
        // chave que pode estar errada. O aparelho que tem a chave
        // verdadeira responde; quando o resgate chegar aqui, a
        // suspeita some e volto a responder.
        if (suspectConvKeysRef.current.has(request.conversationId)) continue;
        const key = await getConvKeyFromStore(request.conversationId);
        if (!key) continue;
        let requesterPublicJwk: JsonWebKey;
        try {
          requesterPublicJwk = JSON.parse(request.requesterPublicKeyJwk) as JsonWebKey;
        } catch {
          continue;
        }
        try {
          const keyBase64 = await exportConversationKey(key);
          const envelope = await wrapConversationKey({
            conversationKeyBase64: keyBase64,
            senderPrivateKey: identity.privateKey,
            senderDeviceId: identity.deviceId,
            senderPublicJwk: identity.publicJwk,
            recipientPublicJwk: requesterPublicJwk,
          });
          await fetchJson("/api/chat/keys/envelopes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              conversationId: request.conversationId,
              recipientUserId: request.requesterUserId,
              recipientDeviceId: request.requesterDeviceId,
              envelope: JSON.stringify(envelope),
            }),
          });
          await fetch(`/api/chat/keys/requests?id=${request.id}`, {
            method: "DELETE",
            cache: "no-store",
          });
        } catch {
          // Tenta de novo no próximo ciclo.
        }
      }
    } catch {
      // Silencioso; o próximo ciclo tenta de novo.
    } finally {
      keyCycleBusyRef.current = false;
    }
  }, []);

  /** Um ciclo de chaves: pega envelopes novos e responde pedidos. */
  const runKeyCycle = useCallback(async (): Promise<number[]> => {
    const learned = await fetchMyEnvelopes();
    await fulfillKeyRequests();
    return learned;
  }, [fetchMyEnvelopes, fulfillKeyRequests]);

  /** Pede a chave de uma conversa (uma vez por conversa, por sessão). */
  const requestConvKey = useCallback(
    async (conversationId: number): Promise<void> => {
      const identity = identityRef.current;
      if (!identity || keyRequestSentRef.current.has(conversationId)) return;
      keyRequestSentRef.current.add(conversationId);
      try {
        await fetchJson("/api/chat/keys/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            deviceId: identity.deviceId,
            publicKeyJwk: JSON.stringify(identity.publicJwk),
          }),
        });
      } catch {
        // O próximo ciclo de polling tenta de novo via envelopes.
        keyRequestSentRef.current.delete(conversationId);
      }
    },
    [],
  );

  /**
   * Decifra uma mensagem vinda do servidor. Sem cifra, volta como está;
   * cifrada com chave, volta com o corpo claro; cifrada sem chave (ou
   * com chave que não abre), volta travada e PEDE A CHAVE sozinha: o
   * resgate automático busca a chave verdadeira nos outros aparelhos
   * da pessoa, sem ela precisar fazer nada. A mensagem nunca mostra o
   * base64 opaco. Uma mensagem que decifra prova que a chave guardada
   * é a verdadeira e tira a conversa da lista de suspeitas.
   */
  const decryptView = useCallback(
    async (view: ChatMessage): Promise<ChatMessage> => {
      if (view.deletedAt || !view.encrypted) return view;
      if (!isCiphertextPayload(view.body)) return { ...view, decryptionFailed: true };
      const key = await getConvKeyFromStore(view.conversationId);
      if (!key) {
        // Mensagem cifrada sem chave aqui: a chave verdadeira existe
        // noutro aparelho — marca a conversa como pendente de resgate
        // (para não criarem outra chave no lugar dela) e pede a chave.
        suspectConvKeysRef.current.add(view.conversationId);
        void requestConvKey(view.conversationId);
        return { ...view, body: "", decryptionFailed: true };
      }
      try {
        const plain = await decryptText(key, view.body);
        suspectConvKeysRef.current.delete(view.conversationId);
        return { ...view, body: plain };
      } catch {
        // A chave guardada não abre a mensagem: ou é uma chave errada
        // (criada aqui por engano), ou a mensagem está corrompida.
        // Marca como suspeita e pede a chave verdadeira — o resgate
        // traz o envelope e substitui a chave errada.
        suspectConvKeysRef.current.add(view.conversationId);
        void requestConvKey(view.conversationId);
        return { ...view, body: "", decryptionFailed: true };
      }
    },
    [requestConvKey],
  );

  const decryptViews = useCallback(
    async (views: ChatMessage[]): Promise<ChatMessage[]> => {
      const decrypted: ChatMessage[] = [];
      for (const view of views) decrypted.push(await decryptView(view));
      return decrypted;
    },
    [decryptView],
  );

  /**
   * Decifra de novo o fio aberto (depois de aprender uma chave nova):
   * as mensagens travadas passam a mostrar o conteúdo.
   */
  const redecryptThread = useCallback(
    async (conversationId: number): Promise<void> => {
      const current = messagesRef.current;
      if (current.length === 0) return;
      if (!current.some((item) => item.conversationId === conversationId && item.decryptionFailed)) {
        return;
      }
      const decrypted = await decryptViews(current);
      if (activeIdRef.current !== conversationId) return;
      messagesRef.current = decrypted;
      setMessages(decrypted);
      writeCaches(conversationId, decrypted);
    },
    [decryptViews],
  );

  /**
   * URL para mostrar um anexo: legível usa a URL do servidor; cifrado
   * usa o blob decifrado (do cache do aparelho, ou baixado + decifrado
   * uma vez e guardado para as próximas aberturas).
   */
  const resolveAttachmentUrl = useCallback(
    async (message: ChatMessage): Promise<string | null> => {
      const attachment = message.attachment;
      if (!attachment) return null;
      if (!attachment.encrypted) return attachment.url;
      const cachedUrl = objectUrlsRef.current.get(attachment.id);
      if (cachedUrl) return cachedUrl;
      const cached = await getCachedAttachmentBlob(attachment.id);
      if (cached?.blob) {
        const url = URL.createObjectURL(cached.blob);
        objectUrlsRef.current.set(attachment.id, url);
        return url;
      }
      const key = await getConvKeyFromStore(message.conversationId);
      if (!key) {
        void requestConvKey(message.conversationId);
        return null;
      }
      try {
        const response = await fetch(attachment.url, { cache: "no-store" });
        if (!response.ok) return null;
        const sealed = new Uint8Array(await response.arrayBuffer());
        const plain = await decryptBytes(key, sealed);
        const blob = new Blob([plain as BlobPart], { type: attachment.mimeType });
        await putCachedAttachmentBlob({
          attachmentId: attachment.id,
          mimeType: attachment.mimeType,
          fileName: attachment.fileName,
          blob,
        });
        const url = URL.createObjectURL(blob);
        objectUrlsRef.current.set(attachment.id, url);
        setDecryptedUrls((previous) => ({ ...previous, [attachment.id]: url }));
        return url;
      } catch {
        return null;
      }
    },
    [requestConvKey],
  );

  /** Bytes decifrados de um anexo (para salvar figurinha recebida). */
  const fetchAttachmentBlob = useCallback(
    async (message: ChatMessage): Promise<Blob | null> => {
      const attachment = message.attachment;
      if (!attachment) return null;
      if (!attachment.encrypted) {
        const response = await fetch(attachment.url, { cache: "no-store" });
        if (!response.ok) return null;
        return response.blob();
      }
      const cached = await getCachedAttachmentBlob(attachment.id);
      if (cached?.blob) return cached.blob;
      const key = await getConvKeyFromStore(message.conversationId);
      if (!key) return null;
      try {
        const response = await fetch(attachment.url, { cache: "no-store" });
        if (!response.ok) return null;
        const sealed = new Uint8Array(await response.arrayBuffer());
        const plain = await decryptBytes(key, sealed);
        const blob = new Blob([plain as BlobPart], { type: attachment.mimeType });
        await putCachedAttachmentBlob({
          attachmentId: attachment.id,
          mimeType: attachment.mimeType,
          fileName: attachment.fileName,
          blob,
        });
        return blob;
      } catch {
        return null;
      }
    },
    [],
  );

  /**
   * URL pronta para o <img>/<video> (null = ainda decifrando). Lê o
   * estado de URLs resolvidas (espelho do ref, atualizado junto com ele).
   */
  const attachmentSrc = useCallback(
    (message: ChatMessage): string | null => {
      const attachment = message.attachment;
      if (!attachment) return null;
      if (!attachment.encrypted) return attachment.url;
      return decryptedUrls[attachment.id] ?? null;
    },
    [decryptedUrls],
  );

  // Chave de favorita de cada figurinha recebida como anexo: o anexo não
  // carrega o hash dos bytes, então ele é calculado dos bytes decifrados
  // (que já estão em cache, pois a figurinha está na tela) uma vez por
  // mensagem — é o que deixa o botão ☆/★ saber se já está favoritada.
  const attachmentFavKeysRef = useRef(new Set<number>());
  useEffect(() => {
    let cancelled = false;
    const pending = messages.filter(
      (message) =>
        message.kind === "sticker" &&
        message.attachment?.kind === "sticker" &&
        !attachmentFavKeysRef.current.has(message.id),
    );
    if (pending.length === 0) return;
    for (const message of pending) attachmentFavKeysRef.current.add(message.id);
    void (async () => {
      const entries: Record<number, string> = {};
      for (const message of pending) {
        const blob = await fetchAttachmentBlob(message);
        if (!blob) continue;
        entries[message.id] = favoriteKeyForPersonal(await computeStickerSyncKey(blob));
      }
      if (!cancelled && Object.keys(entries).length > 0) {
        setAttachmentFavKeys((current) => ({ ...current, ...entries }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [messages, fetchAttachmentBlob]);

  /** Texto do aviso quando o envio precisou ir sem criptografia. */
  function legacyNotice(): string {
    if (!identityRef.current) {
      return "Enviada sem criptografia: este aparelho/navegador não oferece a criptografia de ponta a ponta.";
    }
    if (activeGroupRef.current) {
      return "Enviada sem criptografia: ninguém do grupo abriu o chat com a criptografia ativa neste aparelho ainda. Quando alguém abrir, as próximas já vão cifradas.";
    }
    return "Enviada sem criptografia: a outra pessoa ainda não abriu o chat com a criptografia ativa. Quando ela abrir, as próximas já vão cifradas.";
  }

  const refreshPeople = useCallback(async (): Promise<Person[]> => {
    try {
      const data = await fetchJson<{ people: Person[]; me?: Person | null }>(
        "/api/chat/people",
      );
      setPeople(data.people);
      if (data.me) setMyPerson(data.me);
      setPeopleError(null);
      writeListsCache(currentUserId, { people: data.people });
      return data.people;
    } catch (error) {
      setPeopleError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar as pessoas.",
      );
      return [];
    }
  }, [currentUserId]);

  const refreshConversations = useCallback(async (): Promise<ConversationSummary[]> => {
    try {
      // Dedupe (4 s): o ChatPopups busca a mesma lista — uma só requisição
      // serve os dois quando os ciclos coincidem (antes: 2x a cada 5 s).
      const data = await fetchJsonDeduped<{
        conversations: ConversationSummary[];
        isAdmin?: boolean;
      }>("/api/chat/conversations", 4000);
      setConversations(data.conversations);
      // O selo de não lidas do cabeçalho/rail deriva desta lista.
      setConversationsSnapshot(data.conversations);
      setIsSiteAdmin(data.isAdmin === true);
      setConversationsError(null);
      writeListsCache(currentUserId, { conversations: data.conversations });
      return data.conversations;
    } catch (error) {
      setConversationsError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar as conversas.",
      );
      return [];
    }
  }, [currentUserId]);

  /** Chamada de vídeo ativa da conversa (null = nenhuma em andamento). */
  const refreshActiveCall = useCallback(async (conversationId: number) => {
    try {
      const data = await fetchJson<{ call: ActiveVideoCall | null }>(
        `/api/chat/calls?conversationId=${conversationId}`,
      );
      activeCallRef.current = data.call;
      setActiveCall(data.call);
    } catch {
      // Silencioso no polling: sem o aviso de "em andamento", o botão de
      // vídeo continua funcionando (a chamada em si não depende disto).
    }
  }, []);

  const refreshLists = useCallback(async () => {
    // Carregamentos independentes: antes era Promise.all, então um erro na
    // lista de conversas descartava também as pessoas já carregadas e a
    // busca de nova conversa aparecia vazia mesmo com gente cadastrada.
    const [people, conversations] = await Promise.all([
      refreshPeople(),
      refreshConversations(),
    ]);
    return { people, conversations };
  }, [refreshPeople, refreshConversations]);

  /** Grupo a partir do resumo da lista (membros sem papel: viram 'member'). */
  function groupInfoFromSummary(summary: ConversationSummary): GroupInfo {
    return {
      id: summary.id,
      name: summary.name ?? "Grupo",
      photoData: summary.photoData ?? null,
      members: summary.members.map((member) => ({ ...member, role: "member" as const })),
      isGroupAdmin: summary.isGroupAdmin,
      canManage: summary.isGroupAdmin,
    };
  }

  /** Dados do grupo que voltam junto com o histórico (com papéis). */
  type ThreadGroupPayload = {
    name: string;
    photoData: string | null;
    members: (Person & { role: "admin" | "member" })[];
    isGroupAdmin: boolean;
    canManage: boolean;
  };

  /**
   * Abre o fio de uma conversa — direta ou grupo — com o mesmo fluxo:
   * cache do aparelho na hora, envelopes/chave, 1ª leva (30) e o resto
   * em segundo plano. A cifra é a mesma nos dois casos; no grupo a
   * chave é uma só para todos os membros (prepareGroupEncryption).
   */
  const openThread = useCallback(
    async (
      target:
        | { kind: "direct"; person: Person; knownConversationId?: number }
        | { kind: "group"; summary: ConversationSummary },
      options?: { history?: "push" | "replace" | "none" },
    ) => {
      const historyMode = options?.history ?? "push";
      const knownConversationId =
        target.kind === "direct" ? target.knownConversationId : target.summary.id;
      setPickerOpen(false);
      setGroupCreateOpen(false);
      setThreadError(null);
      setSendError(null);
      setCryptoNotice(null);
      setThreadSearchOpen(false);
      setThreadSearch("");
      setThreadSearchIndex(0);
      setThreadSearchFocusId(null);
      setMediaOpen(false);
      // Trocar de conversa fecha a lista de menção (ela é do grupo anterior).
      setMentionQuery(null);
      setMentionIndex(0);
      if (target.kind === "direct") {
        setActivePerson(target.person);
        setActiveGroup(null);
        activeGroupRef.current = null;
      } else {
        const info = groupInfoFromSummary(target.summary);
        setActivePerson(null);
        setActiveGroup(info);
        activeGroupRef.current = info;
      }
      // Medição da pintura instantânea (follow-up): do início da abertura
      // até o histórico do aparelho aparecer na tela.
      const paintStart = typeof performance !== "undefined" ? performance.now() : 0;
      // Histórico em cache (se houver): a conversa abre na hora com as
      // mensagens já conhecidas, e a rede atualiza em segundo plano.
      const cachedMessages =
        knownConversationId != null ? readThreadCache(knownConversationId) : null;
      if (cachedMessages && cachedMessages.length > 0) {
        setMessages(cachedMessages);
        messagesRef.current = cachedMessages;
        setThreadLoading(false);
      } else {
        setMessages([]);
        messagesRef.current = [];
        setThreadLoading(true);
      }
      try {
        let conversationId = knownConversationId ?? null;
        if (!conversationId && target.kind === "direct") {
          const created = await fetchJson<{ conversationId: number; other: Person }>(
            "/api/chat/conversations",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: target.person.id }),
            },
          );
          conversationId = created.conversationId;
        }
        if (!conversationId) throw new Error("Não foi possível abrir a conversa.");
        setActiveConversationId(conversationId);
        activeIdRef.current = conversationId;
        // A URL passa a refletir a conversa aberta: o primeiro voltar do
        // celular volta para a lista de conversas, e recarregar a página
        // reabre esta conversa (a página lê ?conversa= no servidor).
        if (historyMode !== "none" && urlConversationIdRef.current !== conversationId) {
          urlConversationIdRef.current = conversationId;
          const url = `/conversas?conversa=${conversationId}`;
          if (historyMode === "replace") router.replace(url, { scroll: false });
          else router.push(url, { scroll: false });
        }
        // Histórico persistente do aparelho (IndexedDB): pinta na hora —
        // ou completa o cache desta aba — sem esperar a rede. Vale para
        // texto, figurinhas do bloco e pessoais e fotos/vídeos já vistos.
        const localThread = await readCachedThread(conversationId);
        if (activeIdRef.current !== conversationId) return;
        if (localThread && localThread.length > 0) {
          const mergedLocal = mergeServerMessages(messagesRef.current, localThread, true);
          messagesRef.current = mergedLocal;
          setMessages(mergedLocal);
          setThreadLoading(false);
          if (paintStart > 0) {
            const ms = Math.round(performance.now() - paintStart);
            setLastPaintMs(ms);
            if (typeof console !== "undefined") {
              console.info(`[chat] conversa ${conversationId} pintada do aparelho em ${ms} ms`);
            }
          }
        }
        // Chaves antes da rede: busca envelopes novos para mim, para as
        // mensagens cifradas decifrarem já na primeira leva (a pintura
        // acima não espera por isso). Abrir a conversa NÃO cria chave
        // nova: se a conversa já tem chave noutro aparelho, criar uma
        // aqui apagaria o acesso às mensagens antigas. Sem chave, o
        // aparelho pede a verdadeira sozinho (resgate automático); a
        // chave só é criada ao enviar, e só se a conversa ainda não
        // tem nenhuma. Com chave guardada, marca a conversa como
        // criptografada (o selo "🔒 Criptografada" do cabeçalho).
        await ensureIdentity();
        const learned = await runKeyCycle();
        if (await getConvKeyFromStore(conversationId)) {
          markE2eeReady(conversationId, true);
        } else {
          void requestConvKey(conversationId);
        }
        for (const learnedId of learned) {
          if (learnedId === conversationId) void redecryptThread(conversationId);
        }
        // 1ª leva: só as 30 mensagens mais recentes, para a conversa
        // aparecer rápido; o restante chega em seguida, sem trocar de tela.
        if (!cachedMessages || cachedMessages.length === 0) {
          const first = await fetchJson<{
            messages: ChatMessage[];
            group?: ThreadGroupPayload;
          }>(`/api/chat/conversations/${conversationId}/messages?limit=30`);
          if (activeIdRef.current !== conversationId) return;
          if (first.group) {
            const info: GroupInfo = { id: conversationId, ...first.group };
            setActiveGroup(info);
            activeGroupRef.current = info;
          }
          const decryptedFirst = await decryptViews(first.messages);
          setMessages(decryptedFirst);
          messagesRef.current = decryptedFirst;
          setThreadLoading(false);
          writeCaches(conversationId, decryptedFirst);
        }
        // A conversa está aberta e visível: marca como lidas as mensagens
        // recebidas (o GET acima só marcou "entregue").
        void markThreadRead(conversationId);
        // O histórico lido limpa o selo do cabeçalho e os contadores da lista.
        window.dispatchEvent(new Event("bsp:chat-changed"));
        // Só a lista de conversas precisa atualizar aqui (não lidas); as
        // pessoas quase nunca mudam e já têm o próprio ciclo de 5 min.
        refreshConversations().catch(() => undefined);
        // 2ª leva: o restante do histórico (até 100) em segundo plano,
        // mesclado sem duplicar nem perder o que foi enviado no meio.
        const full = await fetchJson<{
          messages: ChatMessage[];
          group?: ThreadGroupPayload;
        }>(`/api/chat/conversations/${conversationId}/messages`);
        if (activeIdRef.current !== conversationId) return;
        if (full.group) {
          const info: GroupInfo = { id: conversationId, ...full.group };
          setActiveGroup(info);
          activeGroupRef.current = info;
        }
        const decryptedFull = await decryptViews(full.messages);
        const merged = mergeServerMessages(messagesRef.current, decryptedFull, true);
        messagesRef.current = merged;
        setMessages(merged);
        writeCaches(conversationId, merged);
      } catch (error) {
        // Se já há mensagens na tela (cache ou 1ª leva), o erro não as
        // esconde: o polling tenta de novo em 5 s.
        if (messagesRef.current.length === 0) {
          setThreadError(error instanceof Error ? error.message : "Não foi possível abrir a conversa.");
        }
      } finally {
        setThreadLoading(false);
      }
    },
    [
      refreshConversations,
      markThreadRead,
      router,
      ensureIdentity,
      runKeyCycle,
      markE2eeReady,
      requestConvKey,
      redecryptThread,
      decryptViews,
    ],
  );

  /** Abre (ou reaproveita) a conversa direta com uma pessoa. */
  const openConversation = useCallback(
    async (
      person: Person,
      knownConversationId?: number,
      options?: { history?: "push" | "replace" | "none" },
    ) => {
      await openThread({ kind: "direct", person, knownConversationId }, options);
    },
    [openThread],
  );

  /** Abre um grupo a partir do resumo da lista. */
  const openGroupConversation = useCallback(
    async (
      summary: ConversationSummary,
      options?: { history?: "push" | "replace" | "none" },
    ) => {
      await openThread({ kind: "group", summary }, options);
    },
    [openThread],
  );

  /**
   * Abre uma conversa só pelo id da URL (voltar/avançar do navegador),
   * sem empilhar outro estado no histórico. Direta ou grupo: o resumo
   * vem da lista já carregada; se ainda não estiver lá, recarrega as
   * listas uma vez.
   */
  const openConversationById = useCallback(
    async (conversationId: number) => {
      const findSummary = (list: ConversationSummary[]) =>
        list.find((item) => item.id === conversationId) ?? null;
      let summary = findSummary(conversationsRef.current);
      if (!summary) {
        const loaded = await refreshLists();
        summary =
          findSummary(loaded.conversations) ??
          findSummary(conversationsRef.current);
      }
      if (!summary) return;
      if (summary.kind === "group") {
        await openGroupConversation(summary, { history: "none" });
        return;
      }
      if (summary.other) {
        await openConversation(summary.other, conversationId, { history: "none" });
      }
    },
    [openConversation, openGroupConversation, refreshLists],
  );

  // Carga inicial (+ abertura direta via /conversas?com=<id> ou
  // ?conversa=<id>). A lista aparece assim que as conversas chegam —
  // sem esperar as pessoas, que só o seletor de nova conversa usa — e,
  // numa revisita, aparece na hora com o cache desta aba, com a rede
  // atualizando em segundo plano.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cached = readListsCache(currentUserId);
        if (cached && !cancelled) {
          setPeople(cached.people);
          setConversations(cached.conversations);
          setLoading(false);
          setPeopleLoading(cached.people.length === 0);
        }
        // Rede em paralelo, como antes. Os dois "NetworkDone" protegem
        // a pintura do cache persistente: se a rede já respondeu, o dado
        // do aparelho (mais velho) não pode passar por cima dela.
        let conversationsNetworkDone = false;
        let peopleNetworkDone = false;
        const conversationsPromise = refreshConversations().then((list) => {
          conversationsNetworkDone = true;
          return list;
        });
        const peoplePromise = refreshPeople().then((list) => {
          peopleNetworkDone = true;
          return list;
        });
        // Cache persistente (IndexedDB): pinta o que já está no aparelho
        // na hora — sem esperar a rede — quando o sessionStorage não
        // tinha nada (aba nova no celular). A rede atualiza em seguida.
        if (!cached) {
          void readCachedLists(currentUserId).then((stored) => {
            if (cancelled || !stored) return;
            if (!conversationsNetworkDone) {
              setConversations(stored.conversations as ConversationSummary[]);
              setLoading(false);
            }
            if (!peopleNetworkDone) {
              setPeople(stored.people as Person[]);
              setPeopleLoading(stored.people.length === 0);
            }
          });
        }
        void peoplePromise.then(
          () => {
            if (!cancelled) setPeopleLoading(false);
          },
          () => {
            if (!cancelled) setPeopleLoading(false);
          },
        );
        const loadedConversations = await conversationsPromise;
        if (cancelled) return;
        setLoading(false);
        if (!initialOpenedRef.current) {
          const initialConvId = initialConversationIdRef.current;
          const initialUid = initialUserIdRef.current;
          if (initialConvId || initialUid) {
            initialOpenedRef.current = true;
            const summary = initialConvId
              ? loadedConversations.find((item) => item.id === initialConvId)
              : undefined;
            if (summary?.kind === "group") {
              await openGroupConversation(summary, { history: "replace" });
            } else {
              const loadedPeople = initialUid ? await peoplePromise : [];
              const person =
                summary?.other ??
                (initialUid
                  ? loadedPeople.find((item) => item.id === initialUid)
                  : undefined);
              if (person) {
                await openConversation(person, summary?.id, { history: "replace" });
              }
            }
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openConversation, openGroupConversation, refreshConversations, refreshPeople, currentUserId]);

  // Voltar/avançar do navegador (e o botão voltar do celular): a URL
  // muda (?conversa=<id> some ou aparece) e a prop vinda do servidor
  // traz a mudança — abre a conversa ou volta para a lista sem
  // recarregar nada e sem empilhar outro estado no histórico.
  useEffect(() => {
    if (initialConversationId === urlConversationIdRef.current) return;
    urlConversationIdRef.current = initialConversationId ?? null;
    if (initialConversationId) {
      if (activeIdRef.current === initialConversationId) return;
      void openConversationById(initialConversationId);
    } else {
      if (activeIdRef.current === null) return;
      setActiveConversationId(null);
      activeIdRef.current = null;
      setActivePerson(null);
      setActiveGroup(null);
      activeGroupRef.current = null;
      setMessages([]);
      messagesRef.current = [];
    }
  }, [initialConversationId, openConversationById]);

  // Um ciclo de polling. forceFull = recarga completa das mensagens (ao
  // voltar à aba, ao cair o push, ou quando o evento é de reação/apagar/
  // lida — que muda mensagem antiga, invisível no incremental). Sem
  // forceFull, a recarga completa só roda a cada 10 min: antes era a cada
  // 60 s (100 msgs), mesmo sem nada novo.
  const pollTick = useCallback(async (forceFull: boolean): Promise<void> => {
    // refreshConversations não lança: guarda o próprio erro e o
    // próximo ciclo tenta de novo sem apagar o que já está na tela.
    await refreshConversations();
    const fast = isChatActive();
    pollTickRef.current += 1;
    const tickNo = pollTickRef.current;
    // Chamada de vídeo em andamento na conversa aberta (para o botão, o
    // aviso "em andamento" e o convite): a cada ciclo com atividade, e a
    // cada 2º ciclo parado (~60 s). O convite em si chega como mensagem e
    // força a conferência na hora (ver abaixo, após a mescla).
    const openId = activeIdRef.current;
    if (openId && (fast || tickNo % 2 === 0)) void refreshActiveCall(openId);
    // Ciclo de chaves: envelopes novos para mim e pedidos de chave para
    // responder. A cada ciclo com atividade; parado, a cada 2º ciclo
    // (~60 s) — salvo se há chave suspeita esperando resgate, que não
    // pode esperar: o resgate é o que destrava as mensagens cifradas.
    let learned: number[] = [];
    if (fast || suspectConvKeysRef.current.size > 0 || tickNo % 2 === 0) {
      learned = await runKeyCycle();
    }
    const conversationId = activeIdRef.current;
    if (!conversationId) return;
    try {
      const lastId = messagesRef.current.reduce(
        (acc, message) =>
          message.id > 0 && !message.pending && !message.failed
            ? Math.max(acc, message.id)
            : acc,
        0,
      );
      const now = Date.now();
      const fullReload =
        forceFull ||
        lastId === 0 ||
        now - lastFullReloadRef.current > CHAT_FULL_RELOAD_MIN_MS;
      const url =
        fullReload
          ? `/api/chat/conversations/${conversationId}/messages`
          : `/api/chat/conversations/${conversationId}/messages?afterId=${lastId}`;
      const data = await fetchJson<{ messages: ChatMessage[] }>(url);
      if (activeIdRef.current !== conversationId) return;
      if (fullReload) lastFullReloadRef.current = now;
      const previous = messagesRef.current;
      // Mescla com as mensagens otimistas locais (ver
      // mergeServerMessages): sem duplicar a confirmada nem perder a
      // que falhou. Incremental: mantém o histórico já carregado e
      // soma só as novas; na recarga completa, troca tudo. O que chega
      // cifrado é decifrado no aparelho antes de pintar.
      const decrypted = await decryptViews(data.messages);
      const merged = mergeServerMessages(
        previous,
        decrypted,
        fullReload || lastId === 0,
      );
      const signature = (list: ChatMessage[]) =>
        JSON.stringify(
          list.map((message) => [
            message.id,
            message.deliveryStatus,
            message.readAt,
            message.deletedAt ?? null,
            message.pending ? 1 : 0,
            message.failed ? 1 : 0,
            JSON.stringify(message.reactions ?? []),
          ]),
        );
      if (signature(merged) === signature(previous)) return;
      messagesRef.current = merged;
      setMessages(merged);
      writeCaches(conversationId, merged);
      // Chegou coisa nova: marca atividade (o polling fica rápido por 60 s).
      markChatActivity();
      const newMessages = merged.filter(
        (message) => !previous.some((old) => old.id === message.id),
      );
      // Chegou a primeira mensagem (de outra pessoa): o texto de
      // explicação some para sempre neste aparelho.
      if (
        newMessages.some((message) => message.senderId !== currentUserId)
      ) {
        dismissIntro();
      }
      // Chegou coisa nova: agenda o envio do backup da conta (30 s de
      // silêncio; só sobe se a sincronização estiver ativa).
      scheduleAccountBackupUpload(currentUserId);
      // Aprendi uma chave nova neste ciclo: as mensagens que estavam
      // travadas passam a mostrar o conteúdo.
      if (learned.includes(conversationId)) void redecryptThread(conversationId);
      window.dispatchEvent(new Event("bsp:chat-changed"));
      // Convite de vídeo entre as novas: confere a chamada na hora, sem
      // esperar o próximo ciclo (o convite não espera o polling parado).
      if (
        newMessages.some((message) => parseVideoCallInvite(message.body) !== null)
      ) {
        void refreshActiveCall(conversationId);
      }
      // Chegou mensagem nova do outro lado e a conversa está aberta:
      // marca como lida (a aba precisa estar visível; senão, o
      // visibilitychange marca quando voltar).
      const hasIncomingUnread = merged.some(
        (message) =>
          message.senderId !== currentUserId && message.deliveryStatus !== "read",
      );
      if (hasIncomingUnread) void markThreadRead(conversationId);
    } catch {
      // Silencioso no polling; erros aparecem ao abrir/enviar.
    }
  }, [refreshConversations, refreshActiveCall, currentUserId, markThreadRead, runKeyCycle, decryptViews, redecryptThread, dismissIntro]);

  // Polling adaptativo (2026-12-21): o atraso do próximo ciclo depende do
  // momento — 5 s com atividade, 30 s parado, 5 min com o push ligado
  // (rede de segurança; o push entrega na hora). Aba oculta pausa tudo e
  // volta com recarga completa (o poller cuida disto sozinho).
  useEffect(() => {
    const poller = createAdaptivePoller({
      tick: pollTick,
      getDelayMs: () =>
        isRealtimeConnected()
          ? CHAT_POLL_SLOW_MS
          : isChatActive()
            ? CHAT_POLL_FAST_MS
            : CHAT_POLL_IDLE_MS,
    });
    pollerRef.current = poller;
    poller.start();
    return () => {
      poller.stop();
      pollerRef.current = null;
    };
  }, [pollTick]);

  // Push Ably (2026-12-21): sem chave no servidor, ensureChatRealtime não
  // faz nada e o polling adaptativo assume sozinho — nada muda no uso.
  useEffect(() => {
    if (!currentUserId) return;
    ensureChatRealtime(currentUserId);
  }, [currentUserId]);

  // Canais do push: um por conversa da lista (só ids opacos, sem nomes).
  useEffect(() => {
    syncRealtimeChannels("panel", conversations.map((conversation) => conversation.id));
  }, [conversations]);

  // Presença: entro no canal da conversa aberta.
  useEffect(() => {
    setRealtimeOpenConversation(activeConversationId);
  }, [activeConversationId]);

  // Eventos do push e da presença.
  useEffect(() => {
    const onRealtime = (event: Event) => {
      const detail = (event as CustomEvent<ChatRealtimeEvent>).detail;
      if (!detail || typeof detail.conversationId !== "number") return;
      // Troca de chaves: roda o ciclo de chaves na hora, seja qual for a
      // conversa aberta — é ele que responde o pedido e busca o envelope.
      // Sem isto, com a rede lenta de 5 min, o resgate demoraria minutos.
      if (detail.type === "key-request" || detail.type === "key-envelope") {
        pollerRef.current?.kick(false);
        return;
      }
      const openId = activeIdRef.current;
      if (detail.conversationId === openId) {
        // Mensagem nova: busca incremental agora. Reação, apagar, entregue
        // ou lida: recarga completa — mudam mensagem antiga, invisível no
        // incremental (é o "delivered" que vira o tique em dois cinza).
        pollerRef.current?.kick(detail.type !== "message");
      } else {
        // Outra conversa: só a lista (o selo de não lidas atualiza).
        void refreshConversations();
      }
    };
    const onRealtimeState = (event: Event) => {
      const detail = (event as CustomEvent<{ connected: boolean }>).detail;
      // Push caiu: volta ao polling adaptativo na hora, sem esperar o
      // ciclo lento de 5 min. Ao reconectar, o poller volta a ser rede.
      if (detail && detail.connected === false) pollerRef.current?.kick(false);
    };
    const onTyping = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId: number; userIds: number[] }>).detail;
      if (!detail) return;
      if (detail.conversationId !== activeIdRef.current) return;
      setTypingUserIds(detail.userIds ?? []);
    };
    window.addEventListener(CHAT_REALTIME_EVENT, onRealtime);
    window.addEventListener(CHAT_REALTIME_STATE, onRealtimeState);
    window.addEventListener(CHAT_REALTIME_TYPING, onTyping);
    return () => {
      window.removeEventListener(CHAT_REALTIME_EVENT, onRealtime);
      window.removeEventListener(CHAT_REALTIME_STATE, onRealtimeState);
      window.removeEventListener(CHAT_REALTIME_TYPING, onTyping);
    };
  }, [refreshConversations]);

  // A janelinha marcou como lida (ou outra aba): a lista atualiza na hora,
  // sem esperar o polling de 5 s — é o outro sentido da sincronização.
  useEffect(() => {
    const onChatChanged = () => {
      void refreshConversations();
    };
    window.addEventListener("bsp:chat-changed", onChatChanged);
    return () => window.removeEventListener("bsp:chat-changed", onChatChanged);
  }, [refreshConversations]);

  // Troquei de conversa (ou fechei): busca a chamada ativa da nova
  // conversa. Fechar não limpa o estado aqui (o aviso só existe dentro da
  // conversa aberta); a próxima abertura busca de novo e sobrescreve.
  // O setTimeout tira a busca do corpo do efeito (a regra de hooks não
  // aceita setState síncrono nele); o atraso é zero, só muda o momento.
  useEffect(() => {
    if (!activeConversationId) {
      activeCallRef.current = null;
      return;
    }
    const conversationId = activeConversationId;
    const timer = window.setTimeout(() => void refreshActiveCall(conversationId), 0);
    return () => window.clearTimeout(timer);
  }, [activeConversationId, refreshActiveCall]);

  // Enquanto estou na chamada, aviso o servidor a cada 30 s ("estou aqui"):
  // é o que mantém a chamada "em andamento" para os outros participantes.
  useEffect(() => {
    if (!videoCall || !activeConversationId) return;
    const conversationId = activeConversationId;
    const timer = window.setInterval(() => {
      void fetchJson("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, action: "heartbeat" }),
      }).catch(() => undefined);
    }, VIDEO_CALL_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [videoCall, activeConversationId]);

  // Identidade criptográfica + chaves: uma vez, ao abrir Conversas.
  // Sem identidade, o chat segue sem cifra (legado) e a interface avisa.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const identity = await ensureIdentity();
      if (cancelled || !identity) return;
      await runKeyCycle();
    })();
    return () => {
      cancelled = true;
    };
  }, [ensureIdentity, runKeyCycle]);

  // Backup da conta num aparelho novo: se há backup na conta e este
  // aparelho ainda não tem chaves nem histórico, avisa que as chaves
  // estão a caminho dos outros aparelhos (resgate automático) e deixa
  // a restauração com senha como opção secundária — nunca como obrigação.
  // A identidade é criada ao abrir Conversas até num aparelho novo, por
  // isso o "vazio" aqui é não ter chaves nem histórico — não a identidade.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (
          typeof sessionStorage !== "undefined" &&
          sessionStorage.getItem(`bsp:account-backup-dismissed:${currentUserId}`)
        ) {
          return;
        }
        const status = await getAccountBackupStatus();
        if (cancelled || !status.exists) return;
        const local = await countLocalChatData();
        if (cancelled) return;
        if (local.keys === 0 && local.threads === 0 && local.attachments === 0) {
          setAccountBackupBanner(true);
        }
      } catch {
        // Sem rede ou sem backup: o chat segue normal, sem banner.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  // Anexos cifrados na tela: resolve a URL decifrada (cache do aparelho
  // primeiro; senão baixa, decifra e guarda para as próximas aberturas).
  useEffect(() => {
    const pending = messages.filter(
      (message) =>
        message.attachment?.encrypted &&
        !decryptedUrls[message.attachment.id] &&
        !objectUrlsRef.current.has(message.attachment.id),
    );
    if (pending.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const message of pending) {
        const url = await resolveAttachmentUrl(message);
        if (cancelled || !url || !message.attachment) continue;
        setDecryptedUrls((previous) =>
          previous[message.attachment!.id] ? previous : { ...previous, [message.attachment!.id]: url },
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [messages, decryptedUrls, resolveAttachmentUrl]);

  // Prévia da lista de conversas: a última mensagem cifrada é decifrada
  // no aparelho (ou mostra o cadeado, sem a chave). Uma vez por mensagem.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const conversation of conversations) {
        const last = conversation.lastMessage;
        if (!last || last.deletedAt || !last.encrypted) continue;
        if (previewForRef.current[conversation.id] === last.id) continue;
        const decrypted = await decryptView(last);
        if (cancelled) continue;
        if (decrypted.decryptionFailed) {
          // Sem a chave ainda: não marca como resolvido — o próximo
          // ciclo tenta de novo quando o envelope chegar.
          setPreviewTexts((previous) => ({
            ...previous,
            [conversation.id]: "Mensagem criptografada",
          }));
        } else {
          previewForRef.current[conversation.id] = last.id;
          setPreviewTexts((previous) => ({
            ...previous,
            // Convite de chamada de vídeo: o JSON vira o rótulo.
            [conversation.id]: displayPreviewText(decrypted.body),
          }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversations, previewTexts, decryptView]);

  // Pessoas: recarga leve a cada 5 min (a lista só muda com novo
  // cadastro ou edição de perfil) — ver comentário no polling acima.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshPeople();
    }, PEOPLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshPeople]);

  // Ao voltar para a aba com a conversa aberta, marca o que chegou como lido.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const conversationId = activeIdRef.current;
      if (!conversationId) return;
      const hasIncomingUnread = messagesRef.current.some(
        (message) => message.senderId !== currentUserId && message.deliveryStatus !== "read",
      );
      if (hasIncomingUnread) void markThreadRead(conversationId);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [currentUserId, markThreadRead]);

  // Rola para a última mensagem quando o histórico muda — mas não
  // enquanto a pessoa está procurando um trecho (o pulo comanda a rolagem).
  useEffect(() => {
    if (threadSearchOpen && threadSearch.trim()) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, activeConversationId, threadSearchOpen, threadSearch]);

  // O campo de mensagem cresce com o texto (até 160px) em vez de cortar
  // o placeholder e o conteúdo dentro de uma altura fixa.
  useEffect(() => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const conversationByPerson = useMemo(() => {
    const map = new Map<number, ConversationSummary>();
    for (const conversation of conversations) {
      if (conversation.other) map.set(conversation.other.id, conversation);
    }
    return map;
  }, [conversations]);

  const instruments = useMemo(() => {
    const values = new Set<string>();
    for (const person of people) {
      if (person.instrument?.trim()) values.add(person.instrument.trim());
    }
    return [...values].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [people]);

  const hasPeopleWithoutInstrument = useMemo(
    () => people.some((person) => !person.instrument?.trim()),
    [people],
  );

  /** Pessoas do seletor de nova conversa: nome + instrumento, ou todas. */
  const pickerPeople = useMemo(() => {
    const term = normalizeText(pickerSearch);
    return people
      .filter((person) => {
        if (term && !normalizeText(person.displayName).includes(term)) return false;
        if (instrumentFilter === "all") return true;
        if (instrumentFilter === "__none__") return !person.instrument?.trim();
        return person.instrument?.trim() === instrumentFilter;
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
  }, [people, pickerSearch, instrumentFilter]);

  const pickerHasFilters = pickerSearch.trim() !== "" || instrumentFilter !== "all";

  function clearPickerFilters() {
    setPickerSearch("");
    setInstrumentFilter("all");
  }

  /** Conversas já existentes, filtráveis por nome, naipe, grupo ou texto da última mensagem. */
  const visibleConversations = useMemo(() => {
    const term = normalizeText(search);
    if (!term) return conversations;
    return conversations.filter((conversation) => {
      if (conversation.kind === "group") {
        if (normalizeText(conversation.name ?? "Grupo").includes(term)) return true;
        if (
          conversation.members.some((member) =>
            normalizeText(member.displayName).includes(term),
          )
        ) {
          return true;
        }
      } else if (conversation.other) {
        if (normalizeText(conversation.other.displayName).includes(term)) return true;
        if (normalizeText(conversation.other.instrument ?? "").includes(term)) return true;
      }
      // Texto da última mensagem (claro, ou decifrado no aparelho).
      const last = conversation.lastMessage;
      if (last && !last.deletedAt) {
        const preview = displayPreviewText(
          last.encrypted ? (previewTexts[conversation.id] ?? "") : last.body,
        );
        if (preview && normalizeText(preview).includes(term)) return true;
      }
      return false;
    });
  }, [conversations, search, previewTexts]);

  /**
   * O texto de explicação só aparece na primeira vez: some para sempre
   * depois da primeira mensagem enviada ou recebida (guardado no
   * aparelho, por pessoa) — e quem já tem histórico nem chega a ver.
   * O `loading` evita um piscar do texto enquanto a lista carrega.
   */
  const showIntro = useMemo(() => {
    if (loading || introSeen) return false;
    return !conversations.some((conversation) => conversation.lastMessage !== null);
  }, [loading, introSeen, conversations]);

  /** Layout fixo estilo WhatsApp quando o texto de explicação some. */
  const fixedMode = !showIntro;

  /** No modo maximizado a janela vira tela cheia: o layout fixo vale também. */
  const layoutFixed = fixedMode || maximized;

  /**
   * Altura medida da janela de conversa (a causa do compositor cortado).
   *
   * O cálculo antigo era `100dvh − 5.5rem` no celular e `100dvh − 6.5rem`
   * no desktop, mas a janela começa abaixo do cabeçalho do site + da faixa
   * "Você está em" (só no celular, ~35px) + do respiro da seção — medido:
   * ~139px no celular (<640px), ~163px entre 640–767px e 128px no
   * desktop. Com `100dvh − 88px`, a janela terminava ~51px abaixo da dobra
   * no celular (e ~24px no desktop): a linha ＋/😀/Figurinhas ficava fora
   * da tela. Em vez de outro número fixo, a altura é medida de verdade:
   * `innerHeight − topo real do painel − 12px de respiro`, remarcada a
   * cada resize, rotação, rolagem e mudança da viewport visual (teclado do
   * celular). Com a altura exata, a página não rola: só as mensagens
   * rolam, dentro do espaço delas.
   */
  useEffect(() => {
    const panel = panelRef.current;
    if (!fixedMode || maximized) {
      if (panel) panel.style.height = "";
      return;
    }
    if (!panel) return;
    const BOTTOM_GAP = 12;
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const top = panel.getBoundingClientRect().top;
        const height = Math.max(240, window.innerHeight - top - BOTTOM_GAP);
        panel.style.height = `${height}px`;
        setPanelFitted(true);
      });
    };
    fit();
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    window.addEventListener("scroll", fit, { passive: true });
    visualViewport?.addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      window.removeEventListener("scroll", fit);
      visualViewport?.removeEventListener("resize", fit);
      panel.style.height = "";
      setPanelFitted(false);
    };
  }, [fixedMode, maximized]);

  /**
   * Sem rolagem na página enquanto a janela de conversa está ajustada
   * (ou maximizada): o rodapé do site fica abaixo da dobra e a página não
   * rola; só as mensagens rolam, dentro da janela. O travamento só entra
   * depois da primeira medição, para nunca prender a página com a altura
   * antiga. Ao sair de Conversas (ou voltar ao modo com texto de
   * explicação), a rolagem volta.
   */
  useEffect(() => {
    if (!((fixedMode && panelFitted) || maximized)) return;
    const root = document.documentElement;
    const body = document.body;
    const prevRoot = root.style.overflow;
    const prevBody = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      root.style.overflow = prevRoot;
      body.style.overflow = prevBody;
    };
  }, [fixedMode, panelFitted, maximized]);

  /** Esc sai da tela cheia e volta a janela ao tamanho normal. */
  useEffect(() => {
    if (!maximized) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMaximized(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized]);

  /** Nome de quem enviou (grupo: membro; direta: a outra pessoa). */
  function nameOf(userId: number): string {
    if (userId === currentUserId) return "Você";
    if (activeGroup) {
      return (
        activeGroup.members.find((member) => member.id === userId)?.displayName ??
        "Alguém do grupo"
      );
    }
    return activePerson?.displayName ?? "Outra pessoa";
  }

  /** Nome de quem enviou numa conversa da lista (direta ou grupo). */
  function senderNameIn(conversation: ConversationSummary, userId: number): string {
    if (userId === currentUserId) return "Você";
    if (conversation.kind === "group") {
      return (
        conversation.members.find((member) => member.id === userId)?.displayName ??
        "Alguém"
      );
    }
    return conversation.other?.displayName ?? "Outra pessoa";
  }

  /** Texto pesquisável de uma mensagem (texto, legenda ou título do estudo). */
  function searchableText(message: ChatMessage): string {
    if (message.deletedAt) return "";
    if (message.kind === "arrangement") return message.arrangement?.title ?? message.body;
    // Convite de chamada de vídeo: o JSON vira o rótulo ("Chamada de vídeo").
    return displayPreviewText(message.body);
  }

  /** Mensagens que contêm o termo buscado dentro da conversa aberta. */
  const threadMatches = useMemo(() => {
    const term = normalizeText(threadSearch);
    if (!term) return [] as ChatMessage[];
    return messages.filter((message) =>
      normalizeText(searchableText(message)).includes(term),
    );
  }, [messages, threadSearch]);

  /** Pula para uma ocorrência da busca dentro da conversa. */
  function jumpToThreadMatch(index: number) {
    const total = threadMatches.length;
    if (total === 0) return;
    const next = ((index % total) + total) % total;
    setThreadSearchIndex(next);
    const target = threadMatches[next];
    setThreadSearchFocusId(target.id);
    messageRefs.current.get(target.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /**
   * Pula para uma ocorrência da busca a partir da janela de mídia:
   * fecha a janela e pula. A busca continua ativa na conversa (destaque
   * e anel na mensagem) e a barra aparece no topo, com o termo, o
   * contador e as setas — é o modo "Ver como Chat".
   */
  function jumpToThreadMatchFromMedia(index: number) {
    setMediaOpen(false);
    setThreadSearchOpen(true);
    jumpToThreadMatch(index);
  }

  /**
   * "Ver como Chat" (padrão, estilo WhatsApp): sai da lista (e da janela
   * de mídia, se aberta) e volta para a conversa com a barra de busca no
   * topo — termo, contador, setas e X para fechar.
   */
  function openSearchAsChat() {
    setSearchListOpen(false);
    setMediaOpen(false);
    setThreadSearchOpen(true);
    jumpToThreadMatch(threadSearchIndex);
  }

  /** Tocar num achado da lista pula para aquela mensagem na conversa. */
  function jumpToSearchResult(message: ChatMessage) {
    const index = threadMatches.findIndex((found) => found.id === message.id);
    setSearchListOpen(false);
    setMediaOpen(false);
    setThreadSearchOpen(true);
    jumpToThreadMatch(index === -1 ? 0 : index);
  }

  /** Fecha a janela de mídia e cancela a busca feita dentro dela. */
  function closeMedia() {
    setMediaOpen(false);
    setSearchListOpen(false);
    setThreadSearch("");
    setThreadSearchOpen(false);
    setThreadSearchIndex(0);
    setThreadSearchFocusId(null);
  }

  /** Limpa a busca da conversa (a pessoa voltou a conversar). */
  function clearThreadSearch() {
    setThreadSearchOpen(false);
    setThreadSearch("");
    setThreadSearchIndex(0);
    setThreadSearchFocusId(null);
  }

  /** Ao digitar o termo, pula para a primeira ocorrência. */
  function onThreadSearchChange(value: string) {
    setThreadSearch(value);
    const term = normalizeText(value);
    if (!term) {
      setThreadSearchIndex(0);
      setThreadSearchFocusId(null);
      return;
    }
    const found = messagesRef.current.filter((message) =>
      normalizeText(searchableText(message)).includes(term),
    );
    if (found.length === 0) {
      setThreadSearchIndex(0);
      setThreadSearchFocusId(null);
      return;
    }
    setThreadSearchIndex(0);
    setThreadSearchFocusId(found[0].id);
    messageRefs.current
      .get(found[0].id)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /**
   * Destaca o termo buscado dentro de um texto (sem diferenciar acentos
   * nem maiúsculas: "jessica" destaca "Jéssica"). O destaque é laranja
   * com texto escuro — branco sobre laranja não passava em 4,5:1 — e vale
   * igual no claro e no escuro.
   */
  function highlightSearch(text: string, term: string): ReactNode {
    const query = term.trim();
    if (!query) return text;
    const pattern = new RegExp(`(${accentInsensitivePattern(query)})`, "gi");
    const parts = text.split(pattern);
    return parts.map((part, index) =>
      normalizeText(part) === normalizeText(query) ? (
        <mark key={index} className="rounded bg-sol px-0.5 font-bold text-[#0A1F2D]">
          {part}
        </mark>
      ) : (
        part
      ),
    );
  }

  /**
   * Trecho da mensagem em volta do primeiro achado (estilo Telegram):
   * ~70 caracteres de cada lado, com reticências quando corta o texto.
   * O termo fica destacado; sem achado, mostra o começo da mensagem.
   */
  function searchSnippet(text: string, term: string): ReactNode {
    const query = term.trim();
    if (!query) return text;
    const match = new RegExp(accentInsensitivePattern(query), "i").exec(text);
    if (!match || match.index === undefined) {
      return text.length > 140 ? `${text.slice(0, 140)}…` : text;
    }
    const start = Math.max(0, match.index - 70);
    const end = Math.min(text.length, match.index + match[0].length + 70);
    const excerpt = `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
    return highlightSearch(excerpt, query);
  }

  /**
   * Menção com @: recalcula a lista a partir do texto e da posição do
   * cursor. Só no grupo aberto; fora dele (direta, ou cursor fora do
   * "@..."), a lista fecha. Chamar a cada tecla e a cada movimento do
   * cursor dentro do campo.
   */
  function updateMention(value: string, caret: number) {
    const group = activeGroupRef.current;
    if (!group) {
      setMentionQuery(null);
      return;
    }
    const found = findMentionQuery(value, caret);
    // A lista só fica aberta enquanto digitam um nome; nome completo +
    // espaço (ou frase depois da menção) fecha — senão ela reabriria
    // sozinha depois de escolher alguém na lista.
    setMentionQuery(
      found && isMentionQueryLive(found.query, group.members) ? found : null,
    );
    setMentionIndex(0);
  }

  /** Escolhe alguém da lista de menção: insere "@Nome Completo ". */
  function chooseMention(person: Person) {
    if (!mentionQuery) return;
    const caret = draftRef.current?.selectionStart ?? draft.length;
    const next = insertMention(draft, mentionQuery.start, caret, person);
    setDraft(next.text);
    setMentionQuery(null);
    setMentionIndex(0);
    window.requestAnimationFrame(() => {
      draftRef.current?.focus();
      draftRef.current?.setSelectionRange(next.caret, next.caret);
    });
  }

  /**
   * Texto com as menções destacadas (só em grupos). A menção de quem
   * escreveu fica com fundo claro na bolha azul; a dos outros, laranja —
   * igual no claro e no escuro. Com busca ativa, o destaque da busca
   * continua valendo (a busca já acha "@Nome" no texto).
   */
  function renderMentionedText(
    text: string,
    message: ChatMessage,
    mine: boolean,
  ): ReactNode {
    if (!isGroupThread || !activeGroup) return text;
    const segments = splitMessageMentions(
      text,
      activeGroup.members,
      message.mentions,
    );
    if (!segments.some((segment) => segment.mentionedUserId !== null)) {
      return text;
    }
    return segments.map((segment, index) =>
      segment.mentionedUserId === null ? (
        <span key={index}>{segment.text}</span>
      ) : (
        <span
          key={index}
          className={
            mine
              ? "rounded-md bg-white/25 px-1 font-extrabold text-creme"
              : "rounded-md bg-sol px-1 font-extrabold text-white"
          }
        >
          {segment.text}
        </span>
      ),
    );
  }

  /** Mídia da conversa aberta, separada por tipo (como no WhatsApp). */
  const mediaItems = useMemo((): MediaItem[] => {
    const items: MediaItem[] = [];
    for (const message of messages) {
      if (message.deletedAt) continue;
      if (message.kind === "photo") {
        items.push({
          messageId: message.id,
          kind: "photo",
          label: message.attachment?.fileName ?? "Foto",
          message,
        });
      } else if (message.kind === "video") {
        items.push({
          messageId: message.id,
          kind: "video",
          label: message.attachment?.fileName ?? "Vídeo",
          message,
        });
      } else if (message.kind === "sticker") {
        const sticker = bspStickerById(message.stickerId ?? "");
        items.push({
          messageId: message.id,
          kind: "sticker",
          label: sticker?.name ?? message.body ?? "Figurinha",
          message,
        });
      } else if (message.kind === "arrangement") {
        items.push({
          messageId: message.id,
          kind: "file",
          label: message.arrangement?.title ?? "Estudo",
          message,
        });
      }
    }
    return items;
  }, [messages]);

  const mediaCounts = useMemo(() => {
    const counts = { photo: 0, video: 0, sticker: 0, file: 0 };
    for (const item of mediaItems) counts[item.kind] += 1;
    return counts;
  }, [mediaItems]);

  /** Pula para uma mídia na conversa (fecha o painel e rola até ela). */
  function jumpToMedia(item: MediaItem) {
    setMediaOpen(false);
    setThreadSearchFocusId(item.messageId);
    messageRefs.current
      .get(item.messageId)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /** Pessoas que podem entrar no grupo novo (busca por nome). */
  const groupCandidates = useMemo(() => {
    const term = normalizeText(groupSearch);
    return people
      .filter((person) => person.id !== currentUserId)
      .filter((person) => !term || normalizeText(person.displayName).includes(term))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
  }, [people, groupSearch, currentUserId]);

  /** Recarrega nome, foto, membros e papéis do grupo aberto. */
  async function refreshGroupInfo(conversationId: number): Promise<void> {
    try {
      const data = await fetchJson<{
        members: (Person & { role: "admin" | "member" })[];
        isGroupAdmin: boolean;
        canManage: boolean;
      }>(`/api/chat/groups?conversationId=${conversationId}`);
      setActiveGroup((current) => {
        if (!current || current.id !== conversationId) return current;
        const next = {
          ...current,
          members: data.members,
          isGroupAdmin: data.isGroupAdmin,
          canManage: data.canManage,
        };
        activeGroupRef.current = next;
        return next;
      });
    } catch {
      // Silencioso; o polling atualiza a lista de conversas.
    }
  }

  /** Cria o grupo (só administradores do site) e já abre ele. */
  async function createGroup() {
    if (groupCreating) return;
    setGroupCreateError(null);
    if (!groupName.trim()) {
      setGroupCreateError("Dê um nome ao grupo.");
      return;
    }
    if (groupPicked.length === 0) {
      setGroupCreateError("Escolha ao menos uma pessoa para o grupo.");
      return;
    }
    setGroupCreating(true);
    try {
      const data = await fetchJson<{ conversationId: number }>("/api/chat/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: groupName.trim(),
          memberIds: groupPicked,
          photoData: groupPhoto,
        }),
      });
      const loaded = await refreshConversations();
      const summary = loaded.find((item) => item.id === data.conversationId);
      setGroupCreateOpen(false);
      setGroupName("");
      setGroupPhoto(null);
      setGroupPicked([]);
      setGroupSearch("");
      if (summary) await openGroupConversation(summary);
    } catch (error) {
      setGroupCreateError(
        error instanceof Error ? error.message : "Não foi possível criar o grupo.",
      );
    } finally {
      setGroupCreating(false);
    }
  }

  /** Foto do grupo (criação ou gestão): imagem até 300 KB, em data URL. */
  function chooseGroupPhoto(file: File | undefined, target: "create" | "manage") {
    if (!file) return;
    const fail = (message: string) => {
      if (target === "create") setGroupCreateError(message);
      else setGroupManageError(message);
    };
    if (!file.type.startsWith("image/")) {
      fail("Escolha uma imagem para a foto do grupo.");
      return;
    }
    if (file.size > 300 * 1024) {
      fail("A foto do grupo pode ter no máximo 300 KB. Escolha uma menor.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      if (target === "create") {
        setGroupPhoto(dataUrl);
        setGroupCreateError(null);
      } else {
        void saveGroupPhoto(dataUrl);
      }
    };
    reader.readAsDataURL(file);
  }

  /** Renomeia o grupo aberto (admin do grupo ou do site). */
  async function saveGroupName() {
    if (!activeGroup || groupBusy) return;
    const name = groupEditName.trim();
    if (!name || name === activeGroup.name) return;
    setGroupBusy("rename");
    setGroupManageError(null);
    try {
      await fetchJson(`/api/chat/groups/${activeGroup.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await refreshGroupInfo(activeGroup.id);
      await refreshConversations();
    } catch (error) {
      setGroupManageError(
        error instanceof Error ? error.message : "Não foi possível renomear o grupo.",
      );
    } finally {
      setGroupBusy(null);
    }
  }

  /** Troca a foto do grupo aberto (admin do grupo ou do site). */
  async function saveGroupPhoto(dataUrl: string) {
    if (!activeGroup || groupBusy) return;
    setGroupBusy("photo");
    setGroupManageError(null);
    try {
      await fetchJson(`/api/chat/groups/${activeGroup.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoData: dataUrl }),
      });
      await refreshGroupInfo(activeGroup.id);
      await refreshConversations();
    } catch (error) {
      setGroupManageError(
        error instanceof Error ? error.message : "Não foi possível trocar a foto do grupo.",
      );
    } finally {
      setGroupBusy(null);
    }
  }

  /** Adiciona uma pessoa ao grupo aberto (admin do grupo ou do site). */
  async function addGroupMember(personId: number) {
    if (!activeGroup || groupBusy) return;
    setGroupBusy(`add:${personId}`);
    setGroupManageError(null);
    try {
      await fetchJson(`/api/chat/groups/${activeGroup.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberIds: [personId] }),
      });
      setGroupAddSearch("");
      await refreshGroupInfo(activeGroup.id);
      await refreshConversations();
    } catch (error) {
      setGroupManageError(
        error instanceof Error ? error.message : "Não foi possível adicionar a pessoa.",
      );
    } finally {
      setGroupBusy(null);
    }
  }

  /** Remove uma pessoa do grupo — ou sai do grupo (a própria pessoa). */
  async function removeGroupMember(personId: number) {
    if (!activeGroup || groupBusy) return;
    const leaving = personId === currentUserId;
    setGroupBusy(`remove:${personId}`);
    setGroupManageError(null);
    try {
      await fetchJson(
        `/api/chat/groups/${activeGroup.id}/members?userId=${personId}`,
        { method: "DELETE" },
      );
      if (leaving) {
        setGroupManageOpen(false);
        closeThread();
      } else {
        await refreshGroupInfo(activeGroup.id);
        await refreshConversations();
      }
    } catch (error) {
      setGroupManageError(
        error instanceof Error ? error.message : "Não foi possível remover a pessoa.",
      );
    } finally {
      setGroupBusy(null);
    }
  }

  function appendMessage(message: ChatMessage) {
    if (!messagesRef.current.some((item) => item.id === message.id)) {
      const merged = [...messagesRef.current, message];
      messagesRef.current = merged;
      setMessages(merged);
    }
  }

  /** Troca a mensagem otimista pela confirmada do servidor, sem duplicar. */
  function replaceMessage(tempId: number, confirmed: ChatMessage) {
    const merged = messagesRef.current
      .map((item) => (item.id === tempId ? confirmed : item))
      .filter(
        (item, index, list) =>
          item.id !== confirmed.id || list.findIndex((other) => other.id === confirmed.id) === index,
      );
    messagesRef.current = merged;
    setMessages(merged);
  }

  /** Marca a otimista como falha, sem apagar o texto: dá para tentar de novo. */
  function markMessageFailed(tempId: number, message: string) {
    const merged = messagesRef.current.map((item) =>
      item.id === tempId ? { ...item, pending: false, failed: true } : item,
    );
    messagesRef.current = merged;
    setMessages(merged);
    setSendError(message);
  }

  function insertEmoji(emoji: string) {
    const textarea = draftRef.current;
    const start = textarea?.selectionStart ?? draft.length;
    const end = textarea?.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`.slice(0, BODY_MAX);
    setDraft(next);
    // O emoji quebra qualquer "@..." em curso: a lista de menção fecha.
    updateMention(next, Math.min(start + emoji.length, next.length));
    window.requestAnimationFrame(() => {
      const position = Math.min(start + emoji.length, next.length);
      draftRef.current?.focus();
      draftRef.current?.setSelectionRange(position, position);
    });
  }

  function chooseFile(file: File | undefined) {
    if (!file) return;
    setAttachOpen(false);
    setSendError(null);
    const isPhoto = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isPhoto && !isVideo) {
      setSendError("Escolha uma foto ou um vídeo.");
      return;
    }
    const max = isPhoto ? PHOTO_MAX_BYTES : VIDEO_MAX_BYTES;
    if (file.size > max) {
      setSendError(
        isPhoto
          ? "A foto pode ter no máximo 8 MB. Escolha uma menor."
          : "O vídeo pode ter no máximo 15 MB. Escolha um mais curto ou menor.",
      );
      return;
    }
    if (pendingFile) URL.revokeObjectURL(pendingFile.url);
    setPendingFile({
      file,
      url: URL.createObjectURL(file),
      kind: isPhoto ? "photo" : "video",
    });
    draftRef.current?.focus();
  }

  function removePendingFile() {
    if (pendingFile) URL.revokeObjectURL(pendingFile.url);
    setPendingFile(null);
    setUploadProgress(null);
  }

  /** Melhor saída do MediaRecorder neste navegador (ou undefined). */
  function pickRecorderMimeType(candidates: string[]): string | undefined {
    if (typeof MediaRecorder === "undefined") return undefined;
    for (const candidate of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(candidate)) return candidate;
      } catch {
        // Tipo inválido para este navegador: tenta o próximo.
      }
    }
    return undefined;
  }

  function recordPermissionMessage(error: unknown, mode: "audio" | "video"): string {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return mode === "audio"
        ? "O acesso ao microfone foi negado. Toque no cadeado ao lado do endereço, permita o microfone e tente de novo."
        : "O acesso à câmera e ao microfone foi negado. Toque no cadeado ao lado do endereço, permita câmera e microfone e tente de novo.";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return mode === "audio"
        ? "Não encontrei microfone neste aparelho."
        : "Não encontrei câmera neste aparelho.";
    }
    if (name === "NotReadableError") {
      return "O microfone ou a câmera está em uso por outro aplicativo. Feche-o e tente de novo.";
    }
    return mode === "audio"
      ? "Não consegui acessar o microfone neste aparelho."
      : "Não consegui acessar a câmera neste aparelho.";
  }

  function formatRecordTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    return `${minutes}:${String(totalSeconds % 60).padStart(2, "0")}`;
  }

  /** Para de gravar e abre a prévia (ou descarta, se cancel=true). */
  function stopRecording(cancel: boolean) {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    recorderRef.current = null;
    const stream = recordStreamRef.current;
    recordStreamRef.current = null;
    if (stream) for (const track of stream.getTracks()) track.stop();
    if (cancel) recordCancelledRef.current = true;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Já parado: o onstop já cuidou da prévia.
      }
    } else if (cancel) {
      setRecording(null);
    }
  }

  /** Começa a gravar (pede microfone/câmera só agora, ao tocar). */
  async function startRecording(mode: "audio" | "video") {
    if (recording || sending) return;
    setRecordError(null);
    setSendError(null);
    setEmojiOpen(false);
    setAttachOpen(false);
    setStickerOpen(false);
    if (pendingFile) removePendingFile();
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setRecordError(
        "Este navegador não permite gravar áudio/vídeo aqui. Abra o site em HTTPS (ou no endereço local) ou atualize o navegador.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        mode === "audio"
          ? { audio: true }
          : {
              audio: true,
              video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
            },
      );
      const mimeType = pickRecorderMimeType(
        mode === "audio" ? AUDIO_MIME_CANDIDATES : VIDEO_MIME_CANDIDATES,
      );
      const recorder = new MediaRecorder(
        stream,
        mimeType
          ? mode === "audio"
            ? { mimeType, audioBitsPerSecond: 128000 }
            : { mimeType, videoBitsPerSecond: 1000000, audioBitsPerSecond: 128000 }
          : undefined,
      );
      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      recorderRef.current = recorder;
      recordStreamRef.current = stream;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) recordChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setRecordError("A gravação falhou. Tente de novo.");
      };
      recorder.onstop = async () => {
        const cancelled = recordCancelledRef.current;
        recordCancelledRef.current = false;
        setRecording(null);
        if (cancelled) return;
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        // O navegador declara o tipo COM os codecs ("audio/webm;codecs=opus")
        // e pode gravar outro contêiner que o pedido: o que vale é o
        // conteúdo real, identificado pela assinatura do arquivo.
        const declared = baseMimeType(
          recorder.mimeType || (mode === "audio" ? "audio/webm" : "video/webm"),
        );
        const blob = new Blob(chunks, { type: declared });
        const max = mode === "audio" ? AUDIO_MAX_BYTES : VIDEO_MAX_BYTES;
        if (blob.size < 1) {
          setRecordError("A gravação ficou vazia. Tente de novo.");
          return;
        }
        if (blob.size > max) {
          setRecordError(
            mode === "audio"
              ? "O áudio ficou grande demais (máximo 5 MB). Grave um trecho mais curto."
              : "O vídeo ficou grande demais (máximo 15 MB). Grave um trecho mais curto.",
          );
          return;
        }
        let detected: string | null = null;
        try {
          const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
          detected = sniffRecordedMime(head, mode, declared);
        } catch {
          detected = null;
        }
        if (!detected) {
          setRecordError(
            "Não consegui identificar o formato da gravação neste aparelho. Atualize o navegador e tente de novo.",
          );
          return;
        }
        const ext = extensionForMime(detected);
        const file = new File([blob], `${mode}-${Date.now()}.${ext}`, { type: detected });
        setPendingFile({
          file,
          url: URL.createObjectURL(blob),
          kind: mode === "audio" ? "audio" : "video",
          recorded: true,
        });
        setDraft("");
        draftRef.current?.focus();
      };
      const startedAt = Date.now();
      recorder.start(250);
      setRecording({ mode, elapsedSec: 0, stream });
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        if (elapsed >= RECORD_MAX_SECONDS) {
          stopRecording(false);
          return;
        }
        setRecording((current) =>
          current ? { ...current, elapsedSec: elapsed } : current,
        );
      }, 500);
    } catch (error) {
      setRecordError(recordPermissionMessage(error, mode));
    }
  }

  async function uploadPendingFile(conversationId: number): Promise<ChatMessage> {
    if (!pendingFile) throw new Error("Nenhum arquivo selecionado.");
    const { file } = pendingFile;
    // Cifra no aparelho, antes de subir: o servidor guarda só bytes
    // opacos. A assinatura do arquivo é conferida aqui (o servidor não
    // consegue conferir o arquivo cifrado).
    const key = await prepareEncryptionFor(conversationId);
    let uploadBlob: Blob = file;
    let encrypted = false;
    // Gravação de voz/vídeo: sem legenda — vai só o arquivo, como no WhatsApp.
    let captionToSend: string | null = pendingFile.recorded ? null : draft.trim() || null;
    if (key) {
      if (!(await checkFileMagic(file))) {
        throw new Error("O conteúdo do arquivo não combina com o formato declarado.");
      }
      const plain = new Uint8Array(await file.arrayBuffer());
      const sealed = await encryptBytes(key, plain);
      uploadBlob = new Blob([sealed as BlobPart], { type: file.type });
      encrypted = true;
      if (captionToSend) captionToSend = await encryptText(key, captionToSend);
    } else {
      setCryptoNotice(legacyNotice());
    }
    const init = await fetchJson<{
      attachmentId: number;
      chunkSize: number;
      chunkCount: number;
    }>(`/api/chat/conversations/${conversationId}/attachments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: baseMimeType(file.type),
        sizeBytes: uploadBlob.size,
        caption: captionToSend,
        encrypted,
      }),
    });
    for (let index = 0; index < init.chunkCount; index += 1) {
      const slice = uploadBlob.slice(
        index * init.chunkSize,
        Math.min(uploadBlob.size, (index + 1) * init.chunkSize),
      );
      const response = await fetch(
        `/api/chat/attachments/${init.attachmentId}/chunks/${index}`,
        { method: "PUT", body: slice, cache: "no-store" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "O envio do arquivo falhou. Tente de novo.");
      }
      setUploadProgress(Math.round(((index + 1) / init.chunkCount) * 100));
    }
    const completed = await fetchJson<{ message: ChatMessage }>(
      `/api/chat/attachments/${init.attachmentId}/complete`,
      { method: "POST" },
    );
    const message = await decryptView(completed.message);
    // Guarda o arquivo claro no aparelho: na próxima abertura, a foto ou
    // o vídeo pinta do cache local, sem baixar nem decifrar de novo.
    if (message.attachment) {
      await putCachedAttachmentBlob({
        attachmentId: message.attachment.id,
        mimeType: baseMimeType(file.type),
        fileName: file.name,
        blob: file,
      });
    }
    return message;
  }

  async function sendMessage() {
    const text = draft.trim();
    if ((!text && !pendingFile) || !activeConversationId) return;
    markChatActivity();
    setSendError(null);
    clearThreadSearch();
    setEmojiOpen(false);
    setAttachOpen(false);
    if (pendingFile) {
      // Foto/vídeo: o upload em pedaços já mostra o progresso; sem otimista.
      setSending(true);
      try {
        const message = await uploadPendingFile(activeConversationId);
        appendMessage(message);
        removePendingFile();
        setDraft("");
        setRealtimeTyping(false);
        dismissIntro();
        window.dispatchEvent(new Event("bsp:notifications-changed"));
        refreshLists().catch(() => undefined);
        scheduleAccountBackupUpload(currentUserId);
      } catch (error) {
        setSendError(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
      } finally {
        setSending(false);
        setUploadProgress(null);
      }
      return;
    }
    // Texto: aparece na hora (otimista) e é confirmado pelo servidor.
    // O guarda evita duplicar se o mesmo texto for enviado duas vezes
    // seguidas antes da primeira resposta chegar.
    if (pendingTextsRef.current.has(text)) return;
    pendingTextsRef.current.add(text);
    const conversationId = activeConversationId;
    const tempId = tempIdRef.current;
    tempIdRef.current -= 1;
    // Menções com @ (só em grupos): quem foi mencionado no texto final.
    // O aparelho extrai do texto — apagar ou editar o "@Nome" antes de
    // enviar já tira a pessoa da lista — e o servidor valida os ids.
    const mentionedIds = activeGroup
      ? extractMentionedIds(text, activeGroup.members)
      : [];
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId,
      senderId: currentUserId,
      body: text,
      kind: "text",
      attachment: null,
      arrangement: null,
      reactions: [],
      createdAt: new Date().toISOString(),
      readAt: null,
      deliveryStatus: "sent",
      deliveredAt: null,
      pending: true,
      clientId: `local-${conversationId}-${tempId}`,
      // Na conversa que já era cifrada, a otimista já mostra o cadeado.
      encrypted: e2eeByConvRef.current[conversationId] === true,
      mentions: mentionedIds,
    };
    appendMessage(optimistic);
    setDraft("");
    setRealtimeTyping(false);
    setMentionQuery(null);
    setMentionIndex(0);
    try {
      // Cifra no aparelho antes de enviar (ou cai para o legado, com
      // aviso, quando o outro lado ainda não tem chave registrada).
      const key = await prepareEncryptionFor(conversationId);
      const payload = key
        ? {
            body: await encryptText(key, text),
            encrypted: true,
            clientId: optimistic.clientId,
            mentionedUserIds: mentionedIds,
          }
        : { body: text, clientId: optimistic.clientId, mentionedUserIds: mentionedIds };
      if (!key) setCryptoNotice(legacyNotice());
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      // A confirmada volta cifrada do servidor: decifra antes de trocar
      // a otimista por ela (o clientId casa as duas).
      const confirmed = await decryptView(data.message);
      replaceMessage(tempId, confirmed);
      dismissIntro();
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
      scheduleAccountBackupUpload(currentUserId);
    } catch (error) {
      markMessageFailed(
        tempId,
        error instanceof Error ? error.message : "Não foi possível enviar a mensagem.",
      );
    } finally {
      pendingTextsRef.current.delete(text);
    }
  }

  // --- Chamada de vídeo (Jitsi Meet gratuito) -------------------------------
  // Inicia a chamada (ou entra na que já está em andamento) e avisa os
  // outros participantes com uma mensagem-convite na conversa — cifrada
  // como as outras, para só quem participa da conversa saber da sala.
  // O áudio e o vídeo vão para o Jitsi, nunca para o servidor do bloco.
  async function startVideoCall() {
    if (!activeConversationId || videoCallBusy || videoCall) return;
    setVideoCallBusy(true);
    setVideoCallError(null);
    try {
      const data = await fetchJson<{
        call: ActiveVideoCall | null;
        created?: boolean;
        myDisplayName?: string;
      }>("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: activeConversationId, action: "start" }),
      });
      if (!data.call) throw new Error("Não foi possível iniciar a chamada de vídeo.");
      if (data.myDisplayName) setMyDisplayName(data.myDisplayName);
      activeCallRef.current = data.call;
      setActiveCall(data.call);
      // Só quem criou a chamada manda o convite: quem entra numa chamada
      // que já existe não duplica o aviso na conversa.
      if (data.created) await sendVideoCallInvite(data.call);
      const next = { room: data.call.room, callId: data.call.id };
      videoCallRef.current = next;
      setVideoCall(next);
    } catch (error) {
      setVideoCallError(
        error instanceof Error
          ? error.message
          : "Não foi possível iniciar a chamada de vídeo.",
      );
    } finally {
      setVideoCallBusy(false);
    }
  }

  /** Mensagem-convite da chamada: texto comum, cifrado como os outros. */
  async function sendVideoCallInvite(call: ActiveVideoCall) {
    const conversationId = activeConversationId;
    if (!conversationId) return;
    const text = buildVideoCallInviteBody(call);
    const tempId = tempIdRef.current;
    tempIdRef.current -= 1;
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId,
      senderId: currentUserId,
      body: text,
      kind: "text",
      attachment: null,
      arrangement: null,
      reactions: [],
      createdAt: new Date().toISOString(),
      readAt: null,
      deliveryStatus: "sent",
      deliveredAt: null,
      pending: true,
      clientId: `local-${conversationId}-${tempId}`,
      encrypted: e2eeByConvRef.current[conversationId] === true,
    };
    appendMessage(optimistic);
    try {
      const key = await prepareEncryptionFor(conversationId);
      const payload = key
        ? {
            body: await encryptText(key, text),
            encrypted: true,
            clientId: optimistic.clientId,
          }
        : { body: text, clientId: optimistic.clientId };
      if (!key) setCryptoNotice(legacyNotice());
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const confirmed = await decryptView(data.message);
      replaceMessage(tempId, confirmed);
      dismissIntro();
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
      scheduleAccountBackupUpload(currentUserId);
    } catch (error) {
      markMessageFailed(
        tempId,
        error instanceof Error ? error.message : "Não foi possível avisar a chamada.",
      );
    }
  }

  /** Sai da chamada e volta para a conversa (o modal já fechou). */
  async function closeVideoCall(recording?: CallEndedInfo | null) {
    const call = videoCallRef.current;
    const conversationId = activeConversationId;
    videoCallRef.current = null;
    setVideoCall(null);
    // Houve gravação: abre o painel pós-reunião (baixar/descartar,
    // transcrever, avaliar). O vídeo nunca sai do aparelho.
    if (call && conversationId && recording && recording.source) {
      setEndedCall({
        callId: call.callId,
        conversationId,
        title: activeGroup
          ? activeGroup.name
          : (activePerson?.displayName ?? "Conversa"),
        ended: recording,
        // Nomes de quem estava na chamada, na ordem de entrada (vindos do
        // Jitsi); sem eles, cai no nome da conversa (pessoa ou grupo).
        participantNames:
          recording.participants && recording.participants.length > 0
            ? recording.participants.map((participant) => participant.name)
            : [
                myDisplayName,
                activeGroup
                  ? activeGroup.name
                  : (activePerson?.displayName ?? "Participante"),
              ],
      });
    }
    if (!call || !conversationId) return;
    try {
      await fetchJson("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, action: "leave" }),
      });
    } catch {
      // Sair não depende do servidor responder: sem o "estou aqui", a
      // chamada acaba sozinha em 2 minutos mesmo assim.
    }
    void refreshActiveCall(conversationId);
  }

  /** Envia uma figurinha do bloco (sem bolha de texto, grande). */
  async function sendSticker(sticker: BspSticker) {
    if (!activeConversationId || sending) return;
    setEmojiOpen(false);
    setStickerOpen(false);
    setSendError(null);
    clearThreadSearch();
    setSending(true);
    try {
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "sticker", stickerId: sticker.id }),
        },
      );
      appendMessage(data.message);
      dismissIntro();
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível enviar a figurinha.",
      );
    } finally {
      setSending(false);
    }
  }

  // --- Figurinhas pessoais: biblioteca no aparelho, envio como anexo -------
  // A coleção vive no IndexedDB deste aparelho (nunca no servidor). O envio
  // usa o mesmo upload em pedaços de foto/vídeo, com purpose "sticker": o
  // arquivo atravessa o servidor inteiro (a animação é preservada) e vira
  // mensagem de figurinha visível só aos dois participantes.

  const refreshPersonalStickers = useCallback(async () => {
    setPersonalLoading(true);
    try {
      const items = await listPersonalStickers();
      setPersonalUrls((current) => {
        for (const url of Object.values(current)) URL.revokeObjectURL(url);
        const next: Record<string, string> = {};
        for (const item of items) next[item.id] = URL.createObjectURL(item.blob);
        return next;
      });
      setPersonalStickers(items);
    } catch {
      setPersonalNote("Não consegui abrir as figurinhas deste aparelho.");
    } finally {
      setPersonalLoading(false);
    }
  }, []);

  /** Estado da caixa de correio de sincronização deste usuário. */
  const refreshSyncStatus = useCallback(async () => {
    try {
      const status = await getStickerSyncStatus(getStickerDeviceId());
      setSyncStatus(status);
      setSyncedKeys(getSyncedStickerKeys());
    } catch {
      setSyncStatus(null);
    }
  }, []);

  /**
   * Envia a coleção deste aparelho para a caixa de correio: o outro
   * aparelho puxa de lá e o pacote some. Expira em 7 dias se ninguém baixar.
   */
  async function sendSyncPackage() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncProgress("Preparando suas figurinhas…");
    setPersonalNote(null);
    try {
      const exported = await exportPersonalStickersForSync();
      if (exported.items.length === 0) {
        setPersonalNote("Você ainda não tem figurinhas para sincronizar.");
        return;
      }
      setSyncProgress(`Enviando ${exported.items.length} figurinha(s)…`);
      const result = await uploadStickerSyncPackage(exported);
      markStickersSynced(exported.items.map((item) => item.syncKey));
      await refreshSyncStatus();
      setPersonalNote(
        `Pacote enviado: ${result.stickerCount} figurinha(s) esperando seus outros aparelhos por até 7 dias.`,
      );
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui enviar suas figurinhas.",
      );
    } finally {
      setSyncBusy(false);
      setSyncProgress(null);
    }
  }

  /**
   * Puxa o pacote do outro aparelho: mescla sem duplicar nem apagar o que
   * só existe aqui, e confirma — aí o servidor apaga o pacote na hora.
   */
  async function pullSyncPackage() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncProgress("Baixando suas figurinhas…");
    setPersonalNote(null);
    try {
      const pkg = await downloadStickerSyncPackage();
      const merged = await mergeSyncedStickers(pkg.items);
      await confirmStickerSyncPackage(pkg.packageId);
      markStickersSynced(pkg.items.map((item) => item.syncKey));
      await refreshPersonalStickers();
      await refreshSyncStatus();
      setPersonalNote(
        merged.added > 0
          ? `Pronto: ${merged.added} figurinha(s) chegaram neste aparelho${
              merged.skipped > 0 ? ` (${merged.skipped} já estavam aqui)` : ""
            }.`
          : "Tudo já estava neste aparelho — nada duplicado.",
      );
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui puxar suas figurinhas.",
      );
    } finally {
      setSyncBusy(false);
      setSyncProgress(null);
    }
  }

  /** Cancela o envio: apaga o pacote do servidor antes de alguém baixar. */
  async function cancelSyncPackage() {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      await cancelStickerSyncPackage();
      await refreshSyncStatus();
      setPersonalNote("Envio cancelado: o pacote foi apagado do servidor.");
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui cancelar o envio.",
      );
    } finally {
      setSyncBusy(false);
    }
  }

  // A biblioteca é carregada quando a pessoa abre a aba "Figurinhas
  // figurinhas" (ou reabre o painel já nela) — carregar em efeito
  // dispararia setState em cascata a cada abertura do painel.

  /** Upload em pedaços de uma figurinha pessoal; devolve a mensagem criada. */
  async function uploadStickerFile(file: File, stickerName: string): Promise<ChatMessage> {
    if (!activeConversationId) throw new Error("Abra uma conversa para enviar a figurinha.");
    // Figurinha pessoal cifrada como a foto: o arquivo e o nome viajam
    // opacos; o servidor guarda só os pedaços cifrados.
    const key = await prepareEncryptionFor(activeConversationId);
    let uploadBlob: Blob = file;
    let encrypted = false;
    let captionToSend = stickerName;
    if (key) {
      if (!(await checkFileMagic(file))) {
        throw new Error("O conteúdo do arquivo não combina com o formato declarado.");
      }
      const sealed = await encryptBytes(key, new Uint8Array(await file.arrayBuffer()));
      uploadBlob = new Blob([sealed as BlobPart], { type: file.type });
      encrypted = true;
      captionToSend = await encryptText(key, stickerName);
    } else {
      setCryptoNotice(legacyNotice());
    }
    const init = await fetchJson<{
      attachmentId: number;
      chunkSize: number;
      chunkCount: number;
    }>(`/api/chat/conversations/${activeConversationId}/attachments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: baseMimeType(file.type),
        sizeBytes: uploadBlob.size,
        caption: captionToSend,
        purpose: "sticker",
        encrypted,
      }),
    });
    for (let index = 0; index < init.chunkCount; index += 1) {
      const slice = uploadBlob.slice(
        index * init.chunkSize,
        Math.min(uploadBlob.size, (index + 1) * init.chunkSize),
      );
      const response = await fetch(
        `/api/chat/attachments/${init.attachmentId}/chunks/${index}`,
        { method: "PUT", body: slice, cache: "no-store" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "O envio da figurinha falhou. Tente de novo.");
      }
      setUploadProgress(Math.round(((index + 1) / init.chunkCount) * 100));
    }
    const completed = await fetchJson<{ message: ChatMessage }>(
      `/api/chat/attachments/${init.attachmentId}/complete`,
      { method: "POST" },
    );
    const message = await decryptView(completed.message);
    // Guarda a figurinha clara no aparelho: pinta do cache na próxima vez.
    if (message.attachment) {
      await putCachedAttachmentBlob({
        attachmentId: message.attachment.id,
        mimeType: baseMimeType(file.type),
        fileName: file.name,
        blob: file,
      });
    }
    return message;
  }

  async function sendPersonalStickerFile(file: File, stickerName: string) {
    if (!activeConversationId || sending) return;
    setEmojiOpen(false);
    setStickerOpen(false);
    setImportPreview(null);
    setSendError(null);
    clearThreadSearch();
    setSending(true);
    try {
      const message = await uploadStickerFile(file, stickerName);
      appendMessage(message);
      dismissIntro();
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível enviar a figurinha.",
      );
    } finally {
      setSending(false);
      setUploadProgress(null);
    }
  }

  async function sendPersonalSticker(sticker: PersonalSticker) {
    const blob = await getPersonalStickerBlob(sticker.id);
    if (!blob) {
      setPersonalNote("Essa figurinha não está mais neste aparelho.");
      await refreshPersonalStickers();
      return;
    }
    const file = new File([blob], `${sticker.name}.${sticker.mimeType.split("/")[1] ?? "webp"}`, {
      type: sticker.mimeType,
    });
    await sendPersonalStickerFile(file, sticker.name);
  }

  function chooseImportFile(file: File | undefined) {
    if (!file) return;
    const check = validateStickerFile(file);
    if (!check.ok) {
      setSendError(check.error);
      return;
    }
    if (importPreview) URL.revokeObjectURL(importPreview.url);
    const name = personalStickerNameFromFile(file.name);
    setImportPreview({ file, url: URL.createObjectURL(file), name });
    setImportName(name);
    setStickerTab("minhas");
  }

  async function confirmImport(sendAfter: boolean) {
    if (!importPreview) return;
    const name = importName.trim() || importPreview.name;
    const file = importPreview.file;
    try {
      await savePersonalSticker({
        name,
        mimeType: file.type,
        blob: file,
        source: "importada",
      });
      setPersonalNote(
        sendAfter
          ? "Figurinha salva neste aparelho e enviada."
          : "Figurinha salva nas suas figurinhas, neste aparelho.",
      );
      await refreshPersonalStickers();
      if (sendAfter) {
        await sendPersonalStickerFile(file, name);
        URL.revokeObjectURL(importPreview.url);
      } else {
        URL.revokeObjectURL(importPreview.url);
        setImportPreview(null);
      }
    } catch {
      setSendError("Não consegui guardar essa figurinha neste aparelho.");
    }
  }

  async function removePersonalSticker(id: string) {
    try {
      await deletePersonalSticker(id);
      setConfirmDeleteId(null);
      setPersonalNote("Figurinha apagada deste aparelho. As mensagens já enviadas continuam na conversa.");
      await refreshPersonalStickers();
    } catch {
      setSendError("Não consegui apagar essa figurinha.");
    }
  }

  /**
   * Destinatário salva uma figurinha recebida na PRÓPRIA biblioteca: sem
   * tocar aqui, ele vê a figurinha na conversa mas não ganha ela na
   * biblioteca dele. Baixa o anexo (só participantes têm acesso) e
   * guarda no aparelho dele.
   */
  async function saveReceivedSticker(message: ChatMessage) {
    if (!message.attachment || message.attachment.kind !== "sticker") return;
    setSavingReceivedId(message.id);
    setPersonalNote(null);
    try {
      // Anexo cifrado: baixa os bytes opacos e decifra no aparelho.
      const blob = await fetchAttachmentBlob(message);
      if (!blob) throw new Error("Não consegui baixar essa figurinha.");
      const check = validateStickerFile(blob);
      if (!check.ok) throw new Error(check.error);
      await savePersonalSticker({
        name: personalStickerNameFromFile(message.attachment.fileName),
        mimeType: blob.type || message.attachment.mimeType,
        blob,
        source: "importada",
      });
      setPersonalNote("Figurinha salva nas suas figurinhas, neste aparelho.");
      await refreshPersonalStickers();
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui salvar essa figurinha.",
      );
    } finally {
      setSavingReceivedId(null);
    }
  }

  /** Conjunto das chaves favoritadas, para o ☆/★ saber o estado na hora. */
  const favKeySet = useMemo(
    () => new Set(favorites.map((entry) => entry.key)),
    [favorites],
  );

  /** Inverte a estrela de uma figurinha do bloco (na mensagem ou na grade). */
  function toggleBspFavorite(stickerId: string) {
    setFavorites(toggleFavoriteKey(favoriteKeyForBsp(stickerId)).favorites);
  }

  /** Inverte a estrela de uma figurinha da biblioteca pessoal. */
  function togglePersonalFavorite(sticker: PersonalSticker) {
    if (!sticker.syncKey) return;
    setFavorites(toggleFavoriteKey(favoriteKeyForPersonal(sticker.syncKey)).favorites);
  }

  /**
   * Favorita uma figurinha recebida na conversa (do bloco, pessoal ou
   * externa/Giphy): tocar de novo tira a estrela, sem apagar nada.
   * Figurinha de anexo ainda não salva na biblioteca é guardada junto
   * com a estrela — sem os bytes, a favorita sumiria ao fechar o site.
   */
  async function favoriteReceivedSticker(message: ChatMessage) {
    if (message.kind === "sticker" && message.stickerId && bspStickerById(message.stickerId)) {
      toggleBspFavorite(message.stickerId);
      return;
    }
    if (!message.attachment || message.attachment.kind !== "sticker") return;
    const busyKey = `msg:${message.id}`;
    if (favoriteBusy === busyKey) return;
    setFavoriteBusy(busyKey);
    setPersonalNote(null);
    try {
      const blob = await fetchAttachmentBlob(message);
      if (!blob) throw new Error("Não consegui baixar essa figurinha.");
      const syncKey = await computeStickerSyncKey(blob);
      const key = favoriteKeyForPersonal(syncKey);
      if (isFavoriteKey(key)) {
        setFavorites(setFavoriteKey(key, false).favorites);
        setPersonalNote("Figurinha tirada das favoritas. Ela continua na sua biblioteca, se já estava lá.");
        return;
      }
      const existing = await listPersonalStickers();
      if (!existing.some((item) => item.syncKey === syncKey)) {
        await savePersonalSticker({
          name: personalStickerNameFromFile(message.attachment.fileName),
          mimeType: blob.type || message.attachment.mimeType,
          blob,
          source: "importada",
        });
        await refreshPersonalStickers();
      }
      setFavorites(setFavoriteKey(key, true).favorites);
      setAttachmentFavKeys((current) => ({ ...current, [message.id]: key }));
      setPersonalNote("Figurinha favoritada — ela está na aba Favoritas e nas suas figurinhas.");
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui favoritar essa figurinha.",
      );
    } finally {
      setFavoriteBusy(null);
    }
  }

  // --- Giphy: busca em português, prévia animada, envio como figurinha ---
  // A figurinha do Giphy viaja como anexo de figurinha (o mesmo caminho
  // das pessoais, cifrado quando a conversa tem chave); não entra na
  // biblioteca sozinha — quem quiser guardar toca na ★ da mensagem.

  const loadGiphy = useCallback(async (query: string, offset = 0) => {
    setGiphyLoading(true);
    setGiphyError(null);
    try {
      const data = await searchGiphy(query, offset);
      setGiphyConfigured(data.configured);
      setGiphyLoaded(true);
      setGiphyResults((current) => (offset === 0 ? data.results : [...current, ...data.results]));
      setGiphyTotal(data.total);
    } catch (error) {
      setGiphyError(
        error instanceof Error ? error.message : "Não consegui buscar no Giphy. Tente de novo.",
      );
    } finally {
      setGiphyLoading(false);
    }
  }, []);

  async function sendGiphySticker(result: GiphyStickerResult) {
    if (!activeConversationId || sending || giphySendingId) return;
    setGiphySendingId(result.id);
    setSendError(null);
    try {
      const response = await fetch(result.sendUrl);
      if (!response.ok) throw new Error("Não consegui baixar essa figurinha do Giphy.");
      const blob = await response.blob();
      const check = validateStickerFile(blob);
      if (!check.ok) throw new Error(check.error);
      const file = new File([blob], `giphy-${result.id}.gif`, {
        type: blob.type || "image/gif",
      });
      await sendPersonalStickerFile(file, result.title);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui enviar essa figurinha do Giphy.",
      );
    } finally {
      setGiphySendingId(null);
    }
  }

  /** Criador: salva a figurinha feita no aparelho (e envia, se pedido). */
  async function handleCreatedSticker(blob: Blob, stickerName: string, send: boolean) {
    try {
      await savePersonalSticker({
        name: stickerName,
        mimeType: blob.type || "image/webp",
        blob,
        source: "criada",
      });
      setCreatorFile(null);
      await refreshPersonalStickers();
      if (send) {
        const file = new File([blob], `${stickerName}.webp`, { type: blob.type || "image/webp" });
        await sendPersonalStickerFile(file, stickerName);
      } else {
        setPersonalNote("Figurinha criada e salva nas suas figurinhas, neste aparelho.");
      }
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não consegui guardar a figurinha criada.",
      );
    }
  }

  /** Tenta de novo uma mensagem de texto que falhou, sem perder o texto. */
  async function retrySend(message: ChatMessage) {
    if (!activeConversationId || message.kind !== "text") return;
    const merged = messagesRef.current.map((item) =>
      item.id === message.id ? { ...item, pending: true, failed: false } : item,
    );
    messagesRef.current = merged;
    setMessages(merged);
    setSendError(null);
    try {
      // Tenta de novo cifrando, como no envio original (o texto guardado
      // no aparelho está claro; o que foi para o servidor estava cifrado).
      // A menção vai junto de novo: o "@Nome" continua no texto.
      const key = await prepareEncryptionFor(activeConversationId);
      const mentionedIds =
        message.mentions ??
        (activeGroup ? extractMentionedIds(message.body, activeGroup.members) : []);
      const payload = key
        ? {
            body: await encryptText(key, message.body),
            encrypted: true,
            clientId: message.clientId ?? undefined,
            mentionedUserIds: mentionedIds,
          }
        : {
            body: message.body,
            clientId: message.clientId ?? undefined,
            mentionedUserIds: mentionedIds,
          };
      if (!key) setCryptoNotice(legacyNotice());
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      replaceMessage(message.id, await decryptView(data.message));
      dismissIntro();
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
    } catch (error) {
      markMessageFailed(
        message.id,
        error instanceof Error ? error.message : "Não foi possível enviar a mensagem.",
      );
    }
  }

  async function toggleReaction(message: ChatMessage, emoji: string) {
    if (!activeConversationId) return;
    setReactionFor(null);
    setReactionAnchor(null);
    setReactionFullOpen(false);
    try {
      const data = await fetchJson<{ reactions: ChatReaction[] }>(
        `/api/chat/conversations/${activeConversationId}/messages/${message.id}/reactions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emoji }),
        },
      );
      const merged = messagesRef.current.map((item) =>
        item.id === message.id ? { ...item, reactions: data.reactions } : item,
      );
      messagesRef.current = merged;
      setMessages(merged);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Não foi possível reagir.");
    }
  }

  /** Apaga a própria mensagem (com confirmação no modal): some para os
   * dois lados e vira o aviso discreto. O outro lado recebe pelo
   * polling, sem precisar recarregar. */
  async function deleteMessage(message: ChatMessage) {
    if (!activeConversationId || deleting) return;
    setDeleting(true);
    setSendError(null);
    try {
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${activeConversationId}/messages/${message.id}`,
        { method: "DELETE" },
      );
      const merged = messagesRef.current.map((item) =>
        item.id === message.id ? data.message : item,
      );
      messagesRef.current = merged;
      setMessages(merged);
      writeCaches(activeConversationId, merged);
      setDeleteTarget(null);
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível apagar a mensagem.",
      );
    } finally {
      setDeleting(false);
    }
  }

  function openReactionPicker(message: ChatMessage, anchorEl?: HTMLElement | null) {
    const rect = anchorEl?.getBoundingClientRect();
    const pillHeight = 64;
    const margin = 8;
    const placeAbove = rect ? rect.top >= pillHeight + margin + 8 : true;
    const rawTop = rect
      ? placeAbove
        ? rect.top - margin - pillHeight
        : rect.bottom + margin
      : Math.max(8, window.innerHeight / 2 - 32);
    const top = Math.min(Math.max(8, rawTop), Math.max(8, window.innerHeight - pillHeight - 8));
    setReactionFor(message.id);
    setReactionAnchor({ top, placeAbove });
    setReactionFullOpen(false);
    setReactionEmojiSearch("");
    setEmojiOpen(false);
    setAttachOpen(false);
    setStickerOpen(false);
  }

  function closeReactionPicker() {
    setReactionFor(null);
    setReactionAnchor(null);
    setReactionFullOpen(false);
  }

  function reactWith(emoji: string) {
    const message = messagesRef.current.find((item) => item.id === reactionFor);
    if (message) void toggleReaction(message, emoji);
  }

  function cancelLongPress() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }

  function startLongPress(event: ReactPointerEvent, message: ChatMessage) {
    // Aviso de mensagem apagada não abre nada: não há o que reagir.
    if (message.deletedAt) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, video")) return;
    longPressStartRef.current = { x: event.clientX, y: event.clientY };
    cancelLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      openReactionPicker(message, messageRefs.current.get(message.id) ?? undefined);
    }, 550);
  }

  function moveLongPress(event: ReactPointerEvent) {
    const start = longPressStartRef.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancelLongPress();
  }

  useEffect(() => {
    if (reactionFor === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeReactionPicker();
    };
    const scroller = scrollRef.current;
    scroller?.addEventListener("scroll", closeReactionPicker, { capture: true });
    window.addEventListener("resize", closeReactionPicker);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      scroller?.removeEventListener("scroll", closeReactionPicker, { capture: true });
      window.removeEventListener("resize", closeReactionPicker);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [reactionFor]);

  // Fecha o modal de apagar com Escape.
  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDeleteTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteTarget]);

  async function openSavedPicker() {
    setAttachOpen(false);
    setSavedPickerOpen(true);
    setSavedLoading(true);
    setSavedError(null);
    try {
      const data = await fetchJson<{ compositions: SavedArrangement[] }>(
        "/api/music/compositions",
      );
      setSavedArrangements(data.compositions ?? []);
    } catch (error) {
      setSavedError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar seus estudos salvos.",
      );
    } finally {
      setSavedLoading(false);
    }
  }

  async function sendSavedArrangement(song: SavedArrangement) {
    if (!activeConversationId || sending) return;
    setSending(true);
    setSendError(null);
    clearThreadSearch();
    try {
      // O recado que acompanha o estudo também é cifrado (o arranjo em
      // si é um artefato do estúdio e continua com título/metadados no
      // servidor). Sem cifra, o recado claro vai como antes.
      const key = await prepareEncryptionFor(activeConversationId);
      const note = draft.trim() || null;
      const encryptedNote = key && note ? await encryptText(key, note) : null;
      if (note && !key) setCryptoNotice(legacyNotice());
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "arrangement",
            compositionId: song.id,
            body: encryptedNote ? null : note,
            encryptedNote,
          }),
        },
      );
      appendMessage(await decryptView(data.message));
      dismissIntro();
      setDraft("");
      setSavedPickerOpen(false);
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshLists().catch(() => undefined);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível enviar o estudo.",
      );
    } finally {
      setSending(false);
    }
  }

  async function openArrangement(shareId: number) {
    setArrangementLoading(true);
    setSendError(null);
    try {
      const data = await fetchJson<{ share: ArrangementShare }>(
        `/api/chat/arrangements/${shareId}`,
      );
      setArrangementShare(data.share);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível abrir o estudo.",
      );
    } finally {
      setArrangementLoading(false);
    }
  }

  function stopArrangement() {
    arrangementStopRef.current?.();
    arrangementStopRef.current = null;
    setArrangementPlaying(false);
  }

  async function playArrangement() {
    if (!arrangementShare) return;
    if (arrangementPlaying) {
      stopArrangement();
      return;
    }
    try {
      const { startSongArrangementPreview } = await import("@/lib/music-preview");
      const handle = await startSongArrangementPreview({
        arrangement: arrangementShare.arrangement as never,
        bpm: arrangementShare.bpm,
        sourceMode: "real",
        loopMode: "none",
      });
      arrangementStopRef.current = () => handle.stop();
      setArrangementPlaying(true);
      const totalBars = arrangementShare.arrangement.sections.reduce(
        (sum, section) => sum + Math.max(1, section.bars),
        0,
      );
      const durationMs = totalBars * 4 * (60000 / arrangementShare.bpm) + 500;
      window.setTimeout(() => {
        if (arrangementStopRef.current) stopArrangement();
      }, durationMs);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Não foi possível ouvir o estudo.",
      );
    }
  }

  const visibleEmojiCategories = useMemo(() => {
    const term = normalizeText(emojiSearch);
    if (!term) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((category) => ({
      ...category,
      emojis: category.emojis.filter(
        (item) =>
          normalizeText(item.name).includes(term) ||
          normalizeText(category.label).includes(term),
      ),
    })).filter((category) => category.emojis.length > 0);
  }, [emojiSearch]);

  const visibleStickers = useMemo(() => {
    const term = normalizeText(emojiSearch);
    if (!term) return BSP_STICKERS;
    return BSP_STICKERS.filter(
      (sticker) =>
        normalizeText(sticker.name).includes(term) ||
        normalizeText("bloco").includes(term),
    );
  }, [emojiSearch]);

  /** Figurinhas do painel próprio (busca própria, separada da de emojis). */
  const panelStickers = useMemo(() => {
    const term = normalizeText(stickerSearch);
    if (!term) return BSP_STICKERS;
    return BSP_STICKERS.filter(
      (sticker) =>
        normalizeText(sticker.name).includes(term) ||
        normalizeText("bloco").includes(term),
    );
  }, [stickerSearch]);

  /** Biblioteca pessoal do aparelho, filtrada pela mesma busca. */
  const panelPersonalStickers = useMemo(() => {
    const term = normalizeText(stickerSearch);
    if (!term) return personalStickers;
    return personalStickers.filter((sticker) => normalizeText(sticker.name).includes(term));
  }, [stickerSearch, personalStickers]);

  /** Favoritas do bloco, filtradas pela mesma busca do painel. */
  const panelFavoriteBsp = useMemo(() => {
    const term = normalizeText(stickerSearch);
    return BSP_STICKERS.filter(
      (sticker) =>
        favKeySet.has(favoriteKeyForBsp(sticker.id)) &&
        (!term ||
          normalizeText(sticker.name).includes(term) ||
          normalizeText("bloco").includes(term)),
    );
  }, [stickerSearch, favKeySet]);

  /** Favoritas pessoais (só as que ainda estão na biblioteca do aparelho). */
  const panelFavoritePersonal = useMemo(() => {
    const term = normalizeText(stickerSearch);
    return personalStickers.filter(
      (sticker) =>
        sticker.syncKey &&
        favKeySet.has(favoriteKeyForPersonal(sticker.syncKey)) &&
        (!term || normalizeText(sticker.name).includes(term)),
    );
  }, [stickerSearch, personalStickers, favKeySet]);

  const reactionVisibleStickers = useMemo(() => {
    const term = normalizeText(reactionEmojiSearch);
    if (!term) return BSP_STICKERS;
    return BSP_STICKERS.filter(
      (sticker) =>
        normalizeText(sticker.name).includes(term) ||
        normalizeText("bloco").includes(term),
    );
  }, [reactionEmojiSearch]);

  const reactionVisibleEmojiCategories = useMemo(() => {
    const term = normalizeText(reactionEmojiSearch);
    if (!term) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((category) => ({
      ...category,
      emojis: category.emojis.filter(
        (item) =>
          normalizeText(item.name).includes(term) ||
          normalizeText(category.label).includes(term),
      ),
    })).filter((category) => category.emojis.length > 0);
  }, [reactionEmojiSearch]);

  const reactionMessage = useMemo(
    () =>
      reactionFor === null
        ? null
        : messages.find((item) => item.id === reactionFor) ?? null,
    [messages, reactionFor],
  );

  const tridentReactedByMe =
    reactionMessage?.reactions?.find(
      (reaction) => reaction.emoji === BSP_TRIDENT_REACTION,
    )?.reactedByMe ?? false;

  useEffect(() => () => arrangementStopRef.current?.(), []);

  /**
   * Fecha a conversa e volta para a lista — empilhando a lista no
   * histórico, para o botão voltar do celular (e o do navegador) sair
   * da conversa para a lista, e só o segundo voltar sair de Conversas.
   * Quando o voltar já andou (a URL já está na lista), fecha só o
   * estado, sem empilhar nada (history: "none").
   */
  function closeThread(options?: { history?: "push" | "none" }) {
    setActiveConversationId(null);
    // Fechar a conversa volta a janela ao tamanho normal: o botão de
    // maximizar vive no cabeçalho da conversa, e sem ele a pessoa ficaria
    // presa na tela cheia (só o Esc sairia).
    setMaximized(false);
    activeIdRef.current = null;
    setActivePerson(null);
    setActiveGroup(null);
    activeGroupRef.current = null;
    setMessages([]);
    messagesRef.current = [];
    setThreadSearchOpen(false);
    setThreadSearch("");
    setThreadSearchIndex(0);
    setThreadSearchFocusId(null);
    setSearchListOpen(false);
    setMediaOpen(false);
    setGroupManageOpen(false);
    if (options?.history === "none") return;
    if (urlConversationIdRef.current !== null) {
      urlConversationIdRef.current = null;
      router.push("/conversas", { scroll: false });
    }
  }

  const threadOpen = activeConversationId !== null;
  const isGroupThread = activeGroup !== null;

  return (
    <>
      {/* Título grande: some junto com o texto de explicação, depois da
          primeira mensagem enviada ou recebida (mesma regra: showIntro).
          A faixa "Você está em Conversas" do cabeçalho continua sempre. */}
      {showIntro && (
        <h1 className="font-display text-4xl text-lago sm:text-5xl">Conversas</h1>
      )}
      {showIntro && (
        <div className="mb-4 rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-5 shadow-[0_16px_40px_rgba(14,46,62,0.12)] sm:p-6">
          <p className="font-display text-xl text-lago">Como funciona o chat do bloco</p>
          <p className="mt-2 max-w-2xl font-semibold text-tinta/75">
            Converse diretamente com outras pessoas do bloco. As mensagens são
            privadas e cifradas de ponta a ponta: só você e a outra pessoa
            leem a conversa, e o histórico fica guardado no seu aparelho —
            o servidor só entrega o que ainda não foi recebido. Faça o backup
            com senha (em “🔒 Backup”, na lista de conversas) antes de trocar
            de aparelho: sem ele, o histórico não volta.
          </p>
          <p className="mt-2 max-w-2xl font-semibold text-tinta/75">
            Também dá para conversar em grupo, com as mesmas funções da
            conversa privada: texto, foto, vídeo, figurinha, reação e
            criptografia de ponta a ponta. Só administradores do site podem
            criar grupos.
          </p>
          <p className="mt-3 text-sm font-bold text-tinta/55">
            Este aviso aparece só na primeira vez — depois da sua primeira
            mensagem, ele some e o chat fica no formato do WhatsApp.
          </p>
        </div>
      )}
    <div
      ref={panelRef}
      className={`w-full min-w-0 max-w-full overflow-hidden bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)] ${
        showIntro ? "mt-6" : ""
      } ${
        maximized
          ? // Tela cheia: cobre o cabeçalho e o resto da página; a altura
            // vem do inset-0 (o efeito de medição limpa a altura inline).
            "fixed inset-0 z-[70] flex flex-col"
          : `rounded-[2rem] border border-[#0E2E3E]/10 ${
              layoutFixed
                ? // Altura de reserva antes da primeira medição (o efeito
                  // de ajuste troca pela altura medida de verdade).
                  "sticky top-[4.5rem] flex h-[calc(100dvh-5.5rem)] flex-col sm:top-20 sm:h-[calc(100dvh-6.5rem)]"
                : ""
            }`
      }`}
    >
      <div
        className={`grid min-w-0 grid-cols-[minmax(0,1fr)] md:grid-cols-[20rem_minmax(0,1fr)] ${
          layoutFixed ? "min-h-0 flex-1" : ""
        }`}
      >
        {/* Lista de conversas / seletor de nova conversa */}
        <aside
          className={`min-w-0 max-w-full border-[#0E2E3E]/15 md:border-r-2 ${
            layoutFixed
              ? `min-h-0 flex-col ${threadOpen ? "hidden md:flex" : "flex"}`
              : `md:block ${threadOpen ? "hidden" : "block"}`
          }`}
          aria-label={pickerOpen ? "Nova conversa" : "Suas conversas"}
        >
          {pickerOpen ? (
            <div className="shrink-0 border-b-2 border-[#0E2E3E]/10 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E2E3E]/20 px-2.5 py-2 text-sm font-extrabold md:px-3"
                >
                  <BackArrow className="h-5 w-auto" />
                  <span className="hidden md:inline">Voltar</span>
                </button>
                <h2 className="min-w-0 font-display text-xl text-lago">Nova conversa</h2>
              </div>
              <p className="mt-2 text-sm font-semibold text-tinta/70">
                Escolha uma pessoa para conversar em privado. Só vocês dois veem as
                mensagens.
              </p>
              <label className="mt-3 block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="chat-picker-search">
                Buscar por nome
              </label>
              <input
                id="chat-picker-search"
                type="search"
                value={pickerSearch}
                onChange={(event) => setPickerSearch(event.target.value)}
                placeholder="Digite um nome…"
                className="mt-1 box-border w-full min-w-0 max-w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
              />
              <label className="mt-3 block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="chat-picker-instrument">
                Instrumento / naipe
              </label>
              <select
                id="chat-picker-instrument"
                value={instrumentFilter}
                onChange={(event) => setInstrumentFilter(event.target.value)}
                className="mt-1 box-border w-full min-w-0 max-w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
              >
                <option value="all">Todas as pessoas</option>
                {instruments.map((instrument) => (
                  <option key={instrument} value={instrument}>
                    {instrument}
                  </option>
                ))}
                {hasPeopleWithoutInstrument && (
                  <option value="__none__">Sem instrumento informado</option>
                )}
              </select>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-tinta/60" aria-live="polite">
                  {peopleLoading
                    ? "Carregando pessoas…"
                    : peopleError
                      ? "Não foi possível carregar as pessoas"
                      : pickerPeople.length === 1
                        ? "1 pessoa encontrada"
                        : `${pickerPeople.length} pessoas encontradas`}
                </p>
                {pickerHasFilters && (
                  <button
                    type="button"
                    onClick={clearPickerFilters}
                    className="shrink-0 rounded-full bg-lago px-3 py-1.5 text-xs font-extrabold text-creme"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="shrink-0 border-b-2 border-[#0E2E3E]/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 font-display text-xl text-lago">Suas conversas</h2>
                <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBackupOpen(true)}
                    className="rounded-full border border-lago px-3 py-2 text-sm font-extrabold text-lago transition hover:-translate-y-0.5"
                    title="Backup e privacidade das conversas"
                  >
                    <LockIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Backup
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPickerOpen(true); void refreshPeople(); }}
                    className="rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition hover:-translate-y-0.5"
                  >
                    <PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Nova conversa
                  </button>
                  {isSiteAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setGroupCreateError(null);
                        setGroupCreateOpen(true);
                        void refreshPeople();
                      }}
                      className="rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme transition hover:-translate-y-0.5"
                    >
                      <PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Novo grupo
                    </button>
                  )}
                </span>
              </div>
              <label className="sr-only" htmlFor="chat-search">
                Buscar conversa por nome ou naipe
              </label>
              <input
                id="chat-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar conversa por nome ou naipe…"
                className="mt-3 box-border w-full min-w-0 max-w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
              />
            </div>
          )}

          {accountBackupBanner && (
            <div className="border-b-2 border-[#0E2E3E]/10 bg-[#E7F2E4] p-4">
              <p className="text-sm font-extrabold text-[#1F5C2E]">
                <RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Suas conversas estão voltando para este aparelho
              </p>
              <p className="mt-1 text-sm font-semibold text-tinta/75">
                Este aparelho está buscando as chaves das suas conversas nos seus outros aparelhos —
                as mensagens aparecem sozinhas quando um deles estiver online. Se preferir, você
                também pode restaurar o backup com a sua senha.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAccountBackupBanner(false);
                    try {
                      sessionStorage.setItem(
                        `bsp:account-backup-dismissed:${currentUserId}`,
                        "1",
                      );
                    } catch {
                      // Sem armazenamento de sessão: o banner volta na próxima visita.
                    }
                  }}
                  className="rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Entendi
                </button>
                <button
                  type="button"
                  onClick={() => setBackupOpen(true)}
                  className="rounded-full border border-[#0E2E3E]/25 px-4 py-2 text-sm font-extrabold text-tinta/70"
                >
                  Restaurar backup
                </button>
              </div>
            </div>
          )}

          <div
            className={
              layoutFixed
                ? "min-h-0 min-w-0 max-w-full flex-1 overflow-x-hidden overflow-y-auto"
                : "max-h-[32rem] min-w-0 max-w-full overflow-x-hidden overflow-y-auto md:max-h-[36rem]"
            }
          >
            {loading ? (
              <p className="p-5 text-sm font-semibold text-tinta/70">Carregando conversas…</p>
            ) : pickerOpen && peopleError ? (
              <div className="p-5">
                <p className="text-sm font-bold text-sol-700">
                  Não foi possível carregar as pessoas. {peopleError}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void refreshLists();
                  }}
                  className="mt-3 max-w-full rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Tentar de novo
                </button>
              </div>
            ) : !pickerOpen && conversationsError && conversations.length === 0 ? (
              <div className="p-5">
                <p className="text-sm font-bold text-sol-700">
                  Não foi possível carregar as conversas. {conversationsError}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void refreshLists();
                  }}
                  className="mt-3 max-w-full rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Tentar de novo
                </button>
              </div>
            ) : pickerOpen ? (
              pickerPeople.length === 0 ? (
                <div className="p-5">
                  <p className="text-sm font-semibold text-tinta/70">
                    {peopleLoading && people.length === 0
                      ? "Carregando pessoas…"
                      : people.length === 0
                        ? "Ainda não há outras pessoas cadastradas para conversar."
                        : "Ninguém encontrado com esse nome e instrumento. Tente outro nome ou veja todas as pessoas."}
                  </p>
                  {pickerHasFilters && (
                    <button
                      type="button"
                      onClick={clearPickerFilters}
                      className="mt-3 max-w-full rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                    >
                      Limpar filtros e ver todas
                    </button>
                  )}
                </div>
              ) : (
                <ul>
                  {pickerPeople.map((person) => {
                    const conversation = conversationByPerson.get(person.id);
                    return (
                      <li key={person.id}>
                        <button
                          type="button"
                          onClick={() => openConversation(person, conversation?.id)}
                          className="flex w-full min-w-0 max-w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-sol-100 sm:px-4"
                          aria-label={`${conversation ? "Continuar conversa" : "Começar conversa"} com ${person.displayName}`}
                        >
                          <Avatar person={person} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-extrabold">
                              {person.displayName}
                            </span>
                            <span className="block truncate text-xs font-semibold text-tinta/60">
                              {personSubtitle(person)}
                            </span>
                          </span>
                          <span className="shrink-0 rounded-full bg-lago px-3 py-1.5 text-xs font-extrabold text-creme">
                            {conversation ? "Continuar" : "Conversar"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : visibleConversations.length === 0 ? (
              <div className="p-5">
                <p className="text-sm font-semibold text-tinta/70">
                  {search.trim()
                    ? "Nenhuma conversa encontrada com esse nome ou naipe."
                    : "Você ainda não tem conversas. Comece uma nova conversa com alguém do bloco."}
                </p>
                {!search.trim() && (
                  <button
                    type="button"
                    onClick={() => { setPickerOpen(true); void refreshPeople(); }}
                    className="mt-3 max-w-full rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white"
                  >
                    <PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Nova conversa
                  </button>
                )}
              </div>
            ) : (
              <ul>
                {visibleConversations.map((conversation) => {
                  const isGroup = conversation.kind === "group";
                  const person = conversation.other;
                  if (!isGroup && !person) return null;
                  const isActive = activeConversationId === conversation.id;
                  const last = conversation.lastMessage;
                  return (
                    <li key={conversation.id}>
                      <button
                        type="button"
                        onClick={() =>
                          isGroup
                            ? void openGroupConversation(conversation)
                            : person && void openConversation(person, conversation.id)
                        }
                        aria-current={isActive ? "true" : undefined}
                        className={`flex w-full min-w-0 max-w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-sol-100 sm:px-4 ${
                          isActive ? "bg-sol-100" : ""
                        }`}
                      >
                        {isGroup ? (
                          <GroupAvatar
                            group={{
                              id: conversation.id,
                              name: conversation.name ?? "Grupo",
                              photoData: conversation.photoData,
                            }}
                          />
                        ) : (
                          person && <Avatar person={person} />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-extrabold">
                              {isGroup ? (conversation.name ?? "Grupo") : person?.displayName}
                            </span>
                            {last && (
                              <span className="shrink-0 text-xs font-semibold text-tinta/60">
                                {formatWhen(last.createdAt)}
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs font-semibold text-tinta/60">
                            {isGroup ? (
                              <>
                                <GroupIcon className="mr-1 inline h-4 w-4 align-[-2px]" />
                                {`${conversation.members.length} ${
                                  conversation.members.length === 1 ? "pessoa" : "pessoas"
                                } · ${conversation.members
                                  .slice(0, 3)
                                  .map((member) => member.displayName.split(" ")[0])
                                  .join(", ")}${conversation.members.length > 3 ? "…" : ""}`}
                              </>
                            ) : (
                              person && personSubtitle(person)
                            )}
                          </span>
                          {last ? (
                            <span
                              className={`block truncate text-sm ${
                                conversation.unreadCount > 0 ? "font-extrabold" : "text-tinta/70"
                              }`}
                            >
                              {last.deletedAt ? (
                                <span className="italic">
                                  {last.senderId === currentUserId
                                    ? "Você apagou esta mensagem"
                                    : "Mensagem apagada"}
                                </span>
                              ) : (
                                <>
                                  {/* Menção com @: a mensagem fica fácil de
                                      achar na lista — quem foi mencionado vê
                                      o selo antes mesmo de abrir o grupo. */}
                                  {last.senderId !== currentUserId &&
                                    (last.mentions ?? []).includes(currentUserId) && (
                                      <span className="mr-1 rounded-full bg-sol px-1.5 py-0.5 text-[0.65rem] font-extrabold text-white">
                                        mencionou você
                                      </span>
                                    )}
                                  {last.senderId === currentUserId
                                    ? "Você: "
                                    : isGroup
                                      ? `${senderNameIn(conversation, last.senderId)}: `
                                      : ""}
                                  <PreviewLabel
                                    text={displayPreviewText(
                                      last.encrypted
                                        ? (previewTexts[conversation.id] ??
                                          "Mensagem criptografada")
                                        : last.body,
                                    )}
                                    kind={last.kind}
                                  />
                                </>
                              )}
                            </span>
                          ) : (
                            <span className="block truncate text-sm text-tinta/70">
                              {isGroup
                                ? "Grupo criado. Mande a primeira mensagem!"
                                : "Conversa iniciada. Mande a primeira mensagem!"}
                            </span>
                          )}
                        </span>
                        {conversation.unreadCount > 0 && (
                          <span
                            className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-sol px-1.5 text-xs font-extrabold text-white"
                            aria-label={`${conversation.unreadCount} mensagens não lidas`}
                          >
                            {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Conversa aberta */}
        <section
          className={`min-w-0 max-w-full flex-col ${
            layoutFixed ? "min-h-0" : "min-h-[32rem] md:min-h-[36rem]"
          } md:flex ${threadOpen ? "flex" : "hidden"}`}
          aria-label={
            activeGroup
              ? `Grupo ${activeGroup.name}`
              : activePerson
                ? `Conversa com ${activePerson.displayName}`
                : "Conversa"
          }
        >
          {threadOpen ? (
            <>
              <header className="flex min-w-0 shrink-0 items-center gap-3 border-b-2 border-[#0E2E3E]/10 p-4">
                <button
                  type="button"
                  onClick={() => closeThread()}
                  className="flex min-h-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 px-2.5 py-2 text-sm font-extrabold md:hidden"
                  aria-label="Voltar para a lista de conversas"
                >
                  <BackArrow className="h-5 w-auto" />
                </button>
                {/* Cabeçalho limpo: Voltar, foto/nome e um só botão (mídia).
                    A busca por texto vive dentro da janela de mídia e o
                    Backup fica na lista de conversas. No grupo, tocar no
                    nome/foto abre o gerenciamento do grupo. */}
                {activeGroup ? (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupEditName(activeGroup.name);
                      setGroupManageError(null);
                      setGroupAddSearch("");
                      setGroupManageOpen(true);
                      void refreshGroupInfo(activeGroup.id);
                      void refreshPeople();
                    }}
                    aria-label={`Ver e gerenciar o grupo ${activeGroup.name}`}
                    title="Ver e gerenciar o grupo"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <GroupAvatar group={activeGroup} className="h-10 w-10 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-extrabold">{activeGroup.name}</span>
                      <span className="block truncate text-xs font-semibold text-tinta/60">
                        {`${activeGroup.members.length} ${
                          activeGroup.members.length === 1 ? "pessoa" : "pessoas"
                        }`}
                        {activeConversationId !== null &&
                          e2eeByConv[activeConversationId] === true && (
                            <> · <LockIcon className="inline h-3.5 w-3.5 align-[-1px]" /> Criptografada</>
                          )}
                      </span>
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-tinta/40">
                      <ChevronRightIcon className="h-5 w-5" />
                    </span>
                  </button>
                ) : (
                  <>
                    {activePerson && <Avatar person={activePerson} className="h-10 w-10" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-extrabold">{activePerson?.displayName}</p>
                      <p className="truncate text-xs font-semibold text-tinta/60">
                        {typingUserIds.length > 0
                          ? `${typingUserIds
                              .map((id) => nameOf(id).split(" ")[0])
                              .join(", ")} ${typingUserIds.length === 1 ? "está digitando…" : "estão digitando…"}`
                          : activePerson
                            ? personSubtitle(activePerson)
                            : ""}
                        {activeConversationId !== null &&
                          e2eeByConv[activeConversationId] === true && (
                            <> · <LockIcon className="inline h-3.5 w-3.5 align-[-1px]" /> Criptografada</>
                          )}
                      </p>
                    </div>
                  </>
                )}
                {/* Chamada de vídeo (Jitsi Meet gratuito): a câmera de vídeo
                    com o ponto laranja de REC, no mesmo traço dos outros
                    ícones do bloco. Quando há uma chamada em andamento na
                    conversa, o ponto verde pulsa e o botão entra nela (sem
                    criar outra). Em tela bem estreita (<400px) só o ícone
                    aparece, para o nome da pessoa continuar cabendo. */}
                <button
                  type="button"
                  onClick={() => void startVideoCall()}
                  disabled={videoCallBusy || videoCall !== null}
                  aria-label={
                    activeCall
                      ? "Entrar na chamada de vídeo em andamento"
                      : "Iniciar chamada de vídeo"
                  }
                  title={
                    activeCall
                      ? "Chamada de vídeo em andamento — entrar"
                      : "Chamada de vídeo"
                  }
                  className="relative flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold disabled:opacity-60"
                >
                  <VideoRecordIcon className="h-5 w-5 text-sol" />
                  <span className="hidden min-[400px]:inline">Vídeo</span>
                  {activeCall && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full bg-[#2E9E5B] ring-2 ring-white"
                    />
                  )}
                </button>
                {/* Botão de mídias com a identidade do bloco: a espiral/onda
                    oficial do manual (vetor original, não redesenhado) +
                    a palavra "Mídias", para seguir óbvio que aqui ficam as
                    fotos, vídeos, figurinhas e arquivos da conversa. Em
                    tela bem estreita (<400px) só a espiral aparece, para
                    o nome da pessoa continuar cabendo. */}
                <button
                  type="button"
                  onClick={() => setMediaOpen(true)}
                  aria-label="Ver fotos, vídeos, figurinhas e arquivos da conversa"
                  title="Mídia da conversa"
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold"
                >
                  <Spiral className="h-5 w-5 text-sol" />
                  <span className="hidden min-[400px]:inline">Mídias</span>
                </button>
                {/* Maximizar: a janela ocupa o canvas todo; o mesmo botão
                    (ou Esc) volta ao tamanho normal. O compositor continua
                    sempre visível nos dois estados. */}
                <button
                  type="button"
                  onClick={() => setMaximized((value) => !value)}
                  aria-label={maximized ? "Voltar a janela ao tamanho normal" : "Maximizar a janela da conversa"}
                  title={maximized ? "Voltar ao tamanho normal" : "Maximizar conversa"}
                  aria-pressed={maximized}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 text-lago transition hover:-translate-y-0.5"
                >
                  {maximized ? <CompressIcon className="h-5 w-5" /> : <ExpandIcon className="h-5 w-5" />}
                </button>
              </header>

              {/* Chamada de vídeo em andamento nesta conversa: o aviso para
                  quem abre a conversa depois de a chamada começar (o convite
                  também chega como mensagem na conversa). Some sozinho quando
                  a chamada acaba. */}
              {activeCall && !videoCall && (
                <div className="flex shrink-0 items-center gap-3 border-b border-[#0E2E3E]/12 bg-sol-100 px-4 py-2.5">
                  <VideoRecordIcon className="h-6 w-6 shrink-0 text-sol" />
                  <p className="min-w-0 flex-1 text-sm font-extrabold">
                    Chamada de vídeo em andamento
                    <span className="block truncate text-xs font-semibold text-tinta/60">
                      {nameOf(activeCall.startedByUserId)} iniciou ·{" "}
                      {activeCall.participantUserIds.length}{" "}
                      {activeCall.participantUserIds.length === 1
                        ? "pessoa"
                        : "pessoas"}{" "}
                      na sala agora
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => void startVideoCall()}
                    disabled={videoCallBusy}
                    className="shrink-0 rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-60"
                  >
                    Entrar
                  </button>
                </div>
              )}
              {videoCallError && (
                <p className="shrink-0 border-b border-[#0E2E3E]/12 bg-white px-4 py-2 text-sm font-bold text-sol-700">
                  {videoCallError}{" "}
                  <button
                    type="button"
                    onClick={() => setVideoCallError(null)}
                    className="underline"
                  >
                    Fechar
                  </button>
                </p>
              )}

              {/* Barra de busca da conversa (modo "Ver como Chat", estilo
                  WhatsApp): termo editável, "N de M", setas para navegar
                  entre os achados, "Lista" para ver todos os achados e X
                  para fechar — ao fechar, a barra some e a conversa volta
                  à estrutura normal. */}
              {threadSearchOpen && (
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#0E2E3E]/10 bg-white px-3 py-2 sm:flex-nowrap">
                  <label className="sr-only" htmlFor="chat-thread-search">
                    Buscar nesta conversa
                  </label>
                  <input
                    id="chat-thread-search"
                    type="search"
                    value={threadSearch}
                    onChange={(event) => onThreadSearchChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        jumpToThreadMatch(threadSearchIndex + 1);
                      }
                    }}
                    placeholder="Buscar nesta conversa…"
                    className="min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2 text-sm font-semibold outline-none focus:border-lago"
                  />
                  <span className="shrink-0 text-xs font-bold text-tinta/60" aria-live="polite">
                    {threadSearch.trim()
                      ? threadMatches.length === 0
                        ? "Nada encontrado"
                        : `${threadSearchIndex + 1} de ${threadMatches.length}`
                      : `${messages.length} mensagens`}
                  </span>
                  <button
                    type="button"
                    onClick={() => jumpToThreadMatch(threadSearchIndex - 1)}
                    disabled={threadMatches.length === 0}
                    aria-label="Ocorrência anterior"
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold disabled:opacity-40"
                  >
                    <ChevronUpIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToThreadMatch(threadSearchIndex + 1)}
                    disabled={threadMatches.length === 0}
                    aria-label="Próxima ocorrência"
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold disabled:opacity-40"
                  >
                    <ChevronDownIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchListOpen(true)}
                    disabled={threadMatches.length === 0}
                    aria-label="Ver resultados como lista"
                    title="Ver como lista"
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-xs font-extrabold disabled:opacity-40"
                  >
                    Lista
                  </button>
                  <button
                    type="button"
                    onClick={() => clearThreadSearch()}
                    aria-label="Fechar busca"
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold"
                  >
                    <CloseIcon className="h-4 w-4" />
                  </button>
                </div>
              )}

              <div ref={scrollRef} className="min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto bg-creme/60 p-4">
                {messages.some((message) => message.decryptionFailed) && (
                  <p className="rounded-2xl bg-white/80 px-3 py-2 text-center text-xs font-bold text-tinta/70">
                    <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Algumas mensagens ainda estão buscando a chave nos seus outros aparelhos — elas
                    aparecem sozinhas quando um deles estiver online.{" "}
                    <button
                      type="button"
                      onClick={() => setBackupOpen(true)}
                      className="underline"
                    >
                      Restaurar backup
                    </button>{" "}
                    também funciona, se preferir.
                  </p>
                )}
                {threadLoading ? (
                  <p className="text-sm font-semibold text-tinta/70">Carregando mensagens…</p>
                ) : threadError ? (
                  <p className="text-sm font-bold text-sol-700">{threadError}</p>
                ) : messages.length === 0 ? (
                  <p className="mx-auto max-w-sm rounded-3xl bg-white p-4 text-center text-sm font-semibold text-tinta/70">
                    Nenhuma mensagem ainda.{" "}
                    {activeGroup
                      ? `Mande um olá para o grupo ${activeGroup.name}!`
                      : `Mande um olá para ${activePerson?.displayName ?? "a outra pessoa"}!`}
                  </p>
                ) : (
                  messages.map((message, index) => {
                    const mine = message.senderId === currentUserId;
                    const isLast = index === messages.length - 1;
                    // "Visto por" no grupo: quem já leu esta mensagem.
                    const readBy = message.readByUserIds ?? [];
                    const othersCount = activeGroup
                      ? Math.max(activeGroup.members.length - 1, 1)
                      : 1;
                    const seenLabel =
                      readBy.length >= othersCount
                        ? "Visto por todos"
                        : readBy.length === 0
                          ? "Visto"
                          : `Visto por ${readBy.length} de ${othersCount}`;
                    const seenByNames = readBy.map((id) => nameOf(id)).join(", ");
                    const sticker =
                      message.kind === "sticker"
                        ? bspStickerById(message.stickerId ?? "") ?? null
                        : null;
                    // Convite de chamada de vídeo: o corpo é um JSON (cifrado
                    // como as outras mensagens) — vira um cartão com o botão
                    // de entrar, nunca texto cru na bolha.
                    const callInvite =
                      message.kind === "text" ? parseVideoCallInvite(message.body) : null;
                    // Legenda: o corpo só vale como legenda quando não é o
                    // rótulo genérico ("Foto", "Vídeo", "Estudo: …") — vale
                    // o rótulo antigo com emoji e o novo sem emoji.
                    const caption =
                      message.kind === "photo" && !isMediaLabel(message.body, "photo")
                        ? message.body
                        : message.kind === "video" && !isMediaLabel(message.body, "video")
                          ? message.body
                          : message.kind === "arrangement" &&
                              !isMediaLabel(message.body, "arrangement")
                            ? message.body
                            : null;
                    // URL da mídia: legível vem do servidor; cifrada vem
                    // do blob decifrado no aparelho (null = decifrando).
                    const mediaSrc = message.attachment ? attachmentSrc(message) : null;
                    // Chave de favorita desta figurinha de anexo (calculada
                    // dos bytes quando a mensagem apareceu na tela).
                    const attachmentFavKey = attachmentFavKeys[message.id];
                    const attachmentFavorited = attachmentFavKey
                      ? favKeySet.has(attachmentFavKey)
                      : false;
                    // Mensagem apagada: aviso discreto no lugar, sem
                    // conteúdo, mídia, arranjo, reações, checks ou "Visto".
                    if (message.deletedAt) {
                      return (
                        <div
                          key={message.id}
                          className={`flex ${mine ? "justify-end" : "justify-start"}`}
                        >
                          <div className="min-w-0 max-w-[88%] sm:max-w-[75%]">
                            <p className="rounded-2xl border border-dashed border-[#0E2E3E]/25 px-3 py-2 text-[0.85rem] font-semibold italic text-tinta/50">
                              {mine ? "Você apagou esta mensagem" : "Mensagem apagada"}
                              <span className="ml-2 text-[0.7rem] font-semibold not-italic">
                                {formatWhen(message.createdAt)}
                              </span>
                            </p>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div
                          ref={(el) => {
                            if (el) messageRefs.current.set(message.id, el);
                            else messageRefs.current.delete(message.id);
                          }}
                          onPointerDown={(event) => startLongPress(event, message)}
                          onPointerMove={moveLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onContextMenu={(event) => event.preventDefault()}
                          className={`relative min-w-0 max-w-[88%] sm:max-w-[75%] ${
                            threadSearchFocusId === message.id
                              ? "rounded-3xl ring-2 ring-sol ring-offset-2 ring-offset-creme"
                              : ""
                          }`}
                        >
                          {isGroupThread && !mine && (
                            <p className="mb-0.5 px-1 text-xs font-extrabold text-lago">
                              {nameOf(message.senderId)}
                            </p>
                          )}
                          <div
                            className={
                              message.kind === "sticker"
                                ? "min-w-0 px-1 py-1"
                                : `min-w-0 rounded-3xl px-3 py-2.5 ${
                                    mine
                                      ? "rounded-br-md bg-lago text-creme"
                                      : "rounded-bl-md border border-[#0E2E3E]/12 bg-white"
                                  }`
                            }
                          >
                            {/* Menção com @: quem foi mencionado vê o aviso
                                na bolha; o "@Nome" vem destacado no texto. */}
                            {!mine && (message.mentions ?? []).includes(currentUserId) && (
                              <p className="mb-1.5 px-1">
                                <span className="rounded-full bg-sol px-2 py-0.5 text-[0.65rem] font-extrabold text-white">
                                  Você foi mencionado
                                </span>
                              </p>
                            )}
                            {message.kind === "sticker" && sticker && (
                              <span className="block">
                                <StickerImg
                                  sticker={sticker}
                                  alt={`Figurinha do bloco: ${sticker.name}`}
                                  className="h-36 w-36 sm:h-40 sm:w-40"
                                />
                                <span className="mt-1 block">
                                  <button
                                    type="button"
                                    onClick={() => toggleBspFavorite(sticker.id)}
                                    aria-label={
                                      favKeySet.has(favoriteKeyForBsp(sticker.id))
                                        ? `Tirar ${sticker.name} das favoritas`
                                        : `Favoritar ${sticker.name}`
                                    }
                                    className="rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-1.5 text-xs font-extrabold text-tinta"
                                  >
                                    {favKeySet.has(favoriteKeyForBsp(sticker.id)) ? (
                                      <>
                                        <StarIcon
                                          filled
                                          className="mr-1 inline h-3.5 w-3.5 align-[-2px]"
                                        />{" "}
                                        Favorita
                                      </>
                                    ) : (
                                      <>
                                        <StarIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />{" "}
                                        Favoritar
                                      </>
                                    )}
                                  </button>
                                </span>
                              </span>
                            )}
                            {message.kind === "sticker" && !sticker && !message.attachment && (
                              <p className="whitespace-pre-wrap break-words px-1 text-[0.95rem] leading-snug">
                                {message.body}
                              </p>
                            )}
                            {message.kind === "sticker" &&
                              message.attachment?.kind === "sticker" && (
                                <span className="block">
                                  {/* GIF/WebP animado toca sozinho no <img>; o
                                      arquivo vem do anexo da conversa, só
                                      para os dois participantes. Cifrado:
                                      o blob decifrado no aparelho. */}
                                  {mediaSrc ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={mediaSrc}
                                      alt={message.body || "Figurinha enviada na conversa"}
                                      className="h-36 w-36 object-contain sm:h-40 sm:w-40"
                                      loading="lazy"
                                      draggable={false}
                                    />
                                  ) : (
                                    <span className="flex h-36 w-36 items-center justify-center rounded-2xl bg-tinta/5 px-2 text-center text-xs font-bold text-tinta/60 sm:h-40 sm:w-40">
                                      <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando figurinha…
                                    </span>
                                  )}
                                  <span className="mt-1 flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void favoriteReceivedSticker(message)}
                                      disabled={favoriteBusy === `msg:${message.id}`}
                                      aria-label={
                                        attachmentFavorited
                                          ? "Tirar esta figurinha das favoritas"
                                          : "Favoritar esta figurinha"
                                      }
                                      className="rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-1.5 text-xs font-extrabold text-tinta disabled:opacity-50"
                                    >
                                      {favoriteBusy === `msg:${message.id}` ? (
                                        "Favoritando…"
                                      ) : attachmentFavorited ? (
                                        <>
                                          <StarIcon
                                            filled
                                            className="mr-1 inline h-3.5 w-3.5 align-[-2px]"
                                          />{" "}
                                          Favorita
                                        </>
                                      ) : (
                                        <>
                                          <StarIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />{" "}
                                          Favoritar
                                        </>
                                      )}
                                    </button>
                                    {!mine && (
                                      <button
                                        type="button"
                                        onClick={() => void saveReceivedSticker(message)}
                                        disabled={savingReceivedId === message.id}
                                        className="rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-1.5 text-xs font-extrabold text-tinta disabled:opacity-50"
                                      >
                                        {savingReceivedId === message.id
                                          ? "Salvando…"
                                          : "＋ Salvar nas minhas figurinhas"}
                                      </button>
                                    )}
                                  </span>
                                </span>
                              )}
                            {message.attachment?.kind === "audio" ? (
                              <AudioMessagePlayer src={mediaSrc} mine={mine} />
                            ) : message.attachment && message.attachment.kind !== "sticker" && (
                              <button
                                type="button"
                                onClick={() => setLightbox(message)}
                                className="block w-full min-w-0 overflow-hidden rounded-2xl text-left"
                                aria-label={
                                  message.attachment.kind === "photo"
                                    ? "Abrir foto em tamanho maior"
                                    : "Abrir vídeo"
                                }
                              >
                                {message.attachment.kind === "photo" ? (
                                  mediaSrc ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={mediaSrc}
                                      alt={caption ?? "Foto enviada na conversa"}
                                      className="max-h-72 w-full object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <span className="flex h-40 w-full items-center justify-center bg-tinta/5 text-xs font-bold text-tinta/60">
                                      <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando foto…
                                    </span>
                                  )
                                ) : mediaSrc ? (
                                  <span className="relative mx-auto block w-fit max-w-full bg-black">
                                    <video
                                      src={mediaSrc}
                                      className="mx-auto max-h-48 w-auto max-w-full"
                                      preload="metadata"
                                      muted
                                      playsInline
                                    />
                                    <span className="absolute inset-0 flex items-center justify-center">
                                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">
                                        <PlayIcon className="h-5 w-5" />
                                      </span>
                                    </span>
                                  </span>
                                ) : (
                                  <span className="flex h-40 w-full items-center justify-center bg-black text-xs font-bold text-white/70">
                                    <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando vídeo…
                                  </span>
                                )}
                                <span
                                  className={`block truncate px-1 pt-1.5 text-xs font-bold ${
                                    mine ? "text-creme/80" : "text-tinta/60"
                                  }`}
                                >
                                  {message.attachment.kind === "photo" ? <CameraIcon className="inline h-3.5 w-3.5 align-[-2px]" /> : <VideoIcon className="inline h-3.5 w-3.5 align-[-2px]" />}{" "}
                                  {message.attachment.fileName} ·{" "}
                                  {formatBytes(message.attachment.sizeBytes)}
                                </span>
                              </button>
                            )}
                            {message.arrangement && (
                              <div className="rounded-2xl border border-[#0E2E3E]/10 border-l-4 border-l-sol bg-white p-3 text-tinta">
                                <p>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-sol px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide text-tinta">
                                    <MusicNoteIcon className="h-3 w-3" /> Estudo
                                  </span>
                                  <span className="ml-2 text-[0.65rem] font-bold text-tinta/60">
                                    só para ver
                                  </span>
                                </p>
                                <p className="mt-1.5 break-words font-display text-lg leading-tight text-lago-800">
                                  {message.arrangement.title}
                                </p>
                                <p className="mt-1 text-xs font-semibold text-tinta/70">
                                  {message.arrangement.bpm} BPM ·{" "}
                                  {message.arrangement.sectionCount}{" "}
                                  {message.arrangement.sectionCount === 1 ? "parte" : "partes"}
                                  {message.arrangement.voices.length
                                    ? ` · ${message.arrangement.voices.join(", ")}`
                                    : ""}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => openArrangement(message.arrangement!.shareId)}
                                  disabled={arrangementLoading}
                                  className={`mt-2.5 rounded-full px-4 py-2 text-sm font-extrabold transition enabled:hover:-translate-y-0.5 disabled:opacity-50 ${
                                    mine
                                      ? "bg-sol text-white"
                                      : "bg-lago text-creme"
                                  }`}
                                >
                                  {arrangementLoading ? "Abrindo…" : "Abrir estudo"}
                                </button>
                              </div>
                            )}
                            {callInvite && (
                              <div className="px-1 py-1">
                                <p className="flex items-center gap-2 text-[0.95rem] font-extrabold">
                                  <VideoRecordIcon className="h-5 w-5 shrink-0 text-sol" />
                                  Chamada de vídeo
                                </p>
                                <p className="mt-1 text-sm font-semibold opacity-80">
                                  {mine ? "Você iniciou" : `${nameOf(message.senderId)} iniciou`} às{" "}
                                  {formatWhen(callInvite.startedAt)}
                                </p>
                                {activeCall?.id === callInvite.callId ? (
                                  <button
                                    type="button"
                                    onClick={() => void startVideoCall()}
                                    disabled={videoCallBusy || videoCall !== null}
                                    className="mt-2.5 rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-60"
                                  >
                                    Entrar na chamada
                                  </button>
                                ) : (
                                  <p className="mt-2 text-sm font-bold opacity-60">
                                    Chamada encerrada
                                  </p>
                                )}
                              </div>
                            )}
                            {message.kind !== "photo" &&
                              message.kind !== "video" &&
                              message.kind !== "audio" &&
                              message.kind !== "arrangement" &&
                              message.kind !== "sticker" &&
                              !callInvite && (
                                <p className="whitespace-pre-wrap break-words px-1 text-[0.95rem] leading-snug">
                                  {message.decryptionFailed
                                    ? (<><LockIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Mensagem criptografada — buscando a chave nos seus outros aparelhos; ela aparece sozinha por aqui.</>)
                                    : threadSearch.trim()
                                      ? highlightSearch(message.body, threadSearch)
                                      : renderMentionedText(message.body, message, mine)}
                                </p>
                              )}
                            {caption && (
                              <p className="mt-1.5 whitespace-pre-wrap break-words px-1 text-[0.95rem] leading-snug">
                                {threadSearch.trim()
                                  ? highlightSearch(caption, threadSearch)
                                  : renderMentionedText(caption, message, mine)}
                              </p>
                            )}
                            <p
                              className={`mt-1 flex items-center justify-end gap-1 px-1 text-right text-[0.7rem] font-semibold ${
                                mine && message.kind !== "sticker"
                                  ? "text-creme/70"
                                  : "text-tinta/50"
                              }`}
                            >
                              <span>{formatWhen(message.createdAt)}</span>
                              {message.encrypted && (
                                <span title="Criptografada de ponta a ponta"><LockIcon className="h-3.5 w-3.5" /></span>
                              )}
                              {mine && (
                                <DeliveryTicks
                                  status={message.deliveryStatus ?? "sent"}
                                  pending={message.pending}
                                  failed={message.failed}
                                  onLight={message.kind === "sticker"}
                                />
                              )}
                            </p>
                            {mine && message.failed && (
                              <p className="mt-1 px-1 text-right">
                                <button
                                  type="button"
                                  onClick={() => void retrySend(message)}
                                  className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-extrabold text-creme underline"
                                >
                                  Não enviada · Tentar de novo
                                </button>
                              </p>
                            )}
                          </div>

                          {(message.reactions?.length ?? 0) > 0 && (
                            <div
                              className={`mt-1 flex flex-wrap gap-1 ${
                                mine ? "justify-end" : "justify-start"
                              }`}
                            >
                              {message.reactions!.map((reaction) => {
                                const who = reaction.userIds
                                  .map((id) => nameOf(id))
                                  .join(" e ");
                                const reactionSticker = parseStickerReaction(reaction.emoji);
                                const reactionLabel = reactionSticker
                                  ? `${reactionSticker.name} (figurinha do bloco)`
                                  : reaction.emoji;
                                return (
                                  <button
                                    key={reaction.emoji}
                                    type="button"
                                    title={`${who} reagiu com ${reactionLabel}. Toque para ${reaction.reactedByMe ? "tirar a sua" : "reagir também"}.`}
                                    aria-label={`${reactionLabel}, ${reaction.count} ${reaction.count === 1 ? "reação" : "reações"} de ${who}`}
                                    aria-pressed={reaction.reactedByMe}
                                    onClick={() => toggleReaction(message, reaction.emoji)}
                                    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm font-bold shadow-sm transition hover:-translate-y-0.5 ${
                                      reaction.reactedByMe
                                        ? "border-sol bg-sol-100"
                                        : "border-[#0E2E3E]/15 bg-white"
                                    }`}
                                  >
                                    {reactionSticker ? (
                                      <StickerImg
                                        sticker={reactionSticker}
                                        alt=""
                                        className="h-5 w-5"
                                      />
                                    ) : (
                                      reaction.emoji
                                    )}
                                    {reaction.count > 1 ? ` ${reaction.count}` : ""}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className={`mt-0.5 flex ${mine ? "justify-end" : "justify-start"}`}>
                            <button
                              type="button"
                              onClick={(event) =>
                                reactionFor === message.id
                                  ? closeReactionPicker()
                                  : openReactionPicker(message, event.currentTarget)
                              }
                              aria-expanded={reactionFor === message.id}
                              aria-label="Reagir a esta mensagem"
                              className="rounded-full px-2 py-0.5 text-xs font-extrabold text-tinta/55 transition hover:bg-white hover:text-lago"
                            >
                              <SmileIcon className="mr-0.5 inline h-3.5 w-3.5 align-[-2px]" /> Reagir
                            </button>
                            {mine && !message.pending && !message.failed && (
                              <button
                                type="button"
                                onClick={() => {
                                  closeReactionPicker();
                                  setDeleteTarget(message);
                                }}
                                aria-label="Apagar esta mensagem"
                                className="rounded-full px-2 py-0.5 text-xs font-extrabold text-tinta/55 transition hover:bg-white hover:text-sol-700"
                              >
                                Apagar
                              </button>
                            )}
                          </div>

                          {isLast &&
                            mine &&
                            !message.deletedAt &&
                            message.deliveryStatus === "read" &&
                            !message.pending &&
                            (activePerson || activeGroup) && (
                              <div className="mt-1 flex items-center justify-end gap-1.5 pr-1">
                                {activeGroup ? (
                                  <span
                                    className="text-xs font-bold text-tinta/55"
                                    title={seenByNames ? `Visto por ${seenByNames}` : "Ninguém viu ainda"}
                                  >
                                    {seenLabel}
                                  </span>
                                ) : (
                                  activePerson && (
                                    <>
                                      <Avatar
                                        person={activePerson}
                                        className="h-5 w-5"
                                        initialsClassName="text-[9px] leading-none"
                                      />
                                      <span className="text-xs font-bold text-tinta/55">Visto</span>
                                    </>
                                  )
                                )}
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="relative shrink-0 border-t-2 border-[#0E2E3E]/10 p-3 sm:p-4 [@media(max-height:480px)]:p-2">
                {sendError && <p className="mb-2 text-sm font-bold text-sol-700">{sendError}</p>}
                {cryptoNotice && (
                  <p className="mb-2 rounded-2xl bg-[#FFF4E0] px-3 py-2 text-sm font-bold text-[#7A4A00]">
                    {cryptoNotice}{" "}
                    <button
                      type="button"
                      onClick={() => setBackupOpen(true)}
                      className="underline"
                    >
                      Abrir backup e privacidade
                    </button>
                  </p>
                )}

                {stickerOpen && (
                  <div
                    className="absolute bottom-full left-3 right-3 z-30 mb-2 flex h-80 max-h-[calc(100dvh-220px)] flex-col overflow-hidden rounded-3xl border border-[#0E2E3E]/12 bg-white p-3 shadow-[0_16px_40px_rgba(14,46,62,0.22)] sm:left-4 sm:right-auto sm:w-96"
                    role="dialog"
                    aria-label="Figurinhas"
                  >
                    <div className="flex shrink-0 items-center gap-2">
                      <StickerImg
                        sticker={BSP_STICKERS[0]}
                        alt=""
                        className="h-8 w-8 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-extrabold">Figurinhas</p>
                        <p className="truncate text-xs font-semibold text-tinta/60">
                          Do bloco, as suas, favoritas e do Giphy
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStickerOpen(false)}
                        aria-label="Fechar figurinhas"
                        className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </button>
                    </div>

                    <div
                      className="mt-3 flex shrink-0 gap-1 rounded-full bg-creme p-1"
                      role="tablist"
                      aria-label="Figurinhas do bloco, suas, favoritas ou do Giphy"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={stickerTab === "bloco"}
                        onClick={() => setStickerTab("bloco")}
                        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-sm font-extrabold transition-all duration-300 ${
                          stickerTab === "bloco" ? "flex-1 bg-lago text-creme" : "flex-none text-tinta"
                        }`}
                      >
                        <StickerTabBlocoIcon className="h-5 w-5 shrink-0" />
                        <span
                          className={`overflow-hidden whitespace-nowrap transition-all duration-300 ${
                            stickerTab === "bloco" ? "max-w-32 opacity-100" : "max-w-0 opacity-0"
                          }`}
                        >
                          Bloco
                        </span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={stickerTab === "minhas"}
                        onClick={() => {
                          setStickerTab("minhas");
                          void refreshPersonalStickers();
                          void refreshSyncStatus();
                        }}
                        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-sm font-extrabold transition-all duration-300 ${
                          stickerTab === "minhas" ? "flex-1 bg-lago text-creme" : "flex-none text-tinta"
                        }`}
                      >
                        <StickerTabMinhasIcon className="h-5 w-5 shrink-0" />
                        <span
                          className={`overflow-hidden whitespace-nowrap transition-all duration-300 ${
                            stickerTab === "minhas" ? "max-w-40 opacity-100" : "max-w-0 opacity-0"
                          }`}
                        >
                          Figurinhas
                        </span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={stickerTab === "favoritas"}
                        onClick={() => {
                          setStickerTab("favoritas");
                          void refreshPersonalStickers();
                        }}
                        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-sm font-extrabold transition-all duration-300 ${
                          stickerTab === "favoritas" ? "flex-1 bg-lago text-creme" : "flex-none text-tinta"
                        }`}
                      >
                        <StickerTabFavoritasIcon className="h-5 w-5 shrink-0" />
                        <span
                          className={`overflow-hidden whitespace-nowrap transition-all duration-300 ${
                            stickerTab === "favoritas" ? "max-w-32 opacity-100" : "max-w-0 opacity-0"
                          }`}
                        >
                          Favoritas
                        </span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={stickerTab === "giphy"}
                        onClick={() => {
                          setStickerTab("giphy");
                          if (!giphyLoaded) void loadGiphy(giphyQuery);
                        }}
                        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-sm font-extrabold transition-all duration-300 ${
                          stickerTab === "giphy" ? "flex-1 bg-lago text-creme" : "flex-none text-tinta"
                        }`}
                      >
                        <StickerTabGiphyIcon className="h-5 w-5 shrink-0" />
                        <span
                          className={`overflow-hidden whitespace-nowrap transition-all duration-300 ${
                            stickerTab === "giphy" ? "max-w-32 opacity-100" : "max-w-0 opacity-0"
                          }`}
                        >
                          GIPHY
                        </span>
                      </button>
                    </div>

                    {/* Área de conteúdo com altura reservada: o painel tem
                        altura fixa (h-80) e só esta área rola por dentro.
                        Trocar de aba — mesmo para uma aba vazia — nunca
                        muda a altura do painel nem move a janela. */}
                    <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
                    {stickerTab !== "giphy" && (
                      <input
                        type="search"
                        value={stickerSearch}
                        onChange={(event) => setStickerSearch(event.target.value)}
                        placeholder="Buscar figurinha…"
                        aria-label="Buscar figurinha"
                        className="box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                      />
                    )}

                    {stickerTab === "minhas" && (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => stickerImportInputRef.current?.click()}
                          className="min-w-0 flex-1 truncate rounded-full bg-sol px-3 py-2.5 text-sm font-extrabold text-white"
                        >
                          <UploadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Importar
                        </button>
                        <button
                          type="button"
                          onClick={() => creatorInputRef.current?.click()}
                          className="min-w-0 flex-1 truncate rounded-full bg-lago px-3 py-2.5 text-sm font-extrabold text-creme"
                        >
                          <PencilIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Criar figurinha
                        </button>
                      </div>
                    )}
                    {stickerTab === "minhas" && (
                      <div className="mt-3 rounded-2xl border border-[#0E2E3E]/12 bg-creme p-3">
                        <p className="text-sm font-extrabold">
                          <RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Sincronizar com meus outros aparelhos
                        </p>
                        {syncProgress ? (
                          <p className="mt-1 text-xs font-semibold text-tinta/65">
                            {syncProgress}
                          </p>
                        ) : syncStatus?.hasPackage && !syncStatus.fromThisDevice ? (
                          <>
                            <p className="mt-1 text-xs font-semibold text-tinta/65">
                              <PhoneIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> {syncStatus.stickerCount} figurinha(s) esperando de
                              outro aparelho · expira em{" "}
                              {formatSyncExpiry(syncStatus.expiresAt)}.
                            </p>
                            <button
                              type="button"
                              onClick={() => void pullSyncPackage()}
                              disabled={syncBusy}
                              className="mt-2 w-full truncate rounded-full bg-sol px-3 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
                            >
                              Puxar figurinhas
                            </button>
                          </>
                        ) : syncStatus?.hasPackage && syncStatus.fromThisDevice ? (
                          <>
                            <p className="mt-1 text-xs font-semibold text-tinta/65">
                              Pacote enviado, esperando outro aparelho baixar · expira
                              em {formatSyncExpiry(syncStatus.expiresAt)}.
                            </p>
                            <button
                              type="button"
                              onClick={() => void cancelSyncPackage()}
                              disabled={syncBusy}
                              className="mt-2 w-full truncate rounded-full border border-[#0E2E3E]/20 px-3 py-2.5 text-sm font-extrabold disabled:opacity-50"
                            >
                              Cancelar envio
                            </button>
                          </>
                        ) : personalStickers.some(
                            (sticker) => !syncedKeys.has(sticker.syncKey),
                          ) ? (
                          <>
                            <p className="mt-1 text-xs font-semibold text-tinta/65">
                              Você tem figurinhas novas neste aparelho.
                            </p>
                            <button
                              type="button"
                              onClick={() => void sendSyncPackage()}
                              disabled={syncBusy || personalStickers.length === 0}
                              className="mt-2 w-full truncate rounded-full bg-lago px-3 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
                            >
                              Enviar para meus outros aparelhos
                            </button>
                          </>
                        ) : (
                          <p className="mt-1 text-xs font-semibold text-tinta/65">
                            <CheckIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-lago" /> Sincronizado neste aparelho — nada novo para enviar.
                          </p>
                        )}
                        <p className="mt-2 text-[0.65rem] font-semibold leading-relaxed text-tinta/55">
                          O servidor só segura o pacote por até 7 dias e apaga
                          depois que o outro aparelho baixa. Sua coleção continua
                          guardada neste aparelho.
                        </p>
                      </div>
                    )}
                    {stickerTab === "minhas" && (
                      <p className="mt-2 text-xs font-semibold text-tinta/55">
                        Guardadas só neste aparelho — não ocupam o servidor. GIF e WebP
                        animados até 3 MB. Quem recebe vê na conversa, mas só ganha a
                        figurinha se tocar em “Salvar nas minhas figurinhas”.
                      </p>
                    )}
                    {personalNote && (
                      <p className="mt-2 rounded-2xl bg-lago-100 p-2.5 text-xs font-bold text-tinta">
                        {personalNote}
                        <button
                          type="button"
                          onClick={() => setPersonalNote(null)}
                          aria-label="Fechar aviso"
                          className="ml-2 font-extrabold underline"
                        >
                          OK
                        </button>
                      </p>
                    )}

                    {importPreview && stickerTab === "minhas" && (
                      <div className="mt-3 rounded-2xl border border-[#0E2E3E]/12 bg-creme p-3">
                        <p className="text-sm font-extrabold">Importar figurinha</p>
                        <div className="mt-2 flex min-w-0 items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={importPreview.url}
                            alt={`Prévia de ${importPreview.name}`}
                            className="h-20 w-20 shrink-0 rounded-2xl border border-[#0E2E3E]/15 bg-white object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <label className="block text-xs font-extrabold text-tinta/70" htmlFor="import-name">
                              Nome
                            </label>
                            <input
                              id="import-name"
                              type="text"
                              value={importName}
                              maxLength={60}
                              onChange={(event) => setImportName(event.target.value)}
                              className="mt-1 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                            />
                            <p className="mt-1 truncate text-xs font-semibold text-tinta/60">
                              {importPreview.file.type === "image/gif" ? "GIF animado" : importPreview.file.type.replace("image/", "").toUpperCase()} ·{" "}
                              {formatBytes(importPreview.file.size)} · até 3 MB
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => void confirmImport(true)}
                            disabled={sending}
                            className="min-w-0 flex-1 truncate rounded-full bg-sol px-3 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
                          >
                            Salvar e enviar
                          </button>
                          <button
                            type="button"
                            onClick={() => void confirmImport(false)}
                            disabled={sending}
                            className="min-w-0 flex-1 truncate rounded-full bg-lago px-3 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
                          >
                            Só salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              URL.revokeObjectURL(importPreview.url);
                              setImportPreview(null);
                            }}
                            className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-2.5 text-sm font-extrabold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {stickerTab === "bloco" ? (
                      panelStickers.length === 0 ? (
                        <p className="p-3 text-sm font-semibold text-tinta/65">
                          Nenhuma figurinha com esse nome.
                        </p>
                      ) : (
                        <>
                          <div className="mt-3 grid grid-cols-3 gap-2">
                            {panelStickers.map((sticker) => (
                              <div key={sticker.id} className="relative">
                                <button
                                  type="button"
                                  title={sticker.name}
                                  aria-label={`Enviar figurinha ${sticker.name}`}
                                  onClick={() => void sendSticker(sticker)}
                                  className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100"
                                >
                                  <StickerImg
                                    sticker={sticker}
                                    alt=""
                                    className="h-16 w-16 sm:h-20 sm:w-20"
                                  />
                                  <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                    {sticker.name}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleBspFavorite(sticker.id)}
                                  aria-label={
                                    favKeySet.has(favoriteKeyForBsp(sticker.id))
                                      ? `Tirar ${sticker.name} das favoritas`
                                      : `Favoritar ${sticker.name}`
                                  }
                                  title={
                                    favKeySet.has(favoriteKeyForBsp(sticker.id))
                                      ? "Tirar das favoritas"
                                      : "Favoritar"
                                  }
                                  className="absolute -left-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-xs font-extrabold"
                                >
                                  <span
                                    className={
                                      favKeySet.has(favoriteKeyForBsp(sticker.id))
                                        ? "text-sol-700"
                                        : "text-tinta/50"
                                    }
                                  >
                                    {favKeySet.has(favoriteKeyForBsp(sticker.id)) ? (
                                      <StarIcon filled className="h-4 w-4" />
                                    ) : (
                                      <StarIcon className="h-4 w-4" />
                                    )}
                                  </span>
                                </button>
                              </div>
                            ))}
                          </div>
                          <p className="mt-2 text-xs font-semibold text-tinta/55">
                            Tocar numa figurinha envia ela grande na conversa. A
                            estrela guarda ela em Favoritas, neste aparelho.
                          </p>
                        </>
                      )
                    ) : stickerTab === "favoritas" ? (
                      panelFavoriteBsp.length === 0 && panelFavoritePersonal.length === 0 ? (
                        <p className="p-3 text-sm font-semibold text-tinta/65">
                          Você ainda não favoritou nenhuma figurinha. Toque na estrela
                          embaixo de uma figurinha recebida na conversa, ou na
                          estrela de uma figurinha do bloco ou das suas, para ela
                          aparecer aqui — só neste aparelho.
                        </p>
                      ) : (
                        <>
                          <div className="mt-3 grid grid-cols-3 gap-2">
                            {panelFavoriteBsp.map((sticker) => (
                              <div key={`bsp-${sticker.id}`} className="relative">
                                <button
                                  type="button"
                                  title={sticker.name}
                                  aria-label={`Enviar figurinha ${sticker.name}`}
                                  onClick={() => void sendSticker(sticker)}
                                  className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100"
                                >
                                  <StickerImg
                                    sticker={sticker}
                                    alt=""
                                    className="h-16 w-16 sm:h-20 sm:w-20"
                                  />
                                  <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                    {sticker.name}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleBspFavorite(sticker.id)}
                                  aria-label={`Tirar ${sticker.name} das favoritas`}
                                  title="Tirar das favoritas"
                                  className="absolute -left-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-xs font-extrabold"
                                >
                                  <StarIcon filled className="h-3.5 w-3.5 text-sol-600" />
                                </button>
                              </div>
                            ))}
                            {panelFavoritePersonal.map((sticker) => (
                              <div key={`pessoal-${sticker.id}`} className="relative">
                                <button
                                  type="button"
                                  title={sticker.name}
                                  aria-label={`Enviar figurinha ${sticker.name}`}
                                  onClick={() => void sendPersonalSticker(sticker)}
                                  className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={personalUrls[sticker.id]}
                                    alt=""
                                    className="h-16 w-16 object-contain sm:h-20 sm:w-20"
                                    loading="lazy"
                                    draggable={false}
                                  />
                                  <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                    {sticker.animated ? <PlayIcon className="mr-0.5 inline h-3 w-3 align-[-1px]" /> : null}
                                    {sticker.name}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => togglePersonalFavorite(sticker)}
                                  aria-label={`Tirar ${sticker.name} das favoritas`}
                                  title="Tirar das favoritas"
                                  className="absolute -left-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-xs font-extrabold"
                                >
                                  <StarIcon filled className="h-3.5 w-3.5 text-sol-600" />
                                </button>
                              </div>
                            ))}
                          </div>
                          <p className="mt-2 text-xs font-semibold text-tinta/55">
                            Tocar envia de novo. A estrela tira daqui, sem apagar
                            a figurinha da biblioteca.
                          </p>
                        </>
                      )
                    ) : stickerTab === "giphy" ? (
                      <>
                        <div className="flex gap-2">
                          <input
                            type="search"
                            value={giphyQuery}
                            onChange={(event) => setGiphyQuery(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") void loadGiphy(giphyQuery);
                            }}
                            placeholder="Buscar no Giphy… ex.: parabéns"
                            aria-label="Buscar figurinha no Giphy"
                            className="box-border min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => void loadGiphy(giphyQuery)}
                            disabled={giphyLoading}
                            className="shrink-0 rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50"
                          >
                            Buscar
                          </button>
                        </div>
                        {giphyConfigured === false ? (
                          <div className="mt-3 rounded-2xl border border-[#0E2E3E]/12 bg-creme p-3">
                            <p className="text-sm font-extrabold">Giphy ainda não ligado neste site</p>
                            <p className="mt-1 text-xs font-semibold leading-relaxed text-tinta/65">
                              A busca do Giphy é gratuita: basta criar uma chave em{" "}
                              <a
                                href="https://developers.giphy.com"
                                target="_blank"
                                rel="noreferrer"
                                className="font-extrabold text-lago underline"
                              >
                                developers.giphy.com
                              </a>{" "}
                              (conta grátis; a chave beta dá 100 buscas por hora) e
                              configurar GIPHY_API_KEY no servidor do site. Sem a
                              chave, esta aba só mostra este aviso — nada quebra.
                            </p>
                          </div>
                        ) : giphyError ? (
                          <p className="mt-3 rounded-2xl bg-sol-100 p-3 text-sm font-bold text-tinta">
                            {giphyError}
                          </p>
                        ) : giphyLoading && giphyResults.length === 0 ? (
                          <p className="p-3 text-sm font-semibold text-tinta/65">
                            Buscando no Giphy…
                          </p>
                        ) : giphyResults.length === 0 ? (
                          <p className="p-3 text-sm font-semibold text-tinta/65">
                            Nenhuma figurinha encontrada. Tente outra palavra em
                            português.
                          </p>
                        ) : (
                          <>
                            <div className="mt-3 grid grid-cols-3 gap-2">
                              {giphyResults.map((result) => (
                                <button
                                  key={result.id}
                                  type="button"
                                  title={result.title}
                                  aria-label={`Enviar figurinha ${result.title} do Giphy`}
                                  onClick={() => void sendGiphySticker(result)}
                                  disabled={giphySendingId === result.id}
                                  className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100 disabled:opacity-50"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={result.previewUrl}
                                    alt=""
                                    className="h-16 w-16 object-contain sm:h-20 sm:w-20"
                                    loading="lazy"
                                    draggable={false}
                                  />
                                  <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                    {giphySendingId === result.id ? "Enviando…" : result.title}
                                  </span>
                                </button>
                              ))}
                            </div>
                            {giphyResults.length < giphyTotal && (
                              <button
                                type="button"
                                onClick={() => void loadGiphy(giphyQuery, giphyResults.length)}
                                disabled={giphyLoading}
                                className="mt-3 w-full truncate rounded-full border border-[#0E2E3E]/20 px-3 py-2.5 text-sm font-extrabold disabled:opacity-50"
                              >
                                {giphyLoading ? "Carregando…" : "Carregar mais"}
                              </button>
                            )}
                          </>
                        )}
                        <p className="mt-3 text-center text-xs font-semibold text-tinta/55">
                          Figurinhas por{" "}
                          <a
                            href="https://giphy.com"
                            target="_blank"
                            rel="noreferrer"
                            className="font-extrabold text-tinta underline"
                          >
                            GIPHY
                          </a>{" "}
                          · Powered by GIPHY
                        </p>
                      </>
                    ) : personalLoading ? (
                      <p className="p-3 text-sm font-semibold text-tinta/65">
                        Carregando suas figurinhas…
                      </p>
                    ) : panelPersonalStickers.length === 0 ? (
                      <p className="p-3 text-sm font-semibold text-tinta/65">
                        Você ainda não tem figurinhas suas. Toque em “Importar” para
                        trazer um GIF ou WebP animado, ou em “Criar figurinha” para
                        montar uma a partir de uma foto.
                      </p>
                    ) : (
                      <>
                        <div className="mt-3 grid grid-cols-3 gap-2">
                          {panelPersonalStickers.map((sticker) => (
                            <div key={sticker.id} className="relative">
                              <button
                                type="button"
                                title={sticker.name}
                                aria-label={`Enviar figurinha ${sticker.name}`}
                                onClick={() => void sendPersonalSticker(sticker)}
                                className="flex w-full flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={personalUrls[sticker.id]}
                                  alt=""
                                  className="h-16 w-16 object-contain sm:h-20 sm:w-20"
                                  loading="lazy"
                                  draggable={false}
                                />
                                <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                  {sticker.animated ? <PlayIcon className="mr-0.5 inline h-3 w-3 align-[-1px]" /> : null}
                                  {sticker.name}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => togglePersonalFavorite(sticker)}
                                aria-label={
                                  sticker.syncKey && favKeySet.has(favoriteKeyForPersonal(sticker.syncKey))
                                    ? `Tirar ${sticker.name} das favoritas`
                                    : `Favoritar ${sticker.name}`
                                }
                                title={
                                  sticker.syncKey && favKeySet.has(favoriteKeyForPersonal(sticker.syncKey))
                                    ? "Tirar das favoritas"
                                    : "Favoritar"
                                }
                                className="absolute -left-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-xs font-extrabold"
                              >
                                <span
                                  className={
                                    sticker.syncKey && favKeySet.has(favoriteKeyForPersonal(sticker.syncKey))
                                      ? "text-sol-700"
                                      : "text-tinta/50"
                                  }
                                >
                                  {sticker.syncKey &&
                                  favKeySet.has(favoriteKeyForPersonal(sticker.syncKey)) ? (
                                    <StarIcon filled className="h-4 w-4" />
                                  ) : (
                                    <StarIcon className="h-4 w-4" />
                                  )}
                                </span>
                              </button>
                              {confirmDeleteId === sticker.id ? (
                                <button
                                  type="button"
                                  onClick={() => void removePersonalSticker(sticker.id)}
                                  aria-label={`Confirmar apagar ${sticker.name}`}
                                  className="absolute -right-1 -top-1 rounded-full bg-sol px-2 py-1 text-[0.65rem] font-extrabold text-white"
                                >
                                  Apagar?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(sticker.id)}
                                  aria-label={`Apagar ${sticker.name} deste aparelho`}
                                  className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-xs font-extrabold text-tinta"
                                >
                                  <CloseIcon className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        <p className="mt-2 text-xs font-semibold text-tinta/55">
                          Tocar envia de novo, sem reimportar. A estrela guarda
                          em Favoritas. Apagar tira só deste aparelho — o que já
                          foi enviado continua na conversa.
                        </p>
                      </>
                    )}
                    </div>
                  </div>
                )}

                {emojiOpen && (
                  <div className="absolute bottom-full left-3 right-3 z-30 mb-2 max-h-80 overflow-y-auto rounded-3xl border border-[#0E2E3E]/12 bg-white p-3 shadow-[0_16px_40px_rgba(14,46,62,0.22)] sm:left-4 sm:right-auto sm:w-96">
                    <div className="flex items-center gap-2">
                      <input
                        type="search"
                        value={emojiSearch}
                        onChange={(event) => setEmojiSearch(event.target.value)}
                        placeholder="Buscar emoji…"
                        aria-label="Buscar emoji"
                        className="box-border min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setEmojiOpen(false)}
                        aria-label="Fechar emojis"
                        className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </button>
                    </div>
                    <div
                      className="mt-3 flex gap-1 rounded-full bg-creme p-1"
                      role="tablist"
                      aria-label="Emojis ou figurinhas do bloco"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={emojiTab === "emojis"}
                        onClick={() => setEmojiTab("emojis")}
                        className={`flex-1 rounded-full px-3 py-1.5 text-sm font-extrabold transition ${
                          emojiTab === "emojis" ? "bg-lago text-creme" : "text-tinta/65"
                        }`}
                      >
                        <SmileIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Emojis
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={emojiTab === "bloco"}
                        onClick={() => setEmojiTab("bloco")}
                        className={`flex-1 rounded-full px-3 py-1.5 text-sm font-extrabold transition ${
                          emojiTab === "bloco" ? "bg-lago text-creme" : "text-tinta/65"
                        }`}
                      >
                        <MediaStickerIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Bloco
                      </button>
                    </div>
                    {emojiTab === "bloco" ? (
                      visibleStickers.length === 0 ? (
                        <p className="p-3 text-sm font-semibold text-tinta/65">
                          Nenhuma figurinha com esse nome.
                        </p>
                      ) : (
                        <div className="mt-3">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-tinta/55">
                            Figurinhas do bloco
                          </p>
                          <div className="mt-1 grid grid-cols-3 gap-2">
                            {visibleStickers.map((sticker) => (
                              <button
                                key={sticker.id}
                                type="button"
                                title={sticker.name}
                                aria-label={`Enviar figurinha ${sticker.name}`}
                                onClick={() => void sendSticker(sticker)}
                                className="flex flex-col items-center gap-1 rounded-2xl p-2 transition hover:scale-105 hover:bg-sol-100"
                              >
                                <StickerImg
                                  sticker={sticker}
                                  alt=""
                                  className="h-16 w-16"
                                />
                                <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
                                  {sticker.name}
                                </span>
                              </button>
                            ))}
                          </div>
                          <p className="mt-2 text-xs font-semibold text-tinta/55">
                            Tocar numa figurinha envia ela grande na conversa.
                          </p>
                        </div>
                      )
                    ) : visibleEmojiCategories.length === 0 ? (
                      <p className="p-3 text-sm font-semibold text-tinta/65">
                        Nenhum emoji com esse nome.
                      </p>
                    ) : (
                      visibleEmojiCategories.map((category) => (
                        <div key={category.label} className="mt-3">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-tinta/55">
                            {category.label}
                          </p>
                          <div className="mt-1 grid grid-cols-8 gap-0.5">
                            {category.emojis.map((item) => (
                              <button
                                key={`${category.label}-${item.emoji}`}
                                type="button"
                                title={item.name}
                                aria-label={`Inserir emoji ${item.name}`}
                                onClick={() => insertEmoji(item.emoji)}
                                className="flex h-10 items-center justify-center rounded-xl text-xl transition hover:scale-110 hover:bg-sol-100"
                              >
                                {item.emoji}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {attachOpen && (
                  <div className="absolute bottom-full left-3 z-30 mb-2 w-[min(18rem,calc(100vw-2rem))] rounded-3xl border border-[#0E2E3E]/12 bg-white p-2 shadow-[0_16px_40px_rgba(14,46,62,0.22)] sm:left-4">
                    <p className="px-2 pb-1 pt-1 text-xs font-extrabold uppercase tracking-wide text-tinta/55">
                      Anexar à conversa
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachOpen(false);
                        setEmojiOpen(true);
                        setStickerOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-bold transition hover:bg-sol-100"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true"><SmileIcon className="h-5 w-5 text-lago" /></span>
                      <span>
                        Emoji
                        <span className="block text-xs font-semibold text-tinta/60">
                          Inserir na mensagem
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachOpen(false);
                        setEmojiOpen(false);
                        setStickerOpen(true);
                        if (stickerTab === "minhas") {
                          void refreshPersonalStickers();
                          void refreshSyncStatus();
                        }
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-bold transition hover:bg-sol-100"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true">
                        <StickerImg sticker={BSP_STICKERS[0]} alt="" className="h-6 w-6" />
                      </span>
                      <span>
                        Figurinhas
                        <span className="block text-xs font-semibold text-tinta/60">
                          Do bloco, as suas, importar e criar
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-bold transition hover:bg-sol-100"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true"><MediaPhotoIcon className="h-5 w-5" /></span>
                      <span>
                        Foto ou vídeo
                        <span className="block text-xs font-semibold text-tinta/60">
                          Foto até 8 MB · vídeo até 15 MB
                        </span>
                      </span>
                    </button>
                    {!isGroupThread && (
                      <button
                        type="button"
                        onClick={openSavedPicker}
                        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-bold transition hover:bg-sol-100"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true"><MusicNoteIcon className="h-5 w-5 text-lago" /></span>
                        <span>
                          Estudo / arranjo
                          <span className="block text-xs font-semibold text-tinta/60">
                            Enviar um estudo salvo do estúdio
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  aria-label="Escolher foto ou vídeo"
                  onChange={(event) => {
                    chooseFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />

                <input
                  ref={stickerImportInputRef}
                  type="file"
                  accept="image/gif,image/png,image/jpeg,image/webp"
                  className="hidden"
                  aria-label="Importar figurinha externa"
                  onChange={(event) => {
                    chooseImportFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />

                <input
                  ref={creatorInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  aria-label="Escolher foto para criar figurinha"
                  onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    if (chosen) setCreatorFile(chosen);
                    event.target.value = "";
                  }}
                />

                {recording && (
                  <div className="mb-2 rounded-3xl border border-sol/60 bg-white p-3">
                    {recording.mode === "video" && (
                      <video
                        ref={livePreviewRef}
                        autoPlay
                        muted
                        playsInline
                        aria-label="Prévia da câmera"
                        className="mx-auto mb-2 aspect-video w-full max-w-56 rounded-2xl bg-black object-cover"
                      />
                    )}
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sol opacity-75" />
                        <span className="relative inline-flex h-3 w-3 rounded-full bg-sol" />
                      </span>
                      <p className="min-w-0 flex-1 truncate text-sm font-extrabold">
                        {recording.mode === "audio" ? "Gravando áudio" : "Gravando vídeo"} ·{" "}
                        <span className="tabular-nums">
                          {formatRecordTime(recording.elapsedSec)} / 2:00
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => stopRecording(false)}
                        className="shrink-0 rounded-full bg-sol px-3 py-1.5 text-xs font-extrabold text-white transition hover:-translate-y-0.5"
                      >
                        Parar e ouvir
                      </button>
                      <button
                        type="button"
                        onClick={() => stopRecording(true)}
                        className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-xs font-extrabold"
                      >
                        Cancelar
                      </button>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-creme">
                      <div
                        className="h-full rounded-full bg-sol transition-all"
                        style={{ width: `${Math.min((recording.elapsedSec / RECORD_MAX_SECONDS) * 100, 100)}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-tinta/60">
                      A gravação para sozinha aos 2 minutos.
                    </p>
                  </div>
                )}
                {recordError && (
                  <p className="mb-2 px-1 text-xs font-bold text-sol-700">{recordError}</p>
                )}

                {pendingFile && (
                  <div
                    className={
                      pendingFile.kind === "audio"
                        ? "mb-2 rounded-3xl border border-[#0E2E3E]/12 bg-creme p-2.5"
                        : "mb-2 flex min-w-0 items-center gap-3 rounded-3xl border border-[#0E2E3E]/12 bg-creme p-2.5"
                    }
                  >
                    {pendingFile.kind === "audio" ? (
                      <>
                        <audio
                          src={pendingFile.url}
                          controls
                          preload="metadata"
                          className="h-10 w-full rounded-2xl"
                          aria-label="Prévia do áudio gravado"
                        />
                        <div className="mt-2 flex min-w-0 items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-extrabold">
                              {pendingFile.recorded ? "Áudio gravado" : pendingFile.file.name}
                            </p>
                            <p className="text-xs font-semibold text-tinta/60">
                              {formatBytes(pendingFile.file.size)}
                              {uploadProgress !== null
                                ? ` · enviando ${uploadProgress}%`
                                : " · pronta para enviar"}
                            </p>
                            {uploadProgress !== null && (
                              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white">
                                <div
                                  className="h-full rounded-full bg-sol transition-all"
                                  style={{ width: `${uploadProgress}%` }}
                                />
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={removePendingFile}
                            disabled={sending}
                            aria-label="Remover arquivo escolhido"
                            className="shrink-0 rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-1.5 text-xs font-extrabold disabled:opacity-40"
                          >
                            Remover
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        {pendingFile.kind === "photo" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pendingFile.url}
                            alt="Prévia da foto escolhida"
                            className="h-14 w-14 shrink-0 rounded-2xl object-cover"
                          />
                        ) : (
                          <video
                            src={pendingFile.url}
                            className="h-14 w-20 shrink-0 rounded-2xl bg-black object-cover"
                            preload="metadata"
                            muted
                            playsInline
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-extrabold">
                            {pendingFile.recorded ? "Vídeo gravado" : pendingFile.file.name}
                          </p>
                          <p className="text-xs font-semibold text-tinta/60">
                            {pendingFile.kind === "photo" ? "Foto" : "Vídeo"} ·{" "}
                            {formatBytes(pendingFile.file.size)}
                            {uploadProgress !== null
                              ? ` · enviando ${uploadProgress}%`
                              : " · pronta para enviar"}
                          </p>
                          {uploadProgress !== null && (
                            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white">
                              <div
                                className="h-full rounded-full bg-sol transition-all"
                                style={{ width: `${uploadProgress}%` }}
                              />
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={removePendingFile}
                          disabled={sending}
                          aria-label="Remover arquivo escolhido"
                          className="shrink-0 rounded-full border border-[#0E2E3E]/20 bg-white px-3 py-1.5 text-xs font-extrabold disabled:opacity-40"
                        >
                          Remover
                        </button>
                      </>
                    )}
                  </div>
                )}

                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="order-2 flex shrink-0 items-center gap-2 sm:order-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAttachOpen((value) => !value);
                        setEmojiOpen(false);
                        setStickerOpen(false);
                      }}
                      aria-expanded={attachOpen}
                      aria-label="Anexar emoji, foto, vídeo ou estudo"
                      title="Anexar"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-lago transition hover:-translate-y-0.5"
                    >
                      <PlusIcon className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEmojiOpen((value) => !value);
                        setAttachOpen(false);
                        setStickerOpen(false);
                      }}
                      aria-expanded={emojiOpen}
                      aria-label="Escolher emoji"
                      title="Emojis"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-lago transition hover:-translate-y-0.5"
                    >
                      <SmileIcon className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !stickerOpen;
                        setStickerOpen(next);
                        setEmojiOpen(false);
                        setAttachOpen(false);
                        if (next && stickerTab === "minhas") {
                          void refreshPersonalStickers();
                          void refreshSyncStatus();
                        }
                      }}
                      aria-expanded={stickerOpen}
                      aria-label="Figurinhas"
                      title="Figurinhas"
                      className={`flex h-11 min-w-0 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold text-white transition hover:-translate-y-0.5 sm:gap-1.5 sm:px-3 sm:text-sm ${
                        stickerOpen ? "bg-lago" : "bg-sol"
                      }`}
                    >
                      <StickerImg
                        sticker={BSP_STICKERS[0]}
                        alt=""
                        className="h-5 w-5 shrink-0 sm:h-6 sm:w-6"
                      />
                      <span className="whitespace-nowrap">Figurinhas</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startRecording("audio")}
                      disabled={sending || recording !== null}
                      aria-label="Gravar mensagem de áudio"
                      title="Gravar áudio (até 2 min)"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-lago transition hover:-translate-y-0.5 disabled:opacity-40"
                    >
                      <MicIcon className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void startRecording("video")}
                      disabled={sending || recording !== null}
                      aria-label="Gravar mensagem de vídeo"
                      title="Gravar vídeo (até 2 min)"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 bg-white text-lago transition hover:-translate-y-0.5 disabled:opacity-40"
                    >
                      <VideoRecordIcon className="h-6 w-6" />
                    </button>
                  </div>
                  <div className="relative order-1 flex min-w-0 items-end gap-2 sm:order-2 sm:flex-1">
                    <label className="sr-only" htmlFor="chat-draft">
                      {activeGroup
                        ? `Mensagem para o grupo ${activeGroup.name}`
                        : `Mensagem para ${activePerson?.displayName ?? "a outra pessoa"}`}
                    </label>
                    {/* Lista de menção com @ (só em grupos): abre ao digitar
                        @, filtra enquanto escreve, setas + Enter escolhem,
                        Esc fecha sem mencionar. */}
                    {mentionOpen && (
                      <div
                        role="listbox"
                        aria-label="Mencionar alguém do grupo"
                        className="absolute bottom-full left-0 z-40 mb-2 w-full max-w-sm overflow-hidden rounded-3xl border border-[#0E2E3E]/15 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.25)]"
                      >
                        <p className="border-b border-[#0E2E3E]/10 px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-tinta/60">
                          Mencionar no grupo
                        </p>
                        {mentionCandidates.length === 0 ? (
                          <p className="px-4 py-3 text-sm font-semibold text-tinta/60">
                            Ninguém com esse nome no grupo.
                          </p>
                        ) : (
                          <ul className="max-h-64 overflow-y-auto py-1">
                            {mentionCandidates.map((person, index) => (
                              <li key={person.id}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={index === mentionIndex}
                                  onMouseDown={(event) => {
                                    // Antes do clique tirar o foco do campo:
                                    // escolhe e devolve o cursor ao texto.
                                    event.preventDefault();
                                    chooseMention(person);
                                  }}
                                  onMouseEnter={() => setMentionIndex(index)}
                                  className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                                    index === mentionIndex ? "bg-sol-100" : ""
                                  }`}
                                >
                                  <Avatar
                                    person={person}
                                    className="h-9 w-9"
                                    initialsClassName="text-xs leading-none"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-extrabold">
                                      {person.displayName}
                                    </span>
                                    <span className="block truncate text-xs font-semibold text-tinta/60">
                                      {personSubtitle(person)}
                                    </span>
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="text-sm font-extrabold text-sol"
                                  >
                                    @
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                    <textarea
                      ref={draftRef}
                      id="chat-draft"
                      value={draft}
                      onChange={(event) => {
                        const value = event.target.value.slice(0, BODY_MAX);
                        setDraft(value);
                        // Digitando: o polling fica rápido e o push avisa o
                        // outro lado (só com o Ably ligado; sem ele, nada muda).
                        markChatActivity();
                        setRealtimeTyping(value.trim().length > 0);
                        updateMention(value, event.target.selectionStart ?? value.length);
                      }}
                      onSelect={() => {
                        const el = draftRef.current;
                        if (el) updateMention(draft, el.selectionStart ?? draft.length);
                      }}
                      onKeyDown={(event) => {
                        if (mentionOpen) {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setMentionIndex((index) =>
                              mentionCandidates.length === 0
                                ? 0
                                : (index + 1) % mentionCandidates.length,
                            );
                            return;
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setMentionIndex((index) =>
                              mentionCandidates.length === 0
                                ? 0
                                : (index - 1 + mentionCandidates.length) %
                                  mentionCandidates.length,
                            );
                            return;
                          }
                          if (event.key === "Escape") {
                            event.preventDefault();
                            setMentionQuery(null);
                            return;
                          }
                          if (
                            (event.key === "Enter" || event.key === "Tab") &&
                            mentionCandidates.length > 0
                          ) {
                            event.preventDefault();
                            chooseMention(
                              mentionCandidates[mentionIndex] ?? mentionCandidates[0],
                            );
                            return;
                          }
                          // Sem ninguém com esse nome: Enter envia normal.
                        }
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          sendMessage();
                        }
                      }}
                      rows={1}
                      placeholder={
                        pendingFile?.recorded
                          ? "Gravação pronta — toque em Enviar"
                          : pendingFile
                            ? "Legenda opcional…"
                            : activeGroup
                              ? "Escreva sua mensagem… (use @ para mencionar alguém)"
                              : "Escreva sua mensagem…"
                      }
                      disabled={pendingFile?.recorded === true}
                      className="max-h-40 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-3xl border border-[#0E2E3E]/20 bg-creme px-3 py-2.5 text-[0.95rem] font-semibold leading-snug outline-none focus:border-lago sm:px-4"
                    />
                    <button
                      type="button"
                      onClick={sendMessage}
                      disabled={sending || (!draft.trim() && !pendingFile)}
                      aria-label="Enviar mensagem"
                      className="h-11 shrink-0 rounded-full bg-sol px-3 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:bg-sol/60 disabled:text-white/85 sm:px-5 sm:text-base"
                    >
                      {sending
                        ? uploadProgress !== null
                          ? `${uploadProgress}%`
                          : "Enviando…"
                        : "Enviar"}
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 flex items-center justify-between gap-2 px-1 text-xs font-semibold text-tinta/50 [@media(max-height:480px)]:hidden">
                  <span>
                    Enter envia · Shift+Enter quebra a linha
                    {activeGroup ? " · @ menciona alguém do grupo" : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {draft.length}/{BODY_MAX}
                  </span>
                </p>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center">
              <p className="max-w-sm font-semibold text-tinta/70">
                Toque em “Nova conversa” para buscar uma pessoa pelo nome ou pelo
                instrumento, ou escolha uma conversa na lista. As conversas são
                privadas: só vocês dois veem as mensagens.
              </p>
            </div>
          )}
        </section>
      </div>
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Apagar mensagem"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-[2rem] bg-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="font-display text-2xl text-lago">Apagar mensagem?</h3>
            <p className="mt-2 text-sm font-semibold text-tinta/70">
              {activeGroup ? (
                <>A mensagem some para todo o grupo. Não dá para desfazer.</>
              ) : (
                <>
                  A mensagem some para você e para{" "}
                  {activePerson?.displayName ?? "a outra pessoa"}. Não dá para
                  desfazer.
                </>
              )}
            </p>
            <p className="mt-2 text-sm font-semibold text-tinta/70">
              {deleteTarget.kind === "photo"
                ? "A foto apagada não pode mais ser aberta nem baixada."
                : deleteTarget.kind === "video"
                  ? "O vídeo apagado não pode mais ser aberto nem baixado."
                  : deleteTarget.kind === "audio"
                    ? "O áudio apagado não pode mais ser ouvido nem baixado."
                    : deleteTarget.kind === "arrangement"
                    ? "O estudo apagado não pode mais ser aberto."
                    : deleteTarget.kind === "sticker"
                      ? "A figurinha apagada some da conversa."
                      : "O texto apagado some da conversa."}
            </p>
            <div className="mt-5 flex min-w-0 gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 px-4 py-2.5 text-sm font-extrabold disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void deleteMessage(deleteTarget)}
                disabled={deleting}
                className="min-w-0 flex-1 rounded-full bg-sol px-4 py-2.5 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-50"
              >
                {deleting ? "Apagando…" : "Apagar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightbox?.attachment && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.attachment.kind === "photo" ? "Foto da conversa" : "Vídeo da conversa"}
          onClick={() => setLightbox(null)}
        >
          <div
            className="max-h-full w-full max-w-3xl overflow-y-auto rounded-[2rem] bg-white p-3 shadow-2xl sm:p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="min-w-0 truncate font-extrabold">
                {lightbox.attachment.kind === "photo" ? <CameraIcon className="inline h-4 w-4 align-[-2px]" /> : <VideoIcon className="inline h-4 w-4 align-[-2px]" />}{" "}
                {lightbox.attachment.fileName}
              </p>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Fechar"
                className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
              >
                <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
              </button>
            </div>
            {lightbox.attachment.kind === "photo" ? (
              attachmentSrc(lightbox) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={attachmentSrc(lightbox) ?? ""}
                  alt="Foto enviada na conversa"
                  className="max-h-[75dvh] w-full rounded-3xl object-contain"
                />
              ) : (
                <p className="flex h-64 items-center justify-center rounded-3xl bg-tinta/5 text-sm font-bold text-tinta/60">
                  <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando foto…
                </p>
              )
            ) : attachmentSrc(lightbox) ? (
              <video
                src={attachmentSrc(lightbox) ?? ""}
                className="max-h-[75dvh] w-full rounded-3xl bg-black"
                controls
                autoPlay
                playsInline
              />
            ) : (
              <p className="flex h-64 items-center justify-center rounded-3xl bg-black text-sm font-bold text-white/70">
                <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando vídeo…
              </p>
            )}
            <p className="mt-2 text-xs font-semibold text-tinta/55">
              {formatBytes(lightbox.attachment.sizeBytes)} ·{" "}
              {isGroupThread ? "visível só para o grupo" : "visível só para vocês dois"}
            </p>
          </div>
        </div>
      )}

      {savedPickerOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Enviar estudo salvo"
          onClick={() => setSavedPickerOpen(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-2xl text-lago">Enviar estudo</h3>
                <p className="mt-1 text-sm font-semibold text-tinta/65">
                  Escolha um arranjo salvo do estúdio. Vai uma cópia do momento
                  do envio, só para {activePerson?.displayName ?? "a outra pessoa"}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSavedPickerOpen(false)}
                aria-label="Fechar"
                className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            {savedLoading ? (
              <p className="mt-4 font-semibold text-tinta/65">Carregando seus estudos…</p>
            ) : savedError ? (
              <div className="mt-4 rounded-3xl bg-sol-100 p-4">
                <p className="font-bold text-sol-700">{savedError}</p>
                <button
                  type="button"
                  onClick={openSavedPicker}
                  className="mt-3 rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Tentar de novo
                </button>
              </div>
            ) : savedArrangements.length === 0 ? (
              <p className="mt-4 rounded-3xl bg-creme p-4 font-semibold text-tinta/70">
                Nenhum estudo salvo ainda. Salve uma composição no estúdio
                musical e ela aparece aqui para enviar.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {savedArrangements.map((song) => (
                  <li
                    key={song.id}
                    className="flex min-w-0 items-center gap-3 rounded-3xl border border-[#0E2E3E]/10 bg-creme/70 p-3"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lago text-creme" aria-hidden="true">
                      <MusicNoteIcon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-extrabold">{song.title}</span>
                      <span className="block text-xs font-semibold text-tinta/60">
                        {song.bpm} BPM · {song.arrangement.sections?.length ?? 0} partes
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => sendSavedArrangement(song)}
                      className="shrink-0 rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-40"
                    >
                      Enviar
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {draft.trim() && (
              <p className="mt-3 text-xs font-semibold text-tinta/55">
                O texto escrito na conversa vai junto como recado do estudo.
              </p>
            )}
          </div>
        </div>
      )}

      {arrangementShare && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Estudo ${arrangementShare.title}`}
          onClick={() => {
            stopArrangement();
            setArrangementShare(null);
          }}
        >
          <div
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold uppercase tracking-wide text-sol-700">
                  <MusicNoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Estudo privado
                </p>
                <h3 className="mt-0.5 break-words font-display text-3xl leading-tight text-lago">
                  {arrangementShare.title}
                </h3>
                <p className="mt-1 text-sm font-semibold text-tinta/65">
                  {arrangementShare.bpm} BPM
                  {arrangementShare.sender
                    ? ` · enviado por ${arrangementShare.sender.displayName}`
                    : ""}
                  {" · "}cópia do momento do envio
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopArrangement();
                  setArrangementShare(null);
                }}
                aria-label="Fechar estudo"
                className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
              >
                <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
              </button>
            </div>

            <button
              type="button"
              onClick={playArrangement}
              className="mt-4 w-full rounded-full bg-sol px-5 py-3 font-extrabold text-white transition hover:-translate-y-0.5 sm:w-auto"
            >
              {arrangementPlaying ? (
                <>
                  <StopIcon className="mr-1.5 inline h-4 w-4 align-[-2px]" /> Parar
                </>
              ) : (
                <>
                  <PlayIcon className="mr-1.5 inline h-4 w-4 align-[-2px]" /> Ouvir o arranjo
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                stopArrangement();
                router.push(`/estudio?compartilhamento=${arrangementShare.shareId}`, { scroll: false });
              }}
              className="mt-3 w-full rounded-full border border-lago/25 px-5 py-3 font-extrabold text-lago transition hover:-translate-y-0.5 hover:bg-lago/5 sm:ml-3 sm:mt-4 sm:w-auto"
            >
              Abrir no estúdio
            </button>

            <div className="mt-4 space-y-2">
              {arrangementShare.arrangement.sections.map((section, index) => {
                // Rótulos das instâncias ("Timbau 1", "Timbau 2"),
                // nunca o id cru ("timbau#2"); normalizar também
                // preserva as duplicatas do arranjo compartilhado.
                const voices = sectionTrackEntries(
                  normalizeSongArrangement({ sections: [section] }).sections[0],
                ).map((entry) => entry.label);
                const chords = [
                  ...new Set(
                    Object.values(section.tracks).flatMap(
                      (track) => track?.composition?.chords?.filter(Boolean) ?? [],
                    ),
                  ),
                ];
                return (
                  <div
                    key={`${section.id}-${index}`}
                    className="rounded-3xl border border-[#0E2E3E]/10 bg-creme/70 p-3.5"
                  >
                    <p className="font-extrabold">
                      {index + 1}. {section.name}
                      <span className="ml-2 text-xs font-bold text-tinta/55">
                        {section.bars} {section.bars === 1 ? "compasso" : "compassos"}
                      </span>
                    </p>
                    <p className="mt-1 text-sm font-semibold text-tinta/70">
                      {voices.length
                        ? voices.join(" · ")
                        : "Sem naipes nesta parte"}
                    </p>
                    {chords.length > 0 && (
                      <p className="mt-1 text-xs font-bold text-lago">
                        Acordes: {chords.join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs font-semibold text-tinta/55">
              Este estudo só abre para quem enviou e para quem recebeu.
            </p>
          </div>
        </div>
      )}
      {reactionFor !== null && reactionMessage && (
            <>
              <div
                className="fixed inset-0 z-[70]"
                aria-hidden="true"
                onClick={closeReactionPicker}
              />
              <div
                role="group"
                aria-label="Escolha uma reação"
                style={{ top: reactionAnchor?.top ?? 96 }}
                className="fixed left-1/2 z-[71] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-full bg-lago p-1.5 shadow-[0_18px_45px_rgba(14,46,62,0.28)] ring-1 ring-white/25 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <button
                  type="button"
                  onClick={() => reactWith(BSP_TRIDENT_REACTION)}
                  aria-label="Reagir com o tridente do bloco"
                  aria-pressed={tridentReactedByMe}
                  title="Tridente do bloco"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition hover:scale-110 hover:bg-white/15 sm:h-12 sm:w-12 ${
                    tridentReactedByMe ? "bg-sol ring-2 ring-creme/80" : ""
                  }`}
                >
                  <StickerImg
                    sticker={BSP_STICKERS[0]}
                    alt=""
                    className="h-6 w-6 sm:h-8 sm:w-8"
                  />
                </button>
                {QUICK_REACTIONS.map((emoji) => {
                  const mine = reactionMessage.reactions?.find(
                    (reaction) => reaction.emoji === emoji,
                  )?.reactedByMe;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => reactWith(emoji)}
                      aria-label={`Reagir com ${emoji}`}
                      aria-pressed={mine ?? false}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl transition hover:scale-110 hover:bg-white/15 sm:h-12 sm:w-12 sm:text-3xl ${
                        mine ? "bg-sol ring-2 ring-creme/80" : ""
                      }`}
                    >
                      {emoji}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setReactionFullOpen(true)}
                  aria-label="Mais emojis"
                  title="Mais emojis"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sol text-xl font-extrabold text-creme transition hover:scale-110 hover:brightness-110 sm:h-12 sm:w-12 sm:text-2xl"
                >
                  ＋
                </button>
              </div>
              {reactionFullOpen && (
                <div
                  className="fixed inset-0 z-[72]"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Escolher emoji para reagir"
                  onClick={closeReactionPicker}
                >
                  <div
                    className="absolute inset-x-0 bottom-0 max-h-[72dvh] overflow-y-auto rounded-t-[2rem] border border-[#0E2E3E]/12 bg-white p-4 shadow-[0_16px_40px_rgba(14,46,62,0.22)] sm:bottom-6 sm:left-1/2 sm:right-auto sm:w-[26rem] sm:-translate-x-1/2 sm:rounded-[2rem]"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-xl text-lago">Reagir com emoji</h3>
                      <button
                        type="button"
                        onClick={closeReactionPicker}
                        aria-label="Fechar emojis"
                        className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
                      >
                        <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
                      </button>
                    </div>
                    <input
                      type="search"
                      value={reactionEmojiSearch}
                      onChange={(event) => setReactionEmojiSearch(event.target.value)}
                      placeholder="Buscar emoji…"
                      aria-label="Buscar emoji"
                      className="mt-3 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                    />
                    {reactionVisibleEmojiCategories.length === 0 &&
                    reactionVisibleStickers.length === 0 ? (
                      <p className="mt-4 text-sm font-semibold text-tinta/70">
                        Nenhum emoji com esse nome.
                      </p>
                    ) : (
                      <>
                        {reactionVisibleStickers.length > 0 && (
                          <div className="mt-4">
                            <p className="text-xs font-extrabold uppercase tracking-wide text-tinta/55">
                              Bloco
                            </p>
                            <div className="mt-2 grid grid-cols-6 gap-1">
                              {reactionVisibleStickers.map((sticker) => {
                                const mine = reactionMessage.reactions?.find(
                                  (reaction) =>
                                    reaction.emoji === stickerReactionValue(sticker.id),
                                )?.reactedByMe;
                                return (
                                  <button
                                    key={sticker.id}
                                    type="button"
                                    aria-label={`Reagir com ${sticker.name}`}
                                    aria-pressed={mine ?? false}
                                    title={sticker.name}
                                    onClick={() =>
                                      reactWith(stickerReactionValue(sticker.id))
                                    }
                                    className={`flex aspect-square items-center justify-center rounded-full p-1 transition hover:scale-110 hover:bg-sol-100 ${
                                      mine ? "bg-sol-100 ring-2 ring-sol" : ""
                                    }`}
                                  >
                                    <StickerImg
                                      sticker={sticker}
                                      alt=""
                                      className="h-9 w-9"
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      {reactionVisibleEmojiCategories.map((category) => (
                        <div key={category.label} className="mt-4">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-tinta/55">
                            {category.label}
                          </p>
                          <div className="mt-2 grid grid-cols-8 gap-1">
                            {category.emojis.map((item) => (
                              <button
                                key={`${category.label}-${item.emoji}`}
                                type="button"
                                aria-label={`Reagir com ${item.name}`}
                                title={item.name}
                                onClick={() => reactWith(item.emoji)}
                                className="flex aspect-square items-center justify-center rounded-full text-2xl transition hover:scale-110 hover:bg-sol-100"
                              >
                                {item.emoji}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      </>
                    )}
                  </div>
                </div>
              )}
            </>
      )}

      {creatorFile && (
        <Suspense fallback={null}>
          <StickerCreator
            file={creatorFile}
            onClose={() => setCreatorFile(null)}
            onSave={(blob, stickerName) => handleCreatedSticker(blob, stickerName, false)}
            onSend={(blob, stickerName) => handleCreatedSticker(blob, stickerName, true)}
          />
        </Suspense>
      )}

      {groupCreateOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Criar grupo"
          onClick={() => {
            if (!groupCreating) setGroupCreateOpen(false);
          }}
        >
          <div
            className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-2xl text-lago">Criar grupo</h3>
                <p className="mt-1 text-sm font-semibold text-tinta/65">
                  Só administradores do site criam grupos. Quem entra depois
                  só vê o que chega depois de entrar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupCreateOpen(false)}
                disabled={groupCreating}
                aria-label="Fechar"
                className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold disabled:opacity-50"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => groupPhotoInputRef.current?.click()}
                aria-label="Escolher foto do grupo"
                className="shrink-0"
              >
                {groupPhoto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={groupPhoto} alt="Foto do grupo" className="h-14 w-14 rounded-full object-cover" />
                ) : (
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-lago text-creme" aria-hidden="true">
                    <GroupIcon className="h-7 w-7" />
                  </span>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <label className="block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="group-name">
                  Nome do grupo
                </label>
                <input
                  id="group-name"
                  type="text"
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value.slice(0, 60))}
                  placeholder="Ex.: Diretoria do bloco"
                  className="mt-1 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                />
              </div>
            </div>
            <input
              ref={groupPhotoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              aria-label="Escolher foto do grupo"
              onChange={(event) => {
                chooseGroupPhoto(event.target.files?.[0], "create");
                event.target.value = "";
              }}
            />
            {groupPhoto && (
              <button
                type="button"
                onClick={() => setGroupPhoto(null)}
                className="mt-2 text-xs font-extrabold text-tinta/60 underline"
              >
                Remover foto
              </button>
            )}
            <label className="mt-4 block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="group-search">
              Adicionar pessoas
            </label>
            <input
              id="group-search"
              type="search"
              value={groupSearch}
              onChange={(event) => setGroupSearch(event.target.value)}
              placeholder="Buscar por nome…"
              className="mt-1 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
            />
            <p className="mt-2 text-xs font-bold text-tinta/60" aria-live="polite">
              {groupPicked.length === 0
                ? "Ninguém selecionado ainda."
                : `${groupPicked.length} ${groupPicked.length === 1 ? "pessoa selecionada" : "pessoas selecionadas"}`}
            </p>
            {groupCandidates.length === 0 ? (
              <p className="mt-2 rounded-3xl bg-creme p-4 text-sm font-semibold text-tinta/70">
                {peopleLoading && people.length === 0
                  ? "Carregando pessoas…"
                  : "Ninguém encontrado com esse nome."}
              </p>
            ) : (
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                {groupCandidates.map((person) => {
                  const picked = groupPicked.includes(person.id);
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setGroupPicked((current) =>
                            picked
                              ? current.filter((id) => id !== person.id)
                              : [...current, person.id],
                          )
                        }
                        aria-pressed={picked}
                        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-sol-100"
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm font-extrabold ${
                            picked ? "border-sol bg-sol text-white" : "border-[#0E2E3E]/25"
                          }`}
                          aria-hidden="true"
                        >
                          {picked ? <CheckIcon className="h-3.5 w-3.5" /> : null}
                        </span>
                        <Avatar person={person} className="h-9 w-9" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-extrabold">{person.displayName}</span>
                          <span className="block truncate text-xs font-semibold text-tinta/60">
                            {personSubtitle(person)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {groupCreateError && (
              <p className="mt-3 text-sm font-bold text-sol-700">{groupCreateError}</p>
            )}
            <button
              type="button"
              onClick={() => void createGroup()}
              disabled={groupCreating || !groupName.trim() || groupPicked.length === 0}
              className="mt-4 w-full rounded-full bg-sol px-5 py-3 font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-50"
            >
              {groupCreating ? "Criando…" : "Criar grupo"}
            </button>
          </div>
        </div>
      )}

      {groupManageOpen && activeGroup && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Grupo ${activeGroup.name}`}
          onClick={() => setGroupManageOpen(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <GroupAvatar group={activeGroup} className="h-12 w-12" />
                <div className="min-w-0">
                  <h3 className="truncate font-display text-2xl text-lago">{activeGroup.name}</h3>
                  <p className="text-sm font-semibold text-tinta/65">
                    {activeGroup.members.length} pessoas ·{" "}
                    {activeGroup.isGroupAdmin
                      ? "você administra este grupo"
                      : "grupo do bloco"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGroupManageOpen(false)}
                aria-label="Fechar"
                className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            {activeGroup.canManage && (
              <>
                <div className="mt-4">
                  <label className="block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="group-edit-name">
                    Nome do grupo
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id="group-edit-name"
                      type="text"
                      value={groupEditName}
                      onChange={(event) => setGroupEditName(event.target.value.slice(0, 60))}
                      className="min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void saveGroupName()}
                      disabled={
                        groupBusy === "rename" ||
                        !groupEditName.trim() ||
                        groupEditName.trim() === activeGroup.name
                      }
                      className="shrink-0 rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme transition enabled:hover:-translate-y-0.5 disabled:opacity-50"
                    >
                      Salvar
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => groupManagePhotoInputRef.current?.click()}
                    disabled={groupBusy === "photo"}
                    className="rounded-full border border-[#0E2E3E]/20 px-4 py-2 text-sm font-extrabold disabled:opacity-50"
                  >
                    <CameraIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Trocar foto
                  </button>
                  {activeGroup.photoData && (
                    <button
                      type="button"
                      onClick={() => void saveGroupPhoto("")}
                      disabled={groupBusy === "photo"}
                      className="rounded-full border border-[#0E2E3E]/20 px-4 py-2 text-sm font-extrabold disabled:opacity-50"
                    >
                      Remover foto
                    </button>
                  )}
                </div>
                <input
                  ref={groupManagePhotoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  aria-label="Escolher foto do grupo"
                  onChange={(event) => {
                    chooseGroupPhoto(event.target.files?.[0], "manage");
                    event.target.value = "";
                  }}
                />
              </>
            )}
            <h4 className="mt-5 font-extrabold">Membros</h4>
            <ul className="mt-2 space-y-1">
              {activeGroup.members.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center gap-3 rounded-2xl border border-[#0E2E3E]/10 px-3 py-2"
                >
                  <Avatar person={member} className="h-9 w-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-extrabold">
                      {member.displayName}
                      {member.id === currentUserId ? " (você)" : ""}
                    </span>
                    <span className="block truncate text-xs font-semibold text-tinta/60">
                      {member.role === "admin" ? "Admin do grupo" : "Membro"}
                      {member.instrument ? ` · ${member.instrument}` : ""}
                    </span>
                  </span>
                  {activeGroup.canManage && member.id !== currentUserId && (
                    <button
                      type="button"
                      onClick={() => void removeGroupMember(member.id)}
                      disabled={groupBusy === `remove:${member.id}`}
                      className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-xs font-extrabold text-sol-700 disabled:opacity-50"
                    >
                      Remover
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {activeGroup.canManage && (
              <>
                <label className="mt-4 block text-xs font-extrabold uppercase tracking-wide text-tinta/60" htmlFor="group-add-search">
                  Adicionar pessoas
                </label>
                <input
                  id="group-add-search"
                  type="search"
                  value={groupAddSearch}
                  onChange={(event) => setGroupAddSearch(event.target.value)}
                  placeholder="Buscar por nome…"
                  className="mt-1 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                />
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                  {people
                    .filter(
                      (person) =>
                        person.id !== currentUserId &&
                        !activeGroup.members.some((member) => member.id === person.id) &&
                        (!normalizeText(groupAddSearch) ||
                          normalizeText(person.displayName).includes(
                            normalizeText(groupAddSearch),
                          )),
                    )
                    .map((person) => (
                      <li key={person.id}>
                        <button
                          type="button"
                          onClick={() => void addGroupMember(person.id)}
                          disabled={groupBusy === `add:${person.id}`}
                          className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-sol-100 disabled:opacity-50"
                        >
                          <Avatar person={person} className="h-9 w-9" />
                          <span className="min-w-0 flex-1 truncate font-extrabold">
                            {person.displayName}
                          </span>
                          <span className="shrink-0 text-sm font-extrabold text-sol">
                            ＋ Adicionar
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}
            {groupManageError && (
              <p className="mt-3 text-sm font-bold text-sol-700">{groupManageError}</p>
            )}
            <button
              type="button"
              onClick={() => void removeGroupMember(currentUserId)}
              disabled={groupBusy === `remove:${currentUserId}`}
              className="mt-5 w-full rounded-full border border-sol px-4 py-2.5 text-sm font-extrabold text-sol-700 transition enabled:hover:-translate-y-0.5 disabled:opacity-50"
            >
              Sair do grupo
            </button>
          </div>
        </div>
      )}

      <ChatBackupPanel
        userId={currentUserId}
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onRestored={() => {
          // Depois de restaurar: repinta as conversas a partir do
          // armazenamento local (o histórico voltou para o aparelho).
          // As chaves restauradas são as verdadeiras: nenhuma conversa
          // continua suspeita.
          convKeyMemory.clear();
          keyRequestSentRef.current.clear();
          suspectConvKeysRef.current.clear();
          void (async () => {
            await ensureIdentity();
            await runKeyCycle();
            const id = activeIdRef.current;
            if (id) {
              const local = await readCachedThread(id);
              if (local && local.length > 0) {
                const decrypted = await decryptViews(local);
                messagesRef.current = decrypted;
                setMessages(decrypted);
              }
            }
            void refreshConversations();
          })();
        }}
        identityReady={identityReady}
        encryptedConversations={Object.values(e2eeByConv).filter(Boolean).length}
        totalConversations={conversations.length}
        lastPaintMs={lastPaintMs}
      />

    </div>

      {/* Janela de mídia fora do painel da conversa (e não dentro
          dele): dentro do painel — que é overflow-hidden e tem altura
          medida — o `fixed inset-0` ficava cortado no celular, com o
          topo escondido atrás do cabeçalho do site. Aqui ela cobre a
          tela toda, por cima de tudo (z-100). */}
      {mediaOpen && (
        <div
          className="fixed inset-0 z-[100] bg-white"
          role="dialog"
          aria-modal="true"
          aria-label="Mídia da conversa"
        >
          <div className="flex h-full w-full flex-col">
            <div className="shrink-0 border-b-2 border-[#0E2E3E]/10 p-3 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-2xl text-lago">Mídia da conversa</h3>
                  <p className="mt-1 truncate text-sm font-semibold text-tinta/65">
                    {activeGroup ? `Grupo ${activeGroup.name}` : activePerson?.displayName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => closeMedia()}
                  aria-label="Fechar mídia"
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
              {/* Busca por texto dentro da conversa: fica aqui, dentro da
                  janela de mídia — o cabeçalho da conversa não tem mais
                  botão de busca. Enter ou ↓ pula para a próxima. */}
              <div className="mt-4 flex items-center gap-2">
                <label className="sr-only" htmlFor="chat-media-search">
                  Buscar nesta conversa
                </label>
                <input
                  id="chat-media-search"
                  type="search"
                  value={threadSearch}
                  onChange={(event) => {
                    onThreadSearchChange(event.target.value);
                    setThreadSearchOpen(event.target.value.trim() !== "");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      jumpToThreadMatchFromMedia(threadSearchIndex + 1);
                    }
                  }}
                  placeholder="Buscar nesta conversa…"
                  className="min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2 text-sm font-semibold outline-none focus:border-lago"
                />
                <span className="shrink-0 text-xs font-bold text-tinta/60" aria-live="polite">
                  {threadSearch.trim()
                    ? threadMatches.length === 0
                      ? "Nada encontrado"
                      : `${threadSearchIndex + 1} de ${threadMatches.length}`
                    : `${messages.length} mensagens`}
                </span>
                <button
                  type="button"
                  onClick={() => jumpToThreadMatchFromMedia(threadSearchIndex - 1)}
                  disabled={threadMatches.length === 0}
                  aria-label="Ocorrência anterior"
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold disabled:opacity-40"
                >
                  <ChevronUpIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToThreadMatchFromMedia(threadSearchIndex + 1)}
                  disabled={threadMatches.length === 0}
                  aria-label="Próxima ocorrência"
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold disabled:opacity-40"
                >
                  <ChevronDownIcon className="h-4 w-4" />
                </button>
                {threadSearch.trim() !== "" && (
                  <button
                    type="button"
                    onClick={() => clearThreadSearch()}
                    aria-label="Limpar busca"
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-2.5 py-1.5 text-sm font-extrabold"
                  >
                    <CloseIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
              {/* Achados em lista (estilo Telegram): abre o modal em
                  tela cheia com todas as mensagens que contêm o trecho. */}
              {threadSearch.trim() !== "" && threadMatches.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchListOpen(true)}
                  className="mt-3 w-full rounded-full border border-[#0E2E3E]/20 px-4 py-2 text-sm font-extrabold text-lago transition hover:-translate-y-0.5"
                >
                  Ver como lista ({threadMatches.length}{" "}
                  {threadMatches.length === 1 ? "resultado" : "resultados"})
                </button>
              )}
              <div
                className="mt-4 flex gap-1 rounded-full bg-creme p-1"
                role="tablist"
                aria-label="Fotos, vídeos, figurinhas ou arquivos"
              >
              {(
                [
                  { tab: "photo", name: "Fotos", count: mediaCounts.photo, Icon: MediaPhotoIcon },
                  { tab: "video", name: "Vídeos", count: mediaCounts.video, Icon: MediaVideoIcon },
                  { tab: "sticker", name: "Figurinhas", count: mediaCounts.sticker, Icon: MediaStickerIcon },
                  { tab: "file", name: "Arquivos", count: mediaCounts.file, Icon: MediaFileIcon },
                ] as const
              ).map(({ tab, name, count, Icon }) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mediaTab === tab}
                  aria-label={`${name} (${count})`}
                  onClick={() => setMediaTab(tab)}
                  className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1 truncate rounded-full px-1 py-2 text-[10px] font-extrabold min-[380px]:text-[11px] sm:gap-1.5 sm:px-2 sm:text-sm ${
                    mediaTab === tab ? "bg-lago text-creme" : "text-tinta"
                  }`}
                >
                  <Icon className="hidden h-4 w-4 shrink-0 sm:block" />
                  <span className="whitespace-nowrap">{name}</span>
                  <span className="hidden whitespace-nowrap sm:inline">({count})</span>
                </button>
              ))}
            </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {mediaItems.filter((item) => item.kind === mediaTab).length === 0 ? (
              <p className="mt-4 rounded-3xl bg-creme p-4 font-semibold text-tinta/70">
                {mediaTab === "photo"
                  ? "Nenhuma foto nesta conversa ainda."
                  : mediaTab === "video"
                    ? "Nenhum vídeo nesta conversa ainda."
                    : mediaTab === "sticker"
                      ? "Nenhuma figurinha nesta conversa ainda."
                      : "Nenhum arquivo nesta conversa ainda."}
              </p>
            ) : (
              <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {mediaItems
                  .filter((item) => item.kind === mediaTab)
                  .map((item) => {
                    const sticker =
                      item.kind === "sticker"
                        ? bspStickerById(item.message.stickerId ?? "")
                        : null;
                    const src =
                      item.kind === "photo" || item.kind === "sticker"
                        ? attachmentSrc(item.message)
                        : null;
                    return (
                      <li key={item.messageId}>
                        <button
                          type="button"
                          onClick={() => jumpToMedia(item)}
                          className="block w-full overflow-hidden rounded-2xl border border-[#0E2E3E]/10 text-left transition hover:-translate-y-0.5"
                          title={`${item.label} · tocar para ver na conversa`}
                        >
                          {item.kind === "photo" ? (
                            src ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={src} alt={item.label} className="aspect-square w-full object-cover" loading="lazy" />
                            ) : (
                              <span className="flex aspect-square w-full items-center justify-center bg-tinta/5 px-1 text-center text-[0.65rem] font-bold text-tinta/60">
                                <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando…
                              </span>
                            )
                          ) : item.kind === "video" ? (
                            <span className="flex aspect-square w-full items-center justify-center bg-black text-white">
                              <PlayIcon className="h-8 w-8" />
                            </span>
                          ) : item.kind === "sticker" && sticker ? (
                            <span className="flex aspect-square w-full items-center justify-center bg-creme/60 p-2">
                              <StickerImg sticker={sticker} alt="" className="h-16 w-16" />
                            </span>
                          ) : item.kind === "sticker" && src ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt={item.label} className="aspect-square w-full object-contain bg-creme/60 p-2" loading="lazy" />
                          ) : item.kind === "sticker" ? (
                            <span className="flex aspect-square w-full items-center justify-center bg-tinta/5 px-1 text-center text-[0.65rem] font-bold text-tinta/60">
                              <LockIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Decifrando…
                            </span>
                          ) : (
                            <span className="flex aspect-square w-full flex-col items-center justify-center gap-1 bg-sol-100 p-2 text-center">
                              <MusicNoteIcon className="h-8 w-8 text-lago" />
                              <span className="line-clamp-2 text-[0.65rem] font-bold leading-tight text-tinta/70">
                                {item.label}
                              </span>
                            </span>
                          )}
                          <span className="block truncate px-2 py-1 text-[0.65rem] font-bold text-tinta/65">
                            {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
              </ul>
            )}
            <p className="mt-3 text-xs font-semibold text-tinta/55">
              Toque numa mídia para pular para a mensagem na conversa.
            </p>
            </div>
          </div>
        </div>
      )}

      {/* Resultados da busca "Ver como lista" (estilo Telegram): modal
          em tela cheia, por cima da janela de mídia (z-110), com a lista
          das mensagens que contêm o trecho — foto/nome de quem escreveu,
          data/hora e o trecho com o termo destacado. Tocar num achado pula
          para a mensagem na conversa; "Ver como Chat" volta para a conversa
          com a barra de busca no topo. Tudo local, no aparelho. */}
      {searchListOpen && (
        <div
          className="fixed inset-0 z-[110] bg-white"
          role="dialog"
          aria-modal="true"
          aria-label="Resultados da busca"
        >
          <div className="flex h-full w-full flex-col">
            <div className="shrink-0 border-b-2 border-[#0E2E3E]/10 p-3 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-2xl text-lago">Resultados da busca</h3>
                  <p className="mt-1 truncate text-sm font-semibold text-tinta/65">
                    {activeGroup ? `Grupo ${activeGroup.name}` : activePerson?.displayName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchListOpen(false)}
                  aria-label="Fechar resultados"
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 flex items-center gap-2">
                <label className="sr-only" htmlFor="chat-search-list-input">
                  Buscar nesta conversa
                </label>
                <input
                  id="chat-search-list-input"
                  type="search"
                  value={threadSearch}
                  onChange={(event) => onThreadSearchChange(event.target.value)}
                  placeholder="Buscar nesta conversa…"
                  className="min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2 text-sm font-semibold outline-none focus:border-lago"
                />
                <span className="shrink-0 text-xs font-bold text-tinta/60" aria-live="polite">
                  {threadSearch.trim()
                    ? threadMatches.length === 0
                      ? "Nada encontrado"
                      : `${threadMatches.length} ${threadMatches.length === 1 ? "resultado" : "resultados"}`
                    : `${messages.length} mensagens`}
                </span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2 sm:p-3">
              {threadSearch.trim() === "" ? (
                <p className="mt-4 rounded-3xl bg-creme p-4 font-semibold text-tinta/70">
                  Digite um trecho para buscar nas mensagens desta conversa.
                </p>
              ) : threadMatches.length === 0 ? (
                <p className="mt-4 rounded-3xl bg-creme p-4 font-semibold text-tinta/70">
                  Nada encontrado para &ldquo;{threadSearch.trim()}&rdquo; nesta conversa.
                </p>
              ) : (
                <ul className="divide-y divide-[#0E2E3E]/10">
                  {[...threadMatches].reverse().map((message) => {
                    const mine = message.senderId === currentUserId;
                    // Mensagem minha: usa a minha própria ficha (com foto) em
                    // vez do círculo com a inicial de "Você"; sem foto, o
                    // Avatar cai sozinho para as minhas iniciais.
                    const sender = mine
                      ? myPerson
                      : (people.find((person) => person.id === message.senderId) ??
                        activePerson ??
                        null);
                    const senderName = mine ? "Você" : nameOf(message.senderId);
                    const searchable = searchableText(message);
                    const kindLabel =
                      message.kind === "sticker"
                        ? "Figurinha"
                        : message.kind === "photo"
                          ? (message.attachment?.fileName ?? "Foto")
                          : message.kind === "video"
                            ? (message.attachment?.fileName ?? "Vídeo")
                            : message.kind === "audio"
                              ? "Áudio"
                              : message.kind === "arrangement"
                                ? (message.arrangement?.title ?? "Estudo")
                                : "Mensagem";
                    return (
                      <li key={message.id}>
                        <button
                          type="button"
                          onClick={() => jumpToSearchResult(message)}
                          className="flex w-full items-start gap-3 px-2 py-3 text-left transition hover:bg-creme/60"
                          title="Tocar para ver na conversa"
                        >
                          {sender ? (
                            <Avatar person={sender} className="h-11 w-11" />
                          ) : (
                            <span
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/15 bg-lago-100 text-sm font-extrabold text-lago"
                              aria-hidden="true"
                            >
                              {initialsOf(senderName)}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-sm font-extrabold">{senderName}</span>
                              <span className="shrink-0 text-xs font-semibold text-tinta/55">
                                {formatWhen(message.createdAt)}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-sm font-semibold leading-snug text-tinta/75">
                              {searchable
                                ? searchSnippet(searchable, threadSearch)
                                : kindLabel}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 border-t-2 border-[#0E2E3E]/10 px-4 py-3">
              <p className="text-sm font-extrabold text-tinta/70" aria-live="polite">
                {threadMatches.length === 1
                  ? "1 resultado"
                  : `${threadMatches.length} resultados`}
              </p>
              <button
                type="button"
                onClick={() => openSearchAsChat()}
                disabled={threadMatches.length === 0}
                className="rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme transition enabled:hover:-translate-y-0.5 disabled:opacity-40"
              >
                Ver como Chat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chamada de vídeo em tela cheia (Jitsi Meet gratuito): por cima de
          tudo (z-90), com a sala da conversa aberta. Ao sair, volta para a
          conversa — o modal some e a conversa continua onde estava. */}
      {videoCall && (
        <VideoCallModal
          room={videoCall.room}
          title={
            activeGroup
              ? activeGroup.name
              : (activePerson?.displayName ?? "Conversa")
          }
          displayName={myDisplayName}
          // Quem criou a chamada é o moderador Master dela (o modal usa
          // para o @, a promoção e a sucessão). Sem chamada em andamento,
          // quem abre é quem cria — então o Master sou eu.
          creatorDisplayName={
            activeCall && activeCall.startedByUserId !== currentUserId
              ? nameOf(activeCall.startedByUserId)
              : myDisplayName
          }
          onLeave={(recording) => void closeVideoCall(recording)}
        />
      )}

      {/* Painel pós-chamada: baixar ou descartar a gravação, transcrever
          com quem fala e pedir a avaliação da IA. Só aparece para quem
          gravou (o vídeo nunca sai do aparelho de quem gravou). */}
      {endedCall && !videoCall && (
        <CallRecordingPanel
          callId={endedCall.callId}
          conversationId={endedCall.conversationId}
          title={endedCall.title}
          ended={endedCall.ended}
          participantNames={endedCall.participantNames}
          onClose={() => setEndedCall(null)}
        />
      )}

    </>
  );
}
