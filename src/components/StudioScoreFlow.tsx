"use client";

import { useMemo, useState } from "react";
import { CloseIcon, PlusIcon } from "@/components/BspIcons";
import {
  BPM_DEFAULT,
  INSTRUMENTS,
  TIME_SIGNATURES,
  isValidTimeSignature,
  stepsPerBarFor,
  type Voice,
} from "@/lib/music";
import { KEY_SIGNATURES } from "@/lib/music-theory";

/**
 * Organização tipo Flat.io adaptada ao bloco (etapa 5):
 * fluxo de nova partitura (título → instrumentos por categoria com
 * busca e quantidade → configuração), lista de partituras organizada
 * e teclado embaixo da pauta para instrumentos melódicos.
 * Nada aqui escreve no servidor: criar/editar é local; salvar,
 * publicar ou enviar continua sendo o botão do destino.
 */

export type NewScoreConfig = {
  title: string;
  bpm: number;
  bars: number;
  keySignature: string;
  timeSignature: string;
  /** Anacruse em passos (semicolcheias); 0 = sem anacruse. */
  pickupSteps: number;
  /** Quantidade de instâncias por instrumento (repetidos viram Timbau 1, 2…). */
  counts: Partial<Record<Voice, number>>;
};

export type ScoreLibrarySong = {
  id: number;
  title: string;
  bpm: number;
  sections: number;
  bars: number;
  updatedAt: string;
};

/** Selo honesto do som de cada instrumento, como ele soa hoje. */
const SOUND_SEAL: Record<Voice, string> = {
  surdo: "gravação real do Felipe",
  surdo2: "gravação real do Felipe",
  dobra: "gravação CC0",
  martelo: "gravação CC0",
  repinique: "gravação CC0",
  timbau: "gravação real do Felipe",
  caixa: "síntese por enquanto",
  guira: "gravação real do Felipe",
  agogo: "gravação CC0",
  baixo: "gravação real nota a nota",
  guitarra: "gravação real nota a nota",
  metais: "gravação real nota a nota",
  piano: "gravação real do Felipe",
  teclado: "experimental provisório",
  madeiras: "experimental provisório",
  cordas: "experimental provisório",
  voz: "só pauta, sem som",
};

const CATEGORIES: { label: string; voices: Voice[] }[] = [
  { label: "Percussão do bloco", voices: ["surdo", "surdo2", "dobra", "martelo", "repinique", "timbau", "caixa", "guira", "agogo"] },
  { label: "Cordas", voices: ["baixo", "guitarra", "cordas"] },
  { label: "Sopros", voices: ["metais", "madeiras"] },
  { label: "Teclas", voices: ["piano", "teclado"] },
  { label: "Canto", voices: ["voz"] },
];

const PICKUP_OPTIONS = [
  { steps: 0, label: "Sem anacruse — começa no tempo 1" },
  { steps: 1, label: "1 passo · semicolcheia" },
  { steps: 2, label: "2 passos · colcheia" },
  { steps: 4, label: "4 passos · semínima (1 tempo)" },
  { steps: 8, label: "8 passos · mínima (2 tempos)" },
];

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function ModalShell({ label, onClose, children, wide = false }: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return <div className="studio-mixer-backdrop" onClick={onClose}>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-score-flow={label}
      className={`studio-mixer-modal ${wide ? "score-flow-modal-wide" : ""}`}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
    >
      {children}
    </div>
  </div>;
}

