"use client";

/**
 * Janelinhas de mensagens no canto inferior direito, estilo Facebook.
 *
 * Quando chega mensagem nova numa conversa, aparece uma janelinha aqui —
 * em qualquer página do site, não só em Conversas. As notificações de
 * mensagens de conversa NÃO vão mais para a lista nem para o sino (ver
 * listMyNotifications): é a janelinha que avisa.
 *
 * - Já começa minimizada: só uma barrinha com foto/nome e quantas novas.
 * - Expandida, mostra as mensagens novas e dá para responder ali mesmo
 *   (com cifra, checks e tudo — o mesmo envio de Conversas).
 * - A expandida tem o mesmo compositor da conversa: emojis, figurinhas
 *   (do bloco, as suas, favoritas e do Giphy) e envio de foto/vídeo, com
 *   cifra quando a conversa tem chave — igual ao painel de Conversas.
 *   Criar figurinha e sincronizar continuam só na conversa completa.
 * - Quando o convite é uma chamada de vídeo, a bolha tem "Atender" (e a
 *   barrinha minimizada também, quando a chamada está ao vivo): abre o
 *   mesmo modal de vídeo da conversa, por cima da tela em que a pessoa
 *   estava — sem navegar. Sair da chamada volta para a mesma tela.
 * - Várias pessoas ao mesmo tempo empilham lado a lado (até 3 no desktop;
 *   no celular só a mais recente vira uma barrinha embaixo).
 * - Expandir a janelinha marca a conversa como lida — as mensagens estão
 *   na tela — e o selo some na lista de Conversas (e vice-versa: ler na
 *   conversa principal zera o selo da janelinha). Fechar (×) ou responder
 *   também marca, como abrir a conversa faria.
 * - Não aparece para a conversa que já está aberta em Conversas.
 *
 * O servidor aqui é só correio, como no resto do chat: o corpo cifrado é
 * decifrado neste aparelho (chave da conversa no IndexedDB) e os anexos
 * são baixados e decifrados uma vez, guardados no cache do aparelho.
 * Buscar o histórico marca as mensagens como entregues (✓✓); "lida" ao
 * expandir, fechar ou responder — nunca só por este polling.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  importConversationKey,
  isCiphertextPayload,
} from "@/lib/chat-crypto";
// Menções com @ em grupos: as mesmas funções do painel de Conversas.
import {
  extractMentionedIds,
  filterMentionCandidates,
  findMentionQuery,
  insertMention,
  isMentionQueryLive,
  splitMessageMentions,
} from "@/lib/chat-mentions";
import {
  getCachedAttachmentBlob,
  getStoredConversationKey,
  putCachedAttachmentBlob,
} from "@/lib/chat-local-store";
import { BSP_STICKERS, bspStickerById, type BspSticker } from "@/lib/stickers";
// Figurinhas favoritas: só neste aparelho (localStorage), como no painel.
import {
  favoriteKeyForBsp,
  favoriteKeyForPersonal,
  isFavoriteKey,
  listFavorites,
  toggleFavoriteKey,
  type FavoriteEntry,
} from "@/lib/sticker-favorites";
// Figurinhas pessoais: biblioteca no aparelho (IndexedDB), como no painel.
import {
  getPersonalStickerBlob,
  listPersonalStickers,
  personalStickerNameFromFile,
  validateStickerFile,
  type PersonalSticker,
} from "@/lib/personal-stickers";
// Giphy: o cliente fala só com a rota do próprio site; a chave fica no
// servidor (GIPHY_API_KEY) e nunca vem para o navegador.
import { searchGiphy, type GiphyStickerResult } from "@/lib/giphy";
// Emojis e conferência de arquivo: a mesma lista e as mesmas regras da
// conversa completa.
import { EMOJI_CATEGORIES } from "@/lib/emoji";
import { baseMimeType, checkFileMagic } from "@/lib/chat-files";
// Chamada de vídeo: o convite é um JSON no corpo da mensagem — a janelinha
// mostra o rótulo ("Chamada de vídeo") no lugar, nunca o JSON cru.
import { ChevronDownIcon, MusicNoteIcon, PlayIcon, SmileIcon, VideoRecordIcon } from "@/components/BspIcons";
import { isMediaLabel, previewIconKind, PreviewLabel } from "@/components/ChatPreview";
import {
  displayPreviewText,
  parseVideoCallInvite,
  type ActiveVideoCall,
  type VideoCallInvite,
} from "@/lib/chat-video-calls";
// Redução de consumo (2026-12-21): polling adaptativo + dedupe + push Ably.
import {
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
  ensureChatRealtime,
  isRealtimeConnected,
  syncRealtimeChannels,
} from "@/lib/chat-realtime";

/** Limites de envio de arquivo, iguais aos da conversa completa. */
const POPUP_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const POPUP_VIDEO_MAX_BYTES = 15 * 1024 * 1024;
/** Quantas janelinhas cabem lado a lado no desktop (o resto vira "+N"). */
const MAX_DESKTOP_POPUPS = 3;
/** Quantas mensagens novas cada janelinha mostra quando expandida. */
const POPUP_MESSAGE_LIMIT = 3;
const POPUP_FETCH_LIMIT = 8;
/** Chave do sessionStorage que o ChatPanel escreve com a conversa aberta. */
const OPEN_CONVERSATION_KEY = "bsp:chat-open-conversation";

type PersonLite = {
  id: number;
  memberId: string;
  displayName: string;
  instrument?: string | null;
  hasPortrait: boolean;
  photoVersion: number;
};

type PopupAttachment = {
  id: number;
  kind: "photo" | "video" | "sticker" | "audio";
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  url: string;
  encrypted?: boolean;
};

type PopupMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  kind: string;
  stickerId: string | null;
  attachment: PopupAttachment | null;
  /** Estudo enviado: o servidor já devolve o cartão completo (o mesmo do
      painel de Conversas) — shareId para abrir no estúdio. */
  arrangement: {
    shareId: number;
    title: string;
    bpm: number;
    sectionCount: number;
    voices: string[];
  } | null;
  createdAt: string;
  deliveryStatus: string;
  readByUserIds: number[];
  deletedAt: string | null;
  encrypted?: boolean;
  /** Quem foi mencionado com @ nesta mensagem (só em grupos). */
  mentions?: number[];
  /** Texto já decifrado para mostrar (ou o rótulo/legenda da mídia). */
  text: string;
  /** URL do blob decifrado (foto/vídeo), quando já resolvida. */
  mediaUrl?: string | null;
  /** Convite de chamada de vídeo, quando o texto é um (null nas outras). */
  invite?: VideoCallInvite | null;
};

type PopupConversation = {
  id: number;
  kind: "direct" | "group";
  other: PersonLite | null;
  name: string | null;
  photoData: string | null;
  members: PersonLite[];
  lastMessage: PopupMessage | null;
  unreadCount: number;
};

type PopupState = {
  conv: PopupConversation;
  messages: PopupMessage[];
  /** Id da última mensagem já buscada (evita buscar de novo sem novidade). */
  lastSeenId: number;
  minimized: boolean;
  /** Depois de responder, a janelinha fica até a pessoa fechar (mesmo lida). */
  pinned: boolean;
  draft: string;
  sending: boolean;
  error: string | null;
  /** Menção com @ em curso no grupo (posição + consulta) e o destaque do teclado. */
  mention: { start: number; query: string } | null;
  mentionIndex: number;
  /** Chamada de vídeo ao vivo nesta conversa (id do servidor; undefined
      enquanto não conferido, null quando conferido e sem chamada ativa). */
  activeCallId: number | null | undefined;
  /** Compositor: painéis de emoji/figurinha abertos e a busca de cada um. */
  emojiOpen: boolean;
  emojiSearch: string;
  stickerOpen: boolean;
  stickerTab: "bloco" | "minhas" | "favoritas" | "giphy";
  stickerSearch: string;
  /** Giphy: busca em português, com prévia animada e envio como figurinha. */
  giphyQuery: string;
  giphyResults: GiphyStickerResult[];
  giphyLoading: boolean;
  giphyError: string | null;
  giphyLoaded: boolean;
  giphyConfigured: boolean | null;
  giphyHasMore: boolean;
  giphySendingId: string | null;
  /** Envio de arquivo em andamento (foto/vídeo/figurinha), com progresso. */
  uploading: boolean;
  uploadProgress: number | null;
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Falha de rede.");
  return data;
}

function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return `${words[0][0] ?? "?"}${words.length > 1 ? words[words.length - 1][0] ?? "" : ""}`.toLocaleUpperCase(
    "pt-BR",
  );
}

