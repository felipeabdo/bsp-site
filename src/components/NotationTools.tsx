"use client";

import { useState } from "react";
import {
  TIME_SIGNATURES,
  isValidTimeSignature,
  type InstrumentComposition,
  type NotationMark,
  type NotationMarkKind,
  type StaffClef,
  type Subdivision,
} from "@/lib/music";
import { KEY_SIGNATURES } from "@/lib/music-theory";

export type WritingTool = {
  /** Valor base em passos: 16 semibreve … 1 semicolcheia; 0,5 fusa (só na pauta do Timbau ou em fusa). */
  durationSteps: number;
  dotted: boolean;
  triplet: boolean;
  rest: boolean;
  accidental: string;
  tie: boolean;
};

export const DEFAULT_WRITING_TOOL: WritingTool = {
  durationSteps: 2,
  dotted: false,
  triplet: false,
  rest: false,
  accidental: "natural",
  tie: false,
};

export function writingDurationSteps(tool: WritingTool): number {
  return tool.dotted ? Math.round(tool.durationSteps * 1.5) : tool.durationSteps;
}

/** Valor do pincel da pauta do Timbau, em ticks (96 por compasso,
 *  6 por passo). Pontuado não passa por `writingDurationSteps`
 *  (que arredondaria 1,5 passo para 2): o ponto é 9 ticks por
 *  passo. Fusa pontuada não existe (4,5 ticks). */
export function writingDurationTicks(tool: WritingTool): number {
  if (tool.triplet) {
    return ({ 8: 32, 4: 16, 2: 8, 1: 4 } as Record<number, number>)[tool.durationSteps] ?? 8;
  }
  if (tool.dotted) return Math.round(tool.durationSteps * 9);
  return tool.durationSteps * 6;
}

const VALUES = [
  { steps: 16, glyph: "𝅝", label: "Semibreve" },
  { steps: 8, glyph: "𝅗𝅥", label: "Mínima" },
  { steps: 4, glyph: "𝅘𝅥", label: "Semínima" },
  { steps: 2, glyph: "𝅘𝅥𝅮", label: "Colcheia" },
  { steps: 1, glyph: "𝅘𝅥𝅯", label: "Semicolcheia" },
] as const;

const ACCIDENTALS = [
  { value: "natural", glyph: "♮", label: "Natural" },
  { value: "sharp", glyph: "♯", label: "Sustenido" },
  { value: "flat", glyph: "♭", label: "Bemol" },
  { value: "doubleSharp", glyph: "𝄪", label: "Dobrado sustenido" },
  { value: "doubleFlat", glyph: "𝄫", label: "Dobrado bemol" },
] as const;

