"use client";

import { useState, type MouseEvent } from "react";
import type { InstrumentComposition, NoteTechnique } from "@/lib/music";
import { KEY_SIGNATURES } from "@/lib/music-theory";

type Clef = "treble" | "bass";
type Props = {
  instrument: string;
  composition: InstrumentComposition;
  onChange: <K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) => void;
  /** Passo em reprodução (cursor), -1 quando parado. */
  currentStep?: number;
  selectedStep?: number;
  onSelectStep?: (step: number) => void;
};

const STEP_LABELS = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];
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
const BOTTOM_NOTE: Record<Clef, { letter: string; octave: number }> = {
  treble: { letter: "E", octave: 4 },
  bass: { letter: "G", octave: 2 },
};
const STAFF_TOP = 58;
const STAFF_BOTTOM = 98;
const STAFF_STEP = 5;
const SVG_HEIGHT = 152;
const STEP_WIDTH = 62;
const BASE_LEFT = 86;

function noteForPosition(clef: Clef, position: number, accidental: string) {
  const base = BOTTOM_NOTE[clef];
  const startIndex = base.octave * 7 + LETTERS.indexOf(base.letter);
  const absolute = startIndex + position;
  const octave = Math.floor(absolute / 7);
  const letter = LETTERS[((absolute % 7) + 7) % 7];
  return `${letter}${ACCIDENTAL[accidental] ?? ""}${octave}`;
}

