"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import type { BeatSteps, InstrumentComposition, NotationMark, NoteTechnique, StaffClef, Subdivision } from "@/lib/music";
import { PERCUSSION_VOICES, TIME_SIGNATURES, cellIsBeatStart, cellStepLabel, hasWrittenStaff } from "@/lib/music";
import { KEY_SIGNATURES } from "@/lib/music-theory";
import { CloseIcon, TieIcon } from "@/components/BspIcons";
import TimbauStaffEditor from "@/components/TimbauStaffEditor";
import { writingDurationSteps, type WritingTool } from "@/components/NotationTools";

type Props = {
  instrument: string;
  composition: InstrumentComposition;
  onChange: <K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) => void;
  /** Passo em reprodução (cursor), -1 quando parado. */
  currentStep?: number;
  selectedStep?: number;
  onSelectStep?: (step: number) => void;
  /** Patch de clave/formula: grava na composicao (salva junto). */
  onMeta?: (patch: { trebleClef?: StaffClef; bassClef?: StaffClef; timeSignature?: string }) => void;
  /** Padrao da grade (percussao): 0 = silencio, > 0 = toque no passo. */
  gridPattern?: number[] | null;
  gridScrapeSteps?: number[] | null;
  /** Copia o padrao da grade para a pauta (clave de percussao). */
  onImportGrid?: () => void;
  /** Substitui a composição inteira (pauta própria do Timbau). */
  onReplaceComposition?: (next: InstrumentComposition) => void;
  /** Visão de partitura empilhada: só a pauta, sem controles de edição. */
  compact?: boolean;
  /** Subdivisão do naipe (16 = semicolcheia, 32 = fusa): a pauta
   *  genérica/melódica tem 16 ou 32 colunas; a do Timbau é por ticks. */
  subdivision?: Subdivision;
  /** Trecho da pauta do Timbau selecionado para o editor de batidas. */
  timbauSelection?: { startTick: number; steps: BeatSteps } | null;
  onTimbauSelectionChange?: (selection: { startTick: number; steps: BeatSteps } | null) => void;
  onSendTimbauSelectionToBeatEditor?: (selection: { startTick: number; steps: BeatSteps }) => void;
  /** Carrega o trecho da pauta no editor de batidas (inverso do
   *  "Importar ritmo da grade"). Na percussão genérica é o compasso
   *  inteiro; na melódica, o pentagrama escolhido (a conversão é por
   *  pentagrama e só o ritmo vai para a grade). */
  onSendStaffToGrid?: (staff?: "treble" | "bass") => void;
  /** Seleção do trecho da partitura (copiar/colar/apagar/loop), em
   *  ticks absolutos da parte. Na pauta genérica/melódica, que guarda
   *  1 compasso repetindo, o trecho aparece em cada repetição. */
  scoreSelection?: { startTick: number; endTick: number } | null;
  writingTool?: WritingTool;
  onAccidentalChange?: (accidental: string) => void;
  onAuditionNote?: (step: number, note: string, staff: "treble" | "bass" | "percussion") => void;
  onWriteRest?: (step: number, staff: "treble" | "bass" | "percussion") => void;
  onApplyWriting?: (step: number, staff: "treble" | "bass" | "percussion") => void;
  barCount?: number;
  /** Rótulo do compasso exibido no topo da pauta (ex.: "Compasso 2
   *  de 2"). Sem ele, vale o rótulo padrão do `barCount`. */
  barLabel?: string;
  timbauBrushDuration?: number;
  onTimbauBrushDurationChange?: (durationTicks: number) => void;
  timbauBrushSound?: string;
  onTimbauBrushSoundChange?: (sound: string) => void;
};

export const TECHNIQUE_OPTIONS: Record<string, { value: NoteTechnique; label: string; symbol: string; hint: string }[]> = {
  baixo: [
    { value: "none", label: "Normal", symbol: "", hint: "dedilhado comum" },
    { value: "ghost", label: "Ghost note", symbol: "×", hint: "nota fantasma gravada, percussiva e curta" },
    { value: "muted", label: "Abafado (muted)", symbol: "⊖", hint: "staccato gravado, som seco" },
    { value: "hammer", label: "Hammer-on", symbol: "h", hint: "liga subindo sem novo ataque" },
    { value: "pulloff", label: "Pull-off", symbol: "p", hint: "liga descendo sem novo ataque" },
    { value: "slide", label: "Slide", symbol: "/", hint: "desliza da nota anterior" },
    { value: "bend", label: "Bend", symbol: "b", hint: "estica a corda até o alvo escolhido" },
    { value: "vibrato", label: "Vibrato", symbol: "~", hint: "oscila a altura depois do ataque" },
    { value: "accent", label: "Acento", symbol: ">", hint: "ataque forte (camada forte gravada)" },
    { value: "staccato", label: "Staccato", symbol: "·", hint: "curto e destacado" },
  ],
  guitarra: [
    { value: "none", label: "Normal", symbol: "", hint: "palhetada comum" },
    { value: "bend", label: "Bend", symbol: "b", hint: "estica a corda até o alvo escolhido e volta" },
    { value: "vibrato", label: "Vibrato", symbol: "~", hint: "oscila a altura depois do ataque" },
    { value: "slide", label: "Slide", symbol: "/", hint: "desliza da nota anterior" },
    { value: "hammer", label: "Hammer-on", symbol: "h", hint: "gravação real de hammer-on" },
    { value: "pulloff", label: "Pull-off", symbol: "p", hint: "liga descendo sem nova palhetada" },
    { value: "muted", label: "Abafado (palm/staccato)", symbol: "⊖", hint: "staccato gravado, som seco" },
    { value: "strum", label: "Rasgueado (strum)", symbol: "⇓", hint: "notas do acorde em cascata" },
    { value: "accent", label: "Acento", symbol: ">", hint: "ataque forte (camada forte gravada)" },
    { value: "staccato", label: "Staccato", symbol: "·", hint: "curto e destacado" },
  ],
  metais: [
    { value: "none", label: "Normal", symbol: "", hint: "ataque comum da seção" },
    { value: "accent", label: "Acento", symbol: ">", hint: "stab forte (camada forte gravada)" },
    { value: "staccato", label: "Staccato", symbol: "·", hint: "curto e destacado" },
    { value: "vibrato", label: "Vibrato", symbol: "~", hint: "oscila a altura depois do ataque" },
    { value: "slide", label: "Glissando (slide)", symbol: "/", hint: "desliza da nota anterior" },
  ],
};
const DYNAMIC_LABELS = ["", "pp", "p", "mf", "f", "ff"];
const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL_LABEL: Record<string, string> = { natural: "♮ natural", sharp: "♯ sustenido", flat: "♭ bemol", doubleSharp: "𝄪 dobrado sustenido", doubleFlat: "𝄫 dobrado bemol" };
const ACCIDENTAL: Record<string, string> = { natural: "", sharp: "#", flat: "b", doubleSharp: "##", doubleFlat: "bb" };
const CLEF_META: Record<StaffClef, { glyph: string; label: string; name: string }> = {
  treble: { glyph: "𝄞", label: "SOL", name: "sol" },
  bass: { glyph: "𝄢", label: "FÁ", name: "fá" },
  alto: { glyph: "𝄡", label: "DÓ · ALTO", name: "dó alto" },
  tenor: { glyph: "𝄡", label: "DÓ · TENOR", name: "dó tenor" },
  percussion: { glyph: "", label: "PERCUSSÃO", name: "percussão" },
};
const CLEF_OPTIONS: { value: StaffClef; label: string }[] = [
  { value: "treble", label: "Sol" },
  { value: "bass", label: "Fá" },
  { value: "alto", label: "Dó · alto" },
  { value: "tenor", label: "Dó · tenor" },
  { value: "percussion", label: "Percussão" },
];
const BOTTOM_NOTE: Record<StaffClef, { letter: string; octave: number }> = {
  treble: { letter: "E", octave: 4 },
  bass: { letter: "G", octave: 2 },
  alto: { letter: "F", octave: 3 },
  tenor: { letter: "D", octave: 3 },
  // Linha de baixo = Fá 3, para a linha do meio ser Dó 4: o toque
  // antigo (C4) continua no meio, e clicar acima/abaixo escreve
  // alturas diferentes de verdade na pauta de percussão.
  percussion: { letter: "F", octave: 3 },
};
const STAFF_TOP = 58;
const STAFF_BOTTOM = 98;
const STAFF_STEP = 5;
const SVG_HEIGHT = 152;
const STEP_WIDTH = 62;
const BASE_LEFT = 86;

