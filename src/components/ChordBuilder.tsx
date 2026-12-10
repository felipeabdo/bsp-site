"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { InstrumentComposition, Voice } from "@/lib/music";
import { playRealNotesPreview } from "@/lib/music-preview";
import { PlayIcon } from "@/components/BspIcons";
import {
  KEY_SIGNATURES,
  buildChordSymbol,
  chordToMidiNotes,
  chordVoicingNotes,
  isValidChordSymbol,
  transposeChordSymbol,
  transposeNote,
} from "@/lib/music-theory";

/**
 * Montador de acordes + controles de tonalidade/transposição.
 *
 * Contratos consumidos (frente de teoria em src/lib/music-theory.ts):
 * buildChordSymbol, transposeChordSymbol, transposeNote, KEY_SIGNATURES
 * e chordVoicingNotes. As qualidades são passadas no formato de cifra
 * ("", "m", "dim", "aug", "sus2", "sus4", "m7b5", "mMaj7"), a extensão
 * como texto ("7", "maj7", "9"...) e as alterações como lista
 * (["b9", "#11"]). Se o símbolo montado não validar, caímos para a
 * montagem manual equivalente — assim a interface nunca grava lixo.
 */

export type VoicingStyle = "fechado" | "aberto" | "drop2" | "sem-fundamental" | "automatico";

const ROOTS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
const QUALITIES: { value: string; label: string }[] = [
  { value: "", label: "Maior" },
  { value: "m", label: "Menor (m)" },
  { value: "dim", label: "Diminuto (dim)" },
  { value: "aug", label: "Aumentado (aug)" },
  { value: "sus2", label: "Suspenso 2 (sus2)" },
  { value: "sus4", label: "Suspenso 4 (sus4)" },
  { value: "m7b5", label: "Meio-diminuto (m7b5)" },
  { value: "mMaj7", label: "Menor com 7ª maior (mMaj7)" },
];
const EXTENSIONS: { value: string; label: string }[] = [
  { value: "", label: "Tríade (sem extensão)" },
  { value: "5", label: "5 (power chord)" },
  { value: "6", label: "6" },
  { value: "7", label: "7" },
  { value: "maj7", label: "maj7 (7ª maior)" },
  { value: "9", label: "9" },
  { value: "maj9", label: "maj9" },
  { value: "11", label: "11" },
  { value: "13", label: "13" },
  { value: "maj13", label: "maj13" },
];
const ALTERATIONS = ["b5", "#5", "b9", "#9", "#11", "b13", "add9"];
const VOICINGS: { value: VoicingStyle; label: string; hint: string }[] = [
  { value: "fechado", label: "Fechado", hint: "notas juntinhas, na ordem" },
  { value: "aberto", label: "Aberto", hint: "notas espalhadas" },
  { value: "drop2", label: "Drop 2", hint: "segunda voz uma oitava abaixo" },
  { value: "sem-fundamental", label: "Sem fundamental", hint: "sem a nota base (o baixo segura)" },
  { value: "automatico", label: "Automático", hint: "o tocador escolhe as notas" },
];
const STEP_LABELS = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
// Afinação padrão, da 6ª corda (grave) à 1ª (aguda), em MIDI.
const STRING_MIDI = [40, 45, 50, 55, 59, 64];