function positionForNote(clef: Clef, note: string) {
  const match = /^([A-G])([#b]{0,2})(-?\d{1,2})$/i.exec(note || "");
  if (!match) return null;
  const base = BOTTOM_NOTE[clef];
  const absolute = Number(match[3]) * 7 + LETTERS.indexOf(match[1].toUpperCase());
  const startIndex = base.octave * 7 + LETTERS.indexOf(base.letter);
  return absolute - startIndex;
}

/** Posição (0–8, dentro da pauta) de uma letra da armadura nesta clave. */
function keyAccidentalPosition(clef: Clef, accidental: string) {
  const letter = accidental.replace(/[#b]/g, "").toUpperCase();
  for (let octave = 1; octave <= 6; octave++) {
    const position = positionForNote(clef, `${letter}${octave}`);
    if (position !== null && position >= 0 && position <= 8) return position;
  }
  return 4;
}

function noteY(position: number) { return STAFF_BOTTOM - position * STAFF_STEP; }

function Staff({ clef, label, notes, techniques, durations, ties, dynamics, chords, keySignature, currentStep, selectedStep, onSelectStep, onNote, onTechnique, accidental, setAccidental, instrument }: {
  clef: Clef;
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
  instrument: string;
}) {
  const techniqueOptions = TECHNIQUE_OPTIONS[instrument] ?? TECHNIQUE_OPTIONS.metais;
  const [hovered, setHovered] = useState<{ index: number; position: number } | null>(null);
  const keyEntry = KEY_SIGNATURES.find((item) => item.value === keySignature);
  const keyAccidentals = keyEntry?.accidentals ?? [];
  const left = BASE_LEFT + keyAccidentals.length * 15 + 26; // clave + armadura + fórmula 4/4
  const svgWidth = left + STEP_WIDTH * 16 + 14;

  function pointerCell(event: MouseEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * svgWidth;
    const y = ((event.clientY - bounds.top) / bounds.height) * SVG_HEIGHT;
    const index = Math.floor((x - left) / STEP_WIDTH);
    if (index < 0 || index >= 16) return null;
    const position = Math.max(-6, Math.min(16, Math.round((STAFF_BOTTOM - y) / STAFF_STEP)));
    return { index, y, position };
  }

  function handleStaffClick(event: MouseEvent<SVGSVGElement>) {
    const cell = pointerCell(event);
    if (!cell || cell.y < 34 || cell.y > 126) return;
    onSelectStep?.(cell.index);
    const next = noteForPosition(clef, cell.position, accidental);
    onNote(cell.index, notes[cell.index] === next ? "" : next);
  }

  return <div className="mt-4 rounded-2xl border border-tinta/10 bg-white p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-sm font-bold text-lago">{label}</p><p className="text-xs text-tinta/55">Clique na altura desejada para inserir; clique de novo na mesma nota para remover.</p></div>
      <label className="flex items-center gap-2 text-xs font-semibold text-tinta/65">Acidente
        <select aria-label={`Acidente para ${label}`} className="input !w-auto !py-1.5 !px-2 text-xs" value={accidental} onChange={(event) => setAccidental(event.target.value)}>
          {Object.entries(NATURAL_LABEL).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
    </div>
    <div className="studio-stave-scroll mt-3 overflow-x-auto pb-2">
      <svg viewBox={`0 0 ${svgWidth} ${SVG_HEIGHT}`} width={svgWidth} height={SVG_HEIGHT} role="img" aria-label={`Pauta em clave de ${clef === "treble" ? "sol" : "fá"}, tonalidade ${keyEntry?.label ?? keySignature}; clique para inserir notas`} onClick={handleStaffClick} onMouseMove={(event) => setHovered(pointerCell(event))} onMouseLeave={() => setHovered(null)} className="block max-w-none select-none touch-manipulation">
        <rect x={left} y="42" width={STEP_WIDTH * 16} height="78" rx="8" fill="#F9F9EA" />
        {currentStep >= 0 && <rect x={left + currentStep * STEP_WIDTH + 1} y="36" width={STEP_WIDTH - 2} height="90" rx="6" fill="#F9834E" fillOpacity="0.16" pointerEvents="none" />}
        {selectedStep >= 0 && <rect x={left + selectedStep * STEP_WIDTH + 1} y="42" width={STEP_WIDTH - 2} height="78" fill="none" stroke="#28799F" strokeOpacity="0.55" strokeWidth="1.6" strokeDasharray="4 3" pointerEvents="none" />}
        {Array.from({ length: 17 }).map((_, index) => <line key={`v-${index}`} x1={left + index * STEP_WIDTH} x2={left + index * STEP_WIDTH} y1="43" y2="120" stroke="#28799F" strokeOpacity={index % 4 === 0 ? 0.32 : 0.09} strokeWidth={index % 4 === 0 ? 1.8 : 1} />)}
        {[0, 1, 2, 3, 4].map((index) => <line key={`staff-${index}`} x1={left - keyAccidentals.length * 15 - 30} x2={svgWidth - 10} y1={STAFF_TOP + index * 10} y2={STAFF_TOP + index * 10} stroke="#28799F" strokeWidth="1.4" />)}
        {/* Barra final dupla */}
        <line x1={svgWidth - 16} x2={svgWidth - 16} y1={STAFF_TOP} y2={STAFF_BOTTOM} stroke="#28799F" strokeWidth="1.4" />
        <line x1={svgWidth - 11} x2={svgWidth - 11} y1={STAFF_TOP} y2={STAFF_BOTTOM} stroke="#28799F" strokeWidth="3.4" />
        <text x="18" y="106" fontSize="72" fill="#28799F" fontFamily="serif">{clef === "treble" ? "𝄞" : "𝄢"}</text>
        <text x="18" y="24" fontSize="11" fontWeight="700" fill="#28799F">{clef === "treble" ? "SOL" : "FÁ"}</text>
        {/* Armadura da tonalidade */}
        {keyAccidentals.map((acc, index) => {
          const position = keyAccidentalPosition(clef, acc);
          const symbol = acc.includes("#") ? "♯" : acc.includes("b") ? "♭" : "";
          return <text key={`${acc}-${index}`} x={BASE_LEFT - 24 + index * 15} y={noteY(position) + 6} fontSize="22" fill="#28799F" fontFamily="serif">{symbol}</text>;
        })}
        <text x={left - 24} y={STAFF_TOP + 14} fontSize="17" fontWeight="800" fill="#28799F" fontFamily="serif">4</text>
        <text x={left - 24} y={STAFF_BOTTOM - 2} fontSize="17" fontWeight="800" fill="#28799F" fontFamily="serif">4</text>
        {keyEntry && <text x={BASE_LEFT - 24} y="24" fontSize="11" fontWeight="700" fill="#28799F">{keyEntry.label}</text>}
        {/* Cifras acima da pauta, alinhadas aos passos */}
        {chords?.map((chord, index) => chord ? (
          <text key={`chord-${index}`} x={left + index * STEP_WIDTH + STEP_WIDTH / 2} y="30" textAnchor="middle" fontSize="14" fontWeight="800" fill="#F9834E">{chord}</text>
        ) : null)}
        {hovered && !notes[hovered.index] && (
          <ellipse cx={left + hovered.index * STEP_WIDTH + STEP_WIDTH / 2} cy={noteY(hovered.position)} rx="7.5" ry="5.4" transform={`rotate(-18 ${left + hovered.index * STEP_WIDTH + STEP_WIDTH / 2} ${noteY(hovered.position)})`} fill="#28799F" fillOpacity="0.28" pointerEvents="none" />
        )}
        {notes.map((note, index) => {
          if (!note) return null;
          const pos = positionForNote(clef, note);
          if (pos === null) return null;
          const x = left + index * STEP_WIDTH + STEP_WIDTH / 2;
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
            <ellipse cx={x} cy={y} rx="7.5" ry="5.4" transform={`rotate(-18 ${x} ${y})`} fill={(durations[index] ?? 1) >= 8 ? "#FFFFFF" : playing ? "#173D4E" : "#F9834E"} stroke="#28799F" strokeWidth="1.4" />
            {ties[index] && index < 15 && <path d={`M ${x + 8} ${y - 8} Q ${x + STEP_WIDTH / 2} ${y - 18} ${x + STEP_WIDTH - 8} ${y - 8}`} fill="none" stroke="#28799F" strokeWidth="1.6" />}
            {techniques[index] && techniques[index] !== "none" && <text x={x} y={y - 36} textAnchor="middle" fontSize="13" fontWeight="900" fill="#B34A12">{techniqueOptions.find((option) => option.value === techniques[index])?.symbol ?? ""}</text>}
            {(dynamics[index] ?? 3) !== 3 && <text x={x} y="126" textAnchor="middle" fontSize="11" fontStyle="italic" fontWeight="800" fill="#28799F">{DYNAMIC_LABELS[dynamics[index] ?? 3]}</text>}
            <line x1={stemUp ? x + 7 : x - 7} x2={stemUp ? x + 7 : x - 7} y1={y - 1} y2={stemUp ? y - 29 : y + 29} stroke="#28799F" strokeWidth="1.5" />
            <text x={x} y={y + (stemUp ? 20 : -14)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#28799F">{note}</text>
          </g>;
        })}
        {Array.from({ length: 16 }).map((_, index) => <g key={`step-${index}`}>
          <text x={left + index * STEP_WIDTH + STEP_WIDTH / 2} y="139" textAnchor="middle" fontSize="11" fill={currentStep === index ? "#F9834E" : "#28799F"} fontWeight="800">{STEP_LABELS[index]}</text>
          <text x={left + index * STEP_WIDTH + STEP_WIDTH / 2} y="150" textAnchor="middle" fontSize="9" fill="#28799F" fillOpacity="0.6">{index + 1}</text>
        </g>)}
      </svg>
    </div>
    <div className="step-grid-16 mt-2">
      {notes.map((note, index) => <div key={index} className={`min-w-0 rounded-lg p-1.5 text-center ${selectedStep === index ? "bg-lago/10 ring-1 ring-lago/40" : "bg-areia"} ${currentStep === index ? "ring-2 ring-sol" : ""}`}>
        <span className="block text-[10px] font-bold text-tinta/45">{index + 1}</span>
        <button type="button" onClick={() => onSelectStep?.(index)} aria-label={`Selecionar passo ${index + 1}${note ? `, nota ${note}` : ", sem nota"}`} aria-pressed={selectedStep === index} className="block min-h-5 w-full truncate text-xs font-bold text-lago">{note || "—"}</button>
        <div className="mt-1 flex items-center justify-center gap-1">
          {note && <button type="button" aria-label={`Apagar nota do passo ${index + 1}`} title="Apagar nota" onClick={() => onNote(index, "")} className="text-[10px] font-bold text-sol-700 underline">×</button>}
          {note && <select aria-label={`Técnica da nota ${index + 1}`} title={techniqueOptions.find((option) => option.value === techniques[index])?.hint} className="max-w-full rounded-full border border-tinta/15 bg-white px-1 py-0.5 text-[9px]" value={techniques[index] ?? "none"} onChange={(event) => onTechnique(index, event.target.value as InstrumentComposition["techniques"][number])}>{techniqueOptions.map((option) => <option key={option.value} value={option.value}>{option.symbol ? `${option.symbol} ` : ""}{option.label}</option>)}</select>}
        </div>
      </div>)}
    </div>
  </div>;
}

export default function MusicStaveEditor({ instrument, composition, onChange, currentStep = -1, selectedStep = -1, onSelectStep }: Props) {
  const [trebleAccidental, setTrebleAccidental] = useState("natural");
  const [bassAccidental, setBassAccidental] = useState("natural");
  const keySignature = composition.keySignature ?? "C";
  const shared = { keySignature, currentStep, selectedStep, onSelectStep, instrument };
  const step = Math.min(15, Math.max(0, selectedStep));
  const inBass = Boolean(composition.bassNotes[step]) && !composition.notes[step];
  const technique = inBass ? composition.bassTechniques[step] : composition.techniques[step];
  const durationKey = inBass ? "bassDurations" : "durations";
  const tieKey = inBass ? "bassTies" : "ties";
  const dynamicKey = inBass ? "bassDynamics" : "dynamics";
  const amountKey = inBass ? "bassTechniqueAmounts" : "techniqueAmounts";
  return <div>
    <p className="mb-1 text-sm text-tinta/65">As duas pautas ficam alinhadas aos 16 passos (cada coluna é uma semicolcheia). Escolha o acidente e clique na altura da nota; as cifras aparecem acima da pauta de sol.</p>
    <Staff clef="treble" label="Clave de sol · região aguda" notes={composition.notes} techniques={composition.techniques} durations={composition.durations} ties={composition.ties} dynamics={composition.dynamics} chords={composition.chords} onNote={(index, value) => onChange("notes", index, value)} onTechnique={(index, value) => onChange("techniques", index, value)} accidental={trebleAccidental} setAccidental={setTrebleAccidental} {...shared} />
    <Staff clef="bass" label="Clave de fá · região grave" notes={composition.bassNotes} techniques={composition.bassTechniques} durations={composition.bassDurations} ties={composition.bassTies} dynamics={composition.bassDynamics} onNote={(index, value) => onChange("bassNotes", index, value)} onTechnique={(index, value) => onChange("bassTechniques", index, value)} accidental={bassAccidental} setAccidental={setBassAccidental} {...shared} />
    <div className="mt-3 rounded-2xl bg-areia/70 p-3" aria-label="Detalhes da nota selecionada">
      <p className="text-xs font-extrabold text-lago">Nota do passo {step + 1}{inBass ? " (clave de fá)" : ""} · duração, ligadura e dinâmica</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="text-[11px] font-bold text-tinta/65">Duração
          <select className="input mt-1 !w-auto !py-1.5 text-xs" value={composition[durationKey][step] ?? 1} onChange={(event) => onChange(durationKey, step, Number(event.target.value))} aria-label="Duração da nota selecionada">
            <option value={1}>Semicolcheia (1 passo)</option><option value={2}>Colcheia (2)</option><option value={3}>Colcheia pontuada (3)</option><option value={4}>Semínima (4)</option><option value={6}>Semínima pontuada (6)</option><option value={8}>Mínima (8)</option><option value={12}>Mínima pontuada (12)</option><option value={16}>Semibreve (16)</option>
          </select>
        </label>
        <label className="text-[11px] font-bold text-tinta/65">Dinâmica
          <select className="input mt-1 !w-auto !py-1.5 text-xs" value={composition[dynamicKey][step] ?? 3} onChange={(event) => onChange(dynamicKey, step, Number(event.target.value))} aria-label="Dinâmica da nota selecionada">
            <option value={1}>pp · bem suave</option><option value={2}>p · suave</option><option value={3}>mf · médio</option><option value={4}>f · forte</option><option value={5}>ff · fortíssimo</option>
          </select>
        </label>
        {technique === "bend" && <label className="text-[11px] font-bold text-tinta/65">Alvo do bend
          <select className="input mt-1 !w-auto !py-1.5 text-xs" value={composition[amountKey][step] ?? 1} onChange={(event) => onChange(amountKey, step, Number(event.target.value))} aria-label="Alvo do bend em semitons">
            <option value={0.5}>Meio tom</option><option value={1}>1 tom</option><option value={1.5}>1 tom e meio</option><option value={2}>2 tons</option>
          </select>
        </label>}
        <button type="button" aria-pressed={Boolean(composition[tieKey][step])} onClick={() => onChange(tieKey, step, !composition[tieKey][step])} className={`btn !px-3 !py-1.5 text-xs ${composition[tieKey][step] ? "btn-sol" : "btn-creme"}`} title="Liga esta nota à mesma nota no passo seguinte, sem novo ataque">⌒ Ligadura</button>
        <span className="text-[11px] text-tinta/55">Sem nota no passo, ele é uma pausa. A técnica fica no seletor sob cada nota.</span>
      </div>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-tinta/60"><span>• Clique novamente na mesma posição para remover a nota.</span><span>• Acidentes: natural, sustenido, bemol e dobrados.</span><span>• A armadura segue a tonalidade escolhida no inspetor.</span></div>
  </div>;
}