function formatHour(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/** Conversa aberta neste momento em Conversas (para não abrir janelinha dela). */
function openConversationId(): number | null {
  try {
    if (typeof window === "undefined") return null;
    const fromPanel = window.sessionStorage.getItem(OPEN_CONVERSATION_KEY);
    if (fromPanel && /^\d+$/.test(fromPanel)) return Number(fromPanel);
    if (window.location.pathname === "/conversas") {
      const param = new URLSearchParams(window.location.search).get("conversa");
      if (param && /^\d+$/.test(param)) return Number(param);
    }
  } catch {
    // Sem armazenamento: a URL continua valendo.
  }
  return null;
}

function displayNameOf(conv: PopupConversation): string {
  if (conv.kind === "group") return conv.name ?? "Grupo";
  return conv.other?.displayName ?? "Conversa";
}

function subtitleOf(conv: PopupConversation): string {
  if (conv.kind === "group") {
    const count = conv.members.length;
    return `Grupo · ${count} ${count === 1 ? "pessoa" : "pessoas"}`;
  }
  return conv.other?.instrument ?? "Conversa privada";
}

/** Rótulo curto de uma mensagem (o que a janelinha mostra sem abrir). */
function labelFor(view: PopupMessage): string {
  switch (view.kind) {
    case "photo":
      return "Foto";
    case "video":
      return "Vídeo";
    case "audio":
      return "Mensagem de áudio";
    case "sticker": {
      const sticker = bspStickerById(view.stickerId ?? "");
      return sticker ? sticker.name : "Figurinha";
    }
    case "arrangement":
      return view.arrangement ? `Estudo: ${view.arrangement.title}` : "Estudo";
    default:
      return view.body;
  }
}

function PopupAvatar({ conv }: { conv: PopupConversation }) {
  const [failed, setFailed] = useState(false);
  const name = displayNameOf(conv);
  const src =
    conv.kind === "group"
      ? conv.photoData
      : conv.other?.hasPortrait
        ? `/api/photo/${conv.other.memberId}/portrait?v=${conv.other.photoVersion}`
        : null;
  const showPhoto = src !== null && !failed;
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lago text-sm font-extrabold text-creme"
      aria-hidden="true"
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="block h-full w-full object-cover object-center"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

/** Uma figurinha na grade do painel: tocar envia, a ☆ favorita. */
function PopupStickerCell({
  imgSrc,
  name,
  favorited,
  disabled,
  onSend,
  onToggleFavorite,
}: {
  imgSrc: string;
  name: string;
  favorited: boolean;
  disabled: boolean;
  onSend: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <div className="relative flex flex-col items-center gap-1 rounded-2xl p-1.5 transition hover:bg-sol-100">
      <button
        type="button"
        title={name}
        aria-label={`Enviar figurinha ${name}`}
        disabled={disabled}
        onClick={onSend}
        className="flex min-w-0 flex-col items-center gap-1 disabled:opacity-50"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imgSrc} alt="" className="h-14 w-14 object-contain" loading="lazy" />
        <span className="w-full truncate text-center text-[0.65rem] font-bold leading-tight text-tinta/65">
          {name}
        </span>
      </button>
      <button
        type="button"
        onClick={onToggleFavorite}
        aria-label={favorited ? `Tirar ${name} das favoritas` : `Favoritar ${name}`}
        aria-pressed={favorited}
        title={favorited ? "Tirar das favoritas" : "Favoritar"}
        className={`absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full text-base leading-none ${
          favorited ? "text-sol" : "text-tinta/40 hover:text-sol"
        }`}
      >
        {favorited ? "★" : "☆"}
      </button>
    </div>
  );
}

export default function ChatPopups() {
  const router = useRouter();
  const [meId, setMeId] = useState<number | null>(null);
  const [popups, setPopups] = useState<PopupState[]>([]);
  const meIdRef = useRef<number | null>(null);
  const popupsRef = useRef<PopupState[]>([]);
  const convKeysRef = useRef(new Map<number, CryptoKey>());
  const mediaUrlsRef = useRef(new Map<number, string>());
  const busyRef = useRef(false);
  const popupsPollerRef = useRef<ReturnType<typeof createAdaptivePoller> | null>(null);
  /** Figurinhas favoritas e pessoais: do aparelho, não da conversa. */
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => listFavorites());
  const [personalStickers, setPersonalStickers] = useState<PersonalSticker[]>([]);
  const [personalUrls, setPersonalUrls] = useState<Record<string, string>>({});
  const [personalLoading, setPersonalLoading] = useState(false);
  /** Input de arquivo de cada janelinha expandida (um por conversa). */
  const fileInputRefs = useRef(new Map<number, HTMLInputElement | null>());

  const updatePopups = useCallback((fn: (current: PopupState[]) => PopupState[]) => {
    const next = fn(popupsRef.current);
    popupsRef.current = next;
    setPopups(next);
  }, []);

  const markRead = useCallback(async (conversationId: number) => {
    try {
      await fetch(`/api/chat/conversations/${conversationId}/read`, {
        method: "POST",
        cache: "no-store",
      });
    } catch {
      // Silencioso; o próximo ciclo tenta de novo.
    }
  }, []);

  /**
   * Marca como lida e apaga o selo nos dois lados na hora: zera o contador
   * local da janelinha e avisa a lista de Conversas e o sino pelo evento.
   * Os eventos só disparam depois que o servidor confirma a leitura:
   * avisar antes fazia a lista reler o servidor com o dado ainda velho e
   * o selo só sumia no próximo polling (5 s).
   */
  const markPopupRead = useCallback(
    (conversationId: number) => {
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId && item.conv.unreadCount > 0
            ? { ...item, conv: { ...item.conv, unreadCount: 0 } }
            : item,
        ),
      );
      return markRead(conversationId).then(() => {
        window.dispatchEvent(new Event("bsp:chat-changed"));
        // O servidor também limpa as notificações dessa conversa no sino:
        // avisa o sino para atualizar na hora, sem esperar o poll de 30 s.
        window.dispatchEvent(new Event("bsp:notifications-changed"));
      });
    },
    [markRead, updatePopups],
  );

  /** Abre o estudo só para ver, no estúdio — o mesmo deep link do painel. */
  const openStudyInStudio = useCallback(
    (shareId: number) => {
      router.push(`/estudio?compartilhamento=${shareId}`);
    },
    [router],
  );

  const getConvKey = useCallback(async (conversationId: number): Promise<CryptoKey | null> => {
    const cached = convKeysRef.current.get(conversationId);
    if (cached) return cached;
    const stored = await getStoredConversationKey(conversationId);
    if (!stored) return null;
    try {
      const key = await importConversationKey(stored.keyBase64);
      convKeysRef.current.set(conversationId, key);
      return key;
    } catch {
      return null;
    }
  }, []);

  /** Decifra o corpo (texto ou legenda cifrada) para mostrar na janelinha. */
  const decryptPopupMessage = useCallback(
    async (view: PopupMessage, key: CryptoKey | null): Promise<PopupMessage> => {
      if (view.deletedAt) return { ...view, text: "Mensagem apagada" };
      if (view.kind === "text") {
        if (!view.encrypted || !isCiphertextPayload(view.body)) {
          return {
            ...view,
            text: displayPreviewText(view.body),
            invite: parseVideoCallInvite(view.body),
          };
        }
        if (!key) return { ...view, text: "Mensagem criptografada" };
        try {
          const plain = await decryptText(key, view.body);
          return {
            ...view,
            text: displayPreviewText(plain),
            invite: parseVideoCallInvite(plain),
          };
        } catch {
          return { ...view, text: "Mensagem criptografada" };
        }
      }
      // Mídia: o corpo é o rótulo ("Foto") ou a legenda cifrada.
      if (view.encrypted && isCiphertextPayload(view.body) && key) {
        try {
          const caption = await decryptText(key, view.body);
          return { ...view, text: caption || labelFor(view) };
        } catch {
          return { ...view, text: labelFor(view) };
        }
      }
      return { ...view, text: labelFor(view) };
    },
    [],
  );

  /** URL da foto/vídeo: cache do aparelho, senão baixa e decifra uma vez. */
  const resolveMediaUrl = useCallback(
    async (message: PopupMessage, key: CryptoKey | null): Promise<string | null> => {
      const attachment = message.attachment;
      if (!attachment) return null;
      if (!attachment.encrypted) return attachment.url;
      const cachedUrl = mediaUrlsRef.current.get(attachment.id);
      if (cachedUrl) return cachedUrl;
      const cached = await getCachedAttachmentBlob(attachment.id);
      if (cached?.blob) {
        const url = URL.createObjectURL(cached.blob);
        mediaUrlsRef.current.set(attachment.id, url);
        return url;
      }
      if (!key) return null;
      try {
        const response = await fetch(attachment.url, { cache: "no-store" });
        if (!response.ok) return null;
        const plain = await decryptBytes(key, new Uint8Array(await response.arrayBuffer()));
        const blob = new Blob([plain as BlobPart], { type: attachment.mimeType });
        await putCachedAttachmentBlob({
          attachmentId: attachment.id,
          mimeType: attachment.mimeType,
          fileName: attachment.fileName,
          blob,
        });
        const url = URL.createObjectURL(blob);
        mediaUrlsRef.current.set(attachment.id, url);
        return url;
      } catch {
        return null;
      }
    },
    [],
  );

  /** Busca as mensagens novas de uma conversa e deixa prontas para mostrar. */
  const fetchPopupMessages = useCallback(
    async (conv: PopupConversation): Promise<{ messages: PopupMessage[]; lastSeenId: number }> => {
      const key = await getConvKey(conv.id);
      const data = await fetchJson<{ messages: PopupMessage[] }>(
        `/api/chat/conversations/${conv.id}/messages?limit=${POPUP_FETCH_LIMIT}`,
      );
      const mine = meIdRef.current;
      const incoming = data.messages
        .filter((message) => mine === null || message.senderId !== mine)
        .slice(-POPUP_MESSAGE_LIMIT);
      const withMedia = await Promise.all(
        incoming.map(async (message) => {
          const decrypted = await decryptPopupMessage(message, key);
          if (
            (message.kind === "photo" || message.kind === "video") &&
            message.attachment
          ) {
            decrypted.mediaUrl = await resolveMediaUrl(message, key);
          }
          return decrypted;
        }),
      );
      const lastSeenId = data.messages.reduce(
        (acc, message) => Math.max(acc, message.id),
        0,
      );
      return { messages: withMedia, lastSeenId };
    },
    [decryptPopupMessage, getConvKey, resolveMediaUrl],
  );

  const refresh = useCallback(async () => {
    if (busyRef.current || document.visibilityState === "hidden") return;
    busyRef.current = true;
    try {
      // Sem sessão o servidor devolve 200 com id null (não é erro, é só
      // "ninguém logado") — o navegador não registra 401 no console.
      // Dedupe (60 s): /api/me só diz quem está logado; antes era 12/min.
      const me = await fetchJsonDeduped<{ id: number | null }>("/api/me", 60000);
      if (me.id === null) {
        // Sessão expirou com janelinhas abertas: fecha tudo.
        if (meIdRef.current !== null) {
          meIdRef.current = null;
          setMeId(null);
          updatePopups(() => []);
        }
        return;
      }
      if (meIdRef.current !== me.id) {
        meIdRef.current = me.id;
        setMeId(me.id);
      }
      // Dedupe (4 s): a mesma lista do ChatPanel — uma só requisição
      // serve os dois quando os ciclos coincidem (antes: 2x a cada 5 s).
      const data = await fetchJsonDeduped<{ conversations: PopupConversation[] }>(
        "/api/chat/conversations",
        4000,
      );
      syncRealtimeChannels("popups", data.conversations.map((conv) => conv.id));
      // O selo de não lidas do cabeçalho/rail deriva desta lista.
      setConversationsSnapshot(data.conversations);
      const openId = openConversationId();
      const incoming = data.conversations.filter(
        (conv) => conv.unreadCount > 0 && conv.id !== openId,
      );
      const incomingIds = new Set(incoming.map((conv) => conv.id));
      // Saiu da lista: lida em outro lugar (ou a conversa aberta) — some,
      // a não ser que a pessoa tenha respondido por aqui e ainda não fechou.
      // A fixada fica, mas com o selo atualizado: ler na conversa principal
      // zera o selo da janelinha também (antes ela guardava o número velho).
      // A expandida também fica: expandir marca como lida, então sem isso o
      // próximo ciclo fecharia a janelinha no meio da leitura. Minimizada,
      // lida e sem resposta, ela some no próximo ciclo (nada para ver).
      const freshUnread = new Map(
        data.conversations.map((item) => [item.id, item.unreadCount]),
      );
      updatePopups((current) =>
        current
          .filter((popup) => popup.pinned || !popup.minimized || incomingIds.has(popup.conv.id))
          .map((popup) => {
            const fresh = freshUnread.get(popup.conv.id);
            if (fresh === undefined || fresh === popup.conv.unreadCount) return popup;
            return { ...popup, conv: { ...popup.conv, unreadCount: fresh } };
          }),
      );
      for (const conv of incoming) {
        const existing = popupsRef.current.find((popup) => popup.conv.id === conv.id);
        const lastId = conv.lastMessage?.id ?? 0;
        if (existing && existing.lastSeenId >= lastId && existing.conv.unreadCount === conv.unreadCount) {
          continue;
        }
        try {
          const { messages, lastSeenId } = await fetchPopupMessages(conv);
          markChatActivity();
          updatePopups((current) => {
            const found = current.find((popup) => popup.conv.id === conv.id);
            if (found) {
              // Minhas respostas enviadas por aqui continuam visíveis até
              // fechar a janelinha (o servidor só devolve as recebidas).
              const keptMine = found.messages.filter(
                (item) =>
                  item.senderId === meIdRef.current &&
                  !messages.some((next) => next.id === item.id),
              );
              const merged = [...messages, ...keptMine]
                .sort((a, b) => a.id - b.id)
                .slice(-POPUP_MESSAGE_LIMIT);
              return current.map((popup) =>
                popup.conv.id === conv.id
                  ? { ...popup, conv, messages: merged, lastSeenId }
                  : popup,
              );
            }
            // A mais recente primeiro (empilha da direita para a esquerda).
            return [
              { conv, messages, lastSeenId, minimized: true, pinned: false, draft: "", sending: false, error: null, mention: null, mentionIndex: 0, activeCallId: undefined, emojiOpen: false, emojiSearch: "", stickerOpen: false, stickerTab: "bloco", stickerSearch: "", giphyQuery: "", giphyResults: [], giphyLoading: false, giphyError: null, giphyLoaded: false, giphyConfigured: null, giphyHasMore: false, giphySendingId: null, uploading: false, uploadProgress: null },
              ...current,
            ];
          });
          // A janelinha já estava expandida com as mensagens na tela: a
          // pessoa acabou de ler as novas — marca como lida para o selo
          // sumir na lista de Conversas também. Minimizada, não marca: só
          // a barrinha foi vista, não as mensagens.
          if (existing && !existing.minimized) void markPopupRead(conv.id);
        } catch {
          // Uma conversa com erro não some com as outras janelinhas.
        }
      }
      // Convite de chamada na janelinha: confere se a chamada ainda está
      // ativa no servidor, para o botão "Atender" só aparecer enquanto dá
      // para entrar — convite de chamada encerrada mostra "encerrada".
      for (const popup of popupsRef.current) {
        const invite = [...popup.messages]
          .reverse()
          .find((message) => message.invite)?.invite;
        if (!invite) continue;
        try {
          const data = await fetchJson<{ call: ActiveVideoCall | null }>(
            `/api/chat/calls?conversationId=${popup.conv.id}`,
          );
          const activeId = data.call?.id ?? null;
          if (activeId !== popup.activeCallId) {
            updatePopups((current) =>
              current.map((item) =>
                item.conv.id === popup.conv.id
                  ? { ...item, activeCallId: activeId }
                  : item,
              ),
            );
          }
        } catch {
          // Sem a conferência, vale o último estado conhecido.
        }
      }
    } catch {
      // Rede fora: fica quieto até o próximo ciclo.
    } finally {
      busyRef.current = false;
    }
  }, [fetchPopupMessages, markPopupRead, updatePopups]);

  // Primeira conferência ao montar (descobre se há sessão). O polling de
  // 5 s só existe enquanto alguém está logado: sem sessão o intervalo nem
  // é criado — antes ele rodava em toda página, para todo visitante,
  // batendo em /api/me a cada 5 s para sempre.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Polling adaptativo (2026-12-21): 5 s com atividade, 30 s parado,
  // 5 min com o push ligado; aba oculta pausa (o poller retoma ao voltar).
  useEffect(() => {
    if (meId === null) return;
    const poller = createAdaptivePoller({
      tick: () => {
        void refresh();
      },
      getDelayMs: () =>
        isRealtimeConnected()
          ? CHAT_POLL_SLOW_MS
          : isChatActive()
            ? CHAT_POLL_FAST_MS
            : CHAT_POLL_IDLE_MS,
    });
    popupsPollerRef.current = poller;
    poller.start();
    return () => {
      poller.stop();
      popupsPollerRef.current = null;
    };
  }, [meId, refresh]);

  // Push Ably: sem chave no servidor, não liga (o polling assume).
  useEffect(() => {
    if (meId === null) return;
    ensureChatRealtime(meId);
  }, [meId]);

  // Evento do push: atualiza as janelinhas na hora; push caído: retoma o
  // polling adaptativo sem esperar o ciclo lento de 5 min.
  useEffect(() => {
    const onRealtime = () => void refresh();
    const onRealtimeState = (event: Event) => {
      const detail = (event as CustomEvent<{ connected: boolean }>).detail;
      if (detail && detail.connected === false) popupsPollerRef.current?.kick(false);
    };
    window.addEventListener(CHAT_REALTIME_EVENT, onRealtime);
    window.addEventListener(CHAT_REALTIME_STATE, onRealtimeState);
    return () => {
      window.removeEventListener(CHAT_REALTIME_EVENT, onRealtime);
      window.removeEventListener(CHAT_REALTIME_STATE, onRealtimeState);
    };
  }, [refresh]);

  useEffect(() => {
    const onChanged = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // O hospedeiro da chamada não conseguiu entrar: o erro aparece na
    // janelinha de onde a pessoa tocou em "Atender".
    const onCallFailed = (event: Event) => {
      const detail = (
        event as CustomEvent<{ conversationId: number; message: string }>
      ).detail;
      if (!detail) return;
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === detail.conversationId
            ? { ...item, error: detail.message }
            : item,
        ),
      );
    };
    window.addEventListener("bsp:chat-changed", onChanged);
    window.addEventListener("bsp:video-call-failed", onCallFailed);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("bsp:chat-changed", onChanged);
      window.removeEventListener("bsp:video-call-failed", onCallFailed);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, updatePopups]);


  const closePopup = useCallback(
    (conversationId: number) => {
      // Fechar marca como lido, como abrir a conversa faria.
      void markPopupRead(conversationId);
      updatePopups((current) =>
        current.filter((popup) => popup.conv.id !== conversationId),
      );
    },
    [markPopupRead, updatePopups],
  );

  const toggleMinimized = useCallback(
    (conversationId: number) => {
      // Expandir = ler: as mensagens ficam na tela, então marca como lida
      // e o selo some na lista de Conversas. Minimizar não marca nada.
      const expanding =
        popupsRef.current.find((item) => item.conv.id === conversationId)
          ?.minimized === true;
      updatePopups((current) =>
        current.map((popup) =>
          popup.conv.id === conversationId
            ? { ...popup, minimized: !popup.minimized, error: null }
            : popup,
        ),
      );
      if (expanding) void markPopupRead(conversationId);
    },
    [markPopupRead, updatePopups],
  );

  const sendReply = useCallback(
    async (conversationId: number) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending) return;
      const text = popup.draft.trim();
      if (!text) return;
      markChatActivity();
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId ? { ...item, sending: true, error: null } : item,
        ),
      );
      try {
        const key = await getConvKey(conversationId);
        // Menções com @ (só em grupos): quem foi mencionado no texto.
        const mentionedIds =
          popup.conv.kind === "group"
            ? extractMentionedIds(text, popup.conv.members)
            : [];
        const payload = key
          ? { body: await encryptText(key, text), encrypted: true, mentionedUserIds: mentionedIds }
          : { body: text, mentionedUserIds: mentionedIds };
        const data = await fetchJson<{ message: PopupMessage }>(
          `/api/chat/conversations/${conversationId}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const sent = await decryptPopupMessage(data.message, key);
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  messages: [...item.messages, sent].slice(-POPUP_MESSAGE_LIMIT),
                  draft: "",
                  sending: false,
                  mention: null,
                  mentionIndex: 0,
                  // Respondi: fica lida e a janelinha fica até eu fechar.
                  pinned: true,
                  conv: { ...item.conv, unreadCount: 0 },
                }
              : item,
          ),
        );
        // Responder marca como lido, como abrir a conversa faria.
        await markPopupRead(conversationId);
        window.dispatchEvent(new Event("bsp:notifications-changed"));
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  sending: false,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível enviar a resposta.",
                }
              : item,
          ),
        );
      }
    },
    [decryptPopupMessage, getConvKey, markPopupRead, updatePopups],
  );

  /** Menção com @: recalcula a lista da janelinha a partir do texto e do cursor. */
  const updatePopupMention = useCallback(
    (conversationId: number, value: string, caret: number) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      const found =
        popup?.conv.kind === "group" ? findMentionQuery(value, caret) : null;
      // Só fica aberta enquanto digitam um nome; nome completo + espaço
      // (ou frase depois da menção) fecha — senão ela reabriria sozinha
      // depois de escolher alguém na lista.
      const mention =
        found && popup && isMentionQueryLive(found.query, popup.conv.members)
          ? found
          : null;
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, mention, mentionIndex: 0 }
            : item,
        ),
      );
    },
    [updatePopups],
  );

  /** Escolhe alguém da lista de menção da janelinha: insere "@Nome ". */
  const choosePopupMention = useCallback(
    (conversationId: number, person: PersonLite) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || !popup.mention) return;
      const textarea = document.getElementById(
        `chat-popup-reply-${conversationId}`,
      ) as HTMLTextAreaElement | null;
      const caret = textarea?.selectionStart ?? popup.draft.length;
      const next = insertMention(popup.draft, popup.mention.start, caret, person);
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, draft: next.text, mention: null, mentionIndex: 0 }
            : item,
        ),
      );
      window.requestAnimationFrame(() => {
        const el = document.getElementById(
          `chat-popup-reply-${conversationId}`,
        ) as HTMLTextAreaElement | null;
        el?.focus();
        el?.setSelectionRange(next.caret, next.caret);
      });
    },
    [updatePopups],
  );

  /** Fecha os painéis de emoji/figurinha de uma janelinha. */
  const closePopupPanels = useCallback(
    (conversationId: number) => {
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, emojiOpen: false, stickerOpen: false }
            : item,
        ),
      );
    },
    [updatePopups],
  );

  /**
   * Atender a chamada de vídeo da janelinha: confere na hora se a chamada
   * do convite ainda está ativa (se acabou, mostra "encerrada" em vez de
   * abrir uma chamada nova e tocar para todo mundo de novo) e pede ao
   * hospedeiro global para abrir o mesmo modal da conversa — por cima da
   * tela em que a pessoa estava, sem navegar. Fechar o modal volta para
   * a mesma tela; a janelinha continua onde estava.
   */
  const answerCall = useCallback(
    async (conversationId: number, invite: VideoCallInvite) => {
      try {
        const data = await fetchJson<{ call: ActiveVideoCall | null }>(
          `/api/chat/calls?conversationId=${conversationId}`,
        );
        if (!data.call || data.call.id !== invite.callId) {
          updatePopups((current) =>
            current.map((item) =>
              item.conv.id === conversationId
                ? { ...item, activeCallId: null, error: "A chamada já foi encerrada." }
                : item,
            ),
          );
          return;
        }
        const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
        if (!popup) return;
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, activeCallId: data.call?.id ?? null, error: null }
              : item,
          ),
        );
        window.dispatchEvent(
          new CustomEvent("bsp:answer-video-call", {
            detail: { conversationId, title: displayNameOf(popup.conv) },
          }),
        );
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível entrar na chamada.",
                }
              : item,
          ),
        );
      }
    },
    [updatePopups],
  );

  /** Insere um emoji no rascunho, onde está o cursor — igual ao painel. */
  const insertPopupEmoji = useCallback(
    (conversationId: number, emoji: string) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup) return;
      const textarea = document.getElementById(
        `chat-popup-reply-${conversationId}`,
      ) as HTMLTextAreaElement | null;
      const start = textarea?.selectionStart ?? popup.draft.length;
      const end = textarea?.selectionEnd ?? popup.draft.length;
      const next = `${popup.draft.slice(0, start)}${emoji}${popup.draft.slice(end)}`.slice(
        0,
        2000,
      );
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, draft: next, mention: null, mentionIndex: 0 }
            : item,
        ),
      );
      window.requestAnimationFrame(() => {
        const el = document.getElementById(
          `chat-popup-reply-${conversationId}`,
        ) as HTMLTextAreaElement | null;
        const position = Math.min(start + emoji.length, next.length);
        el?.focus();
        el?.setSelectionRange(position, position);
      });
    },
    [updatePopups],
  );

  /** Figurinhas pessoais deste aparelho (para as abas Minhas e Favoritas). */
  const refreshPopupPersonalStickers = useCallback(async () => {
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
      // A aba Minhas mostra que não conseguiu carregar.
    } finally {
      setPersonalLoading(false);
    }
  }, []);

  /** Inverte a estrela de uma figurinha (bloco ou pessoal). */
  const togglePopupFavorite = useCallback((key: string) => {
    setFavorites(toggleFavoriteKey(key).favorites);
  }, []);

  /** Favoritas resolvidas para figurinha (bloco ou pessoal) — aba Favoritas. */
  const favoriteStickers = useMemo(() => {
    const out: { key: string; bsp?: BspSticker; personal?: PersonalSticker }[] = [];
    for (const entry of favorites) {
      if (entry.key.startsWith("bsp:")) {
        const sticker = bspStickerById(entry.key.slice(4));
        if (sticker) out.push({ key: entry.key, bsp: sticker });
      } else if (entry.key.startsWith("personal:")) {
        const personal = personalStickers.find(
          (item) => item.syncKey === entry.key.slice(9),
        );
        if (personal) out.push({ key: entry.key, personal });
      }
    }
    return out;
  }, [favorites, personalStickers]);

  /**
   * Mostra na janelinha o que acabou de ser enviado (figurinha ou arquivo):
   * decifra, resolve a mídia e deixa a janelinha fixada até a pessoa fechar
   * — igual a responder por aqui — e marca a conversa como lida.
   */
  const appendPopupMessage = useCallback(
    async (conversationId: number, raw: PopupMessage) => {
      const key = await getConvKey(conversationId);
      const decrypted = await decryptPopupMessage(raw, key);
      if (
        (raw.kind === "photo" || raw.kind === "video" || raw.kind === "sticker") &&
        raw.attachment
      ) {
        decrypted.mediaUrl = await resolveMediaUrl(decrypted, key);
      }
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? {
                ...item,
                messages: [...item.messages, decrypted].slice(-POPUP_MESSAGE_LIMIT),
                pinned: true,
                conv: { ...item.conv, unreadCount: 0 },
              }
            : item,
        ),
      );
      await markPopupRead(conversationId);
      window.dispatchEvent(new Event("bsp:notifications-changed"));
    },
    [decryptPopupMessage, getConvKey, markPopupRead, resolveMediaUrl, updatePopups],
  );

  /**
   * Upload em pedaços de um arquivo (foto, vídeo ou figurinha), igual ao
   * da conversa completa: cifra no aparelho quando a conversa tem chave
   * (senão vai claro, como o texto daqui) e a legenda viaja junto.
   */
  const uploadPopupAttachment = useCallback(
    async (
      conversationId: number,
      file: File,
      opts: { caption: string | null; purpose?: "sticker" },
    ): Promise<PopupMessage> => {
      const key = await getConvKey(conversationId);
      let uploadBlob: Blob = file;
      let encrypted = false;
      let captionToSend = opts.caption;
      if (key) {
        if (!(await checkFileMagic(file))) {
          throw new Error("O conteúdo do arquivo não combina com o formato declarado.");
        }
        const sealed = await encryptBytes(key, new Uint8Array(await file.arrayBuffer()));
        uploadBlob = new Blob([sealed as BlobPart], { type: file.type });
        encrypted = true;
        if (captionToSend) captionToSend = await encryptText(key, captionToSend);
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
          ...(opts.purpose ? { purpose: opts.purpose } : {}),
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
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, uploadProgress: Math.round(((index + 1) / init.chunkCount) * 100) }
              : item,
          ),
        );
      }
      const completed = await fetchJson<{ message: PopupMessage }>(
        `/api/chat/attachments/${init.attachmentId}/complete`,
        { method: "POST" },
      );
      const message = completed.message;
      // Guarda o arquivo claro no aparelho: na próxima abertura, a foto, o
      // vídeo ou a figurinha pinta do cache local, sem baixar de novo.
      if (message.attachment) {
        await putCachedAttachmentBlob({
          attachmentId: message.attachment.id,
          mimeType: baseMimeType(file.type),
          fileName: file.name,
          blob: file,
        });
      }
      return message;
    },
    [getConvKey, updatePopups],
  );

  /** Envia uma figurinha do bloco (mensagem de figurinha, sem anexo). */
  const sendPopupSticker = useCallback(
    async (conversationId: number, sticker: BspSticker) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending || popup.uploading) return;
      closePopupPanels(conversationId);
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId ? { ...item, sending: true, error: null } : item,
        ),
      );
      try {
        const data = await fetchJson<{ message: PopupMessage }>(
          `/api/chat/conversations/${conversationId}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "sticker", stickerId: sticker.id }),
          },
        );
        await appendPopupMessage(conversationId, data.message);
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível enviar a figurinha.",
                }
              : item,
          ),
        );
      } finally {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId ? { ...item, sending: false } : item,
          ),
        );
      }
    },
    [appendPopupMessage, closePopupPanels, updatePopups],
  );

  /** Envia uma figurinha pessoal (anexo de figurinha, cifrado se há chave). */
  const sendPopupPersonalSticker = useCallback(
    async (conversationId: number, sticker: PersonalSticker) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending || popup.uploading) return;
      closePopupPanels(conversationId);
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, uploading: true, uploadProgress: 0, error: null }
            : item,
        ),
      );
      try {
        const blob = await getPersonalStickerBlob(sticker.id);
        if (!blob) throw new Error("Essa figurinha não está mais neste aparelho.");
        const file = new File(
          [blob],
          `${sticker.name}.${sticker.mimeType.split("/")[1] ?? "webp"}`,
          { type: sticker.mimeType },
        );
        const message = await uploadPopupAttachment(conversationId, file, {
          caption: sticker.name,
          purpose: "sticker",
        });
        await appendPopupMessage(conversationId, message);
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível enviar a figurinha.",
                }
              : item,
          ),
        );
      } finally {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, uploading: false, uploadProgress: null }
              : item,
          ),
        );
      }
    },
    [appendPopupMessage, closePopupPanels, updatePopups, uploadPopupAttachment],
  );

  /** Busca do Giphy em português (ou em alta, sem texto), com "ver mais". */
  const loadPopupGiphy = useCallback(
    async (conversationId: number, query: string, offset = 0) => {
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, giphyLoading: true, giphyError: null }
            : item,
        ),
      );
      try {
        const data = await searchGiphy(query, offset);
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  giphyConfigured: data.configured,
                  giphyLoaded: true,
                  giphyResults:
                    offset === 0 ? data.results : [...item.giphyResults, ...data.results],
                  giphyHasMore: data.hasMore,
                }
              : item,
          ),
        );
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  giphyError:
                    error instanceof Error
                      ? error.message
                      : "Não consegui buscar no Giphy. Tente de novo.",
                }
              : item,
          ),
        );
      } finally {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId ? { ...item, giphyLoading: false } : item,
          ),
        );
      }
    },
    [updatePopups],
  );

  /** Envia uma figurinha do Giphy (baixa, confere e manda como figurinha). */
  const sendPopupGiphySticker = useCallback(
    async (conversationId: number, result: GiphyStickerResult) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending || popup.uploading || popup.giphySendingId) return;
      closePopupPanels(conversationId);
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, uploading: true, uploadProgress: 0, error: null, giphySendingId: result.id }
            : item,
        ),
      );
      try {
        const response = await fetch(result.sendUrl);
        if (!response.ok) throw new Error("Não consegui baixar essa figurinha do Giphy.");
        const blob = await response.blob();
        const check = validateStickerFile(blob);
        if (!check.ok) throw new Error(check.error);
        const file = new File([blob], `giphy-${result.id}.gif`, {
          type: blob.type || "image/gif",
        });
        const message = await uploadPopupAttachment(conversationId, file, {
          caption: result.title,
          purpose: "sticker",
        });
        await appendPopupMessage(conversationId, message);
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não consegui enviar essa figurinha do Giphy.",
                }
              : item,
          ),
        );
      } finally {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, uploading: false, uploadProgress: null, giphySendingId: null }
              : item,
          ),
        );
      }
    },
    [appendPopupMessage, closePopupPanels, updatePopups, uploadPopupAttachment],
  );

  /** Envia uma foto ou um vídeo (o rascunho vira a legenda, como no painel). */
  const sendPopupFile = useCallback(
    async (conversationId: number, file: File) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending || popup.uploading) return;
      const isPhoto = file.type.startsWith("image/");
      const isVideo = file.type.startsWith("video/");
      if (!isPhoto && !isVideo) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, error: "Escolha uma foto ou um vídeo." }
              : item,
          ),
        );
        return;
      }
      const max = isPhoto ? POPUP_PHOTO_MAX_BYTES : POPUP_VIDEO_MAX_BYTES;
      if (file.size > max) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error: isPhoto
                    ? "A foto pode ter no máximo 8 MB. Escolha uma menor."
                    : "O vídeo pode ter no máximo 15 MB. Escolha um mais curto ou menor.",
                }
              : item,
          ),
        );
        return;
      }
      closePopupPanels(conversationId);
      updatePopups((current) =>
        current.map((item) =>
          item.conv.id === conversationId
            ? { ...item, uploading: true, uploadProgress: 0, error: null }
            : item,
        ),
      );
      try {
        const caption = popup.draft.trim() || null;
        const message = await uploadPopupAttachment(conversationId, file, { caption });
        await appendPopupMessage(conversationId, message);
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId ? { ...item, draft: "" } : item,
          ),
        );
      } catch (error) {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? {
                  ...item,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Não foi possível enviar o arquivo.",
                }
              : item,
          ),
        );
      } finally {
        updatePopups((current) =>
          current.map((item) =>
            item.conv.id === conversationId
              ? { ...item, uploading: false, uploadProgress: null }
              : item,
          ),
        );
      }
    },
    [appendPopupMessage, closePopupPanels, updatePopups, uploadPopupAttachment],
  );

  /**
   * Texto da mensagem com as menções destacadas (só em grupos). Na bolha
   * azul (minha), fundo claro; na branca, laranja — igual no claro e no escuro.
   */
  function renderPopupText(
    message: PopupMessage,
    conv: PopupConversation,
    mine: boolean,
  ): ReactNode {
    if (conv.kind !== "group") return message.text;
    const segments = splitMessageMentions(message.text, conv.members, message.mentions);
    if (!segments.some((segment) => segment.mentionedUserId !== null)) {
      return message.text;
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

  if (popups.length === 0) return null;

  const desktopVisible = popups.slice(0, MAX_DESKTOP_POPUPS);
  const extraCount = popups.length - desktopVisible.length;

  return (
    <div
      className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col-reverse items-stretch gap-2 sm:inset-x-auto sm:bottom-0 sm:right-4 sm:w-auto sm:flex-row sm:items-end sm:gap-2.5"
      aria-live="polite"
      aria-label="Mensagens novas"
    >
      {popups.map((popup, index) => {
        const conv = popup.conv;
        const name = displayNameOf(conv);
        const hiddenOnMobile = index > 0 ? "hidden sm:flex" : "flex";
        // Menção com @ nesta janelinha (só em grupos): participantes que
        // batem com o que vem depois do @ (sem mim).
        const mentionCandidates =
          popup.mention && conv.kind === "group"
            ? filterMentionCandidates(conv.members, popup.mention.query, meId ?? undefined)
            : [];
        const mentionOpen = popup.mention !== null && conv.kind === "group";
        // A última mensagem me mencionou? A barrinha avisa na hora.
        const lastMentionsMe =
          conv.lastMessage?.mentions?.includes(meId ?? -1) ?? false;
        // Convite de chamada ao vivo nesta conversa: a barrinha já atende.
        const liveInvite =
          [...popup.messages]
            .reverse()
            .find(
              (message) =>
                message.invite && popup.activeCallId === message.invite.callId,
            )?.invite ?? null;
        // Emojis e figurinhas do bloco visíveis com a busca do painel.
        const emojiTerm = popup.emojiSearch.trim().toLocaleLowerCase("pt-BR");
        const visibleEmojiCategories = emojiTerm
          ? EMOJI_CATEGORIES.map((category) => ({
              ...category,
              emojis: category.emojis.filter((item) =>
                item.name.toLocaleLowerCase("pt-BR").includes(emojiTerm),
              ),
            })).filter((category) => category.emojis.length > 0)
          : EMOJI_CATEGORIES;
        const stickerTerm = popup.stickerSearch.trim().toLocaleLowerCase("pt-BR");
        const visibleBspStickers = stickerTerm
          ? BSP_STICKERS.filter((sticker) =>
              sticker.name.toLocaleLowerCase("pt-BR").includes(stickerTerm),
            )
          : BSP_STICKERS;
        const visiblePersonalStickers = stickerTerm
          ? personalStickers.filter((sticker) =>
              sticker.name.toLocaleLowerCase("pt-BR").includes(stickerTerm),
            )
          : personalStickers;
        return (
          <section
            key={conv.id}
            aria-label={`Conversa com ${name}`}
            className={`pointer-events-auto min-w-0 flex-col overflow-hidden rounded-3xl border border-[#0E2E3E]/15 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.25)] sm:w-80 ${hiddenOnMobile} ${
              popup.minimized ? "" : "max-h-[62dvh]"
            }`}
          >
            {popup.minimized ? (
              /* Barrinha discreta: só foto, nome, quantas novas e fechar. */
              <div className="flex min-w-0 items-center gap-2 bg-lago px-3 py-2 text-creme">
                <button
                  type="button"
                  onClick={() => toggleMinimized(conv.id)}
                  aria-expanded={false}
                  aria-label={`Expandir conversa com ${name}, ${conv.unreadCount} ${conv.unreadCount === 1 ? "mensagem nova" : "mensagens novas"}`}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <PopupAvatar conv={conv} />
                  <span className="min-w-0 flex-1 truncate text-sm font-extrabold leading-tight">
                    {name}
                  </span>
                  {lastMentionsMe && (
                    <span className="shrink-0 rounded-full bg-sol px-1.5 py-0.5 text-[0.65rem] font-extrabold text-white">
                      @ você
                    </span>
                  )}
                  {conv.unreadCount > 0 && (
                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-sol px-1.5 text-[0.7rem] font-extrabold text-white">
                      {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                    </span>
                  )}
                </button>
                {liveInvite && (
                  <button
                    type="button"
                    onClick={() => void answerCall(conv.id, liveInvite)}
                    aria-label={`Atender chamada de vídeo com ${name}`}
                    title="Atender chamada"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sol text-white transition hover:opacity-85"
                  >
                    <VideoRecordIcon className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => closePopup(conv.id)}
                  aria-label={`Fechar conversa com ${name} e marcar como lida`}
                  title="Fechar e marcar como lida"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-creme/90 transition hover:bg-creme/15"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            ) : (
              <>
                {/* Cabeçalho da expandida: foto, nome, detalhe e ações. */}
                <div className="flex min-w-0 items-center gap-2 bg-lago px-3 py-2 text-creme">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <PopupAvatar conv={conv} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-extrabold leading-tight">
                        {name}
                      </span>
                      <span className="block truncate text-[0.7rem] font-semibold text-creme/75">
                        {subtitleOf(conv)}
                      </span>
                    </span>
                  </span>
                  <Link
                    href={`/conversas?conversa=${conv.id}`}
                    aria-label={`Abrir conversa com ${name}`}
                    title="Abrir conversa"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-creme/90 transition hover:bg-creme/15"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M7 17 17 7" />
                      <path d="M8 7h9v9" />
                    </svg>
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleMinimized(conv.id)}
                    aria-label={`Minimizar conversa com ${name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-creme/90 transition hover:bg-creme/15"
                  >
                    <ChevronDownIcon className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => closePopup(conv.id)}
                    aria-label={`Fechar conversa com ${name} e marcar como lida`}
                    title="Fechar e marcar como lida"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-creme/90 transition hover:bg-creme/15"
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </div>
                <div className="max-h-56 min-h-0 flex-1 space-y-2 overflow-y-auto bg-creme/60 p-3 sm:max-h-64">
                  {popup.messages.length === 0 ? (
                    <p className="text-sm font-semibold text-tinta/70">
                      Mensagem nova de {name}. Toque em abrir para ver.
                    </p>
                  ) : (
                    popup.messages.map((message) => {
                      const mine = message.senderId === meId;
                      const senderName =
                        conv.kind === "group" && !mine
                          ? conv.members.find((member) => member.id === message.senderId)
                              ?.displayName ?? "Alguém do grupo"
                          : null;
                      const invite = message.invite ?? null;
                      return (
                        <div
                          key={message.id}
                          className={`flex ${mine ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`min-w-0 max-w-[92%] rounded-2xl px-3 py-2 ${
                              mine
                                ? "rounded-br-md bg-lago text-creme"
                                : "rounded-bl-md border border-[#0E2E3E]/12 bg-white"
                            }`}
                          >
                            {senderName && (
                              <p className="mb-0.5 text-[0.7rem] font-extrabold text-lago">
                                {senderName}
                              </p>
                            )}
                            {!mine && (message.mentions ?? []).includes(meId ?? -1) && (
                              <p className="mb-1">
                                <span className="rounded-full bg-sol px-2 py-0.5 text-[0.65rem] font-extrabold text-white">
                                  Você foi mencionado
                                </span>
                              </p>
                            )}
                            {message.kind === "photo" && message.mediaUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={message.mediaUrl}
                                alt={message.text}
                                className="max-h-36 w-full rounded-xl object-cover"
                                loading="lazy"
                              />
                            ) : message.kind === "video" && message.mediaUrl ? (
                              <span className="relative block overflow-hidden rounded-xl bg-black">
                                <video
                                  src={message.mediaUrl}
                                  className="max-h-36 w-full"
                                  preload="metadata"
                                  muted
                                  playsInline
                                />
                                <span className="absolute inset-0 flex items-center justify-center">
                                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white">
                                    <PlayIcon className="h-4 w-4" />
                                  </span>
                                </span>
                              </span>
                            ) : message.kind === "sticker" && message.mediaUrl ? (
                              // Figurinha pessoal ou do Giphy, enviada ou recebida.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={message.mediaUrl}
                                alt={message.text}
                                className="max-h-36 w-full rounded-xl object-contain"
                                loading="lazy"
                              />
                            ) : null}
                            {message.kind === "arrangement" && message.arrangement ? (
                              <div className="rounded-2xl border border-[#0E2E3E]/10 border-l-4 border-l-sol bg-white p-3 text-tinta">
                                <p>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-sol px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide text-tinta">
                                    <MusicNoteIcon className="h-3 w-3" /> Estudo
                                  </span>
                                  <span className="ml-2 text-[0.65rem] font-bold text-tinta/60">
                                    só para ver
                                  </span>
                                </p>
                                <p className="mt-1.5 break-words font-display text-base leading-tight text-lago-800">
                                  {message.arrangement.title}
                                </p>
                                <p className="mt-0.5 text-xs font-semibold text-tinta/70">
                                  {message.arrangement.bpm} BPM ·{" "}
                                  {message.arrangement.sectionCount}{" "}
                                  {message.arrangement.sectionCount === 1 ? "parte" : "partes"}
                                  {message.arrangement.voices.length
                                    ? ` · ${message.arrangement.voices.join(", ")}`
                                    : ""}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => openStudyInStudio(message.arrangement!.shareId)}
                                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-lago px-3.5 py-2 text-xs font-extrabold text-creme transition hover:-translate-y-0.5"
                                >
                                  Abrir no estúdio
                                </button>
                              </div>
                            ) : null}
                            {message.kind === "arrangement" &&
                            message.arrangement &&
                            isMediaLabel(message.text, "arrangement") ? null : (
                              <p className="whitespace-pre-wrap break-words text-[0.9rem] font-semibold leading-snug">
                                {previewIconKind(message.text, message.kind) ? (
                                  <PreviewLabel text={message.text} kind={message.kind} />
                                ) : (
                                  renderPopupText(message, conv, mine)
                                )}
                              </p>
                            )}
                            {invite && (
                              <div className="mt-1.5">
                                {popup.activeCallId === invite.callId ? (
                                  <button
                                    type="button"
                                    onClick={() => void answerCall(conv.id, invite)}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-sol px-3 py-1.5 text-xs font-extrabold text-white transition hover:opacity-85"
                                  >
                                    <VideoRecordIcon className="h-4 w-4" />
                                    Atender chamada
                                  </button>
                                ) : popup.activeCallId === undefined ? (
                                  <span className="text-xs font-bold text-tinta/55">
                                    Verificando a chamada…
                                  </span>
                                ) : (
                                  <span className="text-xs font-bold text-tinta/55">
                                    Chamada encerrada
                                  </span>
                                )}
                              </div>
                            )}
                            <p
                              className={`mt-0.5 text-right text-[0.65rem] font-semibold ${
                                mine ? "text-creme/70" : "text-tinta/50"
                              }`}
                            >
                              {formatHour(message.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="relative border-t border-[#0E2E3E]/10 bg-white p-2">
                  {/* Barra do compositor: emojis, figurinhas e arquivo — o
                      mesmo trio da conversa completa. No celular a janelinha
                      expandida é estreita, por isso os botões ficam numa
                      linha própria acima do texto, sem apertar o envio. */}
                  <div className="mb-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const open = !popup.emojiOpen;
                        updatePopups((current) =>
                          current.map((item) =>
                            item.conv.id === conv.id
                              ? {
                                  ...item,
                                  emojiOpen: open,
                                  stickerOpen: false,
                                  mention: null,
                                  mentionIndex: 0,
                                }
                              : item,
                          ),
                        );
                      }}
                      disabled={popup.sending || popup.uploading}
                      aria-expanded={popup.emojiOpen}
                      aria-label="Emojis"
                      title="Emojis"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                        popup.emojiOpen
                          ? "border-lago bg-lago text-creme"
                          : "border-[#0E2E3E]/15 text-tinta hover:bg-creme"
                      }`}
                    >
                      <SmileIcon className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const open = !popup.stickerOpen;
                        updatePopups((current) =>
                          current.map((item) =>
                            item.conv.id === conv.id
                              ? {
                                  ...item,
                                  stickerOpen: open,
                                  emojiOpen: false,
                                  mention: null,
                                  mentionIndex: 0,
                                }
                              : item,
                          ),
                        );
                        if (
                          open &&
                          (popup.stickerTab === "minhas" ||
                            popup.stickerTab === "favoritas")
                        ) {
                          void refreshPopupPersonalStickers();
                        }
                      }}
                      disabled={popup.sending || popup.uploading}
                      aria-expanded={popup.stickerOpen}
                      aria-label="Figurinhas"
                      title="Figurinhas"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                        popup.stickerOpen
                          ? "border-lago bg-lago text-creme"
                          : "border-[#0E2E3E]/15 text-tinta hover:bg-creme"
                      }`}
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="4" y="4" width="16" height="16" rx="4" />
                        <path d="M9 10h.01M15 10h.01M9 14.5c.8.8 1.8 1.2 3 1.2s2.2-.4 3-1.2" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRefs.current.get(conv.id)?.click()}
                      disabled={popup.sending || popup.uploading}
                      aria-label="Enviar foto ou vídeo"
                      title="Enviar foto ou vídeo"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/15 text-tinta transition hover:bg-creme disabled:opacity-50"
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m21 12-8.5 8.5a5.5 5.5 0 0 1-7.78-7.78L13 4.5a3.67 3.67 0 0 1 5.19 5.19l-8.5 8.5a1.83 1.83 0 0 1-2.6-2.6L15 7.5" />
                      </svg>
                    </button>
                    {popup.uploading && (
                      <span className="ml-1 min-w-0 flex-1 truncate text-xs font-extrabold text-lago">
                        Enviando… {popup.uploadProgress ?? 0}%
                      </span>
                    )}
                  </div>

                  {popup.emojiOpen && (
                    <div
                      className="absolute bottom-full left-2 right-2 z-30 mb-2 max-h-64 overflow-y-auto rounded-3xl border border-[#0E2E3E]/12 bg-white p-3 shadow-[0_16px_40px_rgba(14,46,62,0.25)]"
                      role="dialog"
                      aria-label="Emojis"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="search"
                          value={popup.emojiSearch}
                          onChange={(event) =>
                            updatePopups((current) =>
                              current.map((item) =>
                                item.conv.id === conv.id
                                  ? { ...item, emojiSearch: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Buscar emoji…"
                          aria-label="Buscar emoji"
                          className="box-border min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => closePopupPanels(conv.id)}
                          aria-label="Fechar emojis"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 text-tinta"
                        >
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      </div>
                      {visibleEmojiCategories.length === 0 ? (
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
                                  onClick={() => insertPopupEmoji(conv.id, item.emoji)}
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

                  {popup.stickerOpen && (
                    <div
                      className="absolute bottom-full left-2 right-2 z-30 mb-2 flex max-h-72 flex-col overflow-hidden rounded-3xl border border-[#0E2E3E]/12 bg-white p-3 shadow-[0_16px_40px_rgba(14,46,62,0.25)]"
                      role="dialog"
                      aria-label="Figurinhas"
                    >
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-extrabold">Figurinhas</p>
                          <p className="truncate text-xs font-semibold text-tinta/60">
                            Do bloco, as suas, favoritas e do Giphy
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => closePopupPanels(conv.id)}
                          aria-label="Fechar figurinhas"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#0E2E3E]/20 text-tinta"
                        >
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      </div>

                      <div
                        className="mt-3 flex shrink-0 gap-1 rounded-full bg-creme p-1"
                        role="tablist"
                        aria-label="Figurinhas do bloco, suas, favoritas ou do Giphy"
                      >
                        {(["bloco", "minhas", "favoritas", "giphy"] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={popup.stickerTab === tab}
                            onClick={() => {
                              updatePopups((current) =>
                                current.map((item) =>
                                  item.conv.id === conv.id
                                    ? { ...item, stickerTab: tab }
                                    : item,
                                ),
                              );
                              if (tab === "minhas" || tab === "favoritas") {
                                void refreshPopupPersonalStickers();
                              }
                              if (tab === "giphy" && !popup.giphyLoaded) {
                                void loadPopupGiphy(conv.id, popup.giphyQuery);
                              }
                            }}
                            className={`flex-1 rounded-full px-2 py-1.5 text-xs font-extrabold transition ${
                              popup.stickerTab === tab
                                ? "bg-lago text-creme"
                                : "text-tinta/65"
                            }`}
                          >
                            {tab === "bloco"
                              ? "Bloco"
                              : tab === "minhas"
                                ? "Minhas"
                                : tab === "favoritas"
                                  ? "Favoritas"
                                  : "GIPHY"}
                          </button>
                        ))}
                      </div>

                      {popup.stickerTab !== "giphy" && (
                        <input
                          type="search"
                          value={popup.stickerSearch}
                          onChange={(event) =>
                            updatePopups((current) =>
                              current.map((item) =>
                                item.conv.id === conv.id
                                  ? { ...item, stickerSearch: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Buscar figurinha…"
                          aria-label="Buscar figurinha"
                          className="mt-3 box-border w-full min-w-0 shrink-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                        />
                      )}

                      <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
                        {popup.stickerTab === "bloco" ? (
                          visibleBspStickers.length === 0 ? (
                            <p className="p-3 text-sm font-semibold text-tinta/65">
                              Nenhuma figurinha com esse nome.
                            </p>
                          ) : (
                            <div className="grid grid-cols-4 gap-2">
                              {visibleBspStickers.map((sticker) => (
                                <PopupStickerCell
                                  key={sticker.id}
                                  imgSrc={sticker.file}
                                  name={sticker.name}
                                  favorited={isFavoriteKey(favoriteKeyForBsp(sticker.id))}
                                  disabled={popup.sending || popup.uploading}
                                  onSend={() => void sendPopupSticker(conv.id, sticker)}
                                  onToggleFavorite={() =>
                                    togglePopupFavorite(favoriteKeyForBsp(sticker.id))
                                  }
                                />
                              ))}
                            </div>
                          )
                        ) : popup.stickerTab === "minhas" ? (
                          personalLoading ? (
                            <p className="p-3 text-sm font-semibold text-tinta/65">
                              Carregando suas figurinhas…
                            </p>
                          ) : visiblePersonalStickers.length === 0 ? (
                            <p className="p-3 text-sm font-semibold text-tinta/65">
                              Você ainda não tem figurinhas neste aparelho. Crie uma na
                              conversa completa.
                            </p>
                          ) : (
                            <div className="grid grid-cols-4 gap-2">
                              {visiblePersonalStickers.map((sticker) => (
                                <PopupStickerCell
                                  key={sticker.id}
                                  imgSrc={personalUrls[sticker.id] ?? ""}
                                  name={sticker.name}
                                  favorited={
                                    !!sticker.syncKey &&
                                    isFavoriteKey(
                                      favoriteKeyForPersonal(sticker.syncKey),
                                    )
                                  }
                                  disabled={popup.sending || popup.uploading}
                                  onSend={() =>
                                    void sendPopupPersonalSticker(conv.id, sticker)
                                  }
                                  onToggleFavorite={() => {
                                    if (sticker.syncKey) {
                                      togglePopupFavorite(
                                        favoriteKeyForPersonal(sticker.syncKey),
                                      );
                                    }
                                  }}
                                />
                              ))}
                            </div>
                          )
                        ) : popup.stickerTab === "favoritas" ? (
                          favoriteStickers.length === 0 ? (
                            <p className="p-3 text-sm font-semibold text-tinta/65">
                              Nenhuma favorita ainda. Toque na ☆ de uma figurinha para
                              guardar aqui.
                            </p>
                          ) : (
                            <div className="grid grid-cols-4 gap-2">
                              {favoriteStickers.map((fav) =>
                                fav.bsp ? (
                                  <PopupStickerCell
                                    key={fav.key}
                                    imgSrc={fav.bsp.file}
                                    name={fav.bsp.name}
                                    favorited
                                    disabled={popup.sending || popup.uploading}
                                    onSend={() => void sendPopupSticker(conv.id, fav.bsp!)}
                                    onToggleFavorite={() => togglePopupFavorite(fav.key)}
                                  />
                                ) : fav.personal ? (
                                  <PopupStickerCell
                                    key={fav.key}
                                    imgSrc={personalUrls[fav.personal.id] ?? ""}
                                    name={fav.personal.name}
                                    favorited
                                    disabled={popup.sending || popup.uploading}
                                    onSend={() =>
                                      void sendPopupPersonalSticker(conv.id, fav.personal!)
                                    }
                                    onToggleFavorite={() => togglePopupFavorite(fav.key)}
                                  />
                                ) : null,
                              )}
                            </div>
                          )
                        ) : (
                          <>
                            <div className="flex gap-2">
                              <input
                                type="search"
                                value={popup.giphyQuery}
                                onChange={(event) =>
                                  updatePopups((current) =>
                                    current.map((item) =>
                                      item.conv.id === conv.id
                                        ? { ...item, giphyQuery: event.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    void loadPopupGiphy(conv.id, popup.giphyQuery);
                                  }
                                }}
                                placeholder="Buscar no Giphy…"
                                aria-label="Buscar figurinha no Giphy"
                                className="box-border min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago sm:text-sm"
                              />
                              <button
                                type="button"
                                onClick={() => void loadPopupGiphy(conv.id, popup.giphyQuery)}
                                disabled={popup.giphyLoading}
                                className="shrink-0 rounded-full bg-sol px-3 text-sm font-extrabold text-white transition disabled:opacity-60"
                              >
                                Buscar
                              </button>
                            </div>
                            {popup.giphyError && (
                              <p className="mt-2 text-xs font-bold text-sol-700">
                                {popup.giphyError}
                              </p>
                            )}
                            {popup.giphyLoaded && popup.giphyConfigured === false && (
                              <p className="mt-2 text-sm font-semibold text-tinta/65">
                                O Giphy não está configurado neste site. As figurinhas do
                                bloco e as suas continuam funcionando.
                              </p>
                            )}
                            {popup.giphyLoading && popup.giphyResults.length === 0 ? (
                              <p className="p-3 text-sm font-semibold text-tinta/65">
                                Buscando…
                              </p>
                            ) : popup.giphyResults.length === 0 && popup.giphyLoaded ? (
                              <p className="p-3 text-sm font-semibold text-tinta/65">
                                Nenhuma figurinha encontrada. Tente outra palavra.
                              </p>
                            ) : (
                              <>
                                <div className="mt-2 grid grid-cols-3 gap-2">
                                  {popup.giphyResults.map((result) => (
                                    <button
                                      key={result.id}
                                      type="button"
                                      title={result.title}
                                      aria-label={`Enviar figurinha ${result.title || "do Giphy"}`}
                                      disabled={
                                        popup.sending ||
                                        popup.uploading ||
                                        popup.giphySendingId !== null
                                      }
                                      onClick={() =>
                                        void sendPopupGiphySticker(conv.id, result)
                                      }
                                      className="overflow-hidden rounded-2xl transition hover:scale-105 disabled:opacity-50"
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={result.previewUrl}
                                        alt=""
                                        className="h-20 w-full object-cover"
                                        loading="lazy"
                                      />
                                    </button>
                                  ))}
                                </div>
                                {popup.giphyHasMore && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void loadPopupGiphy(
                                        conv.id,
                                        popup.giphyQuery,
                                        popup.giphyResults.length,
                                      )
                                    }
                                    disabled={popup.giphyLoading}
                                    className="mt-2 w-full rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold transition disabled:opacity-60"
                                  >
                                    Ver mais
                                  </button>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="relative flex items-end gap-2">
                    <label className="sr-only" htmlFor={`chat-popup-reply-${conv.id}`}>
                      Responder para {name}
                    </label>
                    {/* Lista de menção com @ (só em grupos): como no painel. */}
                    {mentionOpen && (
                      <div
                        role="listbox"
                        aria-label="Mencionar alguém do grupo"
                        className="absolute bottom-full left-0 z-30 mb-2 w-full max-w-sm overflow-hidden rounded-3xl border border-[#0E2E3E]/15 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.25)]"
                      >
                        <p className="border-b border-[#0E2E3E]/10 px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-tinta/60">
                          Mencionar no grupo
                        </p>
                        {mentionCandidates.length === 0 ? (
                          <p className="px-4 py-3 text-sm font-semibold text-tinta/60">
                            Ninguém com esse nome no grupo.
                          </p>
                        ) : (
                          <ul className="max-h-56 overflow-y-auto py-1">
                            {mentionCandidates.map((person, candidateIndex) => (
                              <li key={person.id}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={candidateIndex === popup.mentionIndex}
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    choosePopupMention(conv.id, person);
                                  }}
                                  onMouseEnter={() =>
                                    updatePopups((current) =>
                                      current.map((item) =>
                                        item.conv.id === conv.id
                                          ? { ...item, mentionIndex: candidateIndex }
                                          : item,
                                      ),
                                    )
                                  }
                                  className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                                    candidateIndex === popup.mentionIndex ? "bg-sol-100" : ""
                                  }`}
                                >
                                  <span
                                    className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-lago text-xs font-extrabold text-creme"
                                    aria-hidden="true"
                                  >
                                    {person.hasPortrait ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={`/api/photo/${person.memberId}/portrait?v=${person.photoVersion}`}
                                        alt=""
                                        className="block h-full w-full object-cover object-center"
                                        loading="lazy"
                                      />
                                    ) : (
                                      initialsOf(person.displayName)
                                    )}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-extrabold">
                                      {person.displayName}
                                    </span>
                                    <span className="block truncate text-xs font-semibold text-tinta/60">
                                      {person.instrument ?? "Integrante"}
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
                      id={`chat-popup-reply-${conv.id}`}
                      value={popup.draft}
                      onChange={(event) => {
                        const value = event.target.value.slice(0, 2000);
                        updatePopups((current) =>
                          current.map((item) =>
                            item.conv.id === conv.id ? { ...item, draft: value } : item,
                          ),
                        );
                        updatePopupMention(
                          conv.id,
                          value,
                          event.target.selectionStart ?? value.length,
                        );
                      }}
                      onSelect={(event) => {
                        const el = event.target as HTMLTextAreaElement;
                        updatePopupMention(conv.id, popup.draft, el.selectionStart ?? popup.draft.length);
                      }}
                      onKeyDown={(event) => {
                        if (mentionOpen) {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            updatePopups((current) =>
                              current.map((item) =>
                                item.conv.id === conv.id
                                  ? {
                                      ...item,
                                      mentionIndex:
                                        mentionCandidates.length === 0
                                          ? 0
                                          : (item.mentionIndex + 1) % mentionCandidates.length,
                                    }
                                  : item,
                              ),
                            );
                            return;
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            updatePopups((current) =>
                              current.map((item) =>
                                item.conv.id === conv.id
                                  ? {
                                      ...item,
                                      mentionIndex:
                                        mentionCandidates.length === 0
                                          ? 0
                                          : (item.mentionIndex - 1 + mentionCandidates.length) %
                                            mentionCandidates.length,
                                    }
                                  : item,
                              ),
                            );
                            return;
                          }
                          if (event.key === "Escape") {
                            event.preventDefault();
                            updatePopups((current) =>
                              current.map((item) =>
                                item.conv.id === conv.id
                                  ? { ...item, mention: null, mentionIndex: 0 }
                                  : item,
                              ),
                            );
                            return;
                          }
                          if (
                            (event.key === "Enter" || event.key === "Tab") &&
                            mentionCandidates.length > 0
                          ) {
                            event.preventDefault();
                            choosePopupMention(
                              conv.id,
                              mentionCandidates[popup.mentionIndex] ?? mentionCandidates[0],
                            );
                            return;
                          }
                        }
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void sendReply(conv.id);
                        }
                      }}
                      rows={1}
                      placeholder={
                        conv.kind === "group"
                          ? `Responder para ${name}… (use @ para mencionar alguém)`
                          : `Responder para ${name}…`
                      }
                      className="min-h-10 min-w-0 flex-1 resize-none rounded-2xl border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-sm font-semibold outline-none focus:border-lago"
                    />
                    <button
                      type="button"
                      onClick={() => void sendReply(conv.id)}
                      disabled={popup.sending || !popup.draft.trim()}
                      aria-label="Enviar resposta"
                      className="h-10 shrink-0 rounded-full bg-sol px-4 text-sm font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:bg-sol/60"
                    >
                      {popup.sending ? "…" : "Enviar"}
                    </button>
                  </div>
                  <input
                    ref={(el) => {
                      fileInputRefs.current.set(conv.id, el);
                    }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                    aria-hidden="true"
                    tabIndex={-1}
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void sendPopupFile(conv.id, file);
                    }}
                  />
                  {popup.error && (
                    <p className="mt-1.5 px-1 text-xs font-bold text-sol-700">{popup.error}</p>
                  )}
                </div>
              </>
            )}
          </section>
        );
      })}
      {extraCount > 0 && (
        <Link
          href="/conversas"
          className="pointer-events-auto hidden shrink-0 items-center justify-center rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme shadow-[0_16px_40px_rgba(14,46,62,0.25)] transition hover:-translate-y-0.5 sm:flex"
        >
          +{extraCount} {extraCount === 1 ? "conversa" : "conversas"}
        </Link>
      )}
    </div>
  );
}
