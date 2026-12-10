/** Lead-sheet chord and note helpers shared by public and private playback. */
const NATURAL_PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function pitchClass(note: string): number | null {
  const match = /^([A-G])([#b]{0,2})$/i.exec(note.trim().replaceAll("♯", "#").replaceAll("♭", "b"));
  if (!match) return null;
  const alteration = [...match[2]].reduce((sum, accidental) => sum + (accidental === "#" ? 1 : -1), 0);
  return ((NATURAL_PITCH[match[1].toUpperCase()] + alteration) % 12 + 12) % 12;
}

export function noteToMidi(note: string): number | null {
  const match = /^([A-G])([#b]{0,2})(-?\d{1,2})$/i.exec(note.trim().replaceAll("♯", "#").replaceAll("♭", "b"));
  if (!match) return null;
  const pc = pitchClass(`${match[1]}${match[2]}`);
  return pc === null ? null : (Number(match[3]) + 1) * 12 + pc;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidi(freq: number): number {
  if (!Number.isFinite(freq) || freq <= 0) return 69;
  return Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log2(freq / 440))));
}

/** Returns MIDI note numbers (including slash bass), or null for an invalid/unsupported chord symbol. */
export function chordToMidiNotes(symbol: string, octave = 3): number[] | null {
  const input = symbol.trim().replaceAll("♯", "#").replaceAll("♭", "b").replaceAll("Δ", "maj").replaceAll("°", "dim").replaceAll("ø", "m7b5");
  if (!input) return null;

  let chordPart = input;
  let slashBass: string | null = null;
  const slash = /\/([A-Ga-g][#b]{0,2})$/.exec(input);
  if (slash) {
    slashBass = slash[1];
    chordPart = input.slice(0, slash.index);
  }
  const rootMatch = /^([A-Ga-g])([#b]{0,2})(.*)$/.exec(chordPart);
  if (!rootMatch) return null;
  const rootPc = pitchClass(`${rootMatch[1]}${rootMatch[2]}`);
  if (rootPc === null) return null;
  const rootMidi = (octave + 1) * 12 + rootPc;
  const rawSuffix = rootMatch[3].replace(/[()\s,]/g, "");
  let suffix = rawSuffix.toLowerCase();
  let quality: "major" | "minor" | "diminished" | "half-diminished" | "augmented" | "sus2" | "sus4" | "minor-major" = "major";
  let extension = 0;
  let majorSeventh = false;

  if (suffix.startsWith("m7b5") || suffix.startsWith("min7b5")) {
    quality = "half-diminished";
    suffix = suffix.replace(/^m(?:in)?7b5/, "");
  } else if (suffix.startsWith("mmaj") || suffix.startsWith("minmaj") || rawSuffix.startsWith("mM")) {
    quality = "minor-major";
    suffix = suffix.startsWith("mmaj") || suffix.startsWith("minmaj") ? suffix.replace(/^m(?:in)?maj/, "") : suffix.slice(2);
  } else if (rawSuffix.startsWith("M") || rawSuffix.startsWith("Δ") || suffix.startsWith("maj")) {
    quality = "major";
    majorSeventh = true;
    suffix = suffix.replace(/^(?:maj|m|δ)/i, "");
  } else if (suffix.startsWith("7sus2") || suffix.startsWith("7sus4") || suffix.startsWith("7sus")) {
    quality = suffix.startsWith("7sus2") ? "sus2" : "sus4";
    extension = 7;
    suffix = suffix.replace(/^7sus(?:2|4)?/, "");
  } else if (suffix.startsWith("dim7") || suffix.startsWith("o7")) {
    quality = "diminished";
    extension = 7;
    suffix = suffix.replace(/^(?:dim|o)7/, "");
  } else if (suffix.startsWith("dim") || suffix.startsWith("o")) {
    quality = "diminished";
    suffix = suffix.replace(/^(?:dim|o)/, "");
  } else if (suffix.startsWith("aug") || suffix.startsWith("+")) {
    quality = "augmented";
    suffix = suffix.replace(/^(?:aug|\+)/, "");
  } else if (suffix.startsWith("sus2")) {
    quality = "sus2";
    suffix = suffix.slice(4);
  } else if (suffix.startsWith("sus4")) {
    quality = "sus4";
    suffix = suffix.slice(4);
  } else if (suffix.startsWith("sus")) {
    quality = "sus4";
    suffix = suffix.slice(3);
  } else if (suffix.startsWith("min") || suffix.startsWith("m") || suffix.startsWith("-")) {
    quality = "minor";
    suffix = suffix.replace(/^(?:min|m|-)/, "");
  }

  const extensionMatch = /^(13|11|9|7|6|5)(?=$|[^0-9])/.exec(suffix);
  if (extensionMatch) {
    extension = Number(extensionMatch[1]);
    suffix = suffix.slice(extensionMatch[1].length);
  }

  let intervals: number[];
  if (quality === "half-diminished") intervals = [0, 3, 6, 10];
  else if (quality === "diminished") intervals = extension === 7 ? [0, 3, 6, 9] : [0, 3, 6];
  else if (quality === "augmented") intervals = extension >= 7 ? [0, 4, 8, 10] : [0, 4, 8];
  else if (quality === "sus2") intervals = extension >= 7 ? [0, 2, 7, 10] : [0, 2, 7];
  else if (quality === "sus4") intervals = extension >= 7 ? [0, 5, 7, 10] : [0, 5, 7];
  else if (quality === "minor-major") intervals = extension >= 9 ? [0, 3, 7, 11, 14] : [0, 3, 7, 11];
  else if (extension === 5) intervals = [0, 7];
  else if (extension === 6) intervals = quality === "minor" ? [0, 3, 7, 9] : [0, 4, 7, 9];
  else if (extension === 9 || extension === 11 || extension === 13) {
    const seventh = quality === "minor" ? 10 : majorSeventh ? 11 : 10;
    const third = quality === "minor" ? 3 : 4;
    intervals = [0, third, 7, seventh, 14];
    if (extension >= 11) intervals.push(17);
    if (extension >= 13) intervals.push(21);
  } else if (extension === 7) {
    intervals = quality === "minor" ? [0, 3, 7, 10] : majorSeventh ? [0, 4, 7, 11] : [0, 4, 7, 10];
  } else {
    intervals = quality === "minor" ? [0, 3, 7] : [0, 4, 7];
  }

  // 6/9 is written with a slash, but the 9 is an extension—not a slash bass.
  if (/^6\/9/.test(rawSuffix.toLowerCase()) || /^m6\/9/.test(rawSuffix.toLowerCase())) intervals.push(9, 14);
  for (const match of suffix.matchAll(/add([b#]?)(2|4|6|9|11|13)/g)) {
    const accidental = match[1];
    const extensionNumber = Number(match[2]);
    const naturalInterval = ({ 2: 14, 4: 17, 6: 9, 9: 14, 11: 17, 13: 21 } as Record<number, number>)[extensionNumber];
    intervals.push(naturalInterval + (accidental === "b" ? -1 : accidental === "#" ? 1 : 0));
  }
  if (suffix.includes("alt")) intervals = [0, 4, 6, 8, 10, 13, 15, 20];

  for (const alteration of suffix.matchAll(/([b#])(5|6|9|11|13)/g)) {
    const accidental = alteration[1];
    const number = Number(alteration[2]);
    const natural = ({ 5: 7, 6: 9, 9: 14, 11: 17, 13: 21 } as Record<number, number>)[number];
    intervals = intervals.filter((value) => value !== natural);
    intervals.push(natural + (accidental === "b" ? -1 : 1));
  }
  if (/no3|omit3/.test(suffix)) intervals = intervals.filter((value) => value !== 3 && value !== 4);
  if (/no5|omit5/.test(suffix)) intervals = intervals.filter((value) => ![6, 7, 8].includes(value));
  const unparsed = suffix
    .replace(/add[b#]?(?:2|4|6|9|11|13)/g, "")
    .replace(/alt/g, "")
    .replace(/[b#](?:5|6|9|11|13)/g, "")
    .replace(/(?:no|omit)(?:3|5)/g, "")
    .replace(/\/9/g, "");
  if (unparsed) return null;

  intervals = [...new Set(intervals)].sort((a, b) => a - b);
  if (!intervals.length || intervals.some((value) => !Number.isFinite(value))) return null;
  const notes = intervals.map((interval) => rootMidi + interval);
  if (slashBass) {
    const bassPc = pitchClass(slashBass);
    if (bassPc === null) return null;
    let bassMidi = Math.floor(rootMidi / 12) * 12 + bassPc;
    if (bassMidi >= rootMidi) bassMidi -= 12;
    if (bassMidi < rootMidi - 12) bassMidi += 12;
    notes.unshift(bassMidi);
  }
  return notes;
}

export function isValidChordSymbol(symbol: string): boolean {
  return chordToMidiNotes(symbol, 3) !== null;
}

export const CHORD_EXAMPLES = [
  "C", "Cm", "C5", "Cdim", "Cdim7", "Caug", "Csus2", "Csus4", "C6", "Cm6", "C6/9", "C7", "Cmaj7", "Cm7", "CmMaj7", "Cm7b5",
  "C9", "Cmaj9", "Cm9", "C11", "Cm11", "C13", "Cmaj13", "Cm13", "C7b5", "C7#5", "C7b9", "C7#9", "C7#11", "C7b13", "C7alt", "C7sus4",
  "Cadd9", "Cmaj7#5", "C/E", "F#m7b5", "Bb13", "G7(b9,#11)",
];

/* ------------------------------------------------------------------ */
/* Montagem, transposição, tonalidades e aberturas (voicings)         */
/* ------------------------------------------------------------------ */

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Nome da nota (com oitava) para um número MIDI. `preferFlats` escolhe bemóis. */
export function midiToNoteName(midi: number, preferFlats = false): string {
  const rounded = Math.round(midi);
  const names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  const pc = ((rounded % 12) + 12) % 12;
  return `${names[pc]}${Math.floor(rounded / 12) - 1}`;
}

function normalizeNoteName(note: string): string {
  const clean = note.trim().replaceAll("♯", "#").replaceAll("♭", "b");
  return clean ? clean[0].toUpperCase() + clean.slice(1) : clean;
}

/**
 * Transpõe uma nota (com ou sem oitava, ex.: "F#3" ou "Bb").
 * Enarmonia: subindo usa sustenidos, descendo usa bemóis.
 * Nota inválida volta sem alteração.
 */
export function transposeNote(note: string, semitones: number): string {
  const clean = normalizeNoteName(note);
  const match = /^([A-G][#b]{0,2})(-?\d{1,2})?$/.exec(clean);
  if (!match || !Number.isFinite(semitones)) return note;
  const steps = Math.round(semitones);
  if (steps === 0) return clean;
  const names = steps > 0 ? SHARP_NAMES : FLAT_NAMES;
  if (match[2] === undefined) {
    const pc = pitchClass(match[1]);
    if (pc === null) return note;
    return names[(((pc + steps) % 12) + 12) % 12];
  }
  const midi = noteToMidi(clean);
  if (midi === null) return note;
  return midiToNoteName(midi + steps, steps < 0);
}

export type ChordSymbolParts = {
  root: string;
  quality: string;
  extension?: string;
  alterations?: string[];
  bass?: string;
};

const QUALITY_ALIASES: Record<string, string> = {
  "": "",
  major: "",
  maior: "",
  maj: "maj",
  minor: "m",
  menor: "m",
  min: "m",
  diminished: "dim",
  diminuto: "dim",
  augmented: "aug",
  aumentado: "aug",
  "half-diminished": "m7b5",
  "meio-diminuto": "m7b5",
};

/**
 * Monta o símbolo do acorde a partir das partes, ex.:
 * { root: "Bb", quality: "m", extension: "7" } -> "Bbm7";
 * { root: "G", quality: "", extension: "7", alterations: ["b9", "#11"], bass: "B" }
 * -> "G7(b9,#11)/B". Raiz inválida devolve "".
 */
export function buildChordSymbol(parts: ChordSymbolParts): string {
  const root = normalizeNoteName(parts.root ?? "");
  if (!/^[A-G][#b]{0,2}$/.test(root) || pitchClass(root) === null) return "";
  let quality = (parts.quality ?? "").trim().replaceAll("♯", "#").replaceAll("♭", "b");
  quality = QUALITY_ALIASES[quality.toLowerCase()] ?? quality;
  let extension = (parts.extension ?? "").trim();
  // Evita duplicar a extensão já embutida na qualidade (ex.: "m7b5" + "7").
  if (extension && (quality.endsWith(extension) || (extension === "7" && /7b5$/.test(quality)))) extension = "";
  // "maj" sozinho sem extensão é só a tríade maior.
  if (quality === "maj" && !extension) quality = "";
  const alterations = (parts.alterations ?? [])
    .map((alteration) => alteration.trim().replaceAll("♯", "#").replaceAll("♭", "b").replace(/^\(|\)$/g, ""))
    .filter((alteration) => /^[b#](5|6|9|11|13)$/.test(alteration));
  const alterationText = alterations.length === 0
    ? ""
    : alterations.length === 1
      ? alterations[0]
      : `(${alterations.join(",")})`;
  const bass = parts.bass ? normalizeNoteName(parts.bass) : "";
  const bassText = bass && /^[A-G][#b]{0,2}$/.test(bass) && pitchClass(bass) !== null ? `/${bass}` : "";
  return `${root}${quality}${extension}${alterationText}${bassText}`;
}

/**
 * Transpõe o símbolo do acorde preservando qualidade, extensões,
 * alterações e baixo invertido. Ex.: transposeChordSymbol("Bbm7", 2) -> "Cm7";
 * transposeChordSymbol("F#m7b5", -2) -> "Em7b5". Símbolo inválido volta igual.
 */
export function transposeChordSymbol(symbol: string, semitones: number): string {
  const input = symbol.trim().replaceAll("♯", "#").replaceAll("♭", "b");
  if (!input || !Number.isFinite(semitones) || Math.round(semitones) === 0) return input;
  let chordPart = input;
  let bass: string | null = null;
  const slash = /\/([A-Ga-g][#b]{0,2})$/.exec(input);
  if (slash) {
    bass = slash[1];
    chordPart = input.slice(0, slash.index);
  }
  const rootMatch = /^([A-Ga-g][#b]{0,2})(.*)$/.exec(chordPart);
  if (!rootMatch || pitchClass(rootMatch[1]) === null) return symbol;
  const root = transposeNote(rootMatch[1], semitones);
  const bassText = bass ? `/${transposeNote(bass, semitones)}` : "";
  return `${root}${rootMatch[2]}${bassText}`;
}

export type KeySignature = { value: string; label: string; accidentals: string[] };

const SHARP_ORDER = ["F#", "C#", "G#", "D#", "A#", "E#", "B#"];
const FLAT_ORDER = ["Bb", "Eb", "Ab", "Db", "Gb", "Cb", "Fb"];

/** Tonalidades maiores e menores usuais (value = símbolo, ex.: "Bb", "F#m"). */
export const KEY_SIGNATURES: KeySignature[] = [
  { value: "C", label: "C maior", accidentals: [] },
  { value: "G", label: "G maior", accidentals: SHARP_ORDER.slice(0, 1) },
  { value: "D", label: "D maior", accidentals: SHARP_ORDER.slice(0, 2) },
  { value: "A", label: "A maior", accidentals: SHARP_ORDER.slice(0, 3) },
  { value: "E", label: "E maior", accidentals: SHARP_ORDER.slice(0, 4) },
  { value: "B", label: "B maior", accidentals: SHARP_ORDER.slice(0, 5) },
  { value: "F#", label: "F# maior", accidentals: SHARP_ORDER.slice(0, 6) },
  { value: "C#", label: "C# maior", accidentals: SHARP_ORDER.slice(0, 7) },
  { value: "F", label: "F maior", accidentals: FLAT_ORDER.slice(0, 1) },
  { value: "Bb", label: "Bb maior", accidentals: FLAT_ORDER.slice(0, 2) },
  { value: "Eb", label: "Eb maior", accidentals: FLAT_ORDER.slice(0, 3) },
  { value: "Ab", label: "Ab maior", accidentals: FLAT_ORDER.slice(0, 4) },
  { value: "Db", label: "Db maior", accidentals: FLAT_ORDER.slice(0, 5) },
  { value: "Gb", label: "Gb maior", accidentals: FLAT_ORDER.slice(0, 6) },
  { value: "Cb", label: "Cb maior", accidentals: FLAT_ORDER.slice(0, 7) },
  { value: "Am", label: "A menor", accidentals: [] },
  { value: "Em", label: "E menor", accidentals: SHARP_ORDER.slice(0, 1) },
  { value: "Bm", label: "B menor", accidentals: SHARP_ORDER.slice(0, 2) },
  { value: "F#m", label: "F# menor", accidentals: SHARP_ORDER.slice(0, 3) },
  { value: "C#m", label: "C# menor", accidentals: SHARP_ORDER.slice(0, 4) },
  { value: "G#m", label: "G# menor", accidentals: SHARP_ORDER.slice(0, 5) },
  { value: "D#m", label: "D# menor", accidentals: SHARP_ORDER.slice(0, 6) },
  { value: "A#m", label: "A# menor", accidentals: SHARP_ORDER.slice(0, 7) },
  { value: "Dm", label: "D menor", accidentals: FLAT_ORDER.slice(0, 1) },
  { value: "Gm", label: "G menor", accidentals: FLAT_ORDER.slice(0, 2) },
  { value: "Cm", label: "C menor", accidentals: FLAT_ORDER.slice(0, 3) },
  { value: "Fm", label: "F menor", accidentals: FLAT_ORDER.slice(0, 4) },
  { value: "Bbm", label: "Bb menor", accidentals: FLAT_ORDER.slice(0, 5) },
  { value: "Ebm", label: "Eb menor", accidentals: FLAT_ORDER.slice(0, 6) },
  { value: "Abm", label: "Ab menor", accidentals: FLAT_ORDER.slice(0, 7) },
];

export type ChordVoicingStyle = "fechado" | "aberto" | "drop2" | "sem-fundamental";

/** Reduz a abertura fechada a no máximo `max` notas, soltando a 5ª e a 11ª primeiro. */
function capVoicing(midis: number[], rootMidi: number, max: number): number[] {
  let notes = [...midis];
  for (const droppable of [7, 17, 14]) {
    if (notes.length <= max) break;
    notes = notes.filter((midi) => midi - rootMidi !== droppable);
  }
  return notes.slice(0, max);
}

/**
 * Notas (com oitava) de uma abertura do acorde, em registro razoável
 * para guitarra/metais (aprox. A2–E5). Estilos:
 * - "fechado": posição fechada a partir da fundamental;
 * - "aberto": notas alternadas uma oitava acima (abertura larga);
 * - "drop2": 2ª nota mais aguda da posição fechada uma oitava abaixo;
 * - "sem-fundamental": sem a fundamental (o baixo sustenta a raiz),
 *   mantendo 3ª, 7ª e tensões.
 * Símbolo inválido devolve [].
 */
export function chordVoicingNotes(symbol: string, style: ChordVoicingStyle): string[] {
  const midis = chordToMidiNotes(symbol, 3);
  if (!midis) return [];
  const rootMatch = /^([A-Ga-g][#b♯♭]{0,2})/.exec(symbol.trim());
  const rootPc = rootMatch ? pitchClass(rootMatch[1].replaceAll("♯", "#").replaceAll("♭", "b")) : null;
  if (rootPc === null) return [];
  const rootMidi = 48 + rootPc; // fundamental na oitava 3, como chordToMidiNotes(symbol, 3)
  // Bemóis para raízes com bemol e para qualidades menores/diminutas de
  // raiz natural (Cm7 -> Eb/G/Bb); sustenidos nos demais casos.
  const qualityText = symbol.trim().slice(rootMatch?.[1].length ?? 0).toLowerCase();
  const preferFlats = Boolean(rootMatch && /[b♭]/.test(rootMatch[1]))
    || (!/[#♯b♭]/.test(rootMatch?.[1] ?? "") && /^(m(?!aj)|min|dim|o|ø|-)/.test(qualityText))
    // Dominantes de raiz natural pedem a 7ª menor com bemol (C7 -> Bb).
    || (!/[#♯b♭]/.test(rootMatch?.[1] ?? "") && /^[0-9]/.test(qualityText) && !qualityText.includes("#"));
  // Baixo invertido (nota abaixo da fundamental) fica fora das aberturas
  // de guitarra/metais, exceto em "sem-fundamental", onde ele é mantido.
  const slashBass = midis.filter((midi) => midi < rootMidi);
  const chordTones = midis.filter((midi) => midi >= rootMidi);

  let notes: number[];
  if (style === "sem-fundamental") {
    notes = capVoicing(chordTones.filter((midi) => midi !== rootMidi), rootMidi, 4);
    if (notes.length + slashBass.length < 3 && !notes.some((midi) => (midi - rootMidi) % 12 === 2)) {
      notes = [...notes, rootMidi + 14]; // acrescenta a 9ª, típica do rootless
    }
    notes = [...slashBass, ...notes];
  } else if (style === "drop2") {
    // Quatro vozes essenciais: fundamental, 3ª, 7ª/6ª e a tensão mais próxima.
    const intervals = chordTones.map((midi) => midi - rootMidi);
    const pick = (candidates: number[]) => candidates.find((interval) => intervals.includes(interval));
    const essential = [0, pick([3, 4, 2, 5]), pick([10, 11, 9, 6]), pick([14, 21, 17, 6, 8, 7])]
      .filter((interval): interval is number => interval !== undefined);
    notes = [...new Set(essential)].map((interval) => rootMidi + interval).sort((a, b) => a - b);
    if (notes.length >= 3) notes[notes.length - 2] -= 12;
  } else if (style === "aberto") {
    notes = capVoicing(chordTones, rootMidi, 5)
      .map((midi, index) => (index % 2 === 1 ? midi + 12 : midi));
  } else {
    notes = capVoicing(chordTones, rootMidi, 5);
  }

  notes = [...new Set(notes)].sort((a, b) => a - b);
  // Registro razoável para guitarra/metais: desloca a abertura inteira,
  // sem tirar o baixo invertido do lugar (dobra só a nota mais aguda).
  while (notes.length && notes[notes.length - 1] > 77) {
    notes = slashBass.length && notes.length > 1
      ? [...new Set([...notes.slice(0, -1), notes[notes.length - 1] - 12])].sort((a, b) => a - b)
      : notes.map((midi) => midi - 12);
  }
  while (notes.length && notes[0] < 43 && !slashBass.length) notes = notes.map((midi) => midi + 12);
  return notes.map((midi) => midiToNoteName(midi, preferFlats));
}