export function NewScoreWizard({ destinationLabel, destinationActionLabel, onClose, onCreate }: {
  destinationLabel: string;
  destinationActionLabel: string;
  onClose: () => void;
  onCreate: (config: NewScoreConfig) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState("");
  const [search, setSearch] = useState("");
  const [counts, setCounts] = useState<Partial<Record<Voice, number>>>({
    surdo: 1, timbau: 1, caixa: 1, guira: 1, baixo: 1, guitarra: 1, metais: 1,
  });
  const [bpm, setBpm] = useState(BPM_DEFAULT);
  const [bars, setBars] = useState(4);
  const [keySignature, setKeySignature] = useState("C");
  const [timeSignature, setTimeSignature] = useState("4/4");
  const [customTime, setCustomTime] = useState(false);
  const [customTop, setCustomTop] = useState(5);
  const [customBottom, setCustomBottom] = useState(8);
  const [pickupSteps, setPickupSteps] = useState(0);

  const effectiveTime = customTime ? `${customTop}/${customBottom}` : timeSignature;
  const timeValid = isValidTimeSignature(effectiveTime);
  const stepsPerBar = timeValid ? stepsPerBarFor(effectiveTime) : 16;
  const chosen = useMemo(
    () => INSTRUMENTS.filter((instrument) => (counts[instrument.id] ?? 0) > 0),
    [counts],
  );
  const totalInstruments = chosen.reduce((sum, instrument) => sum + (counts[instrument.id] ?? 0), 0);
  const term = normalizeSearch(search.trim());
  const visibleCategories = CATEGORIES.map((category) => ({
    ...category,
    instruments: category.voices
      .map((voice) => INSTRUMENTS.find((instrument) => instrument.id === voice)!)
      .filter((instrument) => !term
        || normalizeSearch(`${instrument.name} ${instrument.family} ${instrument.role}`).includes(term)),
  })).filter((category) => category.instruments.length > 0);

  function setCount(voice: Voice, next: number) {
    setCounts((previous) => ({ ...previous, [voice]: Math.min(8, Math.max(0, next)) }));
  }

  const canCreate = title.trim().length > 0 && totalInstruments > 0 && timeValid
    && pickupSteps < stepsPerBar;

  return <ModalShell label="Nova partitura" onClose={onClose} wide>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h4 className="font-display text-2xl text-lago">Nova partitura</h4>
        <p className="text-xs text-tinta/55">
          Destino: <strong>{destinationLabel}</strong>. Criar monta a partitura neste aparelho;
          nada vai ao servidor até você apertar “{destinationActionLabel}”.
        </p>
      </div>
      <button type="button" onClick={onClose} aria-label="Fechar nova partitura" className="btn btn-sol !px-3 !py-1.5 text-sm">
        <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
      </button>
    </div>

    <ol className="score-flow-steps mt-4" aria-label="Etapas da nova partitura">
      {["Título", "Instrumentos", "Configuração"].map((label, index) => {
        const number = (index + 1) as 1 | 2 | 3;
        return <li key={label}>
          <button
            type="button"
            aria-current={step === number ? "step" : undefined}
            onClick={() => setStep(number)}
            className={`score-flow-step ${step === number ? "score-flow-step-active" : ""}`}
          >
            <span aria-hidden="true">{number}</span> {label}
          </button>
        </li>;
      })}
    </ol>

    {step === 1 && <div className="mt-5">
      <label className="field-label" htmlFor="new-score-title">Título da partitura
        <input
          id="new-score-title"
          className="input mt-1"
          value={title}
          maxLength={100}
          autoFocus
          placeholder="Ex.: Santo Pecado — abertura"
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && title.trim()) setStep(2); }}
        />
      </label>
      <p className="mt-2 text-xs text-tinta/60">
        Depois você escolhe os instrumentos do bloco e a configuração. Dá para voltar e mudar tudo antes de criar.
      </p>
    </div>}

    {step === 2 && <div className="score-flow-instruments mt-5">
      <div className="min-w-0">
        <label className="field-label" htmlFor="new-score-search">Buscar instrumento
          <input
            id="new-score-search"
            type="search"
            className="input mt-1"
            value={search}
            placeholder="Ex.: timbau, metais, piano…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {visibleCategories.length === 0
          ? <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">Nenhum instrumento com esse nome. Limpe a busca para ver todos.</p>
          : visibleCategories.map((category) => <div key={category.label} className="mt-4">
              <h5 className="text-xs font-extrabold uppercase tracking-wider text-tinta/55">{category.label}</h5>
              <ul className="mt-2 space-y-2">
                {category.instruments.map((instrument) => {
                  const count = counts[instrument.id] ?? 0;
                  return <li key={instrument.id} className={`score-flow-instrument ${count > 0 ? "score-flow-instrument-chosen" : ""}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-extrabold text-tinta">{instrument.name}</span>
                      <span className="block truncate text-[11px] font-semibold text-tinta/55">
                        {instrument.family} · {SOUND_SEAL[instrument.id]}
                      </span>
                    </span>
                    <span className="score-flow-stepper" role="group" aria-label={`Quantidade de ${instrument.name}`}>
                      <button type="button" aria-label={`Tirar um ${instrument.name}`} disabled={count <= 0}
                        onClick={() => setCount(instrument.id, count - 1)}>−</button>
                      <strong aria-live="polite" aria-label={`${count} de ${instrument.name}`}>{count}</strong>
                      <button type="button" aria-label={`Adicionar um ${instrument.name}`} disabled={count >= 8}
                        onClick={() => setCount(instrument.id, count + 1)}>+</button>
                    </span>
                  </li>;
                })}
              </ul>
            </div>)}
      </div>
      <aside className="score-flow-chosen" aria-label="Sua partitura">
        <h5 className="font-display text-lg text-lago">Sua partitura</h5>
        <p className="truncate text-xs font-bold text-tinta/60">{title.trim() || "Sem título ainda"}</p>
        {chosen.length === 0
          ? <p className="mt-3 text-sm font-semibold text-tinta/60">Nenhum instrumento ainda. Use o + ao lado de um instrumento; repetir cria outra instância, tipo Timbau 1 e Timbau 2.</p>
          : <ul className="mt-3 space-y-1.5">
              {chosen.map((instrument) => <li key={instrument.id} className="flex items-center gap-2 text-sm font-bold text-tinta">
                <span className="min-w-0 flex-1 truncate">
                  {instrument.name}{(counts[instrument.id] ?? 0) > 1 ? ` × ${counts[instrument.id]}` : ""}
                </span>
                <button type="button" className="text-xs font-extrabold text-sol-700 underline"
                  aria-label={`Remover ${instrument.name} da partitura`}
                  onClick={() => setCount(instrument.id, 0)}>remover</button>
              </li>)}
            </ul>}
        <p className="mt-3 border-t border-tinta/10 pt-2 text-xs font-semibold text-tinta/60">
          {totalInstruments} {totalInstruments === 1 ? "pauta" : "pautas"} na primeira parte. As pautas nascem vazias, prontas para escrever.
        </p>
      </aside>
    </div>}

    {step === 3 && <div className="mt-5 grid gap-4 sm:grid-cols-2">
      <label className="field-label">Andamento · {bpm} BPM
        <input className="input mt-1" type="number" min={40} max={220} value={bpm}
          aria-label="Andamento em BPM"
          onChange={(event) => setBpm(Math.min(220, Math.max(40, Number(event.target.value) || BPM_DEFAULT)))} />
        <span className="mt-2 flex gap-1.5">
          {[72, 92, 112].map((preset) => <button key={preset} type="button" onClick={() => setBpm(preset)}
            className={`min-h-9 rounded-full px-3 py-1 text-xs font-black ${bpm === preset ? "bg-sol text-creme" : "bg-areia text-tinta"}`}>{preset} BPM</button>)}
        </span>
      </label>
      <label className="field-label">Compassos da primeira parte
        <input className="input mt-1" type="number" min={1} max={64} value={bars}
          aria-label="Número de compassos da primeira parte"
          onChange={(event) => setBars(Math.min(64, Math.max(1, Math.round(Number(event.target.value) || 1))))} />
        <span className="mt-1 block text-[11px] font-semibold text-tinta/55">Dá para adicionar partes e compassos depois, no editor.</span>
      </label>
      <label className="field-label">Armadura de tonalidade
        <select className="input mt-1" value={keySignature} aria-label="Armadura de tonalidade"
          onChange={(event) => setKeySignature(event.target.value)}>
          <optgroup label="Maiores">
            {KEY_SIGNATURES.filter((key) => !key.value.endsWith("m")).map((key) =>
              <option key={key.value} value={key.value}>{key.label}</option>)}
          </optgroup>
          <optgroup label="Menores">
            {KEY_SIGNATURES.filter((key) => key.value.endsWith("m")).map((key) =>
              <option key={key.value} value={key.value}>{key.label}</option>)}
          </optgroup>
        </select>
      </label>
      <div>
        <label className="field-label">Fórmula de compasso
          {!customTime
            ? <select className="input mt-1" value={timeSignature} aria-label="Fórmula de compasso"
                onChange={(event) => setTimeSignature(event.target.value)}>
                {TIME_SIGNATURES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            : <span className="mt-1 flex items-center gap-2">
                <input className="input !w-20" type="number" min={1} max={16} value={customTop}
                  aria-label="Unidade de compasso (número de cima)"
                  onChange={(event) => setCustomTop(Math.min(16, Math.max(1, Math.round(Number(event.target.value) || 1))))} />
                <span aria-hidden="true" className="font-black text-tinta/60">/</span>
                <select className="input !w-24" value={customBottom} aria-label="Unidade de tempo (número de baixo)"
                  onChange={(event) => setCustomBottom(Number(event.target.value))}>
                  {[2, 4, 8, 16].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </span>}
        </label>
        <label className="mt-2 flex min-h-9 items-center gap-2 text-xs font-extrabold text-tinta/70">
          <input type="checkbox" checked={customTime} onChange={(event) => setCustomTime(event.target.checked)} />
          Fórmula personalizável
        </label>
        {!timeValid && <p role="alert" className="text-xs font-bold text-sol-700">Fórmula inválida: use 1 a 16 sobre 2, 4, 8 ou 16.</p>}
      </div>
      <label className="field-label sm:col-span-2">Anacruse (compasso de entrada incompleto)
        <select className="input mt-1" value={pickupSteps} aria-label="Anacruse"
          onChange={(event) => setPickupSteps(Number(event.target.value))}>
          {PICKUP_OPTIONS.map((option) => <option key={option.steps} value={option.steps}
            disabled={option.steps >= stepsPerBar}>{option.label}</option>)}
        </select>
        <span className="mt-1 block text-[11px] font-semibold text-tinta/55">
          A anacruse fica escrita na pauta e sai na exportação MusicXML. Por enquanto a reprodução
          segue em compassos de 16 passos, sem deslocar o início.
        </span>
      </label>
      <div className="rounded-2xl bg-areia p-3 text-sm font-semibold text-tinta/75 sm:col-span-2" aria-label="Resumo da nova partitura">
        <strong className="text-tinta">{title.trim() || "Sem título"}</strong> · {totalInstruments}{" "}
        {totalInstruments === 1 ? "pauta" : "pautas"} ({chosen.map((instrument) =>
          `${instrument.name}${(counts[instrument.id] ?? 0) > 1 ? ` ×${counts[instrument.id]}` : ""}`).join(", ") || "nenhum instrumento"})
        {" "}· {bpm} BPM · {bars} {bars === 1 ? "compasso" : "compassos"} ·{" "}
        {KEY_SIGNATURES.find((key) => key.value === keySignature)?.label ?? keySignature} · {effectiveTime}
        {pickupSteps > 0 ? ` · anacruse de ${pickupSteps} ${pickupSteps === 1 ? "passo" : "passos"}` : ""}
      </div>
    </div>}

    <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-tinta/10 pt-4">
      {step > 1 && <button type="button" className="btn btn-creme"
        onClick={() => setStep((step - 1) as 1 | 2)}>Voltar</button>}
      <span className="flex-1" />
      {step === 1 && <button type="button" className="btn btn-sol" disabled={!title.trim()}
        onClick={() => setStep(2)}>Escolher instrumentos</button>}
      {step === 2 && <button type="button" className="btn btn-sol" disabled={totalInstruments === 0}
        onClick={() => setStep(3)}>Configurar</button>}
      {step === 3 && <button type="button" className="btn btn-sol" disabled={!canCreate}
        onClick={() => onCreate({
          title: title.trim(), bpm, bars, keySignature,
          timeSignature: effectiveTime, pickupSteps, counts,
        })}>
        <PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Criar partitura
      </button>}
    </div>
    {step === 3 && !canCreate && <p className="mt-2 text-right text-xs font-bold text-sol-700">
      {!title.trim() ? "Dê um título na etapa 1." : totalInstruments === 0 ? "Escolha ao menos um instrumento na etapa 2." : "Confira a fórmula e a anacruse."}
    </p>}
  </ModalShell>;
}

function formatUpdated(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" })
    + " · " + date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Lista de partituras salvas (busca, filtro, ordenação, abrir, duplicar,
 *  apagar, enviar e atualizar) sem o invólucro de diálogo: a mesma lista
 *  é usada no diálogo "Minhas partituras" e inline na tela de entrada
 *  do estúdio. */
export function ScoreLibraryList({ songs, loading, selectedSongId, draftTitle, duplicatingId,
  onOpen, onDuplicate, onDelete, onShare, onRefresh, onDraftOpen }: {
  songs: ScoreLibrarySong[];
  loading: boolean;
  selectedSongId: number | null;
  /** Título do rascunho local ainda não salvo; null quando não há. */
  draftTitle: string | null;
  duplicatingId: number | null;
  onOpen: (songId: number) => void;
  onDuplicate: (songId: number) => void;
  onDelete: (songId: number) => void;
  onShare: (songId: number) => void;
  onRefresh: () => void;
  /** Ação do botão do rascunho local ("Continuar editando"). */
  onDraftOpen: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"todas" | "aberta" | "salvas">("todas");
  const [sort, setSort] = useState<"atualizadas" | "nome">("atualizadas");
  const term = normalizeSearch(search.trim());
  const visible = songs
    .filter((song) => !term || normalizeSearch(song.title).includes(term))
    .filter((song) => filter === "todas"
      || (filter === "aberta" ? song.id === selectedSongId : song.id !== selectedSongId))
    .sort((a, b) => sort === "nome"
      ? a.title.localeCompare(b.title, "pt-BR")
      : b.updatedAt.localeCompare(a.updatedAt));

  return <>
    <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
      <label className="field-label">Buscar
        <input type="search" className="input mt-1" value={search} placeholder="Nome da partitura…"
          aria-label="Buscar partitura pelo nome" onChange={(event) => setSearch(event.target.value)} />
      </label>
      <label className="field-label">Mostrar
        <select className="input mt-1" value={filter} aria-label="Filtrar partituras"
          onChange={(event) => setFilter(event.target.value as typeof filter)}>
          <option value="todas">Todas</option>
          <option value="aberta">Aberta agora</option>
          <option value="salvas">Salvas (não abertas)</option>
        </select>
      </label>
      <label className="field-label">Ordenar
        <select className="input mt-1" value={sort} aria-label="Ordenar partituras"
          onChange={(event) => setSort(event.target.value as typeof sort)}>
          <option value="atualizadas">Mais recentes</option>
          <option value="nome">Nome (A–Z)</option>
        </select>
      </label>
    </div>

    <div className="score-library mt-4" role="table" aria-label="Lista de partituras">
      <div className="score-library-head" role="row">
        <span role="columnheader">Nome</span>
        <span role="columnheader">Atualizado</span>
        <span role="columnheader">Status</span>
        <span role="columnheader" className="text-right">Ações</span>
      </div>
      {draftTitle && filter !== "salvas" && (!term || normalizeSearch(draftTitle).includes(term)) && (
        <div className="score-library-row score-library-row-open" role="row" data-score-library-draft="true">
          <span className="min-w-0" role="cell">
            <span className="block truncate text-sm font-extrabold text-tinta">{draftTitle}</span>
            <span className="block text-[11px] font-semibold text-tinta/55">neste aparelho</span>
          </span>
          <span className="text-xs font-semibold text-tinta/60" role="cell">agora</span>
          <span role="cell"><span className="chip bg-sol-100 text-sol-700">Rascunho local · não salvo</span></span>
          <span className="flex flex-wrap justify-end gap-1.5" role="cell">
            <button type="button" className="btn btn-sol !px-3 !py-1.5 text-xs font-extrabold" onClick={onDraftOpen}>Continuar editando</button>
          </span>
        </div>
      )}
      {loading
        ? <p className="p-4 text-sm font-semibold text-tinta/60">Carregando suas partituras…</p>
        : visible.length === 0
          ? <p className="p-4 text-sm font-semibold text-tinta/60">
              {songs.length === 0
                ? "Nenhuma composição salva ainda. Crie uma nova e salve quando estiver pronta."
                : "Nenhuma partitura com essa busca ou filtro."}
            </p>
          : visible.map((song) => {
              const open = song.id === selectedSongId;
              return <div key={song.id} role="row" data-score-library-song={song.id}
                className={`score-library-row ${open ? "score-library-row-open" : ""}`}>
                <span className="min-w-0" role="cell">
                  <span className="block truncate text-sm font-extrabold text-tinta">{song.title}</span>
                  <span className="block text-[11px] font-semibold text-tinta/55">
                    {song.bpm} BPM · {song.sections} {song.sections === 1 ? "parte" : "partes"} · {song.bars} {song.bars === 1 ? "compasso" : "compassos"}
                  </span>
                </span>
                <span className="text-xs font-semibold text-tinta/60" role="cell">{formatUpdated(song.updatedAt)}</span>
                <span role="cell">
                  <span className={`chip ${open ? "bg-lago text-creme" : "bg-areia text-tinta/70"}`}>
                    {open ? "Aberta agora" : "Salva"}
                  </span>
                </span>
                <span className="flex flex-wrap justify-end gap-1.5" role="cell">
                  <button type="button" className="btn btn-sol !px-3 !py-1.5 text-xs font-extrabold"
                    onClick={() => onOpen(song.id)}>{open ? "Voltar a ela" : "Abrir"}</button>
                  <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs font-extrabold"
                    disabled={duplicatingId !== null} onClick={() => onDuplicate(song.id)}>
                    {duplicatingId === song.id ? "Duplicando…" : "Duplicar"}
                  </button>
                  <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs font-extrabold"
                    onClick={() => onShare(song.id)}>Enviar</button>
                  <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs font-extrabold text-sol-700"
                    aria-label={`Apagar ${song.title}`} onClick={() => onDelete(song.id)}>Apagar</button>
                </span>
              </div>;
            })}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] font-semibold text-tinta/55">
        {visible.length} de {songs.length} {songs.length === 1 ? "partitura salva" : "partituras salvas"}.
      </p>
      <button type="button" className="text-xs font-extrabold text-lago underline" onClick={onRefresh}>
        Atualizar lista
      </button>
    </div>
  </>;
}

export function ScoreLibrary({ songs, loading, selectedSongId, draftTitle, duplicatingId,
  onClose, onNew, onOpen, onDuplicate, onDelete, onShare, onRefresh }: {
  songs: ScoreLibrarySong[];
  loading: boolean;
  selectedSongId: number | null;
  /** Título do rascunho local ainda não salvo; null quando não há. */
  draftTitle: string | null;
  duplicatingId: number | null;
  onClose: () => void;
  onNew: () => void;
  onOpen: (songId: number) => void;
  onDuplicate: (songId: number) => void;
  onDelete: (songId: number) => void;
  onShare: (songId: number) => void;
  onRefresh: () => void;
}) {
  return <ModalShell label="Minhas partituras" onClose={onClose} wide>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h4 className="font-display text-2xl text-lago">Minhas partituras</h4>
        <p className="text-xs text-tinta/55">Composições salvas na sua conta, separadas dos instrumentos públicos. Abrir, duplicar e apagar só acontecem quando você aperta.</p>
      </div>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={onNew} className="btn btn-sol !px-3 !py-1.5 text-sm">
          <PlusIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Nova partitura
        </button>
        <button type="button" onClick={onClose} aria-label="Fechar minhas partituras" className="btn btn-creme !px-3 !py-1.5 text-sm">
          <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
        </button>
      </span>
    </div>

    <ScoreLibraryList
      songs={songs}
      loading={loading}
      selectedSongId={selectedSongId}
      draftTitle={draftTitle}
      duplicatingId={duplicatingId}
      onOpen={onOpen}
      onDuplicate={onDuplicate}
      onDelete={onDelete}
      onShare={onShare}
      onRefresh={onRefresh}
      onDraftOpen={onClose}
    />
  </ModalShell>;
}


const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const NOTE_LABELS_PT: Record<string, string> = {
  C: "Dó", "C#": "Dó sustenido", Db: "Ré bemol", D: "Ré", "D#": "Ré sustenido",
  Eb: "Mi bemol", E: "Mi", F: "Fá", "F#": "Fá sustenido", Gb: "Sol bemol",
  G: "Sol", "G#": "Sol sustenido", Ab: "Lá bemol", A: "Lá", "A#": "Lá sustenido",
  Bb: "Si bemol", B: "Si",
};
const BLACK_OFFSETS = new Set([1, 3, 6, 8, 10]);
const DEFAULT_BASE_MIDI: Partial<Record<Voice, number>> = {
  baixo: 36, guitarra: 48, metais: 60, piano: 48, teclado: 60, madeiras: 60, cordas: 48,
};

export function midiNoteName(midi: number, preferFlat: boolean) {
  const names = preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

/**
 * Teclado embaixo da pauta (como no Flat): tocar uma tecla escreve a
 * nota no passo selecionado, no valor atual da barra de escrita, e
 * toca o som real do instrumento. Recolhível; percussão não usa.
 */
export function MelodicKeyboard({ voice, label, positionLabel, currentNote, preferFlat, onWriteNote }: {
  voice: Voice;
  label: string;
  positionLabel: string;
  currentNote: string;
  preferFlat: boolean;
  onWriteNote: (note: string, midi: number) => void;
}) {
  const [open, setOpen] = useState(true);
  const [baseMidi, setBaseMidi] = useState(DEFAULT_BASE_MIDI[voice] ?? 60);
  const [lastMidi, setLastMidi] = useState<number | null>(null);
  const keys = Array.from({ length: 25 }, (_, index) => baseMidi + index);
  const whiteKeys = keys.filter((midi) => !BLACK_OFFSETS.has(midi % 12));
  const whiteIndex = new Map(whiteKeys.map((midi, index) => [midi, index]));

  return <section className="melodic-keyboard mt-3" aria-label={`Teclado de ${label}`} data-melodic-keyboard={voice}>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}
        className="btn btn-creme !px-3 !py-1.5 text-xs font-extrabold">
        {open ? "Recolher teclado" : "Mostrar teclado"}
      </button>
      <span className="text-xs font-extrabold text-lago">Teclado · {label}</span>
      <span className="text-[11px] font-semibold text-tinta/55">{positionLabel}</span>
      {open && <span className="ml-auto flex items-center gap-1.5" role="group" aria-label="Oitava do teclado">
        <button type="button" className="score-flow-stepper-button" aria-label="Oitava abaixo"
          disabled={baseMidi <= 24} onClick={() => setBaseMidi((current) => Math.max(24, current - 12))}>−</button>
        <span className="text-[11px] font-extrabold text-tinta/60">
          {midiNoteName(baseMidi, preferFlat)}–{midiNoteName(baseMidi + 24, preferFlat)}
        </span>
        <button type="button" className="score-flow-stepper-button" aria-label="Oitava acima"
          disabled={baseMidi >= 84} onClick={() => setBaseMidi((current) => Math.min(84, current + 12))}>+</button>
      </span>}
    </div>
    {open && <>
      <div className="melodic-keyboard-keys" role="group" aria-label={`Teclas de ${label}: tocar escreve a nota no passo selecionado`}>
        {keys.map((midi) => {
          const black = BLACK_OFFSETS.has(midi % 12);
          const name = midiNoteName(midi, preferFlat);
          const written = currentNote === name;
          const active = lastMidi === midi;
          const left = black
            ? `${((whiteIndex.get(midi - 1) ?? 0) + 1) * (100 / whiteKeys.length)}%`
            : `${(whiteIndex.get(midi) ?? 0) * (100 / whiteKeys.length)}%`;
          return <button
            key={midi}
            type="button"
            data-keyboard-note={name}
            aria-label={`Escrever ${NOTE_LABELS_PT[name.replace(/-?\d+$/, "")] ?? name} ${Math.floor(midi / 12) - 1} em ${label}`}
            aria-pressed={written}
            title={name}
            className={`melodic-key ${black ? "melodic-key-black" : "melodic-key-white"} ${written ? "melodic-key-written" : ""} ${active ? "melodic-key-active" : ""}`}
            style={black
              ? { left, width: `${100 / whiteKeys.length * 0.62}%` }
              : { left, width: `${100 / whiteKeys.length}%` }}
            onClick={() => { setLastMidi(midi); onWriteNote(name, midi); }}
          >
            {!black && midi % 12 === 0 && <span aria-hidden="true">{name}</span>}
          </button>;
        })}
      </div>
      <p className="mt-1.5 text-[11px] font-semibold text-tinta/55">
        Toque uma tecla para escrever no passo selecionado, no valor da barra de escrita, e ouvir o som de {label}.
        O cursor avança para o próximo passo. A pauta melódica segue de 1 compasso repetindo, por enquanto.
      </p>
    </>}
  </section>;
}
