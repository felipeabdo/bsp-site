"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BellIcon,
  CameraIcon,
  ChatBubbleIcon,
  MegaphoneIcon,
  MusicNoteIcon,
  TridentIcon,
  VideoIcon,
} from "@/components/BspIcons";

export type NotificationKind =
  | "aviso"
  | "mensagem"
  | "foto"
  | "video"
  | "estudo"
  | "figurinha";

export type NotificationAuthor = {
  id: number;
  memberId: string;
  displayName: string;
  category: string;
  instrument: string | null;
  hasPortrait: boolean;
  photoVersion: number;
};

export type NotificationItem = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  authorName: string | null;
  author?: NotificationAuthor | null;
  kind?: NotificationKind;
  linkUrl?: string | null;
  conversationId?: number | null;
  messageId?: number | null;
  createdAt: string;
  readAt: string | null;
};

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  aviso: "Aviso",
  mensagem: "Mensagem",
  foto: "Foto",
  video: "Vídeo",
  estudo: "Estudo",
  figurinha: "Figurinha",
};

/** Selo do tipo da notificação, no traço do bloco (o sino do
 *  cabeçalho já era SVG; aqui os emojis viram os mesmos ícones do
 *  chat: megafone = aviso, balão com onda = mensagem, câmera com
 *  espiral = foto, moldura com play = vídeo, nota = estudo,
 *  tridente = figurinha). */
function NotificationKindIcon({
  kind,
  className = "",
}: {
  kind: NotificationKind;
  className?: string;
}) {
  if (kind === "aviso") return <MegaphoneIcon className={className} />;
  if (kind === "mensagem") return <ChatBubbleIcon className={className} />;
  if (kind === "foto") return <CameraIcon className={className} />;
  if (kind === "video") return <VideoIcon className={className} />;
  if (kind === "estudo") return <MusicNoteIcon className={className} />;
  return <TridentIcon className={className} />;
}

function kindOf(item: NotificationItem): NotificationKind {
  return item.kind ?? "aviso";
}

/**
 * Selo do tipo: estudo usa laranja sólido com texto escuro (o mesmo do
 * cartão de estudo no chat — 5,67:1, igual ao .btn-sol), para identificar
 * na hora; os outros mantêm o selo discreto.
 */
function kindPillClassName(kind: NotificationKind): string {
  return kind === "estudo"
    ? "shrink-0 rounded-full bg-sol px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide text-tinta"
    : "shrink-0 rounded-full bg-lago/10 px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide text-lago";
}

function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return `${words[0][0] ?? "?"}${words.length > 1 ? words[words.length - 1][0] ?? "" : ""}`.toLocaleUpperCase("pt-BR");
}

