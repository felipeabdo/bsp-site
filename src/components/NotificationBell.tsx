"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

export type NotificationItem = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  authorName: string | null;
  createdAt: string;
  readAt: string | null;
};

const POLL_MS = 30000;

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
    const timer = window.setInterval(refresh, POLL_MS);
    const onChanged = () => refresh();
    window.addEventListener("bsp:notifications-changed", onChanged);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      window.removeEventListener("bsp:notifications-changed", onChanged);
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
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="h-5 w-5 text-lago"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" />
          <path d="M10 20a2.2 2.2 0 0 0 4 0" />
        </svg>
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
                  <li key={item.id} className="border-b border-[#0E2E3E]/10 last:border-b-0">
                    <Link
                      href="/notificacoes"
                      onClick={() => {
                        markOne(item);
                        setOpen(false);
                      }}
                      className={`block px-4 py-3 hover:bg-sol-100 ${item.readAt ? "" : "bg-sol-100/60"}`}
                    >
                      <span className="flex items-start gap-2">
                        {!item.readAt && (
                          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-sol" aria-label="Não lida" />
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-extrabold">{item.title}</span>
                          <span className="line-clamp-2 block text-sm text-tinta/75">{item.body}</span>
                          <span className="mt-0.5 block text-xs font-semibold text-tinta/50">
                            {formatWhen(item.createdAt)}
                            {item.authorName ? ` · ${item.authorName}` : ""}
                          </span>
                        </span>
                      </span>
                    </Link>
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
export function NotificationList() {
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
    const timer = window.setInterval(() => refresh().catch(() => undefined), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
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
        <p className="font-bold text-sol-600">{error}</p>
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

      {items.length === 0 ? (
        <p className="p-6 font-semibold text-tinta/70">
          Nenhuma notificação ainda. Quando a administração enviar um aviso para você,
          ele aparece aqui e no sino do cabeçalho.
        </p>
      ) : (
        <ul>
          {items.map((item) => (
            <li
              key={item.id}
              className={`border-b border-[#0E2E3E]/10 p-5 last:border-b-0 ${
                item.readAt ? "" : "bg-sol-100/60"
              }`}
            >
              <div className="flex items-start gap-3">
                {!item.readAt && (
                  <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-sol" aria-label="Não lida" />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-extrabold">{item.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[0.95rem] text-tinta/85">
                    {item.body}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-tinta/50">
                    {formatWhen(item.createdAt)}
                    {item.authorName ? ` · enviado por ${item.authorName}` : ""} ·{" "}
                    {item.audienceLabel}
                  </p>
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
