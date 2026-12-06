"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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

/** Busca sem diferenciar acentos nem maiúsculas ("jessica" acha "Jéssica"). */
function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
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
function Avatar({ person, className = "h-11 w-11" }: { person: Person; className?: string }) {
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
        <span className="text-sm leading-none">{initialsOf(person.displayName)}</span>
      )}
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
  // Erros separados: falha nas conversas nunca esconde a busca de pessoas,
  // e falha nas pessoas nunca finge que não há ninguém cadastrado.
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Seletor de "Nova conversa": busca por nome + filtro por instrumento.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [instrumentFilter, setInstrumentFilter] = useState("all");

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
    // Carregamentos independentes: antes era Promise.all, então um erro na
    // lista de conversas descartava também as pessoas já carregadas e a
    // busca de nova conversa aparecia vazia mesmo com gente cadastrada.
    const [peopleResult, conversationsResult] = await Promise.allSettled([
      fetchJson<{ people: Person[] }>("/api/chat/people"),
      fetchJson<{ conversations: ConversationSummary[] }>("/api/chat/conversations"),
    ]);
    let loadedPeople: Person[] = [];
    if (peopleResult.status === "fulfilled") {
      loadedPeople = peopleResult.value.people;
      setPeople(loadedPeople);
      setPeopleError(null);
    } else {
      setPeopleError(
        peopleResult.reason instanceof Error
          ? peopleResult.reason.message
          : "Não foi possível carregar as pessoas.",
      );
    }
    if (conversationsResult.status === "fulfilled") {
      setConversations(conversationsResult.value.conversations);
      setConversationsError(null);
    } else {
      setConversationsError(
        conversationsResult.reason instanceof Error
          ? conversationsResult.reason.message
          : "Não foi possível carregar as conversas.",
      );
    }
    return loadedPeople;
  }, []);

  const openConversation = useCallback(
    async (person: Person, knownConversationId?: number) => {
      setPickerOpen(false);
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
        if (initialUserId && !initialOpenedRef.current) {
          initialOpenedRef.current = true;
          const person = loadedPeople.find((item) => item.id === initialUserId);
          if (person) await openConversation(person);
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
      // refreshLists não lança: cada lista guarda o próprio erro e o
      // próximo ciclo tenta de novo sem apagar o que já está na tela.
      await refreshLists();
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

  /** Conversas já existentes, filtráveis por nome ou naipe. */
  const visibleConversations = useMemo(() => {
    const term = normalizeText(search);
    if (!term) return conversations;
    return conversations.filter((conversation) => {
      if (!conversation.other) return false;
      return (
        normalizeText(conversation.other.displayName).includes(term) ||
        normalizeText(conversation.other.instrument ?? "").includes(term)
      );
    });
  }, [conversations, search]);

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
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-[2rem] border border-[#0E2E3E]/10 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] md:grid-cols-[20rem_minmax(0,1fr)]">
        {/* Lista de conversas / seletor de nova conversa */}
        <aside
          className={`min-w-0 max-w-full border-[#0E2E3E]/15 md:block md:border-r-2 ${threadOpen ? "hidden" : "block"}`}
          aria-label={pickerOpen ? "Nova conversa" : "Suas conversas"}
        >
          {pickerOpen ? (
            <div className="border-b-2 border-[#0E2E3E]/10 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
                >
                  ← Voltar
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
                  {loading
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
            <div className="border-b-2 border-[#0E2E3E]/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 font-display text-xl text-lago">Suas conversas</h2>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="shrink-0 rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white transition hover:-translate-y-0.5"
                >
                  + Nova conversa
                </button>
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

          <div className="max-h-[32rem] min-w-0 max-w-full overflow-x-hidden overflow-y-auto md:max-h-[36rem]">
            {loading ? (
              <p className="p-5 text-sm font-semibold text-tinta/70">Carregando conversas…</p>
            ) : pickerOpen && peopleError ? (
              <div className="p-5">
                <p className="text-sm font-bold text-sol-600">
                  Não foi possível carregar as pessoas. {peopleError}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    setLoading(true);
                    await refreshLists();
                    setLoading(false);
                  }}
                  className="mt-3 max-w-full rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme"
                >
                  Tentar de novo
                </button>
              </div>
            ) : !pickerOpen && conversationsError && conversations.length === 0 ? (
              <div className="p-5">
                <p className="text-sm font-bold text-sol-600">
                  Não foi possível carregar as conversas. {conversationsError}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    setLoading(true);
                    await refreshLists();
                    setLoading(false);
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
                    {people.length === 0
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
                    onClick={() => setPickerOpen(true)}
                    className="mt-3 max-w-full rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white"
                  >
                    + Nova conversa
                  </button>
                )}
              </div>
            ) : (
              <ul>
                {visibleConversations.map((conversation) => {
                  const person = conversation.other;
                  if (!person) return null;
                  const isActive = activePerson?.id === person.id;
                  return (
                    <li key={conversation.id}>
                      <button
                        type="button"
                        onClick={() => openConversation(person, conversation.id)}
                        aria-current={isActive ? "true" : undefined}
                        className={`flex w-full min-w-0 max-w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-sol-100 sm:px-4 ${
                          isActive ? "bg-sol-100" : ""
                        }`}
                      >
                        <Avatar person={person} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-extrabold">{person.displayName}</span>
                            {conversation.lastMessage && (
                              <span className="shrink-0 text-xs font-semibold text-tinta/60">
                                {formatWhen(conversation.lastMessage.createdAt)}
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs font-semibold text-tinta/60">
                            {personSubtitle(person)}
                          </span>
                          {conversation.lastMessage ? (
                            <span
                              className={`block truncate text-sm ${
                                conversation.unreadCount > 0 ? "font-extrabold" : "text-tinta/70"
                              }`}
                            >
                              {conversation.lastMessage.senderId === currentUserId ? "Você: " : ""}
                              {conversation.lastMessage.body}
                            </span>
                          ) : (
                            <span className="block truncate text-sm text-tinta/70">
                              Conversa iniciada. Mande a primeira mensagem!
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
          className={`min-h-[32rem] min-w-0 max-w-full flex-col md:flex md:min-h-[36rem] ${threadOpen ? "flex" : "hidden"}`}
          aria-label={activePerson ? `Conversa com ${activePerson.displayName}` : "Conversa"}
        >
          {activePerson ? (
            <>
              <header className="flex min-w-0 items-center gap-3 border-b-2 border-[#0E2E3E]/10 p-4">
                <button
                  type="button"
                  onClick={closeThread}
                  className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold md:hidden"
                >
                  ← Voltar
                </button>
                <Avatar person={activePerson} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{activePerson.displayName}</p>
                  <p className="truncate text-xs font-semibold text-tinta/60">
                    {personSubtitle(activePerson)}
                  </p>
                </div>
              </header>

              <div ref={scrollRef} className="min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto bg-creme/60 p-4">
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
                          className={`min-w-0 max-w-[85%] rounded-3xl px-4 py-2.5 sm:max-w-[75%] ${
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
                <div className="flex min-w-0 items-end gap-2">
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
                    className="min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-[0.95rem] font-semibold outline-none focus:border-lago"
                  />
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={sending || draft.trim().length === 0}
                    className="shrink-0 rounded-full bg-sol px-4 py-3 font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-40 sm:px-5"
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
                Toque em “Nova conversa” para buscar uma pessoa pelo nome ou pelo
                instrumento, ou escolha uma conversa na lista. As conversas são
                privadas: só vocês dois veem as mensagens.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
