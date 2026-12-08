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
 * - Várias pessoas ao mesmo tempo empilham lado a lado (até 3 no desktop;
 *   no celular só a mais recente vira uma barrinha embaixo).
 * - Fechar (×) ou responder marca a conversa como lida, como abrir a
 *   conversa faria. Expandir sozinho não marca: a pessoa lê quando quer.
 * - Não aparece para a conversa que já está aberta em Conversas.
 *
 * O servidor aqui é só correio, como no resto do chat: o corpo cifrado é
 * decifrado neste aparelho (chave da conversa no IndexedDB) e os anexos
 * são baixados e decifrados uma vez, guardados no cache do aparelho.
 * Buscar o histórico marca as mensagens como entregues (✓✓); "lida" só
 * no fechar/responder, nunca por este polling.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  decryptBytes,
  decryptText,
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
import { bspStickerById } from "@/lib/stickers";
// Chamada de vídeo: o convite é um JSON no corpo da mensagem — a janelinha
// mostra o rótulo ("Chamada de vídeo") no lugar, nunca o JSON cru.
import { ChevronDownIcon, PlayIcon } from "@/components/BspIcons";
import { previewIconKind, PreviewLabel } from "@/components/ChatPreview";
import { displayPreviewText } from "@/lib/chat-video-calls";

const POLL_MS = 5000;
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
  arrangement: { title: string } | null;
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

export default function ChatPopups() {
  const [meId, setMeId] = useState<number | null>(null);
  const [popups, setPopups] = useState<PopupState[]>([]);
  const meIdRef = useRef<number | null>(null);
  const popupsRef = useRef<PopupState[]>([]);
  const convKeysRef = useRef(new Map<number, CryptoKey>());
  const mediaUrlsRef = useRef(new Map<number, string>());
  const busyRef = useRef(false);

  const updatePopups = useCallback((fn: (current: PopupState[]) => PopupState[]) => {
    const next = fn(popupsRef.current);
    popupsRef.current = next;
    setPopups(next);
  }, []);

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
          return { ...view, text: displayPreviewText(view.body) };
        }
        if (!key) return { ...view, text: "Mensagem criptografada" };
        try {
          return { ...view, text: displayPreviewText(await decryptText(key, view.body)) };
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
      const me = await fetchJson<{ id: number | null }>("/api/me");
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
      const data = await fetchJson<{ conversations: PopupConversation[] }>(
        "/api/chat/conversations",
      );
      const openId = openConversationId();
      const incoming = data.conversations.filter(
        (conv) => conv.unreadCount > 0 && conv.id !== openId,
      );
      const incomingIds = new Set(incoming.map((conv) => conv.id));
      // Saiu da lista: lida em outro lugar (ou a conversa aberta) — some,
      // a não ser que a pessoa tenha respondido por aqui e ainda não fechou.
      updatePopups((current) =>
        current.filter((popup) => popup.pinned || incomingIds.has(popup.conv.id)),
      );
      for (const conv of incoming) {
        const existing = popupsRef.current.find((popup) => popup.conv.id === conv.id);
        const lastId = conv.lastMessage?.id ?? 0;
        if (existing && existing.lastSeenId >= lastId && existing.conv.unreadCount === conv.unreadCount) {
          continue;
        }
        try {
          const { messages, lastSeenId } = await fetchPopupMessages(conv);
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
              { conv, messages, lastSeenId, minimized: true, pinned: false, draft: "", sending: false, error: null, mention: null, mentionIndex: 0 },
              ...current,
            ];
          });
        } catch {
          // Uma conversa com erro não some com as outras janelinhas.
        }
      }
    } catch {
      // Rede fora: fica quieto até o próximo ciclo.
    } finally {
      busyRef.current = false;
    }
  }, [fetchPopupMessages, updatePopups]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onChanged = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("bsp:chat-changed", onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("bsp:chat-changed", onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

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

  const closePopup = useCallback(
    (conversationId: number) => {
      // Fechar marca como lido, como abrir a conversa faria.
      void markRead(conversationId);
      updatePopups((current) =>
        current.filter((popup) => popup.conv.id !== conversationId),
      );
    },
    [markRead, updatePopups],
  );

  const toggleMinimized = useCallback(
    (conversationId: number) => {
      updatePopups((current) =>
        current.map((popup) =>
          popup.conv.id === conversationId
            ? { ...popup, minimized: !popup.minimized, error: null }
            : popup,
        ),
      );
    },
    [updatePopups],
  );

  const sendReply = useCallback(
    async (conversationId: number) => {
      const popup = popupsRef.current.find((item) => item.conv.id === conversationId);
      if (!popup || popup.sending) return;
      const text = popup.draft.trim();
      if (!text) return;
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
        await markRead(conversationId);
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
    [decryptPopupMessage, getConvKey, markRead, updatePopups],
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
                            ) : null}
                            <p className="whitespace-pre-wrap break-words text-[0.9rem] font-semibold leading-snug">
                              {previewIconKind(message.text, message.kind) ? (
                                <PreviewLabel text={message.text} kind={message.kind} />
                              ) : (
                                renderPopupText(message, conv, mine)
                              )}
                            </p>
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
                <div className="border-t border-[#0E2E3E]/10 bg-white p-2">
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
                  {popup.error && (
                    <p className="mt-1.5 px-1 text-xs font-bold text-sol-600">{popup.error}</p>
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