function noteNameToMidi(note: string): number | null {
  const match = /^([A-G][#b]?)(-?\d+)$/.exec(note);
  if (!match) return null;
  const pc = NOTE_NAMES.indexOf(match[1].replace("Db", "C#").replace("Eb", "D#").replace("Gb", "F#").replace("Ab", "G#").replace("Bb", "A#"));
  if (pc < 0) return null;
  return (Number(match[2]) + 1) * 12 + pc;
}

/**
 * Diagrama de pestana da posição do voicing atual no braço
 * (violão/guitarra). Cada nota do voicing cai na corda mais grave
 * livre em que ela cabe (trastes 0–12); corda sem nota fica muda.
 * É uma referência do voicing, não uma digitação canônica.
 */
function ChordDiagram({ symbol, voicing }: { symbol: string; voicing: string[] }) {
  const midi = useMemo(() => {
    const fromVoicing = voicing.map(noteNameToMidi).filter((note): note is number => note !== null);
    return fromVoicing.length ? fromVoicing : (chordToMidiNotes(symbol, 3) ?? []);
  }, [symbol, voicing]);
  const frets = useMemo(() => {
    const used = new Set<number>();
    const diagram: (number | null)[] = [null, null, null, null, null, null];
    for (const note of midi) {
      for (let string = 0; string < 6; string++) {
        if (used.has(string)) continue;
        const fret = note - STRING_MIDI[string];
        if (fret >= 0 && fret <= 12) { diagram[string] = fret; used.add(string); break; }
      }
    }
    return diagram;
  }, [midi]);
  const pressed = frets.filter((fret): fret is number => fret !== null);
  if (!pressed.length) return null;
  const startFret = Math.min(...pressed) > 0 ? Math.min(...pressed) : 0;
  const stringX = (string: number) => 22 + string * 22;
  const fretY = (fret: number) => 26 + (fret - startFret) * 26;
  return (
    <div className="mt-3 rounded-xl bg-white p-2 ring-1 ring-tinta/10">
      <p className="text-[11px] font-bold uppercase tracking-wider text-tinta/50">No braço · posição {startFret === 0 ? "aberta" : `a partir do traste ${startFret}`}</p>
      <svg viewBox="0 0 154 168" width="154" height="168" role="img" aria-label={`Diagrama do acorde ${symbol} no braço do violão`} className="mx-auto mt-1 block">
        {startFret > 0 && <text x="4" y={fretY(startFret) + 17} fontSize="10" fontWeight="800" fill="#28799F">{startFret}</text>}
        {Array.from({ length: 6 }).map((_, fret) => (
          <line key={`fret-${fret}`} x1={stringX(0) - 8} x2={stringX(5) + 8} y1={26 + fret * 26} y2={26 + fret * 26} stroke="#28799F" strokeWidth={startFret === 0 && fret === 0 ? 4 : 1.2} />
        ))}
        {Array.from({ length: 6 }).map((_, string) => (
          <line key={`string-${string}`} x1={stringX(string)} x2={stringX(string)} y1="26" y2={26 + 5 * 26} stroke="#28799F" strokeWidth={string === 0 || string === 5 ? 1.8 : 1.1} />
        ))}
        {frets.map((fret, string) => (
          <text key={`mark-${string}`} x={stringX(string)} y="16" textAnchor="middle" fontSize="12" fontWeight="800" fill={fret === null ? "#B34A12" : "#28799F"}>
            {fret === null ? "×" : fret === 0 ? "○" : ""}
          </text>
        ))}
        {frets.map((fret, string) => fret !== null && fret > 0 ? (
          <circle key={`dot-${string}`} cx={stringX(string)} cy={fretY(fret) + 13} r="8" fill="#F9834E" stroke="#28799F" strokeWidth="1" />
        ) : null)}
        {frets.map((fret, string) => (
          <text key={`note-${string}`} x={stringX(string)} y="166" textAnchor="middle" fontSize="10" fontWeight="700" fill="#28799F">
            {fret === null ? "—" : NOTE_NAMES[(STRING_MIDI[string] + fret) % 12]}
          </text>
        ))}
      </svg>
      <p className="text-[11px] text-tinta/50">Referência do voicing atual; a 6ª corda fica à esquerda.</p>
    </div>
  );
}

function manualSymbol(root: string, quality: string, extension: string, alterations: string[], bass: string): string {
  let body: string;
  if (quality === "m" && extension.startsWith("maj")) body = `${root}mMaj${extension.slice(3) || "7"}`;
  else if ((quality === "sus2" || quality === "sus4") && extension) body = `${root}${extension}${quality}`;
  else body = `${root}${quality}${extension}`;
  const alts = alterations.length ? `(${alterations.join(",")})` : "";
  return `${body}${alts}${bass ? `/${bass}` : ""}`;
}

export function composeChordSymbol(root: string, quality: string, extension: string, alterations: string[], bass: string): string {
  // Casos que a montagem genérica escreveria errado ou perderia:
  // add9 não é alteração b/#, sus pede a extensão antes (C7sus4) e
  // menor com 7ª maior se escreve mMaj7, não mmaj7.
  if (alterations.includes("add9") || ((quality === "sus2" || quality === "sus4") && extension) || (quality === "m" && extension.startsWith("maj"))) {
    return manualSymbol(root, quality, extension, alterations, bass);
  }
  let built = "";
  try {
    built = buildChordSymbol({
      root,
      quality,
      extension: extension || undefined,
      alterations: alterations.length ? alterations : undefined,
      bass: bass || undefined,
    });
  } catch {
    built = "";
  }
  if (built && isValidChordSymbol(built)) return built;
  return manualSymbol(root, quality, extension, alterations, bass);
}

function fallbackVoicing(symbol: string, style: Exclude<VoicingStyle, "automatico">): string[] {
  const midi = chordToMidiNotes(symbol, 3);
  if (!midi?.length) return [];
  let notes = [...midi];
  if (style === "sem-fundamental" && notes.length > 1) notes = notes.slice(1);
  if (style === "aberto") notes = notes.map((note, index) => (index % 2 === 1 ? note + 12 : note));
  if (style === "drop2" && notes.length > 2) {
    notes = [...notes];
    notes[notes.length - 2] -= 12;
  }
  return [...new Set(notes)].sort((a, b) => a - b)
    .map((note) => `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`);
}

export function voicingNotesFor(symbol: string, style: VoicingStyle): string[] {
  if (!symbol || style === "automatico") return [];
  try {
    const notes = chordVoicingNotes(symbol, style);
    if (Array.isArray(notes) && notes.length) return notes;
  } catch {
    /* usa a reserva local abaixo */
  }
  return fallbackVoicing(symbol, style);
}

/** Transpõe notas, acordes, voicings e a tonalidade sem quebrar dados antigos. */
export function transposeComposition(composition: InstrumentComposition, semitones: number): InstrumentComposition {
  const safeNote = (note: string) => {
    if (!note) return note;
    try { return transposeNote(note, semitones) || note; } catch { return note; }
  };
  const safeChord = (chord: string) => {
    if (!chord) return chord;
    try { return transposeChordSymbol(chord, semitones) || chord; } catch { return chord; }
  };
  const key = composition.keySignature ?? "C";
  const keyMatch = /^([A-G][#b]?)(m?)$/.exec(key);
  let transposedKey = keyMatch
    ? `${safeNote(`${keyMatch[1]}4`).replace(/-?\d+$/, "")}${keyMatch[2]}`
    : key;
  // Reescreve enarmonicamente para uma tonalidade conhecida (Abm -> G#m).
  if (!KEY_SIGNATURES.some((item) => item.value === transposedKey)) {
    const enharmonic: Record<string, string> = { "Abm": "G#m", "Dbm": "C#m", "Gbm": "F#m", "D#m": "Ebm", "A#m": "Bbm", "Cbm": "Bm", "Fbm": "Em", "E#m": "Fm", "B#m": "Cm", "Cb": "B", "Fb": "E", "E#": "F", "B#": "C", "D#": "Eb", "A#": "Bb", "G#": "Ab" };
    transposedKey = enharmonic[transposedKey] ?? transposedKey;
  }
  return {
    ...composition,
    notes: composition.notes.map(safeNote),
    bassNotes: composition.bassNotes.map(safeNote),
    chords: composition.chords.map(safeChord),
    chordVoicings: (composition.chordVoicings ?? Array.from({ length: 16 }, () => [] as string[]))
      .map((voicing) => (voicing ?? []).map(safeNote)),
    keySignature: transposedKey,
  };
}

export function compositionKeySignature(composition: InstrumentComposition): string {
  return composition.keySignature ?? "C";
}

export function compositionVoicings(composition: InstrumentComposition): string[][] {
  const voicings = composition.chordVoicings ?? [];
  return Array.from({ length: 16 }, (_, index) => voicings[index] ?? []);
}

/** Tonalidade (armadura) + transposição de ±1 semitom. */
export function KeyTransposeControls({
  keySignature,
  onKeySignatureChange,
  onTranspose,
  transposeLabel = "Transpor",
  extraTranspose,
}: {
  keySignature: string;
  onKeySignatureChange: (value: string) => void;
  onTranspose: (semitones: number) => void;
  transposeLabel?: string;
  extraTranspose?: { label: string; onTranspose: (semitones: number) => void };
}) {
  const known = KEY_SIGNATURES.some((item) => item.value === keySignature);
  return (
    <div className="space-y-3">
      <label className="field-label">
        Tonalidade (armadura da pauta)
        <select
          className="input mt-1"
          value={keySignature}
          onChange={(event) => onKeySignatureChange(event.target.value)}
          aria-label="Tonalidade"
        >
          {!known && <option value={keySignature}>{keySignature}</option>}
          {KEY_SIGNATURES.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </label>
      <div>
        <p className="text-xs font-bold text-tinta/70">{transposeLabel} · semitom</p>
        <div className="mt-1 flex gap-2">
          <button type="button" className="btn btn-creme flex-1" onClick={() => onTranspose(-1)} aria-label={`${transposeLabel} um semitom abaixo`} title="Um semitom abaixo">−1</button>
          <button type="button" className="btn btn-creme flex-1" onClick={() => onTranspose(1)} aria-label={`${transposeLabel} um semitom acima`} title="Um semitom acima">+1</button>
        </div>
        {extraTranspose && (
          <>
            <p className="mt-3 text-xs font-bold text-tinta/70">{extraTranspose.label} · semitom</p>
            <div className="mt-1 flex gap-2">
              <button type="button" className="btn btn-creme flex-1" onClick={() => extraTranspose.onTranspose(-1)} aria-label={`${extraTranspose.label} um semitom abaixo`}>−1</button>
              <button type="button" className="btn btn-creme flex-1" onClick={() => extraTranspose.onTranspose(1)} aria-label={`${extraTranspose.label} um semitom acima`}>+1</button>
            </div>
          </>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-tinta/55">Move notas da pauta, cifras e voicings juntos. A percussão não muda.</p>
      </div>
    </div>
  );
}

type ChordBuilderProps = {
  composition: InstrumentComposition;
  selectedStep: number;
  onSelectStep: (step: number) => void;
  /** Grava cifra + voicing num passo. */
  onApplyChord: (step: number, symbol: string, voicing: string[]) => void;
  /** Aplica à seção/parte inteira; sem isso, aplica aos 16 passos. */
  onApplyToSection?: (symbol: string, voicing: string[]) => void;
  sectionApplyLabel?: string;
  currentStep?: number;
  voice?: Voice;
};

function parseSymbol(symbol: string) {
  const match = /^([A-G][#b]?)(.*)$/.exec(symbol.trim());
  if (!match) return null;
  const root = match[1];
  let rest = match[2] ?? "";
  let bass = "";
  const slash = /\/([A-G][#b]?)$/.exec(rest);
  if (slash && !rest.startsWith("6/9")) {
    bass = slash[1];
    rest = rest.slice(0, slash.index);
  }
  const alterations = ALTERATIONS.filter((alt) => rest.includes(alt));
  for (const alt of alterations) rest = rest.replaceAll(alt, "");
  rest = rest.replace(/[(),]/g, "");
  let quality = "";
  for (const candidate of ["mMaj7", "m7b5", "sus2", "sus4", "dim", "aug", "m"]) {
    if (rest.startsWith(candidate)) { quality = candidate; rest = rest.slice(candidate.length); break; }
  }
  if (!quality && /sus[24]$/.test(rest)) {
    quality = rest.slice(-4);
    rest = rest.slice(0, -4);
  }
  const extension = EXTENSIONS.some((item) => item.value === rest) ? rest : "";
  return { root, quality, extension, alterations, bass };
}

export default function ChordBuilder({
  composition,
  selectedStep,
  onSelectStep,
  onApplyChord,
  onApplyToSection,
  sectionApplyLabel = "Aplicar aos 16 passos",
  currentStep = -1,
  voice = "guitarra",
}: ChordBuilderProps) {
  const [root, setRoot] = useState("C");
  const [quality, setQuality] = useState("");
  const [extension, setExtension] = useState("");
  const [alterations, setAlterations] = useState<string[]>([]);
  const [bass, setBass] = useState("");
  const [voicingStyle, setVoicingStyle] = useState<VoicingStyle>("fechado");
  const [typed, setTyped] = useState<string | null>(null);
  const lastStepRef = useRef(-1);

  const chords = composition.chords;
  const voicings = compositionVoicings(composition);
  const stepChord = chords[selectedStep] ?? "";

  // Ao trocar de passo, o montador parte da cifra que já está lá.
  useEffect(() => {
    if (lastStepRef.current === selectedStep) return;
    lastStepRef.current = selectedStep;
    const parsed = stepChord ? parseSymbol(stepChord) : null;
    const sync = window.setTimeout(() => {
      setTyped(null);
      if (parsed) {
        setRoot(parsed.root);
        setQuality(parsed.quality);
        setExtension(parsed.extension);
        setAlterations(parsed.alterations);
        setBass(parsed.bass);
      }
    }, 0);
    return () => window.clearTimeout(sync);
    // stepChord é lido só na troca de passo, de propósito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStep]);

  const extensionLocked = quality === "m7b5" || quality === "mMaj7";
  const effectiveExtension = extensionLocked ? "" : extension;
  const symbol = useMemo(
    () => composeChordSymbol(root, quality, effectiveExtension, alterations, bass),
    [root, quality, effectiveExtension, alterations, bass],
  );
  const symbolValid = isValidChordSymbol(symbol);
  const voicing = useMemo(() => (symbolValid ? voicingNotesFor(symbol, voicingStyle) : []), [symbol, symbolValid, voicingStyle]);

  // Inversões: o baixo passa a ser a 3ª, a 5ª ou a 7ª do acorde.
  const inversionOptions = useMemo(() => {
    if (!symbolValid) return [];
    const tones = chordToMidiNotes(symbol, 3);
    if (!tones || tones.length < 3) return [];
    const names = root.includes("b") ? FLAT_NAMES : NOTE_NAMES;
    const labels = ["Fundamental", "1ª inversão", "2ª inversão", "3ª inversão"];
    return tones.slice(0, 4).map((note, index) => ({
      label: labels[index],
      bass: index === 0 ? "" : names[((note % 12) + 12) % 12],
    }));
  }, [symbol, symbolValid, root]);

  const typedValue = typed ?? stepChord;
  const typedValid = !typedValue.trim() || isValidChordSymbol(typedValue.trim());

  function previewChord() {
    const midi = chordToMidiNotes(symbol, 3);
    if (!midi?.length || typeof window === "undefined") return;
    const notes = voicing.length
      ? voicing.map((note) => {
          const match = /^([A-G][#b]?)(-?\d+)$/.exec(note);
          return match ? (Number(match[2]) + 1) * 12 + NOTE_NAMES.indexOf(match[1].replace("Db", "C#").replace("Eb", "D#").replace("Gb", "F#").replace("Ab", "G#").replace("Bb", "A#")) : null;
        }).filter((note): note is number => note !== null && note > 0)
      : midi;
    void playRealNotesPreview(voice, notes, { strum: voice === "guitarra", durationSeconds: 1.8 });
  }

  function toggleAlteration(alt: string) {
    setAlterations((previous) => previous.includes(alt) ? previous.filter((item) => item !== alt) : [...previous, alt]);
  }

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-bold text-lago">Trilha de acordes · 16 passos</h5>
          <span className="text-[11px] text-tinta/55">A cifra vale a partir do passo em que entra, até a próxima.</span>
        </div>
        <div className="studio-chord-track mt-2" role="group" aria-label="Acordes alinhados aos 16 passos">
          {chords.map((chord, index) => {
            const valid = !chord.trim() || isValidChordSymbol(chord);
            return (
              <button
                key={index}
                type="button"
                onClick={() => onSelectStep(index)}
                aria-pressed={selectedStep === index}
                aria-label={`Passo ${index + 1}${chord ? `: acorde ${chord}${valid ? "" : " (cifra inválida)"}` : ": sem acorde"}`}
                title={voicings[index]?.length ? `Voicing: ${voicings[index].join(" · ")}` : undefined}
                className={`studio-chord-cell ${selectedStep === index ? "studio-chord-cell-selected" : ""} ${currentStep === index ? "studio-chord-cell-playing" : ""} ${!valid ? "studio-chord-cell-invalid" : ""} ${index % 4 === 0 ? "studio-chord-cell-beat" : ""}`}
              >
                <span className="studio-chord-step">{STEP_LABELS[index]}</span>
                <span className="studio-chord-symbol">{chord || "—"}</span>
                {voicings[index]?.length > 0 && <span className="studio-chord-voicing">{voicings[index].length} notas</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
        <fieldset className="min-w-0">
          <legend className="text-sm font-bold text-lago">Montar acorde para o passo {selectedStep + 1}</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="text-xs font-bold text-tinta/70">Fundamental
              <select className="input mt-1" value={root} onChange={(event) => setRoot(event.target.value)} aria-label="Fundamental do acorde">
                {ROOTS.map((note) => <option key={note} value={note}>{note}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-tinta/70">Qualidade
              <select className="input mt-1" value={quality} onChange={(event) => setQuality(event.target.value)} aria-label="Qualidade do acorde">
                {QUALITIES.map((item) => <option key={item.value || "maior"} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-tinta/70">Extensão
              <select className="input mt-1" value={effectiveExtension} disabled={extensionLocked} onChange={(event) => setExtension(event.target.value)} aria-label="Extensão do acorde">
                {EXTENSIONS.map((item) => <option key={item.value || "triade"} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-tinta/70 sm:col-span-2">Baixo / inversão
              <select className="input mt-1" value={bass} onChange={(event) => setBass(event.target.value)} aria-label="Nota do baixo (inversão)">
                <option value="">Fundamental no baixo</option>
                {ROOTS.map((note) => <option key={note} value={note}>/{note}</option>)}
              </select>
              {inversionOptions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">
                {inversionOptions.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={bass === option.bass}
                    onClick={() => setBass(option.bass)}
                    className={`rounded-full px-2 py-1 text-[11px] font-bold ${bass === option.bass ? "bg-lago text-creme" : "bg-areia text-tinta ring-1 ring-tinta/10"}`}
                  >{option.label}</button>
                ))}
              </div>}
            </label>
            <label className="text-xs font-bold text-tinta/70">Voicing (distribuição)
              <select className="input mt-1" value={voicingStyle} onChange={(event) => setVoicingStyle(event.target.value as VoicingStyle)} aria-label="Tipo de voicing">
                {VOICINGS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <div className="text-xs font-bold text-tinta/70">Alterações
              <div className="mt-1 flex flex-wrap gap-1">
                {ALTERATIONS.map((alt) => (
                  <button
                    key={alt}
                    type="button"
                    aria-pressed={alterations.includes(alt)}
                    aria-label={`Alteração ${alt}`}
                    onClick={() => toggleAlteration(alt)}
                    className={`rounded-full px-2.5 py-1.5 text-xs font-bold ${alterations.includes(alt) ? "bg-sol text-creme" : "bg-areia text-tinta ring-1 ring-tinta/10"}`}
                  >{alt}</button>
                ))}
              </div>
            </div>
          </div>
          {extensionLocked && <p className="mt-2 text-[11px] text-tinta/55">Esta qualidade já traz a sétima na cifra, então a extensão fica desligada.</p>}
        </fieldset>

        <div className={`rounded-2xl p-3 text-center ${symbolValid ? "bg-lago/5 ring-1 ring-lago/15" : "bg-sol-100 ring-1 ring-sol"}`} aria-live="polite">
          <p className="text-[11px] font-bold uppercase tracking-wider text-tinta/50">Acorde montado</p>
          <p className={`font-display mt-1 text-3xl ${symbolValid ? "text-lago" : "text-sol-700"}`}>{symbol || "—"}</p>
          <p className="mt-1 min-h-4 text-xs text-tinta/60">
            {symbolValid
              ? voicing.length ? voicing.join(" · ") : "Voicing automático"
              : "Cifra inválida — ajuste as escolhas."}
          </p>
          <p className="text-[11px] text-tinta/50">{VOICINGS.find((item) => item.value === voicingStyle)?.hint}</p>
          <div className="mt-3 grid gap-2">
            <button type="button" className="btn btn-creme" onClick={previewChord} disabled={!symbolValid} aria-label={`Ouvir o acorde ${symbol}`}><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir acorde</button>
            <button
              type="button"
              className="btn btn-sol"
              disabled={!symbolValid}
              onClick={() => { onApplyChord(selectedStep, symbol, voicing); setTyped(null); }}
            >Aplicar no passo {selectedStep + 1}</button>
            <button
              type="button"
              className="btn btn-creme"
              disabled={!symbolValid}
              onClick={() => {
                if (onApplyToSection) onApplyToSection(symbol, voicing);
                else for (let step = 0; step < 16; step++) onApplyChord(step, symbol, voicing);
                setTyped(null);
              }}
            >{sectionApplyLabel}</button>
          </div>
          {voice === "guitarra" && symbolValid && <ChordDiagram symbol={symbol} voicing={voicing} />}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2 border-t border-tinta/10 pt-3">
        <label className="min-w-0 flex-1 text-xs font-bold text-tinta/70 sm:min-w-40">
          Ou digite a cifra do passo {selectedStep + 1}
          <input
            className={`input mt-1 ${typedValid ? "" : "!border-sol ring-1 ring-sol"}`}
            value={typedValue}
            maxLength={32}
            placeholder="Ex.: G7(b9,#11)"
            aria-label={`Cifra digitada para o passo ${selectedStep + 1}`}
            aria-invalid={!typedValid}
            onChange={(event) => {
              const value = event.target.value.replaceAll(" ", "");
              setTyped(value);
              onApplyChord(selectedStep, value, value.trim() && isValidChordSymbol(value) ? voicingNotesFor(value, voicingStyle) : []);
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-creme"
          disabled={!stepChord}
          onClick={() => { onApplyChord(selectedStep, "", []); setTyped(""); }}
        >Limpar passo</button>
        <span className={`pb-2 text-xs font-semibold ${typedValid ? "text-tinta/45" : "text-sol-700"}`} role={typedValid ? undefined : "alert"}>
          {typedValue ? (typedValid ? "Cifra válida" : "Cifra inválida — revise a escrita") : "Passo sem acorde novo"}
        </span>
      </div>
    </div>
  );
}
