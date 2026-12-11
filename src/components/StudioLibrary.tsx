"use client";

import { useMemo, useState } from "react";
import { CloseIcon, PlayIcon, StopIcon } from "@/components/BspIcons";
import {
  libraryItemInstruments,
  libraryItemSizeLabel,
  type LibraryItem,
} from "@/lib/studio-library";

/**
 * Biblioteca local de trechos e padrões: lista o que foi salvo neste
 * aparelho, com busca, ouvir em loop, inserir na pauta/editor,
 * renomear, apagar e o caminho de enviar como exemplo. A biblioteca
 * é do aparelho — não sincroniza nem ocupa o servidor.
 */
export default function StudioLibrary({
  items,
  previewingId,
  preparingPreview,
  canSendPrivateDestination,
  insertHint,
  onClose,
  onPreview,
  onInsert,
  onSendToPerson,
  onSendPrivateDestination,
  onRename,
  onDelete,
}: {
  items: LibraryItem[];
  previewingId: string | null;
  preparingPreview: boolean;
  canSendPrivateDestination: boolean;
  insertHint: string;
  onClose: () => void;
  onPreview: (item: LibraryItem) => void;
  onInsert: (item: LibraryItem) => void;
  onSendToPerson: (item: LibraryItem) => void;
  onSendPrivateDestination: (item: LibraryItem) => void;
  onRename: (item: LibraryItem, name: string) => void;
  onDelete: (item: LibraryItem) => void;
}) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"todos" | "trecho" | "padrao">("todos");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return items.filter((item) => {
      if (kindFilter !== "todos" && item.kind !== kindFilter) return false;
      if (!term) return true;
      return `${item.name} ${libraryItemInstruments(item)} ${libraryItemSizeLabel(item)}`
        .toLocaleLowerCase("pt-BR")
        .includes(term);
    });
  }, [items, search, kindFilter]);

  return <div className="studio-mixer-backdrop" onClick={onClose}>
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Biblioteca de trechos e padrões"
      data-studio-library="true"
      className="studio-mixer-modal score-flow-modal-wide"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-display text-2xl text-lago">Biblioteca de trechos e padrões</h4>
          <p className="text-xs leading-relaxed text-tinta/60">
            Salvo <strong>neste aparelho</strong>, sem ocupar o servidor e sem sincronizar com outros aparelhos.
            Ouça em loop, insira na partitura ou mande como exemplo para um aluno.
          </p>
          <p className="mt-1 text-xs font-semibold text-tinta/60">{insertHint}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar a biblioteca" className="btn btn-sol !px-3 !py-1.5 text-sm">
          <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-full text-xs font-extrabold uppercase tracking-wide text-tinta/60 sm:basis-auto">
          Buscar na biblioteca
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nome, instrumento ou tamanho…"
            className="input mt-1 !py-2.5"
            data-library-search="true"
          />
        </label>
        <span className="inline-flex rounded-full bg-areia p-1" role="group" aria-label="Filtrar por tipo">
          {([["todos", "Todos"], ["trecho", "Trechos"], ["padrao", "Padrões"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kindFilter === value}
              onClick={() => setKindFilter(value)}
              className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-black ${kindFilter === value ? "bg-lago text-creme" : "text-tinta/70"}`}
            >{label}</button>
          ))}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="mt-4 rounded-3xl bg-areia p-4 text-sm font-semibold text-tinta/70">
          {items.length === 0
            ? "Nada salvo ainda. Selecione um trecho na pauta e aperte “Salvar trecho”, ou salve o padrão atual no editor de batidas."
            : "Nada com esse nome ou filtro. Limpe a busca para ver a biblioteca inteira."}
        </p>
      ) : (
        <ul className="mt-4 space-y-2" aria-label="Trechos e padrões salvos neste aparelho">
          {visible.map((item) => {
            const previewing = previewingId === item.id;
            const date = new Date(item.updatedAt).toLocaleDateString("pt-BR", {
              day: "2-digit", month: "2-digit", year: "numeric",
            });
            return <li
              key={item.id}
              data-library-item={item.id}
              data-library-kind={item.kind}
              className="rounded-3xl border border-tinta/10 bg-creme/70 p-3"
            >
              <div className="flex flex-wrap items-start gap-2">
                <span className={`chip shrink-0 ${item.kind === "trecho" ? "bg-lago text-creme" : "bg-sol text-creme"}`}>
                  {item.kind === "trecho" ? "Trecho" : "Padrão"}
                </span>
                <span className="min-w-0 flex-1">
                  {renamingId === item.id ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      <input
                        value={renameValue}
                        maxLength={80}
                        autoFocus
                        aria-label={`Novo nome de ${item.name}`}
                        data-library-rename-input="true"
                        onChange={(event) => setRenameValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && renameValue.trim()) {
                            onRename(item, renameValue.trim());
                            setRenamingId(null);
                          }
                          if (event.key === "Escape") setRenamingId(null);
                        }}
                        className="input min-w-0 flex-1 !py-2 text-sm"
                      />
                      <button
                        type="button"
                        disabled={!renameValue.trim()}
                        onClick={() => { onRename(item, renameValue.trim()); setRenamingId(null); }}
                        className="btn btn-sol !px-3 !py-2 text-xs font-extrabold disabled:opacity-40"
                      >Salvar nome</button>
                      <button type="button" onClick={() => setRenamingId(null)} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold">Cancelar</button>
                    </span>
                  ) : (
                    <span className="block truncate font-extrabold text-tinta" title={item.name}>{item.name}</span>
                  )}
                  <span className="block break-words text-xs font-semibold text-tinta/60">
                    {libraryItemInstruments(item)} · {libraryItemSizeLabel(item)} · {item.bpm} BPM · {item.timeSignature} · salvo em {date} neste aparelho
                  </span>
                </span>
              </div>
              {confirmDeleteId === item.id ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-sol-100 p-2.5" role="alert">
                  <span className="min-w-0 flex-1 text-xs font-extrabold text-sol-700">
                    Apagar “{item.name}” desta biblioteca? Sai só deste aparelho; a música atual não muda.
                  </span>
                  <button
                    type="button"
                    data-library-delete-confirm="true"
                    onClick={() => { onDelete(item); setConfirmDeleteId(null); }}
                    className="btn btn-sol !px-3 !py-2 text-xs font-extrabold"
                  >Apagar</button>
                  <button type="button" onClick={() => setConfirmDeleteId(null)} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold">Manter</button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-library-preview="true"
                    disabled={preparingPreview && !previewing}
                    aria-pressed={previewing}
                    onClick={() => onPreview(item)}
                    className={`btn !px-3 !py-2 text-xs font-extrabold disabled:opacity-40 ${previewing ? "btn-sol" : "btn-creme"}`}
                    title="Ouvir em loop sem sair do editor"
                  >
                    {previewing
                      ? <><StopIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Parar</>
                      : <><PlayIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Ouvir em loop</>}
                  </button>
                  <button
                    type="button"
                    data-library-insert="true"
                    onClick={() => onInsert(item)}
                    className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
                    title={item.kind === "trecho"
                      ? "Inserir na seleção da pauta (ou no início da parte), substituindo o destino. Ctrl+Z desfaz."
                      : "Carregar no editor de batidas da instância selecionada. Ctrl+Z desfaz."}
                  >{item.kind === "trecho" ? "Inserir na pauta" : "Carregar no editor"}</button>
                  <button
                    type="button"
                    data-library-send-person="true"
                    onClick={() => onSendToPerson(item)}
                    className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
                    title="Enviar como estudo privado para uma pessoa, na conversa de vocês"
                  >Enviar para uma pessoa</button>
                  {canSendPrivateDestination && (
                    <button
                      type="button"
                      data-library-send-private="true"
                      onClick={() => onSendPrivateDestination(item)}
                      className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
                      title="Abrir no destino Enviar estudo privado, pronto para escolher os alunos"
                    >Abrir p/ enviar aos alunos</button>
                  )}
                  <button
                    type="button"
                    data-library-rename="true"
                    onClick={() => { setRenamingId(item.id); setRenameValue(item.name); setConfirmDeleteId(null); }}
                    className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
                  >Renomear</button>
                  <button
                    type="button"
                    data-library-delete="true"
                    onClick={() => { setConfirmDeleteId(item.id); setRenamingId(null); }}
                    className="btn btn-creme !px-3 !py-2 text-xs font-extrabold text-sol-700"
                  >Apagar</button>
                </div>
              )}
            </li>;
          })}
        </ul>
      )}
    </div>
  </div>;
}