/** Foto de quem enviou, com selo do tipo; aviso da administração ganha ícone. */
function NotificationAvatar({ item }: { item: NotificationItem }) {
  const kind = kindOf(item);
  const author = item.author;
  const src = author?.hasPortrait
    ? `/api/photo/${author.memberId}/portrait?v=${author.photoVersion}`
    : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = src !== null && failedSrc !== src;
  return (
    <span className="relative shrink-0" aria-hidden="true">
      <span
        className={`flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-[#0E2E3E]/15 font-extrabold ${
          showPhoto ? "bg-lago-100" : "bg-lago text-creme"
        }`}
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
        ) : author ? (
          <span className="text-sm leading-none">{initialsOf(author.displayName)}</span>
        ) : (
          <NotificationKindIcon kind={kind} className="h-5 w-5" />
        )}
      </span>
      <span
        className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white ${
          kind === "estudo" ? "bg-sol" : "bg-sol-100"
        }`}
      >
        <NotificationKindIcon
          kind={kind}
          className={`h-3.5 w-3.5 ${kind === "estudo" ? "text-tinta" : "text-lago"}`}
        />
      </span>
    </span>
  );
}

const POLL_MS = 30000;
/** Sino do cabeçalho: rede de segurança de 2 min (antes: 30 s). O sino
 * também atualiza por evento (bsp:notifications-changed, ex.: ao ler uma
 * conversa) e ao voltar à aba — o poll lento só cobre o que chegou sem
 * evento, como a notificação de estudo do painel do admin. */
const BELL_POLL_MS = 120000;

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

async function fetchNotifications(limit: number) {
  const response = await fetch(`/api/notifications?limit=${limit}`, { cache: "no-store" });
  if (!response.ok) throw new Error("notificações indisponíveis");
  return (await response.json()) as {
    notifications: NotificationItem[];
    unreadCount: number;
    isAdmin: boolean;
  };
}

async function postRead(url: string) {
  const response = await fetch(url, { method: "POST" });
  if (!response.ok) throw new Error("não foi possível marcar como lida");
}

/** Sino no cabeçalho (só para logados) com contador e lista rápida. */
export default function NotificationBell() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    // Aba oculta: pausa — o visibilitychange abaixo retoma ao voltar.
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    try {
      const data = await fetchNotifications(8);
      setItems(data.notifications);
      setUnread(data.unreadCount);
      setLoaded(true);
    } catch {
      // Sem selo se a API falhar (ex.: migration ainda não aplicada).
      setLoaded(false);
    }
  }, []);

  useEffect(() => {
    const kickoff = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, BELL_POLL_MS);
    const onChanged = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("bsp:notifications-changed", onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      window.removeEventListener("bsp:notifications-changed", onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markOne(item: NotificationItem) {
    if (item.readAt) return;
    setItems((current) =>
      current.map((entry) =>
        entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry,
      ),
    );
    setUnread((current) => Math.max(0, current - 1));
    try {
      await postRead(`/api/notifications/${item.id}/read`);
    } catch {
      refresh();
    }
  }

  async function markAll() {
    setItems((current) =>
      current.map((entry) => ({ ...entry, readAt: entry.readAt ?? new Date().toISOString() })),
    );
    setUnread(0);
    try {
      await postRead("/api/notifications/read-all");
      window.dispatchEvent(new Event("bsp:notifications-changed"));
    } catch {
      refresh();
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) refresh();
        }}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={
          unread > 0 ? `Notificações, ${unread} não lidas` : "Notificações"
        }
        className="relative flex h-11 w-11 items-center justify-center rounded-full border border-[#0E2E3E]/10 bg-white shadow-[0_8px_20px_rgba(14,46,62,0.12)] transition hover:-translate-y-0.5"
      >
        <BellIcon className="h-5 w-5 text-lago" />
        {loaded && unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-sol px-1 text-xs font-extrabold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="notification-panel absolute right-0 z-50 mt-3 w-[min(22rem,calc(100vw-2rem))] animate-fade overflow-hidden rounded-3xl border border-[#0E2E3E]/10 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
          <div className="notification-panel__head flex items-center justify-between gap-2 bg-lago px-4 py-3 text-creme">
            <p className="font-display text-lg leading-none">Notificações</p>
            <span className="flex shrink-0 items-center gap-2">
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAll}
                  className="rounded-full bg-creme/15 px-3 py-1 text-xs font-extrabold hover:bg-creme/25"
                >
                  <span className="notification-panel__mark-all-full">Marcar todas como lidas</span>
                  <span className="notification-panel__mark-all-short">Ler todas</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar notificações"
                className="notification-panel__close"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </span>
          </div>

          <div className="notification-panel__list max-h-[24rem] overflow-y-auto">
            {!loaded ? (
              <p className="p-4 text-sm font-semibold text-tinta/70">
                Não foi possível carregar agora. Tente de novo em instantes.
              </p>
            ) : items.length === 0 ? (
              <p className="p-4 text-sm font-semibold text-tinta/70">
                Nenhuma notificação por aqui ainda.
              </p>
            ) : (
              <ul>
                {items.map((item) => (
                  <li
                    key={item.id}
                    className={`border-b border-[#0E2E3E]/10 last:border-b-0 ${
                      kindOf(item) === "estudo" ? "border-l-4 border-l-sol" : ""
                    }`}
                  >
                    <Link
                      href={item.linkUrl ?? "/notificacoes"}
                      onClick={() => {
                        markOne(item);
                        setOpen(false);
                      }}
                      className={`block px-4 py-3 hover:bg-sol-100 ${item.readAt ? "" : "bg-sol-100/60"}`}
                    >
                      <span className="flex min-w-0 items-start gap-3">
                        <NotificationAvatar item={item} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className="min-w-0 flex-1 truncate font-extrabold">{item.title}</span>
                            <span className={kindPillClassName(kindOf(item))}>
                              {NOTIFICATION_KIND_LABEL[kindOf(item)]}
                            </span>
                          </span>
                          <span className="line-clamp-2 block text-sm text-tinta/75">{item.body}</span>
                          <span className="mt-0.5 block text-xs font-semibold text-tinta/50">
                            {formatWhen(item.createdAt)}
                            {!item.readAt ? " · não lida" : ""}
                          </span>
                        </span>
                        {!item.readAt && (
                          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-sol" aria-label="Não lida" />
                        )}
                      </span>
                    </Link>
                    {kindOf(item) === "estudo" && (
                      <div className={`px-4 pb-3 ${item.readAt ? "" : "bg-sol-100/60"}`}>
                        <Link
                          href={`/estudio?notificacao=${item.id}`}
                          onClick={() => {
                            markOne(item);
                            setOpen(false);
                          }}
                          className="inline-block rounded-full border border-lago/25 px-3 py-1.5 text-xs font-extrabold text-lago transition hover:bg-lago/5"
                        >
                          Abrir no estúdio
                        </Link>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/notificacoes"
            onClick={() => setOpen(false)}
            className="notification-panel__footer block border-t-2 border-[#0E2E3E]/10 px-4 py-3 text-center text-sm font-extrabold text-lago hover:bg-sol-100"
          >
            Ver todas as notificações
          </Link>
        </div>
      )}
    </div>
  );
}

/** Lista completa da página /notificacoes, com leitura individual e em lote. */
type NotificationFilter = "todas" | "mensagens" | "midia" | "estudos" | "avisos";

const NOTIFICATION_FILTERS: { id: NotificationFilter; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "mensagens", label: "Mensagens" },
  { id: "midia", label: "Fotos e vídeos" },
  { id: "estudos", label: "Estudos" },
  { id: "avisos", label: "Avisos" },
];

function matchesFilter(item: NotificationItem, filter: NotificationFilter) {
  const kind = kindOf(item);
  switch (filter) {
    case "mensagens":
      return kind === "mensagem" || kind === "figurinha";
    case "midia":
      return kind === "foto" || kind === "video";
    case "estudos":
      return kind === "estudo";
    case "avisos":
      return kind === "aviso";
    default:
      return true;
  }
}

export function NotificationList() {
  const [filter, setFilter] = useState<NotificationFilter>("todas");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await fetchNotifications(50);
    setItems(data.notifications);
    setUnread(data.unreadCount);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
        if (!cancelled) setError(null);
      } catch {
        if (!cancelled) setError("Não foi possível carregar as notificações.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      refresh().catch(() => undefined);
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  async function markOne(item: NotificationItem) {
    if (item.readAt) return;
    setItems((current) =>
      current.map((entry) =>
        entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry,
      ),
    );
    setUnread((current) => Math.max(0, current - 1));
    try {
      await postRead(`/api/notifications/${item.id}/read`);
      window.dispatchEvent(new Event("bsp:notifications-changed"));
    } catch {
      refresh().catch(() => undefined);
    }
  }

  async function markAll() {
    setItems((current) =>
      current.map((entry) => ({ ...entry, readAt: entry.readAt ?? new Date().toISOString() })),
    );
    setUnread(0);
    try {
      await postRead("/api/notifications/read-all");
      window.dispatchEvent(new Event("bsp:notifications-changed"));
    } catch {
      refresh().catch(() => undefined);
    }
  }

  if (loading) {
    return (
      <div className="rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-6 shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
        <p className="font-semibold text-tinta/70">Carregando notificações…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-6 shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
        <p className="font-bold text-sol-700">{error}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            refresh()
              .then(() => setError(null))
              .catch(() => setError("Não foi possível carregar as notificações."))
              .finally(() => setLoading(false));
          }}
          className="mt-3 rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-[2rem] border border-[#0E2E3E]/10 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0E2E3E]/10 p-5">
        <p className="font-semibold text-tinta/70">
          {unread > 0
            ? `${unread} ${unread === 1 ? "notificação não lida" : "notificações não lidas"}`
            : "Tudo lido por aqui."}
        </p>
        {unread > 0 && (
          <button
            type="button"
            onClick={markAll}
            className="rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme transition hover:-translate-y-0.5"
          >
            Marcar todas como lidas
          </button>
        )}
      </div>

      <div
        className="flex flex-wrap gap-2 border-b border-[#0E2E3E]/10 px-5 py-3"
        role="group"
        aria-label="Filtrar notificações por tipo"
      >
        {NOTIFICATION_FILTERS.map((option) => {
          const total = items.filter((item) => matchesFilter(item, option.id)).length;
          const active = filter === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setFilter(option.id)}
              aria-pressed={active}
              className={`rounded-full px-3.5 py-1.5 text-sm font-extrabold transition ${
                active
                  ? "bg-lago text-creme"
                  : "border border-[#0E2E3E]/20 bg-white hover:bg-sol-100"
              }`}
            >
              {option.label} · {total}
            </button>
          );
        })}
      </div>

      {items.filter((item) => matchesFilter(item, filter)).length === 0 ? (
        <p className="p-6 font-semibold text-tinta/70">
          {items.length === 0
            ? "Nenhuma notificação ainda. Avisos, estudos, fotos e vídeos aparecem aqui e no sino do cabeçalho. As mensagens de conversa chegam numa janelinha no canto inferior direito da tela."
            : "Nenhuma notificação desse tipo por aqui."}
        </p>
      ) : (
        <ul>
          {items
            .filter((item) => matchesFilter(item, filter))
            .map((item) => (
            <li
              key={item.id}
              className={`border-b border-[#0E2E3E]/10 p-5 last:border-b-0 ${
                item.readAt ? "" : "bg-sol-100/60"
              } ${kindOf(item) === "estudo" ? "border-l-4 border-l-sol" : ""}`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <NotificationAvatar item={item} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="min-w-0 font-extrabold">{item.title}</h3>
                    <span className={kindPillClassName(kindOf(item))}>
                      {NOTIFICATION_KIND_LABEL[kindOf(item)]}
                    </span>
                    {!item.readAt && (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sol" aria-label="Não lida" />
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[0.95rem] text-tinta/85">
                    {item.body}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-tinta/50">
                    {formatWhen(item.createdAt)}
                    {kindOf(item) === "aviso"
                      ? `${item.authorName ? ` · enviado por ${item.authorName}` : ""} · ${item.audienceLabel}`
                      : ""}
                  </p>
                  {item.linkUrl && (
                    <Link
                      href={item.linkUrl}
                      onClick={() => markOne(item)}
                      className="mt-2.5 inline-block rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition hover:-translate-y-0.5"
                    >
                      {kindOf(item) === "estudo"
                        ? "Abrir conversa e estudo"
                        : kindOf(item) === "foto"
                          ? "Ver foto na conversa"
                          : kindOf(item) === "video"
                            ? "Ver vídeo na conversa"
                            : "Abrir conversa"}
                    </Link>
                  )}
                  {kindOf(item) === "estudo" && (
                    <Link
                      href={`/estudio?notificacao=${item.id}`}
                      onClick={() => markOne(item)}
                      className="ml-2 mt-2.5 inline-block rounded-full border border-lago/25 px-4 py-2 text-sm font-extrabold text-lago transition hover:-translate-y-0.5 hover:bg-lago/5"
                    >
                      Abrir no estúdio
                    </Link>
                  )}
                </div>
                {!item.readAt && (
                  <button
                    type="button"
                    onClick={() => markOne(item)}
                    className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-xs font-extrabold hover:bg-sol-100"
                  >
                    Marcar como lida
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
