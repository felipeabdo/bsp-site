"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MemberImage } from "@/components/silhouettes";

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

type ChatMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  createdAt: string;
  readAt: string | null;
};

type ConversationSummary = {
  id: number;
  other: Person | null;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  updatedAt: string;
};

const CATEGORY_LABEL: Record<string, string> = {
  fundador: "Fundador(a)",
  atual: "Integrante atual",
  ex: "Ex-integrante",
};

const POLL_MS = 5000;
const BODY_MAX = 2000;

function personSubtitle(person: Person) {
  const parts = [person.instrument, CATEGORY_LABEL[person.category] ?? person.category];
  return parts.filter(Boolean).join(" · ");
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

function Avatar({ person, className = "h-11 w-11" }: { person: Person; className?: string }) {
  return (
    <span
      className={`relative block shrink-0 overflow-hidden rounded-full border border-[#0E2E3E]/15 bg-lago-100 ${className}`}
      aria-hidden="true"
    >
      <MemberImage member={person} kind="portrait" className="block h-full w-full object-cover object-center" />
    </span>
  );
}

export default function ChatPanel({
  currentUserId,
  initialUserId,
}: {
  currentUserId: number;
  initialUserId?: number | null;
}) {
  const [people, setPeople] = useState<Person[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [activePerson, setActivePerson] = useState<Person | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);
  const activeIdRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialOpenedRef = useRef(false);

  const refreshLists = useCallback(async () => {
    const [peopleData, conversationsData] = await Promise.all([
      fetchJson<{ people: Person[] }>("/api/chat/people"),
      fetchJson<{ conversations: ConversationSummary[] }>("/api/chat/conversations"),
    ]);
    setPeople(peopleData.people);
    setConversations(conversationsData.conversations);
    return peopleData.people;
  }, []);

  const openConversation = useCallback(
    async (person: Person, knownConversationId?: number) => {
      setThreadError(null);
      setSendError(null);
      setActivePerson(person);
      setMessages([]);
      messagesRef.current = [];
      setThreadLoading(true);
      try {
        let conversationId = knownConversationId ?? null;
        if (!conversationId) {
          const created = await fetchJson<{ conversationId: number; other: Person }>(
            "/api/chat/conversations",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: person.id }),
            },
          );
          conversationId = created.conversationId;
        }
        setActiveConversationId(conversationId);
        activeIdRef.current = conversationId;
        const data = await fetchJson<{ messages: ChatMessage[] }>(
          `/api/chat/conversations/${conversationId}/messages`,
        );
        if (activeIdRef.current !== conversationId) return;
        setMessages(data.messages);
        messagesRef.current = data.messages;
        // O histórico lido limpa o selo do cabeçalho e os contadores da lista.
        window.dispatchEvent(new Event("bsp:chat-changed"));
        refreshLists().catch(() => undefined);
      } catch (error) {
        setThreadError(error instanceof Error ? error.message : "Não foi possível abrir a conversa.");
      } finally {
        setThreadLoading(false);
      }
    },
    [refreshLists],
  );

  // Carga inicial (+ abertura direta via /conversas?com=<id>).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loadedPeople = await refreshLists();
        if (cancelled) return;
        setListError(null);
        if (initialUserId && !initialOpenedRef.current) {
          initialOpenedRef.current = true;
          const person = loadedPeople.find((item) => item.id === initialUserId);
          if (person) await openConversation(person);
        }
      } catch (error) {
        if (!cancelled) {
          setListError(
            error instanceof Error ? error.message : "Não foi possível carregar as conversas.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialUserId, openConversation, refreshLists]);

  // Polling: lista a cada 5s e mensagens novas da conversa aberta.
  useEffect(() => {
    const timer = window.setInterval(async () => {
      try {
        await refreshLists();
        setListError(null);
      } catch {
        // Mantém o que já está na tela; o próximo ciclo tenta de novo.
      }
      const conversationId = activeIdRef.current;
      if (!conversationId) return;
      const last = messagesRef.current[messagesRef.current.length - 1];
      try {
        const data = await fetchJson<{ messages: ChatMessage[] }>(
          `/api/chat/conversations/${conversationId}/messages${last ? `?afterId=${last.id}` : ""}`,
        );
        if (activeIdRef.current !== conversationId || data.messages.length === 0) return;
        const known = new Set(messagesRef.current.map((message) => message.id));
        const fresh = data.messages.filter((message) => !known.has(message.id));
        if (fresh.length === 0) return;
        const merged = [...messagesRef.current, ...fresh];
        messagesRef.current = merged;
        setMessages(merged);
        window.dispatchEvent(new Event("bsp:chat-changed"));
      } catch {
        // Silencioso no polling; erros aparecem ao abrir/enviar.
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshLists]);

  // Rola para a última mensagem quando o histórico muda.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, activeConversationId]);

  const conversationByPerson = useMemo(() => {
    const map = new Map<number, ConversationSummary>();
    for (const conversation of conversations) {
      if (conversation.other) map.set(conversation.other.id, conversation);
    }
    return map;
  }, [conversations]);

  const visiblePeople = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = term
      ? people.filter(
          (person) =>
            person.displayName.toLowerCase().includes(term) ||
            (person.instrument ?? "").toLowerCase().includes(term),
        )
      : people;
    // Conversas recentes primeiro (na ordem da lista), depois o restante A–Z.
    const recentIds = conversations
      .map((conversation) => conversation.other?.id)
      .filter((id): id is number => typeof id === "number");
    const rank = new Map(recentIds.map((id, index) => [id, index]));
    return [...filtered].sort((a, b) => {
      const rankA = rank.get(a.id);
      const rankB = rank.get(b.id);
      if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
      if (rankA !== undefined) return -1;
      if (rankB !== undefined) return 1;
      return a.displayName.localeCompare(b.displayName, "pt-BR");
    });
  }, [people, conversations, search]);

  async function sendMessage() {
    const text = draft.trim();
    if (!text || !activeConversationId || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const data = await fetchJson<{ message: ChatMessage }>(
        `/api/chat/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: text }),
        },
      );
      if (!messagesRef.current.some((message) => message.id === data.message.id)) {
        const merged = [...messagesRef.current, data.message];
        messagesRef.current = merged;
        setMessages(merged);
      }
      setDraft("");
      refreshLists().catch(() => undefined);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
    } finally {
      setSending(false);
    }
  }

  function closeThread() {
    setActiveConversationId(null);
    activeIdRef.current = null;
    setActivePerson(null);
    setMessages([]);
    messagesRef.current = [];
  }

  const threadOpen = activePerson !== null;

  return (
    <div className="overflow-hidden rounded-[2rem] border border-[#0E2E3E]/10 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
      <div className="grid md:grid-cols-[20rem_1fr]">
        {/* Lista de pessoas / conversas */}
        <aside
          className={`border-[#0E2E3E]/15 md:block md:border-r-2 ${threadOpen ? "hidden" : "block"}`}
          aria-label="Pessoas e conversas"
        >
          <div className="border-b-2 border-[#0E2E3E]/10 p-4">
            <label className="sr-only" htmlFor="chat-search">
              Buscar pessoa
            </label>
            <input
              id="chat-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nome ou naipe…"
              className="w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-sm font-semibold outline-none focus:border-lago"
            />
          </div>

          <div className="max-h-[32rem] overflow-y-auto md:max-h-[36rem]">
            {loading ? (
              <p className="p-5 text-sm font-semibold text-tinta/70">Carregando conversas…</p>
            ) : listError ? (
              <div className="p-5">
                <p className="text-sm font-bold text-sol-600">{listError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    refreshLists()
                      .then(() => setListError(null))
                      .catch((error: unknown) =>
                        setListError(error instanceof Error ? error.message : "Erro ao carregar."),
                      )
                      .finally(() => setLoading(false));
                  }}
                  className="mt-3 rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Tentar de novo
                </button>
              </div>
            ) : visiblePeople.length === 0 ? (
              <p className="p-5 text-sm font-semibold text-tinta/70">
                {search.trim()
                  ? "Ninguém encontrado com esse nome ou naipe."
                  : "Ainda não há outras pessoas cadastradas para conversar."}
              </p>
            ) : (
              <ul>
                {visiblePeople.map((person) => {
                  const conversation = conversationByPerson.get(person.id);
                  const isActive = activePerson?.id === person.id;
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        onClick={() => openConversation(person, conversation?.id)}
                        aria-current={isActive ? "true" : undefined}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-sol-100 ${
                          isActive ? "bg-sol-100" : ""
                        }`}
                      >
                        <Avatar person={person} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-extrabold">{person.displayName}</span>
                            {conversation?.lastMessage && (
                              <span className="shrink-0 text-xs font-semibold text-tinta/60">
                                {formatWhen(conversation.lastMessage.createdAt)}
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs font-semibold text-tinta/60">
                            {personSubtitle(person)}
                          </span>
                          {conversation?.lastMessage && (
                            <span
                              className={`block truncate text-sm ${
                                conversation.unreadCount > 0 ? "font-extrabold" : "text-tinta/70"
                              }`}
                            >
                              {conversation.lastMessage.senderId === currentUserId ? "Você: " : ""}
                              {conversation.lastMessage.body}
                            </span>
                          )}
                        </span>
                        {conversation && conversation.unreadCount > 0 && (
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
          className={`min-h-[32rem] flex-col md:flex md:min-h-[36rem] ${threadOpen ? "flex" : "hidden"}`}
          aria-label={activePerson ? `Conversa com ${activePerson.displayName}` : "Conversa"}
        >
          {activePerson ? (
            <>
              <header className="flex items-center gap-3 border-b-2 border-[#0E2E3E]/10 p-4">
                <button
                  type="button"
                  onClick={closeThread}
                  className="rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold md:hidden"
                >
                  ← Voltar
                </button>
                <Avatar person={activePerson} className="h-10 w-10" />
                <div className="min-w-0">
                  <p className="truncate font-extrabold">{activePerson.displayName}</p>
                  <p className="truncate text-xs font-semibold text-tinta/60">
                    {personSubtitle(activePerson)}
                  </p>
                </div>
              </header>

              <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-creme/60 p-4">
                {threadLoading ? (
                  <p className="text-sm font-semibold text-tinta/70">Carregando mensagens…</p>
                ) : threadError ? (
                  <p className="text-sm font-bold text-sol-600">{threadError}</p>
                ) : messages.length === 0 ? (
                  <p className="mx-auto max-w-sm rounded-3xl bg-white p-4 text-center text-sm font-semibold text-tinta/70">
                    Nenhuma mensagem ainda. Mande um olá para {activePerson.displayName}!
                  </p>
                ) : (
                  messages.map((message) => {
                    const mine = message.senderId === currentUserId;
                    return (
                      <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[85%] rounded-3xl px-4 py-2.5 sm:max-w-[75%] ${
                            mine
                              ? "rounded-br-md bg-lago text-creme"
                              : "rounded-bl-md border border-[#0E2E3E]/12 bg-white"
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words text-[0.95rem] leading-snug">
                            {message.body}
                          </p>
                          <p
                            className={`mt-1 text-right text-[0.7rem] font-semibold ${
                              mine ? "text-creme/70" : "text-tinta/50"
                            }`}
                          >
                            {formatWhen(message.createdAt)}
                            {mine && message.readAt ? " · lida" : ""}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t-2 border-[#0E2E3E]/10 p-3 sm:p-4">
                {sendError && <p className="mb-2 text-sm font-bold text-sol-600">{sendError}</p>}
                <div className="flex items-end gap-2">
                  <label className="sr-only" htmlFor="chat-draft">
                    Mensagem para {activePerson.displayName}
                  </label>
                  <textarea
                    id="chat-draft"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value.slice(0, BODY_MAX))}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        sendMessage();
                      }
                    }}
                    rows={2}
                    placeholder="Escreva sua mensagem… (Enter envia)"
                    className="min-h-11 flex-1 resize-none rounded-3xl border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-[0.95rem] font-semibold outline-none focus:border-lago"
                  />
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={sending || draft.trim().length === 0}
                    className="shrink-0 rounded-full bg-sol px-5 py-3 font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-40"
                  >
                    {sending ? "Enviando…" : "Enviar"}
                  </button>
                </div>
                <p className="mt-1.5 text-right text-xs font-semibold text-tinta/50">
                  {draft.length}/{BODY_MAX}
                </p>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center">
              <p className="max-w-sm font-semibold text-tinta/70">
                Escolha uma pessoa na lista para começar ou continuar uma conversa.
                As conversas são privadas: só vocês dois veem as mensagens.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