export function NotationToolbar({ tool, onTool, onOpenPalettes, positionLabel, subdivision = 16, timbauStaff = false }: {
  tool: WritingTool;
  onTool: (next: WritingTool) => void;
  onOpenPalettes: () => void;
  positionLabel: string;
  /** Subdivisão do naipe: em 32, a fusa (1 célula) e a semicolcheia
   *  pontuada (3 células) entram, e a tercina sai (não alinha). */
  subdivision?: Subdivision;
  /** A pauta do Timbau tem 6 ticks por passo: fusa e semicolcheia pontuada entram. */
  timbauStaff?: boolean;
}) {
  const dotDisabled = tool.triplet || tool.durationSteps === 16 || tool.durationSteps === 0.5 || (tool.durationSteps === 1 && !timbauStaff && subdivision !== 32);
  const tripletDisabled = tool.dotted || tool.durationSteps === 16 || tool.durationSteps === 0.5 || (subdivision === 32 && !timbauStaff);
  return <div className="notation-toolbar" data-notation-toolbar="true" aria-label="Barra de escrita da pauta">
    <div className="notation-toolbar-group" data-notation-group="values" role="group" aria-label="Valor da nota ou pausa">
      {VALUES.map((value) => <button
        key={value.steps}
        type="button"
        aria-pressed={tool.durationSteps === value.steps}
        aria-label={value.label}
        title={value.label}
        onClick={() => onTool({ ...tool, durationSteps: value.steps })}
        className={`notation-tool-button ${tool.durationSteps === value.steps ? "notation-tool-active" : ""}`}
      ><span aria-hidden="true" className="notation-glyph">{value.glyph}</span><span className="notation-tool-label">{value.label}</span></button>)}
      <button type="button" disabled={!timbauStaff && subdivision !== 32} aria-pressed={tool.durationSteps === 0.5} aria-label={timbauStaff || subdivision === 32 ? "Fusa" : "Fusa (só na pauta do Timbau ou em fusa)"} title={timbauStaff || subdivision === 32 ? "Fusa (1 célula)" : "Fusa só entra na pauta do Timbau ou com a subdivisão em fusa."} onClick={() => onTool({ ...tool, durationSteps: 0.5, dotted: false, triplet: false })} className={`notation-tool-button ${tool.durationSteps === 0.5 ? "notation-tool-active" : ""} ${timbauStaff || subdivision === 32 ? "" : "notation-tool-disabled"}`}>
        <span aria-hidden="true" className="notation-glyph">𝅘𝅥𝅰</span><span className="notation-tool-label">Fusa</span>
      </button>
      <button type="button" disabled aria-label="Semifusa (não cabe na régua de 96 ticks)" title="Semifusa não entra: precisaria de 192 ticks por compasso (a régua tem 96)." className="notation-tool-button notation-tool-disabled">
        <span aria-hidden="true" className="notation-glyph">𝅘𝅥𝅱</span><span className="notation-tool-label">Semifusa</span>
      </button>
    </div>
    <div className="notation-toolbar-group" data-notation-group="modifiers" role="group" aria-label="Ponto, ligadura, tercina e pausa">
      <button type="button" aria-pressed={tool.dotted} disabled={dotDisabled}
        title={tool.durationSteps === 0.5 ? "Fusa pontuada não existe (seriam 4,5 ticks)." : tool.durationSteps === 1 && !timbauStaff && subdivision !== 32 ? "Semicolcheia pontuada não entra: a pauta é quantizada em ticks inteiros." : "Ponto de aumento"}
        onClick={() => onTool({ ...tool, dotted: !tool.dotted })}
        className={`notation-tool-button ${tool.dotted ? "notation-tool-active" : ""}`}>
        <span aria-hidden="true" className="notation-glyph">𝅘𝅥𝅮.</span><span className="notation-tool-label">Ponto</span>
      </button>
      <button type="button" aria-pressed={tool.tie} title="Ligadura para a próxima nota igual"
        onClick={() => onTool({ ...tool, tie: !tool.tie })}
        className={`notation-tool-button ${tool.tie ? "notation-tool-active" : ""}`}>
        <span aria-hidden="true" className="notation-glyph">‿</span><span className="notation-tool-label">Ligadura</span>
      </button>
      <button type="button" aria-pressed={tool.triplet} disabled={tripletDisabled} title={subdivision === 32 && !timbauStaff ? "Tercina não cabe em fusa: os ataques de 4 ticks não alinham com as células de 3 ticks — fica preservada na pauta." : "Tercina: 3 notas no espaço de 2"}
        onClick={() => onTool({ ...tool, triplet: !tool.triplet })}
        className={`notation-tool-button ${tool.triplet ? "notation-tool-active" : ""}`}>
        <span aria-hidden="true" className="notation-glyph">3</span><span className="notation-tool-label">Tercina</span>
      </button>
      <button type="button" aria-pressed={tool.rest} title="Escrever pausa com o valor escolhido"
        onClick={() => onTool({ ...tool, rest: !tool.rest })}
        className={`notation-tool-button ${tool.rest ? "notation-tool-active" : ""}`}>
        <span aria-hidden="true" className="notation-glyph">𝄽</span><span className="notation-tool-label">Pausa</span>
      </button>
    </div>
    <div className="notation-toolbar-group" data-notation-group="accidentals" role="group" aria-label="Acidente">
      {ACCIDENTALS.map((accidental) => <button
        key={accidental.value}
        type="button"
        aria-pressed={tool.accidental === accidental.value}
        aria-label={accidental.label}
        title={accidental.label}
        onClick={() => onTool({ ...tool, accidental: accidental.value })}
        className={`notation-tool-button notation-tool-compact ${tool.accidental === accidental.value ? "notation-tool-active" : ""}`}
      ><span aria-hidden="true" className="notation-glyph">{accidental.glyph}</span></button>)}
    </div>
    <div className="notation-toolbar-end">
      <span className="notation-position" aria-live="polite">{positionLabel}</span>
      <button type="button" onClick={onOpenPalettes} className="btn btn-sol !px-3 !py-2 text-xs font-extrabold">
        Símbolos
      </button>
    </div>
  </div>;
}