function noteForPosition(clef: StaffClef, position: number, accidental: string) {
  // Na clave de percussão a posição também é altura: linha do meio
  // = C4, acima soa mais agudo e abaixo mais grave (o som real do
  // instrumento é transposto a partir da gravação; ver music-preview).
  const base = BOTTOM_NOTE[clef];
  const startIndex = base.octave * 7 + LETTERS.indexOf(base.letter);
  const absolute = startIndex + position;
  const octave = Math.floor(absolute / 7);
  const letter = LETTERS[((absolute % 7) + 7) % 7];
  return `${letter}${ACCIDENTAL[accidental] ?? ""}${octave}`;
}

function positionForNote(clef: StaffClef, note: string) {
  const match = /^([A-G])([#b]{0,2})(-?\d{1,2})$/i.exec(note || "");
  if (!match) return null;
  const base = BOTTOM_NOTE[clef];
  const absolute = Number(match[3]) * 7 + LETTERS.indexOf(match[1].toUpperCase());
  const startIndex = base.octave * 7 + LETTERS.indexOf(base.letter);
  return absolute - startIndex;
}

/** Posição (0–8, dentro da pauta) de uma letra da armadura nesta clave. */
function keyAccidentalPosition(clef: StaffClef, accidental: string) {
  const letter = accidental.replace(/[#b]/g, "").toUpperCase();
  for (let octave = 1; octave <= 6; octave++) {
    const position = positionForNote(clef, `${letter}${octave}`);
    if (position !== null && position >= 0 && position <= 8) return position;
  }
  return 4;
}

function noteY(position: number) { return STAFF_BOTTOM - position * STAFF_STEP; }

/** No celular a pauta vira 4 sistemas de 4 passos empilhados (sem rolagem lateral). */
function useIsMobileStudio() {
  return useSyncExternalStore(
    (onChange) => { const query = window.matchMedia("(max-width: 639.98px)"); query.addEventListener("change", onChange); return () => query.removeEventListener("change", onChange); },
    () => window.matchMedia("(max-width: 639.98px)").matches,
    () => false,
  );
}


/** Largura real do contêiner: a pauta se distribui pela tela toda,
 *  sem rolagem lateral, como uma folha de partitura. */
function useContainerWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function Staff({ clef, label, notes, techniques, durations, ties, dynamics, chords, keySignature, currentStep, selectedStep, onSelectStep, onNote, onTechnique, accidental, setAccidental, instrument, mobile, timeSignature, onClef, hideAccidental, compactView = false, scoreSelection = null, marks = [], staffName = "treble", barCount = 1, barLabel, writingTool, onAuditionNote, onWriteRest, onApplyWriting }: {
  clef: StaffClef;
  timeSignature: string;
  onClef?: (clef: StaffClef) => void;
  label: string;
  notes: string[];
  techniques: InstrumentComposition["techniques"];
  durations: number[];
  ties: boolean[];
  dynamics: number[];
  chords?: string[];
  keySignature: string;
  currentStep: number;
  selectedStep: number;
  onSelectStep?: (step: number) => void;
  onNote: (index: number, note: string) => void;
  onTechnique: (index: number, value: InstrumentComposition["techniques"][number]) => void;
  accidental: string;
  setAccidental: (value: string) => void;
  hideAccidental?: boolean;
  instrument: string;
  mobile: boolean;
  compactView?: boolean;
  scoreSelection?: { startTick: number; endTick: number } | null;
  marks?: NotationMark[];
  staffName?: "treble" | "bass" | "percussion";
  barCount?: number;
  barLabel?: string;
  writingTool?: WritingTool;
  onAuditionNote?: (step: number, note: string, staff: "treble" | "bass" | "percussion") => void;
  onWriteRest?: (step: number, staff: "treble" | "bass" | "percussion") => void;
  onApplyWriting?: (step: number, staff: "treble" | "bass" | "percussion") => void;
}) {
  const techniqueOptions = TECHNIQUE_OPTIONS[instrument] ?? TECHNIQUE_OPTIONS.metais;
  const [hovered, setHovered] = useState<{ index: number; position: number } | null>(null);
  // Altura do cursor de teclado (posição na pauta), quando a pauta é
  // operada sem mouse. null = segue a nota do passo selecionado.
  const [kbPosition, setKbPosition] = useState<number | null>(null);
  const keyEntry = KEY_SIGNATURES.find((item) => item.value === keySignature);
  // Percussão não tem armadura: os acidentes da tonalidade somem.
  const keyAccidentals = clef === "percussion" ? [] : keyEntry?.accidentals ?? [];
  // A pauta é autodescritiva: 16 colunas em semicolcheia, 32 em fusa
  // (1 coluna = 1 célula = 3 ticks). Em 32, o celular vira 4 sistemas
  // de 8 células (um tempo por sistema), com clave/armadura repetidas.
  const columns = notes.length;
  const ticksPerCell = 96 / columns;
  const dottedDurations = columns === 32 ? [3, 6, 12, 24] : [3, 6, 12];
  const [tsTop, tsBottom] = timeSignature.split("/");
  const windows = compactView ? [0] : mobile ? (columns === 32 ? [0, 8, 16, 24] : [0, 4, 8, 12]) : [0];
  const stepCount = compactView ? columns : mobile ? (columns === 32 ? 8 : 4) : columns;
  const compact = mobile || compactView;
  const baseLeft = compact ? 44 : BASE_LEFT;
  const keySpacing = compact ? 12 : 15;
  const tsWidth = (compact ? 20 : 26) + ((tsTop?.length ?? 1) > 1 ? 8 : 0);
  const left = baseLeft + keyAccidentals.length * keySpacing + tsWidth; // clave + armadura + fórmula
  const [rootRef, containerWidth] = useContainerWidth();
  // Os passos se distribuem pela largura toda da folha.
  const stepWidth = containerWidth > 0
    ? Math.min(112, Math.max(28, (containerWidth - (compactView ? 4 : 36) - left - 14) / stepCount))
    : STEP_WIDTH;
  const svgWidth = left + stepWidth * stepCount + 14;
  const staffMarks = marks.filter((mark) => !mark.staff || mark.staff === staffName);
  const beamMode = (() => {
    const beam = [...staffMarks].reverse().find((mark) => mark.kind === "beam");
    return beam?.value.slice(5) ?? "auto";
  })();
  // Grupos de feixe desta janela (sistema): notas curtas seguidas no
  // mesmo tempo e com a mesma direção de haste. A nota isolada (fora de
  // grupo) ganha colchete individual — sem ele, uma semicolcheia sozinha
  // é desenhada como semínima (só cabeça cheia + haste nua).
  function beamGroupsForWindow(startStep: number): number[][] {
    const groups: number[][] = [];
    let group: number[] = [];
    const flush = () => { if (group.length > 1) groups.push(group); group = []; };
    for (let index = startStep; index < startStep + stepCount; index++) {
      const pos = positionForNote(clef, notes[index]);
      const eligible = Boolean(notes[index]) && pos !== null && (durations[index] ?? 1) <= columns / 8;
      if (!eligible) { flush(); continue; }
      const previous = group[group.length - 1];
      const sameBeat = beamMode === "measure"
        || (previous !== undefined && Math.floor(previous / (columns / 4)) === Math.floor(index / (columns / 4)));
      const sameStem = previous === undefined
        || ((positionForNote(clef, notes[previous]) ?? 4) < 4) === ((pos ?? 4) < 4);
      if (group.length && (!sameBeat || !sameStem || index !== previous + (durations[previous] ?? 1))) flush();
      group.push(index);
    }
    flush();
    return groups;
  }
  // Quantos colchetes uma nota isolada leva: fusa 3, semicolcheia 2,
  // colcheia (com ou sem ponto) 1; semínima ou maior, nenhum.
  function flagCountForDuration(duration: number): number {
    const dotted = dottedDurations.includes(duration);
    const baseSteps = (dotted ? duration / 1.5 : duration) / (columns / 16);
    if (baseSteps <= 0.5) return 3;
    if (baseSteps <= 1) return 2;
    if (baseSteps <= 2) return 1;
    return 0;
  }

  function pointerCell(event: MouseEvent<SVGSVGElement>, startStep: number) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * svgWidth;
    const y = ((event.clientY - bounds.top) / bounds.height) * SVG_HEIGHT;
    const local = Math.floor((x - left) / stepWidth);
    if (local < 0 || local >= stepCount) return null;
    const position = Math.max(-6, Math.min(16, Math.round((STAFF_BOTTOM - y) / STAFF_STEP)));
    return { index: startStep + local, y, position };
  }

  function handleStaffClick(event: MouseEvent<SVGSVGElement>, startStep: number) {
    const cell = pointerCell(event, startStep);
    if (!cell || cell.y < 34 || cell.y > 126) return;
    onSelectStep?.(cell.index);
    if (writingTool?.rest) {
      onNote(cell.index, "");
      onWriteRest?.(cell.index, staffName);
      return;
    }
    const next = noteForPosition(clef, cell.position, accidental);
    if (notes[cell.index] === next) {
      onAuditionNote?.(cell.index, next, staffName);
      return;
    }
    onNote(cell.index, next);
    onApplyWriting?.(cell.index, staffName);
    onAuditionNote?.(cell.index, next, staffName);
  }

  // Teclado na pauta focada: ←/→ muda o passo, ↑/↓ muda a altura
  // (o fantasma mostra onde a nota vai cair), Enter insere ou remove a
  // nota no passo selecionado, Delete apaga.
  function handleStaffKeyDown(event: ReactKeyboardEvent<SVGSVGElement>, startStep: number) {
    const step =
      selectedStep >= startStep && selectedStep < startStep + stepCount ? selectedStep : startStep;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = Math.max(0, Math.min(columns - 1, step + (event.key === "ArrowRight" ? 1 : -1)));
      setKbPosition(null);
      onSelectStep?.(next);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const base = kbPosition ?? positionForNote(clef, notes[step]) ?? 4;
      const next = Math.max(-6, Math.min(16, base + (event.key === "ArrowUp" ? 1 : -1)));
      setKbPosition(next);
      setHovered({ index: step, position: next });
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const position = kbPosition ?? positionForNote(clef, notes[step]) ?? 4;
      const next = noteForPosition(clef, position, accidental);
      onSelectStep?.(step);
      if (writingTool?.rest) {
        onNote(step, "");
        onWriteRest?.(step, staffName);
      } else if (notes[step] === next) {
        onAuditionNote?.(step, next, staffName);
      } else {
        onNote(step, next);
        onApplyWriting?.(step, staffName);
        onAuditionNote?.(step, next, staffName);
      }
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (notes[step]) onNote(step, "");
    }
  }

  return <div ref={rootRef} className={compactView ? "studio-stave-compact" : "mt-3 rounded-2xl border border-tinta/10 bg-white p-2.5 sm:p-3"}>
    {!compactView && <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 text-sm font-bold text-lago" title="Clique na altura desejada para escrever com o valor da barrinha de escrita; clicar numa nota toca o som dela. Pelo teclado, com a pauta focada: ←/→ muda o passo, ↑/↓ muda a altura, Enter escreve ou toca, Delete apaga.">{label}</p>
      {onClef && <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-semibold text-tinta/65">Clave
        <select aria-label={`Clave para ${label}`} className="input !w-auto max-w-full !py-1.5 !px-2 text-xs" value={clef} onChange={(event) => onClef(event.target.value as StaffClef)}>
          {CLEF_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
      {!hideAccidental && <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-semibold text-tinta/65">Acidente
        <select aria-label={`Acidente para ${label}`} className="input !w-auto max-w-full !py-1.5 !px-2 text-xs" value={accidental} onChange={(event) => setAccidental(event.target.value)}>
          {Object.entries(NATURAL_LABEL).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>}
    </div>}
    {windows.map((startStep) => <div key={startStep} className={compactView ? "studio-stave-scroll overflow-hidden" : "studio-stave-scroll mt-2 overflow-hidden"}>
      <svg viewBox={`0 0 ${svgWidth} ${SVG_HEIGHT}`} width={svgWidth} height={SVG_HEIGHT} role={compactView ? "img" : "group"} tabIndex={compactView ? -1 : 0} aria-label={compactView ? `${label}, fórmula ${timeSignature}` : `Pauta em clave de ${CLEF_META[clef].name}, fórmula ${timeSignature}, tonalidade ${keyEntry?.label ?? keySignature}, ${columns === 32 ? "células" : "passos"} ${startStep + 1} a ${startStep + stepCount}. Clique para escrever notas ou tocar uma nota existente; pelo teclado, setas mudam o passo e a altura, Enter escreve ou toca, Delete apaga.`} onClick={compactView ? undefined : (event) => handleStaffClick(event, startStep)} onKeyDown={compactView ? undefined : (event) => handleStaffKeyDown(event, startStep)} onMouseMove={compactView ? undefined : (event) => setHovered(pointerCell(event, startStep))} onMouseLeave={compactView ? undefined : () => setHovered(null)} className={`studio-stave-svg block max-w-full select-none touch-manipulation ${compactView ? "studio-stave-compact-svg" : ""}`}>
        <rect x={left} y="42" width={stepWidth * stepCount} height="78" rx="8" fill="#F9F9EA" />
        {scoreSelection ? Array.from(
          { length: Math.ceil(scoreSelection.endTick / 96) + 1 },
          (_, cycle) => {
            const cycleStart = cycle * 96;
            const from = Math.max(startStep * ticksPerCell, scoreSelection.startTick - cycleStart);
            const to = Math.min((startStep + stepCount) * ticksPerCell, scoreSelection.endTick - cycleStart);
            if (to <= from) return null;
            return <rect
              key={`score-selection-${cycle}`}
              data-score-selection="true"
              x={left + ((from / ticksPerCell) - startStep) * stepWidth}
              y="34"
              width={((to - from) / ticksPerCell) * stepWidth}
              height="94"
              rx="6"
              fill="#28799F"
              fillOpacity="0.18"
              stroke="#173D4E"
              strokeWidth="2.2"
              strokeDasharray="7 4"
              pointerEvents="none"
            />;
          },
        ) : null}
        {currentStep >= startStep && currentStep < startStep + stepCount && <rect x={left + (currentStep - startStep) * stepWidth + 1} y="36" width={stepWidth - 2} height="90" rx="6" fill="#F9834E" fillOpacity="0.16" pointerEvents="none" />}
        {!compactView && selectedStep >= startStep && selectedStep < startStep + stepCount && <rect x={left + (selectedStep - startStep) * stepWidth + 1} y="42" width={stepWidth - 2} height="78" fill="none" stroke="#28799F" strokeOpacity="0.55" strokeWidth="1.6" strokeDasharray="4 3" pointerEvents="none" />}
        {Array.from({ length: stepCount + 1 }).map((_, index) => <line key={`v-${index}`} x1={left + index * stepWidth} x2={left + index * stepWidth} y1="43" y2="120" stroke="#28799F" strokeOpacity={cellIsBeatStart(startStep + index, timeSignature, columns === 32 ? 32 : 16) ? 0.32 : 0.09} strokeWidth={cellIsBeatStart(startStep + index, timeSignature, columns === 32 ? 32 : 16) ? 1.8 : 1} />)}
        {[0, 1, 2, 3, 4].map((index) => <line key={`staff-${index}`} x1={left - keyAccidentals.length * keySpacing - (compact ? 24 : 30)} x2={svgWidth - 10} y1={STAFF_TOP + index * 10} y2={STAFF_TOP + index * 10} stroke="#28799F" strokeWidth="1.4" />)}
        {/* Barra final dupla */}
        <line x1={svgWidth - 16} x2={svgWidth - 16} y1={STAFF_TOP} y2={STAFF_BOTTOM} stroke="#28799F" strokeWidth="1.4" />
        <line x1={svgWidth - 11} x2={svgWidth - 11} y1={STAFF_TOP} y2={STAFF_BOTTOM} stroke="#28799F" strokeWidth={startStep + stepCount >= columns ? "3.4" : "1.4"} />
        {clef === "percussion" ? (
          <g stroke="#28799F" strokeWidth="2.4">
            <line x1={compact ? 8 : 26} x2={compact ? 8 : 26} y1={STAFF_TOP} y2={STAFF_BOTTOM} />
            <line x1={compact ? 16 : 34} x2={compact ? 16 : 34} y1={STAFF_TOP} y2={STAFF_BOTTOM} />
          </g>
        ) : (
          <text x={compact ? 2 : 18} y={compact ? 100 : 106} fontSize={compact ? 52 : 72} fill="#28799F" fontFamily="serif">{CLEF_META[clef].glyph}</text>
        )}
        <text x={compact ? 2 : 18} y="24" fontSize="11" fontWeight="700" fill="#28799F">{CLEF_META[clef].label}</text>
        {/* Armadura da tonalidade */}
        {keyAccidentals.map((acc, index) => {
          const position = keyAccidentalPosition(clef, acc);
          const symbol = acc.includes("#") ? "♯" : acc.includes("b") ? "♭" : "";
          return <text key={`${acc}-${index}`} x={baseLeft - (compact ? 18 : 24) + index * keySpacing} y={noteY(position) + 6} fontSize={compact ? 18 : 22} fill="#28799F" fontFamily="serif">{symbol}</text>;
        })}
        <text x={left - (compact ? 18 : 24)} y={STAFF_TOP + 14} fontSize="17" fontWeight="800" fill="#28799F" fontFamily="serif">{tsTop}</text>
        <text x={left - (compact ? 18 : 24)} y={STAFF_BOTTOM - 2} fontSize="17" fontWeight="800" fill="#28799F" fontFamily="serif">{tsBottom}</text>
        {keyEntry && clef !== "percussion" && <text x={baseLeft - (compact ? 18 : 24)} y="24" fontSize="11" fontWeight="700" fill="#28799F">{keyEntry.label}</text>}
        {/* Cifras acima da pauta, alinhadas aos passos */}
        {chords?.slice(startStep, startStep + stepCount).map((chord, local) => chord ? (
          <text key={`chord-${startStep + local}`} x={left + local * stepWidth + stepWidth / 2} y="30" textAnchor="middle" fontSize="14" fontWeight="800" fill="#F9834E">{chord}</text>
        ) : null)}
        {hovered && hovered.index >= startStep && hovered.index < startStep + stepCount && !notes[hovered.index] && (
          <ellipse cx={left + (hovered.index - startStep) * stepWidth + stepWidth / 2} cy={noteY(hovered.position)} rx="7.5" ry="5.4" transform={`rotate(-18 ${left + (hovered.index - startStep) * stepWidth + stepWidth / 2} ${noteY(hovered.position)})`} fill="#28799F" fillOpacity="0.28" pointerEvents="none" />
        )}

        <text x={left + 10} y="18" fontSize="11" fontWeight="800" fill="#28799F">
          {barLabel ?? (barCount > 1 ? `Compasso 1 de ${barCount} · repete` : "Compasso 1")}
        </text>
        {staffMarks.map((mark) => {
          const localTick = mark.tick % 96;
          const rangeStart = startStep * ticksPerCell;
          const rangeEnd = (startStep + stepCount) * ticksPerCell;
          const endLike = mark.value === "repeat-end" || mark.value === "repeat-both" || mark.value === "barline-final";
          if (!(localTick >= rangeStart && localTick < rangeEnd) && !(endLike && rangeEnd >= 96)) return null;
          const x = endLike && localTick === 0 && mark.tick > 0
            ? svgWidth - 14
            : left + ((localTick / ticksPerCell) - startStep) * stepWidth + stepWidth / 2;
          const duration = mark.durationTicks ?? 96;
          const endX = Math.min(svgWidth - 12, x + (duration / ticksPerCell) * stepWidth);
          const articulationGlyph: Record<string, string> = {
            accent: ">", staccato: "·", tenuto: "—", marcato: "^",
            fermata: "𝄐", cesura: "//", breath: "ʼ",
          };
          if (mark.kind === "articulation") {
            const step = Math.floor(localTick / ticksPerCell);
            const pos = positionForNote(clef, notes[step]) ?? 4;
            return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={Math.max(24, noteY(pos) - 42)}
              textAnchor="middle" fontSize={mark.value === "fermata" ? 22 : 16} fontWeight="900" fill="#B34A12">{articulationGlyph[mark.value] ?? ""}</text>;
          }
          if (mark.kind === "dynamic") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="132"
            textAnchor="middle" fontSize="13" fontStyle="italic" fontWeight="900" fill="#28799F">{mark.value}</text>;
          if (mark.kind === "hairpin") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#28799F" strokeWidth="1.5">
            {mark.value === "crescendo"
              ? <><line x1={x} x2={endX} y1="128" y2="121" /><line x1={x} x2={endX} y1="128" y2="135" /></>
              : <><line x1={x} x2={endX} y1="121" y2="128" /><line x1={x} x2={endX} y1="135" y2="128" /></>}
          </g>;
          if (mark.kind === "swing") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="24"
            fontSize="11" fontWeight="900" fill="#B34A12">Swing {mark.value.split(":")[1]}%</text>;
          if (mark.kind === "rehearsal") return <g key={mark.id} data-notation-mark={mark.kind}>
            <rect x={x - 13} y="8" width="26" height="20" fill="#F9F9EA" stroke="#28799F" strokeWidth="1.6" />
            <text x={x} y="23" textAnchor="middle" fontSize="12" fontWeight="900" fill="#173D4E">{mark.text || mark.value}</text>
          </g>;
          if (mark.kind === "navigation") {
            const label = mark.value === "segno" ? "𝄋" : mark.value === "coda" ? "𝄌"
              : mark.value === "to-coda" ? "To Coda" : mark.value === "fine" ? "Fine"
              : mark.value.replace("dc", "D.C.").replace("ds", "D.S.").replace("-al-", " al ");
            return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="24"
              textAnchor="middle" fontSize={label.length > 2 ? 11 : 20} fontWeight="900" fill="#173D4E">{label}</text>;
          }
          if (mark.kind === "ending") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#28799F" strokeWidth="1.6">
            <path d={`M ${x - stepWidth / 2} 42 V 30 H ${endX} ${mark.value === "ending-1" ? "" : "V 42"}`} fill="none" />
            <text x={x - stepWidth / 2 + 8} y="25" fontSize="12" fontWeight="900" fill="#173D4E" stroke="none">{mark.value.slice(-1)}ª</text>
          </g>;
          if (mark.kind === "repeat") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#173D4E">
            {(mark.value === "repeat-start" || mark.value === "repeat-both") && <>
              <line x1={x - stepWidth / 2} x2={x - stepWidth / 2} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="3.4" />
              <line x1={x - stepWidth / 2 + 6} x2={x - stepWidth / 2 + 6} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="1.4" />
              <circle cx={x - stepWidth / 2 + 13} cy="73" r="2.4" fill="#173D4E" stroke="none" />
              <circle cx={x - stepWidth / 2 + 13} cy="83" r="2.4" fill="#173D4E" stroke="none" />
            </>}
            {(mark.value === "repeat-end" || mark.value === "repeat-both") && <>
              <circle cx={x - 13} cy="73" r="2.4" fill="#173D4E" stroke="none" />
              <circle cx={x - 13} cy="83" r="2.4" fill="#173D4E" stroke="none" />
              <line x1={x - 6} x2={x - 6} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="1.4" />
              <line x1={x} x2={x} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="3.4" />
            </>}
            {mark.value === "barline-double" && <>
              <line x1={x - 3} x2={x - 3} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="1.4" />
              <line x1={x + 3} x2={x + 3} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="1.4" />
            </>}
            {mark.value === "barline-final" && <>
              <line x1={x - 6} x2={x - 6} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="1.4" />
              <line x1={x} x2={x} y1={STAFF_TOP} y2={STAFF_BOTTOM} strokeWidth="3.4" />
            </>}
          </g>;
          if (mark.kind === "clef-change") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="104"
            textAnchor="middle" fontSize="42" fill="#B34A12" fontFamily="serif">{CLEF_META[mark.value.slice(5) as StaffClef]?.glyph ?? ""}</text>;
          if (mark.kind === "key-change") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="24"
            textAnchor="middle" fontSize="11" fontWeight="900" fill="#B34A12">♯♭ {mark.value.slice(4)}</text>;
          if (mark.kind === "time-change") return <g key={mark.id} data-notation-mark={mark.kind} fill="#B34A12" fontFamily="serif" fontWeight="900">
            <text x={x} y={STAFF_TOP + 14} textAnchor="middle" fontSize="17">{mark.value.slice(5).split("/")[0]}</text>
            <text x={x} y={STAFF_BOTTOM - 2} textAnchor="middle" fontSize="17">{mark.value.slice(5).split("/")[1]}</text>
          </g>;
          if (mark.kind === "rest") {
            const glyph = duration >= 96 ? "𝄻" : duration >= 48 ? "𝄼" : duration >= 24 ? "𝄽" : duration >= 12 ? "𝄾" : "𝄿";
            return <text key={mark.id} data-notation-mark={mark.kind} x={x} y="92" textAnchor="middle"
              fontSize="30" fill="#28799F" fontFamily="serif">{glyph}{[72, 36, 18, 9].includes(duration) ? " ." : ""}</text>;
          }
          if (mark.kind === "triplet") {
            const spacing = Math.max(ticksPerCell, duration / 2);
            const lastX = Math.min(svgWidth - 12, x + ((spacing * 2) / ticksPerCell) * stepWidth);
            return <g key={mark.id} data-notation-mark={mark.kind} stroke="#B34A12" strokeWidth="1.5">
              <path d={`M ${x} 42 V 32 H ${lastX} V 42`} fill="none" />
              <text x={(x + lastX) / 2} y="28" textAnchor="middle" fontSize="13" fontWeight="900" fill="#B34A12" stroke="none">3</text>
            </g>;
          }
          return null;
        })}
        {(() => {
          const beamedIndices = new Set(beamGroupsForWindow(startStep).flat());
          return notes.slice(startStep, startStep + stepCount).map((note, local) => {
          const index = startStep + local;
          if (!note) return null;
          const pos = positionForNote(clef, note);
          if (pos === null) return null;
          const x = left + local * stepWidth + stepWidth / 2;
          const y = noteY(pos);
          const match = /^([A-G])([#b]{0,2})(-?\d{1,2})$/i.exec(note);
          const accidentalText = match?.[2] === "#" ? "♯" : match?.[2] === "b" ? "♭" : match?.[2] === "##" ? "𝄪" : match?.[2] === "bb" ? "𝄫" : "";
          const ledgerPositions = pos < 0
            ? Array.from({ length: Math.floor(Math.abs(pos) / 2) }, (_, ledger) => -2 * (ledger + 1))
            : pos > 8
              ? Array.from({ length: Math.floor((pos - 8) / 2) }, (_, ledger) => 10 + 2 * ledger)
              : [];
          const stemUp = pos < 4;
          const playing = currentStep === index;
          return <g key={`${clef}-${index}`}>
            {ledgerPositions.map((ledgerPos) => <line key={ledgerPos} x1={x - 14} x2={x + 14} y1={noteY(ledgerPos)} y2={noteY(ledgerPos)} stroke="#28799F" strokeWidth="1.3" />)}
            {accidentalText && <text x={x - 16} y={y + 5} textAnchor="end" fontSize="19" fill="#F9834E" fontFamily="serif">{accidentalText}</text>}
            <ellipse cx={x} cy={y} rx="7.5" ry="5.4" transform={`rotate(-18 ${x} ${y})`} fill={(durations[index] ?? 1) >= columns / 2 ? "#FFFFFF" : playing ? "#173D4E" : "#F9834E"} stroke="#28799F" strokeWidth="1.4" />
            {dottedDurations.includes(durations[index] ?? 1) && <circle cx={x + 14} cy={y} r="2.2" fill="#173D4E" />}
            {ties[index] && index < columns - 1 && <path d={`M ${x + 8} ${y - 8} Q ${Math.min(x + stepWidth / 2, svgWidth - 18)} ${y - 18} ${Math.min(x + stepWidth - 8, svgWidth - 14)} ${y - 8}`} fill="none" stroke="#28799F" strokeWidth="1.6" />}
            {techniques[index] && techniques[index] !== "none" && <text x={x} y={y - 36} textAnchor="middle" fontSize="13" fontWeight="900" fill="#B34A12">{techniqueOptions.find((option) => option.value === techniques[index])?.symbol ?? ""}</text>}
            {(dynamics[index] ?? 3) !== 3 && <text x={x} y="126" textAnchor="middle" fontSize="11" fontStyle="italic" fontWeight="800" fill="#28799F">{DYNAMIC_LABELS[dynamics[index] ?? 3]}</text>}
            <line x1={stemUp ? x + 7 : x - 7} x2={stemUp ? x + 7 : x - 7} y1={y - 1} y2={stemUp ? y - 29 : y + 29} stroke="#28799F" strokeWidth="1.5" />
            {(() => {
              const flagCount = beamedIndices.has(index) ? 0 : flagCountForDuration(durations[index] ?? 1);
              if (flagCount === 0) return null;
              const sx = stemUp ? x + 7 : x - 7;
              const dir = stemUp ? 1 : -1;
              return <g data-notation-flag={flagCount} fill="none" stroke="#28799F" strokeWidth="2.2" strokeLinecap="round">
                {Array.from({ length: flagCount }).map((_, flag) => {
                  const sy = (stemUp ? y - 29 : y + 29) + dir * flag * 5;
                  return <path key={flag} d={`M ${sx} ${sy} Q ${sx + 11} ${sy + dir * 4} ${sx + 8} ${sy + dir * 12}`} />;
                })}
              </g>;
            })()}
            <text x={x} y={y + (stemUp ? 20 : -14)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#28799F">{note}</text>
          </g>;
        });
        })()}

        {beamMode !== "none" && (() => {
          const groups = beamGroupsForWindow(startStep);
          return groups.map((indices, groupIndex) => {
            const points = indices.map((index) => {
              const pos = positionForNote(clef, notes[index]) ?? 4;
              const x = left + (index - startStep) * stepWidth + stepWidth / 2;
              const y = noteY(pos);
              const stemUp = pos < 4;
              return { index, stemUp, x: stemUp ? x + 7 : x - 7, y: stemUp ? y - 29 : y + 29 };
            });
            const first = points[0];
            const last = points[points.length - 1];
            const second = points.filter((point) => (durations[point.index] ?? 1) === columns / 16);
            const third = columns === 32 ? points.filter((point) => (durations[point.index] ?? 1) === 1) : [];
            return <g key={`beam-${groupIndex}`} data-notation-beam={beamMode} stroke="#173D4E" strokeWidth="4">
              <line x1={first.x} x2={last.x} y1={first.y} y2={last.y} />
              {second.length > 1 && <line x1={second[0].x} x2={second[second.length - 1].x}
                y1={second[0].y + (second[0].stemUp ? 6 : -6)}
                y2={second[second.length - 1].y + (second[0].stemUp ? 6 : -6)} strokeWidth="3" />}
              {third.length > 1 && <line x1={third[0].x} x2={third[third.length - 1].x}
                y1={third[0].y + (third[0].stemUp ? 11 : -11)}
                y2={third[third.length - 1].y + (third[0].stemUp ? 11 : -11)} strokeWidth="3" />}
            </g>;
          });
        })()}
        {Array.from({ length: stepCount }).map((_, local) => { const index = startStep + local; return <g key={`step-${index}`}>
          <text x={left + local * stepWidth + stepWidth / 2} y="139" textAnchor="middle" fontSize="11" fill={currentStep === index ? "#F9834E" : "#28799F"} fontWeight="800">{cellStepLabel(index, columns === 32 ? 32 : 16)}</text>
          <text x={left + local * stepWidth + stepWidth / 2} y="150" textAnchor="middle" fontSize="9" fill="#28799F" fillOpacity="0.6">{index + 1}</text>
        </g>; })}
      </svg>
    </div>)}
    {!compactView && <div className={columns === 32 ? "step-grid-32 mt-2" : "step-grid-16 mt-2"}>
      {notes.map((note, index) => <div key={index} className={`min-w-0 rounded-lg p-1.5 text-center ${selectedStep === index ? "bg-lago/10 ring-1 ring-lago/40" : "bg-areia"} ${currentStep === index ? "ring-2 ring-sol" : ""}`}>
        <span className="block text-[10px] font-bold text-tinta/45">{index + 1}</span>
        {note && <button type="button" aria-label={`Apagar nota ${columns === 32 ? "da célula" : "do passo"} ${index + 1}`} title="Apagar nota" onClick={() => onNote(index, "")} className="float-right -mt-4 px-1 text-xs font-bold text-sol-700 sm:hidden"><CloseIcon className="h-4 w-4" /></button>}
        <button type="button" onClick={() => { onSelectStep?.(index); if (note) onAuditionNote?.(index, note, staffName); }} aria-label={`Selecionar ${columns === 32 ? "célula" : "passo"} ${index + 1}${note ? `, nota ${note}` : ", sem nota"}`} aria-pressed={selectedStep === index} className="block min-h-10 w-full truncate text-sm font-bold text-lago sm:min-h-5 sm:text-xs">{note || "—"}</button>
        <div className="mt-1 hidden items-center justify-center gap-1 sm:flex">
          {note && <button type="button" aria-label={`Apagar nota ${columns === 32 ? "da célula" : "do passo"} ${index + 1}`} title="Apagar nota" onClick={() => onNote(index, "")} className="text-[10px] font-bold text-sol-700"><CloseIcon className="h-3.5 w-3.5" /></button>}
          {note && <select aria-label={`Técnica da nota ${index + 1}`} title={techniqueOptions.find((option) => option.value === techniques[index])?.hint} className="max-w-full rounded-full border border-tinta/15 bg-white px-1 py-0.5 text-[9px]" value={techniques[index] ?? "none"} onChange={(event) => onTechnique(index, event.target.value as InstrumentComposition["techniques"][number])}>{techniqueOptions.map((option) => <option key={option.value} value={option.value}>{option.symbol ? `${option.symbol} ` : ""}{option.label}</option>)}</select>}
        </div>
      </div>)}
    </div>}
  </div>;
}

/** Quem soa no play deste instrumento: a pauta escrita (com notas)
 *  ou a grade colorida (pauta vazia). Vale para todos os
 *  instrumentos; o Timbau tem o indicador próprio dele. */
export function StaffSourceIndicator({ composition, className = "" }: {
  composition: InstrumentComposition;
  className?: string;
}) {
  const staffActive = hasWrittenStaff(composition);
  return <span
    data-staff-source={staffActive ? "pauta" : "grade"}
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold ${staffActive ? "bg-sol text-tinta" : "bg-lago text-creme"} ${className}`}
    title={staffActive
      ? "A pauta tem notas escritas: ela soa no play e a grade fica muda para não dobrar."
      : "A pauta está vazia: quem soa no play é a grade colorida."}
  >
    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
    Soando: {staffActive ? "pauta" : "grade"}
  </span>;
}

export default function MusicStaveEditor({ instrument, composition, onChange, currentStep = -1, selectedStep = -1, onSelectStep, onMeta, gridPattern, gridScrapeSteps, onImportGrid, onReplaceComposition, compact = false, subdivision = 16, timbauSelection, onTimbauSelectionChange, onSendTimbauSelectionToBeatEditor, onSendStaffToGrid, scoreSelection = null, writingTool, onAccidentalChange, onAuditionNote, onWriteRest, onApplyWriting, barCount = 1, barLabel, timbauBrushDuration, onTimbauBrushDurationChange, timbauBrushSound, onTimbauBrushSoundChange }: Props) {
  const [trebleAccidental, setTrebleAccidental] = useState("natural");
  const [bassAccidental, setBassAccidental] = useState("natural");
  const keySignature = composition.keySignature ?? "C";
  const trebleClef = composition.trebleClef ?? "treble";
  const bassClef = composition.bassClef ?? "bass";
  const timeSignature = composition.timeSignature ?? "4/4";
  const mobile = useIsMobileStudio();
  const accidental = writingTool?.accidental ?? trebleAccidental;
  const setAccidental = (value: string) => {
    setTrebleAccidental(value);
    setBassAccidental(value);
    onAccidentalChange?.(value);
  };
  const shared = { keySignature, currentStep, selectedStep: compact ? -1 : selectedStep, onSelectStep, instrument, mobile, timeSignature, compactView: compact, scoreSelection, marks: composition.notationMarks ?? [], barCount, barLabel, writingTool, onAuditionNote, onWriteRest, onApplyWriting };
  const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(instrument);
  const hasGrid = Boolean(isPercussion && gridPattern && gridPattern.some((step) => step > 0));
  const hasGridPattern = Boolean(gridPattern && gridPattern.some((step) => step > 0));
  const columns = composition.notes.length;
  const step = Math.min(columns - 1, Math.max(0, selectedStep));
  const inBass = Boolean(composition.bassNotes[step]) && !composition.notes[step];
  const technique = inBass ? composition.bassTechniques[step] : composition.techniques[step];
  const durationKey = inBass ? "bassDurations" : "durations";
  const tieKey = inBass ? "bassTies" : "ties";
  const dynamicKey = inBass ? "bassDynamics" : "dynamics";
  const amountKey = inBass ? "bassTechniqueAmounts" : "techniqueAmounts";
  const techniqueKey = inBass ? "bassTechniques" : "techniques";
  const hasNote = Boolean(composition.notes[step] || composition.bassNotes[step]);
  const techniqueOptions = TECHNIQUE_OPTIONS[instrument] ?? TECHNIQUE_OPTIONS.metais;
  if (instrument === "timbau" && compact) {
    return <TimbauStaffEditor composition={composition} currentStep={currentStep} selectedStep={-1} readOnly compact selection={timbauSelection} onSelectionChange={onTimbauSelectionChange} onSendSelectionToBeatEditor={onSendTimbauSelectionToBeatEditor} scoreSelection={scoreSelection} barCount={barCount} />;
  }
  if (instrument === "timbau") {
    return <div>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        {onMeta && <label className="flex items-center gap-2 text-xs font-semibold text-tinta/65">Fórmula de compasso
          <select aria-label="Fórmula de compasso" className="input !w-auto !py-1.5 !px-2 text-xs" value={timeSignature} onChange={(event) => onMeta({ timeSignature: event.target.value })}>
            {TIME_SIGNATURES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>}
        {onImportGrid && <button type="button" onClick={onImportGrid} className="btn btn-sol !px-4 !py-2 text-sm font-extrabold" title="Converte o painel colorido da grade em notação na pauta e abre a pauta">Transpor pra pauta</button>}
        {onSendStaffToGrid && <button type="button" onClick={() => onSendStaffToGrid()} disabled={!(hasWrittenStaff(composition) || hasGrid)} className="btn btn-sol !px-4 !py-2 text-sm font-extrabold disabled:opacity-50" title="Carrega a pauta inteira no editor de batidas; o que a grade não representa fica preservado na pauta e continua soando">Transpor para batidas</button>}
        {onSendStaffToGrid && !(hasWrittenStaff(composition) || hasGrid) && <span className="text-[11px] font-semibold text-tinta/60">Sem pauta escrita nem grade: escreva uma nota na pauta (ou monte a grade) para transpor.</span>}
        <span className="text-[11px] text-tinta/55">A fórmula é notação por enquanto: a grade e o som {subdivision === 32 ? "seguem em 32 células por compasso" : "continuam em 16 passos por compasso"}.</span>
      </div>
      <TimbauStaffEditor composition={composition} onReplaceComposition={onReplaceComposition} currentStep={currentStep} selectedStep={selectedStep} onSelectStep={onSelectStep} selection={timbauSelection} onSelectionChange={onTimbauSelectionChange} onSendSelectionToBeatEditor={onSendTimbauSelectionToBeatEditor} scoreSelection={scoreSelection} barCount={barCount} brushDuration={timbauBrushDuration} onBrushDurationChange={onTimbauBrushDurationChange} brushSound={timbauBrushSound} onBrushSoundChange={onTimbauBrushSoundChange} writingTool={writingTool} />
    </div>;
  }
  if (compact) {
    return isPercussion ? (
      <Staff clef="percussion" label="Pauta de percussão" notes={composition.notes} techniques={composition.techniques} durations={composition.durations} ties={composition.ties} dynamics={composition.dynamics} onNote={() => undefined} onTechnique={() => undefined} accidental={accidental} setAccidental={setAccidental} staffName={isPercussion ? "percussion" : "treble"} hideAccidental {...shared} />
    ) : (
      <div className="space-y-1">
        <Staff clef={trebleClef} label="Pauta de cima" notes={composition.notes} techniques={composition.techniques} durations={composition.durations} ties={composition.ties} dynamics={composition.dynamics} chords={composition.chords} onNote={() => undefined} onTechnique={() => undefined} accidental={accidental} setAccidental={setAccidental} staffName={isPercussion ? "percussion" : "treble"} {...shared} />
        <Staff clef={bassClef} label="Pauta de baixo" notes={composition.bassNotes} techniques={composition.bassTechniques} durations={composition.bassDurations} ties={composition.bassTies} dynamics={composition.bassDynamics} onNote={() => undefined} onTechnique={() => undefined} accidental={accidental} setAccidental={setAccidental} staffName="bass" {...shared} />
      </div>
    );
  }
  return <div>
    <p className="mb-1 text-sm text-tinta/65">{isPercussion ? `A pauta de percussão fica ${columns === 32 ? "alinhada às 32 células (cada coluna é uma fusa)" : "alinhada aos 16 passos (cada coluna é uma semicolcheia)"}. Clique na altura desejada para escrever: linha do meio é o som natural do instrumento, acima soa mais agudo e abaixo mais grave. Com notas na pauta, ela soa no play e a grade fica muda; clicar numa nota toca o som dela.` : `As duas pautas ficam ${columns === 32 ? "alinhadas às 32 células (cada coluna é uma fusa)" : "alinhadas aos 16 passos (cada coluna é uma semicolcheia)"}. Escolha o acidente e clique na altura da nota; as cifras aparecem acima da pauta de cima. Com notas na pauta, ela soa no play e a grade fica muda.`}</p>
    <div className="mb-2 flex flex-wrap items-center gap-3">
      {onMeta && <label className="flex items-center gap-2 text-xs font-semibold text-tinta/65">Fórmula de compasso
        <select aria-label="Fórmula de compasso" className="input !w-auto !py-1.5 !px-2 text-xs" value={timeSignature} onChange={(event) => onMeta({ timeSignature: event.target.value })}>
          {TIME_SIGNATURES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>}
      {hasGrid && onImportGrid && <button type="button" onClick={onImportGrid} className="btn btn-creme !px-3 !py-1.5 text-xs" title="Copia os toques da grade para a pauta de percussão (um toque por passo, na linha do meio = som natural); a pauta passa a soar no play">Importar ritmo da grade</button>}
      {isPercussion && instrument !== "timbau" && onSendStaffToGrid && (hasWrittenStaff(composition) || hasGrid) && <button type="button" onClick={() => onSendStaffToGrid()} className="btn btn-creme !px-3 !py-1.5 text-xs" title="Carrega a pauta no editor de batidas (o compasso inteiro); o que a grade não representa fica preservado na pauta e continua soando">Enviar trecho à grade</button>}
      {!isPercussion && onSendStaffToGrid && (hasWrittenStaff(composition) || hasGridPattern) && <><button type="button" onClick={() => onSendStaffToGrid("treble")} className="btn btn-creme !px-3 !py-1.5 text-xs" title="Carrega a pauta de cima no editor de batidas (o compasso inteiro); só o ritmo vai para a grade — as alturas ficam na pauta e o que a grade não representa fica preservado e continua soando">Enviar pauta de cima à grade</button><button type="button" onClick={() => onSendStaffToGrid("bass")} className="btn btn-creme !px-3 !py-1.5 text-xs" title="Carrega a pauta de baixo no editor de batidas (o compasso inteiro); só o ritmo vai para a grade — as alturas ficam na pauta e o que a grade não representa fica preservado e continua soando">Enviar pauta de baixo à grade</button></>}
      <span className="text-[11px] text-tinta/55">A fórmula é notação por enquanto: a grade e o som {columns === 32 ? "seguem em 32 células por compasso" : "continuam em 16 passos por compasso"}.</span>
    </div>
    {isPercussion ? (
      <Staff clef="percussion" label="Pauta de percussão" notes={composition.notes} techniques={composition.techniques} durations={composition.durations} ties={composition.ties} dynamics={composition.dynamics} onNote={(index, value) => onChange("notes", index, value)} onTechnique={(index, value) => onChange("techniques", index, value)} accidental={accidental} setAccidental={setAccidental} staffName={isPercussion ? "percussion" : "treble"} hideAccidental {...shared} />
    ) : (
      <>
        <Staff clef={trebleClef} label="Pauta de cima" notes={composition.notes} techniques={composition.techniques} durations={composition.durations} ties={composition.ties} dynamics={composition.dynamics} chords={composition.chords} onNote={(index, value) => onChange("notes", index, value)} onTechnique={(index, value) => onChange("techniques", index, value)} accidental={accidental} setAccidental={setAccidental} staffName={isPercussion ? "percussion" : "treble"} onClef={onMeta ? (clef) => onMeta({ trebleClef: clef }) : undefined} {...shared} />
        <Staff clef={bassClef} label="Pauta de baixo" notes={composition.bassNotes} techniques={composition.bassTechniques} durations={composition.bassDurations} ties={composition.bassTies} dynamics={composition.bassDynamics} onNote={(index, value) => onChange("bassNotes", index, value)} onTechnique={(index, value) => onChange("bassTechniques", index, value)} accidental={accidental} setAccidental={setAccidental} staffName="bass" onClef={onMeta ? (clef) => onMeta({ bassClef: clef }) : undefined} {...shared} />
      </>
    )}
    <div className="mt-3 rounded-2xl bg-areia/70 p-3" aria-label="Detalhes da nota selecionada">
      <p className="text-xs font-extrabold text-lago">Nota {columns === 32 ? "da célula" : "do passo"} {step + 1}{inBass ? " (pauta de baixo)" : ""} · duração, ligadura e dinâmica</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-[11px] font-bold text-tinta/65 sm:flex-none">Duração
          <select className="input mt-1 !w-full max-w-full !py-1.5 text-xs sm:!w-auto" value={composition[durationKey][step] ?? 1} onChange={(event) => onChange(durationKey, step, Number(event.target.value))} aria-label="Duração da nota selecionada">
            {columns === 32 ? <><option value={1}>Fusa (1 célula)</option><option value={2}>Semicolcheia (2)</option><option value={3}>Semicolcheia pontuada (3)</option><option value={4}>Colcheia (4)</option><option value={6}>Colcheia pontuada (6)</option><option value={8}>Semínima (8)</option><option value={12}>Semínima pontuada (12)</option><option value={16}>Mínima (16)</option><option value={24}>Mínima pontuada (24)</option><option value={32}>Semibreve (32)</option></> : <><option value={1}>Semicolcheia (1 passo)</option><option value={2}>Colcheia (2)</option><option value={3}>Colcheia pontuada (3)</option><option value={4}>Semínima (4)</option><option value={6}>Semínima pontuada (6)</option><option value={8}>Mínima (8)</option><option value={12}>Mínima pontuada (12)</option><option value={16}>Semibreve (16)</option></>}
          </select>
        </label>
        <label className="min-w-0 flex-1 text-[11px] font-bold text-tinta/65 sm:flex-none">Dinâmica
          <select className="input mt-1 !w-full max-w-full !py-1.5 text-xs sm:!w-auto" value={composition[dynamicKey][step] ?? 3} onChange={(event) => onChange(dynamicKey, step, Number(event.target.value))} aria-label="Dinâmica da nota selecionada">
            <option value={1}>pp · bem suave</option><option value={2}>p · suave</option><option value={3}>mf · médio</option><option value={4}>f · forte</option><option value={5}>ff · fortíssimo</option>
          </select>
        </label>
        {technique === "bend" && <label className="min-w-0 flex-1 text-[11px] font-bold text-tinta/65 sm:flex-none">Alvo do bend
          <select className="input mt-1 !w-full max-w-full !py-1.5 text-xs sm:!w-auto" value={composition[amountKey][step] ?? 1} onChange={(event) => onChange(amountKey, step, Number(event.target.value))} aria-label="Alvo do bend em semitons">
            <option value={0.5}>Meio tom</option><option value={1}>1 tom</option><option value={1.5}>1 tom e meio</option><option value={2}>2 tons</option>
          </select>
        </label>}
        <label className="min-w-0 flex-1 text-[11px] font-bold text-tinta/65 sm:hidden">Técnica
          <select className="input mt-1 !w-full max-w-full !py-1.5 text-xs" disabled={!hasNote} value={technique ?? "none"} onChange={(event) => onChange(techniqueKey, step, event.target.value as InstrumentComposition["techniques"][number])} aria-label="Técnica da nota selecionada">
            {techniqueOptions.map((option) => <option key={option.value} value={option.value}>{option.symbol ? `${option.symbol} ` : ""}{option.label}</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={Boolean(composition[tieKey][step])} onClick={() => onChange(tieKey, step, !composition[tieKey][step])} className={`btn !px-3 !py-1.5 text-xs ${composition[tieKey][step] ? "btn-sol" : "btn-creme"}`} title="Liga esta nota à mesma nota no passo seguinte, sem novo ataque"><TieIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ligadura</button>
        <span className="text-[11px] text-tinta/55">Sem nota no passo, ele é uma pausa.<span className="hidden sm:inline"> A técnica fica no seletor sob cada nota.</span></span>
      </div>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-tinta/60"><span>• Clicar numa nota toca o som dela; Delete ou o × apaga.</span><span>• Acidentes: natural, sustenido, bemol e dobrados.</span><span>• A armadura segue a tonalidade escolhida no inspetor.</span><span>• Troque a clave de cada pauta no seletor ao lado de “Acidente”.</span>{hasGrid && <span>• “Importar ritmo da grade” copia os toques para a pauta de percussão.</span>}</div>
  </div>;
}
