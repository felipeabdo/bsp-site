"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Person = {
  id: number;
  displayName: string;
  category: string;
  instrument: string | null;
};

type SentNotification = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  createdAt: string;
  recipientCount: number;
  readCount: number;
};

type AudienceType = "all" | "category" | "instrument" | "users";

const CATEGORY_OPTIONS = [
  { value: "fundador", label: "Fundadores" },
  { value: "atual", label: "Integrantes atuais" },
  { value: "ex", label: "Ex-integrantes" },
] as const;

const CATEGORY_LABEL: Record<string, string> = {
  fundador: "Fundador(a)",
  atual: "Integrante atual",
  ex: "Ex-integrante",
};

const TITLE_MAX = 120;
const BODY_MAX = 2500;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Algo deu errado. Tente de novo.");
  return data;
}

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * Área da administração para compor e enviar notificações.
 * Só é renderizada para admin e o servidor barra qualquer envio de não-admin.
 */
export default function AdminNotifications() {
  const [people, setPeople] = useState<Person[]>([]);
  const [sent, setSent] = useState<SentNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audienceType, setAudienceType] = useState<AudienceType>("all");
  const [category, setCategory] = useState<string>("atual");
  const [instrument, setInstrument] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [peopleSearch, setPeopleSearch] = useState("");

  const [preview, setPreview] = useState<{ count: number; label: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const refreshSent = useCallback(async () => {
    const data = await fetchJson<{ sent: SentNotification[] }>("/api/notifications/sent");
    setSent(data.sent);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [peopleData] = await Promise.all([
          fetchJson<{ people: Person[] }>("/api/chat/people"),
          refreshSent(),
        ]);
        if (cancelled) return;
        setPeople(peopleData.people);
        const instruments = [
          ...new Set(
            peopleData.people
              .map((person) => person.instrument)
              .filter((value): value is string => Boolean(value)),
          ),
        ].sort((a, b) => a.localeCompare(b, "pt-BR"));
        if (instruments.length > 0) setInstrument((current) => current || instruments[0]);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "Não foi possível carregar a área admin.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshSent]);

  const instruments = useMemo(
    () =>
      [
        ...new Set(
          people
            .map((person) => person.instrument)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [people],
  );

  const audience = useMemo(() => {
    switch (audienceType) {
      case "category":
        return { type: "category", category };
      case "instrument":
        return { type: "instrument", instrument };
      case "users":
        return { type: "users", userIds: selectedIds };
      default:
        return { type: "all" };
    }
  }, [audienceType, category, instrument, selectedIds]);

  const audienceReady =
    audienceType === "all" ||
    audienceType === "category" ||
    (audienceType === "instrument" && instrument.length > 0) ||
    (audienceType === "users" && selectedIds.length > 0);

  // Prévia de quantas pessoas receberiam (resolvida no servidor).
  useEffect(() => {
    if (loading || loadError) return;
    if (!audienceReady) {
      const clear = window.setTimeout(() => { setPreview(null); setPreviewError(null); }, 0);
      return () => window.clearTimeout(clear);
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const data = await fetchJson<{ recipientCount: number; audienceLabel: string }>(
          "/api/notifications/preview",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audience }),
          },
        );
        if (cancelled) return;
        setPreview({ count: data.recipientCount, label: data.audienceLabel });
        setPreviewError(null);
      } catch (error) {
        if (cancelled) return;
        setPreview(null);
        setPreviewError(error instanceof Error ? error.message : "Não foi possível conferir o público.");
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [audience, audienceReady, loading, loadError]);

  const visiblePeople = useMemo(() => {
    const term = peopleSearch.trim().toLowerCase();
    if (!term) return people;
    return people.filter(
      (person) =>
        person.displayName.toLowerCase().includes(term) ||
        (person.instrument ?? "").toLowerCase().includes(term),
    );
  }, [people, peopleSearch]);

  function togglePerson(id: number) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  const canSend =
    !sending &&
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    audienceReady &&
    preview !== null &&
    preview.count > 0;

  async function send() {
    if (!canSend) return;
    setSending(true);
    setSendError(null);
    setSuccess(null);
    try {
      const data = await fetchJson<{ recipientCount: number; audienceLabel: string }>(
        "/api/notifications",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: title.trim(), body: body.trim(), audience }),
        },
      );
      setSuccess(
        `Notificação enviada para ${data.recipientCount} ${
          data.recipientCount === 1 ? "pessoa" : "pessoas"
        } (${data.audienceLabel}).`,
      );
      setTitle("");
      setBody("");
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      refreshSent().catch(() => undefined);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Não foi possível enviar a notificação.");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-6 shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
        <p className="font-semibold text-tinta/70">Carregando área da administração…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-6 shadow-[0_16px_40px_rgba(14,46,62,0.12)]">
        <p className="font-bold text-sol-600">{loadError}</p>
      </div>
    );
  }

  const radioClass = (active: boolean) =>
    `cursor-pointer rounded-full border px-4 py-2 text-sm font-extrabold transition ${
      active
        ? "border-lago bg-lago text-creme shadow-[0_10px_24px_rgba(40,121,159,0.24)]"
        : "border-[#0E2E3E]/20 bg-white hover:bg-sol-100"
    }`;

  return (
    <div className="space-y-6">
      <section
        className="rounded-[2rem] border border-[#0E2E3E]/10 bg-white p-5 shadow-[0_16px_40px_rgba(14,46,62,0.12)] sm:p-6"
        aria-label="Enviar notificação"
      >
        <h2 className="font-display text-2xl text-lago">Enviar notificação</h2>
        <p className="mt-1 text-sm font-semibold text-tinta/70">
          Área da administração. A notificação aparece no sino e na página de
          notificações de cada destinatário. Você não recebe a própria notificação.
        </p>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="notification-title" className="font-extrabold">
              Título
            </label>
            <input
              id="notification-title"
              type="text"
              value={title}
              maxLength={TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ex.: Ensaio de sábado confirmado"
              className="mt-1.5 w-full rounded-3xl border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 font-semibold outline-none focus:border-lago"
            />
            <p className="mt-1 text-right text-xs font-semibold text-tinta/50">
              {title.length}/{TITLE_MAX}
            </p>
          </div>

          <div>
            <label htmlFor="notification-body" className="font-extrabold">
              Mensagem
            </label>
            <textarea
              id="notification-body"
              value={body}
              maxLength={BODY_MAX}
              rows={4}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Escreva o aviso com calma: o que, quando e onde."
              className="mt-1.5 w-full resize-y rounded-3xl border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 font-semibold outline-none focus:border-lago"
            />
            <p className="mt-1 text-right text-xs font-semibold text-tinta/50">
              {body.length}/{BODY_MAX}
            </p>
          </div>

          <fieldset>
            <legend className="font-extrabold">Enviar para</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={radioClass(audienceType === "all")} onClick={() => setAudienceType("all")}>
                Todas as pessoas
              </button>
              <button type="button" className={radioClass(audienceType === "category")} onClick={() => setAudienceType("category")}>
                Categoria
              </button>
              <button type="button" className={radioClass(audienceType === "instrument")} onClick={() => setAudienceType("instrument")}>
                Naipe
              </button>
              <button type="button" className={radioClass(audienceType === "users")} onClick={() => setAudienceType("users")}>
                Pessoas selecionadas
              </button>
            </div>

            {audienceType === "all" && (
              <p className="mt-3 text-sm font-semibold text-tinta/70">
                Todas as pessoas cadastradas, incluindo ex-integrantes (perfis de
                exemplo ficam de fora).
              </p>
            )}

            {audienceType === "category" && (
              <div className="mt-3 flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={radioClass(category === option.value)}
                    onClick={() => setCategory(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}

            {audienceType === "instrument" &&
              (instruments.length === 0 ? (
                <p className="mt-3 text-sm font-semibold text-tinta/70">
                  Nenhum naipe cadastrado ainda nas outras pessoas.
                </p>
              ) : (
                <div className="mt-3">
                  <label htmlFor="notification-instrument" className="sr-only">
                    Naipe
                  </label>
                  <select
                    id="notification-instrument"
                    value={instrument}
                    onChange={(event) => setInstrument(event.target.value)}
                    className="w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 font-semibold outline-none focus:border-lago sm:w-auto"
                  >
                    {instruments.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              ))}

            {audienceType === "users" && (
              <div className="mt-3">
                <label className="sr-only" htmlFor="notification-people-search">
                  Buscar pessoa
                </label>
                <input
                  id="notification-people-search"
                  type="search"
                  value={peopleSearch}
                  onChange={(event) => setPeopleSearch(event.target.value)}
                  placeholder="Buscar por nome ou naipe…"
                  className="w-full rounded-full border border-[#0E2E3E]/20 bg-creme px-4 py-2.5 text-sm font-semibold outline-none focus:border-lago"
                />
                <p className="mt-2 text-sm font-semibold text-tinta/70">
                  {selectedIds.length === 0
                    ? "Nenhuma pessoa selecionada. Marque uma ou várias:"
                    : `${selectedIds.length} ${selectedIds.length === 1 ? "pessoa selecionada" : "pessoas selecionadas"}.`}
                </p>
                <ul className="mt-2 max-h-64 overflow-y-auto rounded-3xl border border-[#0E2E3E]/12">
                  {visiblePeople.length === 0 ? (
                    <li className="p-4 text-sm font-semibold text-tinta/70">
                      Ninguém encontrado.
                    </li>
                  ) : (
                    visiblePeople.map((person) => {
                      const checked = selectedIds.includes(person.id);
                      return (
                        <li key={person.id} className="border-b border-[#0E2E3E]/10 last:border-b-0">
                          <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sol-100">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePerson(person.id)}
                              className="h-5 w-5 accent-[#0E2E3E]"
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-extrabold">{person.displayName}</span>
                              <span className="block truncate text-xs font-semibold text-tinta/60">
                                {[person.instrument, CATEGORY_LABEL[person.category] ?? person.category]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            )}
          </fieldset>

          <div
            className="rounded-3xl bg-creme px-4 py-3 text-sm font-bold"
            aria-live="polite"
          >
            {previewError ? (
              <span className="text-sol-600">{previewError}</span>
            ) : !audienceReady ? (
              "Escolha o público para ver quantas pessoas receberiam."
            ) : preview === null ? (
              "Conferindo quantas pessoas receberiam…"
            ) : preview.count === 0 ? (
              <span className="text-sol-600">
                Nenhuma pessoa se encaixa nessa audiência ({preview.label}).
              </span>
            ) : (
              <>
                Vai para {preview.count} {preview.count === 1 ? "pessoa" : "pessoas"} ·{" "}
                {preview.label}
              </>
            )}
          </div>

          {sendError && <p className="font-bold text-sol-600">{sendError}</p>}
          {success && (
            <p className="rounded-3xl bg-lago-100 px-4 py-3 font-bold text-lago" role="status">
              {success}
            </p>
          )}

          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            className="w-full rounded-full bg-sol px-6 py-3.5 font-extrabold text-white transition enabled:hover:-translate-y-0.5 disabled:opacity-40 sm:w-auto"
          >
            {sending
              ? "Enviando…"
              : preview && preview.count > 0
                ? `Enviar para ${preview.count} ${preview.count === 1 ? "pessoa" : "pessoas"}`
                : "Enviar notificação"}
          </button>
        </div>
      </section>

      <section
        className="overflow-hidden rounded-[2rem] border border-[#0E2E3E]/10 bg-white shadow-[0_16px_40px_rgba(14,46,62,0.12)]"
        aria-label="Notificações enviadas"
      >
        <h2 className="border-b-2 border-[#0E2E3E]/10 p-5 font-display text-2xl text-lago">
          Envios recentes
        </h2>
        {sent.length === 0 ? (
          <p className="p-5 font-semibold text-tinta/70">
            Nenhuma notificação enviada ainda.
          </p>
        ) : (
          <ul>
            {sent.map((item) => (
              <li key={item.id} className="border-b border-[#0E2E3E]/10 p-5 last:border-b-0">
                <p className="font-extrabold">{item.title}</p>
                <p className="mt-1 line-clamp-2 text-sm text-tinta/75">{item.body}</p>
                <p className="mt-2 text-xs font-semibold text-tinta/50">
                  {formatWhen(item.createdAt)} · {item.audienceLabel} ·{" "}
                  {item.recipientCount} {item.recipientCount === 1 ? "destinatário" : "destinatários"} ·{" "}
                  {item.readCount} {item.readCount === 1 ? "leitura" : "leituras"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