export type NotationMarkInput = {
  kind: NotationMarkKind;
  value: string;
  durationTicks?: number;
  staff?: "treble" | "bass" | "percussion";
  text?: string;
};

const ARTICULATIONS = [
  { value: "accent", glyph: ">", label: "Acento", hint: "ataque mais forte" },
  { value: "staccato", glyph: "·", label: "Staccato", hint: "curto e destacado" },
  { value: "tenuto", glyph: "—", label: "Tenuto", hint: "valor cheio" },
  { value: "marcato", glyph: "^", label: "Marcato", hint: "ataque bem forte" },
  { value: "fermata", glyph: "𝄐", label: "Fermata", hint: "segura a nota" },
  { value: "cesura", glyph: "//", label: "Cesura", hint: "corte e respiro" },
  { value: "breath", glyph: "ʼ", label: "Respiração", hint: "respiro curto" },
] as const;

const DYNAMICS = ["pp", "p", "mp", "mf", "f", "ff", "sf", "rf", "sfz"] as const;

const CLEFS: { value: StaffClef; glyph: string; label: string }[] = [
  { value: "treble", glyph: "𝄞", label: "Sol" },
  { value: "bass", glyph: "𝄢", label: "Fá" },
  { value: "alto", glyph: "𝄡", label: "Dó alto" },
  { value: "tenor", glyph: "𝄡", label: "Dó tenor" },
  { value: "percussion", glyph: "𝄥", label: "Percussão" },
];

export function notationMarkLabel(mark: NotationMark): string {
  const bar = Math.floor(mark.tick / 96) + 1;
  const step = Math.floor((mark.tick % 96) / 6) + 1;
  const names: Record<string, string> = {
    accent: "Acento", staccato: "Staccato", tenuto: "Tenuto", marcato: "Marcato",
    fermata: "Fermata", cesura: "Cesura", breath: "Respiração",
    crescendo: "Crescendo", diminuendo: "Diminuendo",
    "repeat-start": "Início de repetição", "repeat-end": "Fim de repetição",
    "repeat-both": "Repetição dupla", "barline-final": "Barra final",
    "barline-double": "Barra dupla", segno: "Segno", coda: "Coda",
    "to-coda": "To Coda", fine: "Fine", dc: "D.C.", ds: "D.S.",
    "dc-al-fine": "D.C. al Fine", "ds-al-coda": "D.S. al Coda", "dc-al-coda": "D.C. al Coda",
    rest: "Pausa escrita", triplet: "Tercina",
  };
  const base = mark.kind === "dynamic" ? `Dinâmica ${mark.value}`
    : mark.kind === "swing" ? `Swing ${mark.value.replace("swing-", "").replace(":", " · ")}%`
    : mark.kind === "beam" ? `Agrupamento ${mark.value.slice(5)}`
    : mark.kind === "ending" ? `Casa ${mark.value.slice(-1)}ª`
    : mark.kind === "rehearsal" ? `Ensaio ${mark.text || mark.value}`
    : mark.kind === "clef-change" ? `Troca de clave · ${mark.value.slice(5)}`
    : mark.kind === "key-change" ? `Troca de armadura · ${mark.value.slice(4)}`
    : mark.kind === "time-change" ? `Troca de fórmula · ${mark.value.slice(5)}`
    : names[mark.value] ?? mark.value;
  return `${base} · compasso ${bar}, passo ${step}`;
}

/** Sub-visão das paletas (só o estudo divide; a música completa usa "all"). */
export type NotationPaletteSections = "som" | "forma" | "notacao" | "aplicados" | "all";

