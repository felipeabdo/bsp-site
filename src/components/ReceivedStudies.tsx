"use client";

import { useEffect, useState } from "react";
import { CloseIcon, MailIcon } from "@/components/BspIcons";
import { instrumentForVoice } from "@/lib/music";

/**
 * Coleção de estudos recebidos, aberta pelo trilho direito do
 * estúdio ("Recebidos"). Junta as duas fontes que já existem:
 * estudos privados do painel do admin (music_assignments) e estudos
 * enviados na conversa (chat_arrangement_shares). Abrir um estudo
 * da lista leva à visualização somente leitura (StudyViewer) — a
 * coleção em si nunca edita nada.
 */

type ReceivedAssignment = {
  id: number;
  title: string;
  instrument: string;
  bpm: number;
  description: string | null;
  assignedByName: string | null;
  createdAt: string;
};

type ReceivedShare = {
  shareId: number;
  conversationId: number;
  title: string;
  bpm: number;
  senderName: string | null;
  createdAt: string;
  sections: number;
  voices: string[];
  sourceTitle: string | null;
};

type ReceivedItem = {
  key: string;
  href: string;
  title: string;
  senderName: string | null;
  createdAt: string;
  sourceLabel: string;
  detail: string;
  description: string | null;
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const data = (await response.json().catch(() => null)) as { error?: unknown } | T | null;
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string" && data.error
        ? data.error
        : "Não foi possível carregar os estudos recebidos.";
    throw new Error(message);
  }
  return data as T;
}

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function ReceivedStudies({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<ReceivedItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [assignmentsData, sharesData] = await Promise.all([
          fetchJson<{ assignments: ReceivedAssignment[] }>("/api/music/assignments?recebidos=1"),
          fetchJson<{ shares: ReceivedShare[] }>("/api/chat/arrangements"),
        ]);
        if (cancelled) return;
        const merged: ReceivedItem[] = [
          ...assignmentsData.assignments.map((row) => ({
            key: `assignment-${row.id}`,
            href: `/estudio?estudo=${row.id}`,
            title: row.title,
            senderName: row.assignedByName,
            createdAt: row.createdAt,
            sourceLabel: "Estudo privado",
            detail: `${instrumentForVoice(row.instrument)?.name ?? row.instrument} · ${row.bpm} BPM`,
            description: row.description,
          })),
          ...sharesData.shares.map((row) => ({
            key: `share-${row.shareId}`,
            href: `/estudio?compartilhamento=${row.shareId}`,
            title: row.title,
            senderName: row.senderName,
            createdAt: row.createdAt,
            sourceLabel: "Estudo enviado na conversa",
            detail: `${row.sections} ${row.sections === 1 ? "parte" : "partes"} · ${
              row.voices.join(", ") || "sem naipes"
            } · ${row.bpm} BPM`,
            description: row.sourceTitle ? `Da música “${row.sourceTitle}”.` : null,
          })),
        ].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
        setItems(merged);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Não foi possível carregar os estudos recebidos.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="studio-mixer-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Estudos recebidos"
        data-received-studies="true"
        className="studio-mixer-modal score-flow-modal-wide"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">
              <MailIcon className="mr-2 inline h-5 w-5 align-[-2px]" />
              Estudos recebidos
            </h4>
            <p className="text-xs leading-relaxed text-tinta/60">
              Quem mandou, quando e do que se trata. Abrir é só para ver: nada aqui altera o original — para editar, use
              “Usar este trecho” dentro da visualização.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar os estudos recebidos" className="btn btn-sol !px-3 !py-1.5 text-sm">
            <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
          </button>
        </div>

        {items === null && !error ? (
          <p className="mt-4 text-sm font-semibold text-tinta/60">Carregando estudos recebidos…</p>
        ) : error ? (
          <p role="alert" className="mt-4 rounded-2xl bg-sol-100 p-3 text-sm font-semibold text-sol-700">
            {error}
          </p>
        ) : !items || items.length === 0 ? (
          <p className="mt-4 rounded-3xl bg-areia p-4 text-sm font-semibold text-tinta/70">
            Nenhum estudo recebido ainda. Quando um administrador mandar um estudo para você, ele aparece aqui.
          </p>
        ) : (
          <ul className="mt-4 space-y-2" aria-label="Estudos recebidos">
            {(items ?? []).map((item) => (
              <li key={item.key} data-received-study={item.key} className="rounded-2xl bg-areia/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold uppercase tracking-wide text-sol-700">{item.sourceLabel}</p>
                    <p className="font-bold text-tinta">{item.title}</p>
                    <p className="text-xs font-semibold text-tinta/60">
                      enviado por {item.senderName ?? "—"} · {dateLabel(item.createdAt)}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-tinta/60">{item.detail}</p>
                    {item.description && <p className="mt-1 text-sm leading-relaxed text-tinta/75">{item.description}</p>}
                  </div>
                  <a href={item.href} className="btn btn-lago shrink-0 !px-3 !py-1.5 text-sm">
                    Abrir
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
