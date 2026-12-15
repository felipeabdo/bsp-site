"use client";

import { useCallback, useEffect, useState } from "react";

type Pending = {
  id: number;
  memberId: string;
  firstName: string;
  lastName: string;
  stageName: string | null;
  email: string | null;
  instrument: string | null;
  category: string;
  joinYear: number;
  phone: string | null;
  whatsapp: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  createdAt: string;
};

const CATEGORY_LABEL: Record<string, string> = {
  fundador: "Fundador(a)",
  atual: "Formação atual",
  ex: "Já passou pelo bloco",
};

/** Lista de cadastros aguardando aprovação, só visível para o admin. */
export default function PendingApprovals() {
  const [list, setList] = useState<Pending[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/approvals");
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Não foi possível carregar os cadastros pendentes.");
      setList(j.pending ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível carregar os cadastros pendentes.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: number, action: "aprovar" | "recusar") {
    setBusy(id);
    setError("");
    try {
      const res = await fetch("/api/admin/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: id, action }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Não foi possível atualizar o cadastro.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar o cadastro.");
    } finally {
      setBusy(null);
    }
  }

  if (!list || list.length === 0) return null;

  return (
    <article className="mb-4 rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10">
      <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-700">
        Cadastros aguardando aprovação · {list.length}
      </p>
      <p className="mt-1 text-sm text-tinta/70">
        Quem se cadastrou só entra no site depois que você aprovar. Recusar também barra o acesso.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">
          {error}
        </p>
      )}
      <ul className="mt-4 grid gap-3">
        {list.map((p) => (
          <li key={p.id} className="rounded-2xl bg-areia p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-xl text-lago">
                {p.firstName} {p.lastName}
                {p.stageName ? <span className="text-base text-tinta/70"> ({p.stageName})</span> : null}
              </p>
              <p className="font-display text-lg text-lago">{p.memberId}</p>
            </div>
            <dl className="mt-2 grid gap-1 text-sm text-tinta sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Instrumento</dt>
                <dd className="font-bold">{p.instrument || "Não informado"}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Relação com o bloco</dt>
                <dd className="font-bold">
                  {CATEGORY_LABEL[p.category] ?? p.category} · desde {p.joinYear}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">E-mail</dt>
                <dd className="font-bold break-all">{p.email || "Não informado"}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Telefone</dt>
                <dd className="font-bold">{p.phone || "Não informado"}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Cidade</dt>
                <dd className="font-bold">
                  {[p.city, p.state].filter(Boolean).join(" / ") || "Não informada"}
                  {p.country && p.country !== "BR" ? ` (${p.country})` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Cadastrado em</dt>
                <dd className="font-bold">{new Date(p.createdAt).toLocaleDateString("pt-BR")}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-sol"
                disabled={busy === p.id}
                onClick={() => void decide(p.id, "aprovar")}
              >
                {busy === p.id ? "Salvando…" : "Aprovar"}
              </button>
              <button
                type="button"
                className="btn btn-ghost !text-tinta"
                disabled={busy === p.id}
                onClick={() => void decide(p.id, "recusar")}
              >
                Recusar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}