function PaletteSection({ title, effect, children, open = false, onToggle }: {
  title: string;
  effect: string;
  children: React.ReactNode;
  open?: boolean;
  /** Quando dado, o <details> vira acordeão controlado (1 aberto por vez). */
  onToggle?: () => void;
}) {
  // Acordeão controlado (só o estudo): o <details> nativo + o `open` do
  // React entram em conflito — o toggle nativo dispara onToggle e a troca
  // do atributo `open` pelo React dispara outro, e a seção aberta atrasa
  // uma (clicar em Fórmulas abria Claves). Com onToggle, o clique no
  // resumo é interceptado (preventDefault) e só o React manda no `open`.
  if (onToggle) {
    return <details className="notation-palette-section" open={open}>
      <summary onClick={(event) => { event.preventDefault(); onToggle(); }}>
        <span>{title}</span>
        <span className="notation-palette-effect">{effect}</span>
      </summary>
      <div className="notation-palette-body">{children}</div>
    </details>;
  }
  return <details className="notation-palette-section" open={open}>
    <summary>
      <span>{title}</span>
      <span className="notation-palette-effect">{effect}</span>
    </summary>
    <div className="notation-palette-body">{children}</div>
  </details>;
}

export function NotationPalettes({
  composition,
  currentTick,
  rangeTicks,
  positionLabel,
  onToggleMark,
  onRemoveMark,
  onMeta,
  sections = "all",
  exclusive = false,
}: {
  composition: InstrumentComposition;
  currentTick: number;
  rangeTicks: number;
  positionLabel: string;
  onToggleMark: (mark: NotationMarkInput) => void;
  onRemoveMark: (mark: NotationMark) => void;
  onMeta: (patch: Partial<InstrumentComposition>) => void;
  /** Quais seções mostrar: "all" (música completa) ou uma sub-visão do estudo. */
  sections?: NotationPaletteSections;
  /** Acordeão exclusivo: só 1 seção aberta por vez (estudo, sem rolagem). */
  exclusive?: boolean;
}) {
  const [staff, setStaff] = useState<"treble" | "bass" | "percussion">("treble");
  const [rehearsal, setRehearsal] = useState("A");
  const [customTop, setCustomTop] = useState(7);
  const [customBottom, setCustomBottom] = useState(8);
  // Divisão das seções por sub-visão do estudo (mesma ordem do render).
  const showSom = sections === "all" || sections === "som";
  const showForma = sections === "all" || sections === "forma";
  const showNotacao = sections === "all" || sections === "notacao";
  const showAplicados = sections === "all" || sections === "aplicados";
  const [openSection, setOpenSection] = useState<string | null>(null);
  const visibleSectionKeys = [
    ...(showForma ? ["agrupamento"] : []),
    ...(showSom ? ["articulacoes", "dinamicas", "swing"] : []),
    ...(showForma ? ["repeticoes", "segno"] : []),
    ...(showNotacao ? ["claves", "armaduras", "formulas"] : []),
    ...(showNotacao && sections !== "all" ? ["personalizada"] : []),
    ...(showAplicados ? ["aplicados"] : []),
  ];
  // No modo exclusivo, a primeira seção visível nasce aberta; trocar de
  // sub-aba reabre a primeira dela (sem useEffect: deriva do estado).
  const effectiveOpen = exclusive
    ? (openSection && visibleSectionKeys.includes(openSection) ? openSection : visibleSectionKeys[0] ?? null)
    : null;
  const sectionProps = (key: string, defaultOpen: boolean) => exclusive
    ? { open: effectiveOpen === key, onToggle: () => setOpenSection(effectiveOpen === key ? null : key) }
    : { open: defaultOpen };
  const marks = composition.notationMarks ?? [];
  const isActive = (kind: NotationMarkKind, value: string) =>
    marks.some((mark) => mark.kind === kind && mark.value === value && mark.tick === currentTick);
  const symbolButton = (
    kind: NotationMarkKind,
    value: string,
    glyph: string,
    label: string,
    durationTicks?: number,
    text?: string,
  ) => <button
    key={`${kind}-${value}`}
    type="button"
    aria-pressed={isActive(kind, value)}
    aria-label={label}
    title={`${label} — aplicar em ${positionLabel}; tocar de novo remove`}
    onClick={() => onToggleMark({ kind, value, durationTicks, staff, text })}
    className={`notation-symbol-button ${isActive(kind, value) ? "notation-tool-active" : ""}`}
  ><span aria-hidden="true" className="notation-glyph">{glyph}</span><span>{label}</span></button>;

  const customTime = `${customTop}/${customBottom}`;
  // Pares "inicial / neste ponto" das fórmulas e o formulário personalizado.
  // Na música completa ficam numa só seção; no estudo viram duas seções —
  // a altura do painel não cabe os dois juntos a 768 px.
  const formulasPairs = (
    <div className="notation-symbol-grid">
      {TIME_SIGNATURES.map((time) => <span key={time.value} className="notation-symbol-pair">
        <button type="button" className={`notation-symbol-button ${composition.timeSignature === time.value ? "notation-tool-active" : ""}`}
          aria-pressed={composition.timeSignature === time.value}
          aria-label={`Fórmula inicial ${time.label}`}
          onClick={() => onMeta({ timeSignature: time.value })}>
          <span aria-hidden="true" className="notation-glyph">{time.value}</span><span>Inicial</span>
        </button>
        {symbolButton("time-change", `time:${time.value}`, time.value, `Trocar para ${time.value} neste ponto`)}
      </span>)}
    </div>
  );
  const formulasCustom = (
    <div className="mt-3 rounded-2xl bg-areia/70 p-3">
      <p className="text-xs font-extrabold text-lago">Fórmula personalizável</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-extrabold text-tinta/60">Unidade de compasso
          <input aria-label="Unidade de compasso (numerador)" type="number" min={1} max={16}
            className="input mt-1 !w-20 !py-1.5 text-sm" value={customTop}
            onChange={(event) => setCustomTop(Math.min(16, Math.max(1, Number(event.target.value) || 1)))} />
        </label>
        <span className="pb-2 font-black text-lago">/</span>
        <label className="text-[11px] font-extrabold text-tinta/60">Unidade de tempo
          <select aria-label="Unidade de tempo (denominador)" className="input mt-1 !w-24 !py-1.5 text-sm"
            value={customBottom} onChange={(event) => setCustomBottom(Number(event.target.value))}>
            <option value={2}>2 · mínima</option>
            <option value={4}>4 · semínima</option>
            <option value={8}>8 · colcheia</option>
            <option value={16}>16 · semicolcheia</option>
          </select>
        </label>
        <button type="button" className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
          disabled={!isValidTimeSignature(customTime)}
          onClick={() => onMeta({ timeSignature: customTime })}>
          Usar {customTime} inicial
        </button>
        <button type="button" className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
          disabled={!isValidTimeSignature(customTime)}
          onClick={() => onToggleMark({ kind: "time-change", value: `time:${customTime}`, staff })}>
          Trocar para {customTime} aqui
        </button>
      </div>
      <p className="notation-palette-note">A grade e a reprodução seguem em 16 passos por compasso de referência; a fórmula manda no agrupamento, nos acentos de tempo e na exportação.</p>
    </div>
  );
  return <div className="notation-palettes" data-notation-palettes="true" aria-label="Paletas de símbolos de notação">
    <div className="notation-palette-head">
      <div>
        <h4 className="font-display text-xl text-lago">Notação</h4>
        <p className="text-[11px] font-semibold text-tinta/60">
          Aplicando em {positionLabel}. Toque de novo no símbolo para remover.
        </p>
      </div>
      <label className="text-[11px] font-extrabold text-tinta/60">Pauta
        <select aria-label="Pauta dos símbolos" className="input mt-1 !w-auto !py-1.5 text-xs" value={staff}
          onChange={(event) => setStaff(event.target.value as typeof staff)}>
          <option value="treble">De cima</option>
          <option value="bass">De baixo</option>
          <option value="percussion">Percussão</option>
        </select>
      </label>
    </div>

    {showForma && <PaletteSection title="Agrupamento" effect="desenho + MusicXML" {...sectionProps("agrupamento", true)}>
      <div className="notation-symbol-grid notation-symbol-grid-4col">
        {symbolButton("beam", "beam:auto", "𝅘𝅥𝅮𝅘𝅥𝅮", "Automático", rangeTicks)}
        {symbolButton("beam", "beam:beat", "𝅘𝅥𝅮𝅘𝅥𝅮", "Por tempo", rangeTicks)}
        {symbolButton("beam", "beam:measure", "𝅘𝅥𝅮𝅘𝅥𝅮𝅘𝅥𝅮𝅘𝅥𝅮", "Compasso todo", rangeTicks)}
        {symbolButton("beam", "beam:none", "𝅘𝅥𝅮 𝅘𝅥𝅮", "Sem feixe", rangeTicks)}
      </div>
      <p className="notation-palette-note">Feixes ligam colcheias e semicolcheias vizinhas na pauta e na exportação.</p>
    </PaletteSection>}

    {showSom && <PaletteSection title="Articulações" effect="som + exportação" {...sectionProps("articulacoes", true)}>
      <div className="notation-symbol-grid notation-symbol-grid-4col">
        {ARTICULATIONS.map((item) => symbolButton("articulation", item.value, item.glyph, `${item.label} · ${item.hint}`))}
      </div>
    </PaletteSection>}

    {showSom && <PaletteSection title="Dinâmicas" effect="som + exportação" {...sectionProps("dinamicas", true)}>
      <div className="notation-symbol-grid notation-symbol-grid-dynamics">
        {DYNAMICS.map((value) => symbolButton("dynamic", value, value, `Dinâmica ${value}`))}
        {symbolButton("hairpin", "crescendo", "<", "Crescendo", rangeTicks)}
        {symbolButton("hairpin", "diminuendo", ">", "Diminuendo", rangeTicks)}
      </div>
      <p className="notation-palette-note">Crescendo e diminuendo valem no trecho selecionado (ou num compasso) e interpolam o volume.</p>
    </PaletteSection>}

    {showSom && <PaletteSection title="Swing" effect="som + MIDI" {...sectionProps("swing", false)}>
      <div className="notation-symbol-grid">
        {[55, 60, 66, 75].map((percent) => symbolButton("swing", `swing-8:${percent}`, "♪♪", `Colcheias ${percent}%`, rangeTicks))}
        {[55, 60, 66, 75].map((percent) => symbolButton("swing", `swing-16:${percent}`, "𝅘𝅥𝅯𝅘𝅥𝅯", `Semicolcheias ${percent}%`, rangeTicks))}
        {symbolButton("swing", "swing-8:50", "=", "Reto · sem swing", rangeTicks)}
      </div>
      <p className="notation-palette-note">Atrasa a segunda subdivisão do tempo. Tercinas não são atrasadas como subdivisão reta.</p>
    </PaletteSection>}

    {showForma && <PaletteSection title="Repetições e casas" effect="som + exportação" {...sectionProps("repeticoes", false)}>
      <div className="notation-symbol-grid notation-symbol-grid-4col">
        {symbolButton("repeat", "repeat-start", "𝄆", "Início de repetição")}
        {symbolButton("repeat", "repeat-end", "𝄇", "Fim de repetição")}
        {symbolButton("repeat", "repeat-both", "𝄇𝄆", "Repetição dupla")}
        {symbolButton("ending", "ending-1", "1ª", "Casa 1ª", rangeTicks)}
        {symbolButton("ending", "ending-2", "2ª", "Casa 2ª", rangeTicks)}
        {symbolButton("ending", "ending-3", "3ª", "Casa 3ª", rangeTicks)}
        {symbolButton("repeat", "barline-double", "𝄁", "Barra dupla")}
        {symbolButton("repeat", "barline-final", "𝄂", "Barra final")}
      </div>
      <p className="notation-palette-note">Na reprodução da partitura, o trecho repete e cada casa toca na sua vez.</p>
    </PaletteSection>}

    {showForma && <PaletteSection title="Segno, coda e ensaio" effect="som + exportação" {...sectionProps("segno", false)}>
      <div className="notation-symbol-grid notation-symbol-grid-5col">
        {symbolButton("navigation", "segno", "𝄋", "Segno")}
        {symbolButton("navigation", "coda", "𝄌", "Coda")}
        {symbolButton("navigation", "to-coda", "To Coda", "To Coda")}
        {symbolButton("navigation", "fine", "Fine", "Fine")}
        {symbolButton("navigation", "dc", "D.C.", "Da capo")}
        {symbolButton("navigation", "ds", "D.S.", "Dal segno")}
        {symbolButton("navigation", "dc-al-fine", "D.C. al Fine", "D.C. al Fine")}
        {symbolButton("navigation", "ds-al-coda", "D.S. al Coda", "D.S. al Coda")}
        {symbolButton("navigation", "dc-al-coda", "D.C. al Coda", "D.C. al Coda")}
      </div>
      <div className="notation-rehearsal-row mt-2 flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-extrabold text-tinta/60">Marca de ensaio
          <input aria-label="Texto da marca de ensaio" className="input mt-1 !w-24 !py-1.5 text-sm" maxLength={4}
            value={rehearsal} onChange={(event) => setRehearsal(event.target.value.toUpperCase())} />
        </label>
        <button type="button" className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"
          disabled={!/^[A-Z0-9]{1,4}$/.test(rehearsal)}
          onClick={() => onToggleMark({ kind: "rehearsal", value: rehearsal, text: rehearsal, staff })}>
          Aplicar marca {rehearsal || "—"}
        </button>
      </div>
    </PaletteSection>}

    {showNotacao && <PaletteSection title="Claves" effect="notação + exportação" {...sectionProps("claves", false)}>
      <p className="notation-palette-note">“Inicial” troca a clave da pauta; “neste ponto” escreve a troca onde você está, sem mudar a altura já escrita.</p>
      <div className="notation-symbol-grid">
        {CLEFS.map((clef) => <span key={clef.value} className="notation-symbol-pair">
          <button type="button" className="notation-symbol-button"
            aria-label={`Clave inicial de ${clef.label}`}
            onClick={() => onMeta(staff === "bass" ? { bassClef: clef.value } : { trebleClef: clef.value })}>
            <span aria-hidden="true" className="notation-glyph">{clef.glyph}</span><span>{clef.label} inicial</span>
          </button>
          {symbolButton("clef-change", `clef:${clef.value}`, clef.glyph, `${clef.label} neste ponto`)}
        </span>)}
      </div>
    </PaletteSection>}

    {showNotacao && <PaletteSection title="Armaduras" effect="notação + exportação" {...sectionProps("armaduras", false)}>
      <label className="text-[11px] font-extrabold text-tinta/60">Tonalidade
        <select aria-label="Armadura inicial" className="input mt-1 !w-full !py-2 text-sm"
          value={composition.keySignature}
          onChange={(event) => onMeta({ keySignature: event.target.value })}>
          {KEY_SIGNATURES.map((key) => <option key={key.value} value={key.value}>{key.label}</option>)}
        </select>
      </label>
      <div className="notation-symbol-grid notation-symbol-grid-keys mt-2">
        {KEY_SIGNATURES.map((key) => symbolButton("key-change", `key:${key.value}`, key.value, `Trocar para ${key.label} neste ponto`))}
      </div>
      <p className="notation-palette-note">A troca é notação: não transpõe notas já escritas.</p>
    </PaletteSection>}

    {sections === "all" && showNotacao && <PaletteSection title="Fórmulas de compasso" effect="agrupamento + exportação" {...sectionProps("formulas", false)}>
      {formulasPairs}
      {formulasCustom}
    </PaletteSection>}
    {sections !== "all" && showNotacao && <PaletteSection title="Fórmulas de compasso" effect="agrupamento + exportação" {...sectionProps("formulas", false)}>
      {formulasPairs}
    </PaletteSection>}
    {sections !== "all" && showNotacao && <PaletteSection title="Fórmula personalizada" effect="fórmula inicial ou troca" {...sectionProps("personalizada", false)}>
      {formulasCustom}
    </PaletteSection>}

    {showAplicados && <PaletteSection title={`Símbolos nesta pauta (${marks.length})`} effect="remover um a um" {...sectionProps("aplicados", false)}>
      {marks.length ? <ul className="notation-mark-list">
        {marks.map((mark) => <li key={mark.id}>
          <span title={notationMarkLabel(mark)}>{notationMarkLabel(mark)}</span>
          <button type="button" aria-label={`Remover ${notationMarkLabel(mark)}`}
            onClick={() => onRemoveMark(mark)}>Remover</button>
        </li>)}
      </ul> : <p className="notation-palette-note">Nenhum símbolo ainda. Escolha um passo ou trecho e aplique um símbolo acima.</p>}
    </PaletteSection>}
  </div>;
}
