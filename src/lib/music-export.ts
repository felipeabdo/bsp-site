/**
 * Exportar (MusicXML e MIDI) e importar (MusicXML) as partes do estúdio.
 *
 * Escopo honesto: exporta a parte ativa (todos os naipes) em MusicXML
 * (2 pautas para melódicos, 1 pauta de percussão, armadura, fórmula,
 * claves e cifras) e em MIDI (SMF formato 1, 480 ppq; percussão no
 * canal 10 com notas GM). Importa MusicXML (primeira parte) de volta
 * para o naipe selecionado, limitado aos 16 passos. Importar MIDI
 * ainda não existe — exportar MIDI já permite levar a música para
 * outro programa e voltar por MusicXML.
 */
import {
  PERCUSSION_VOICES,
  sectionTrackEntries,
  timbauStaffTicks,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  hasTimbauStaff,
  hasWrittenStaff,
  timbauStaffSoundingDurationTicks,
  normalizeComposition,
  normalizeTimbauCells,
  timbauCellEvent,
  timbauEventAttackTicks,
  timbauEventPattern,
  timbauEventSpanSteps,
  timbauEventVelocity,
  stepsPerBarFor,
  cellsPerBarFor,
  ticksPerCellFor,
  timbauEventSpanCells,
  trackSubdivision,
  notationArticulationsAtTick,
  notationDynamicAtTick,
  notationSwingDelayTicks,
  type NotationMark,
  type Subdivision,
  type InstrumentComposition,
  type SongSection,
  type Voice,
} from "./music";
import { KEY_SIGNATURES, chordToMidiNotes, noteToMidi } from "./music-theory";

const DURATION_TYPES: Record<number, { type: string; dots: number }> = {
  0.5: { type: "32nd", dots: 0 },
  1: { type: "16th", dots: 0 },
  2: { type: "eighth", dots: 0 },
  3: { type: "eighth", dots: 1 },
  4: { type: "quarter", dots: 0 },
  6: { type: "quarter", dots: 1 },
  8: { type: "half", dots: 0 },
  12: { type: "half", dots: 1 },
  16: { type: "whole", dots: 0 },
};

/** Durações em células (fusa): 1 = fusa, 2 = semicolcheia, 3 =
 *  semicolcheia pontuada, 4 = colcheia, 6 = colcheia pontuada,
 *  8 = semínima, 12 = semínima pontuada, 16 = mínima, 24 = mínima
 *  pontuada, 32 = semibreve. */
const DURATION_TYPES_32: Record<number, { type: string; dots: number }> = {
  1: { type: "32nd", dots: 0 },
  2: { type: "16th", dots: 0 },
  3: { type: "16th", dots: 1 },
  4: { type: "eighth", dots: 0 },
  6: { type: "eighth", dots: 1 },
  8: { type: "quarter", dots: 0 },
  12: { type: "quarter", dots: 1 },
  16: { type: "half", dots: 0 },
  24: { type: "half", dots: 1 },
  32: { type: "whole", dots: 0 },
};

/** Tipo e pontos de uma duração: 3 unidades por célula = fusa. */
function durationMeta(steps: number, unitsPerCell: number): { type: string; dots: number } {
  const table = unitsPerCell === 3 ? DURATION_TYPES_32 : DURATION_TYPES;
  return table[steps] ?? { type: "16th", dots: 0 };
}

/** Divide uma duração em pedaços padrão (16, 12, 8, 6, 4, 3, 2, 1;
 *  em fusa, até 32, 24, 16, 12, 8, 6, 4, 3, 2, 1). */
function splitDuration(steps: number, subdivision: Subdivision = 16): number[] {
  const chunks: number[] = [];
  let rest = Math.max(0, Math.round(steps));
  const sizes = subdivision === 32 ? [32, 24, 16, 12, 8, 6, 4, 3, 2, 1] : [16, 12, 8, 6, 4, 3, 2, 1];
  for (const size of sizes) {
    while (rest >= size) { chunks.push(size); rest -= size; }
  }
  return chunks;
}

function xmlEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fifthsForKey(keySignature: string): number {
  const entry = KEY_SIGNATURES.find((item) => item.value === keySignature);
  if (!entry) return 0;
  const sharps = entry.accidentals.filter((acc) => acc.includes("#")).length;
  const flats = entry.accidentals.filter((acc) => acc.includes("b")).length;
  return sharps - flats;
}

function clefXml(clef: string): string {
  switch (clef) {
    case "bass": return "<clef><sign>F</sign><line>4</line></clef>";
    case "alto": return "<clef><sign>C</sign><line>3</line></clef>";
    case "tenor": return "<clef><sign>C</sign><line>4</line></clef>";
    case "percussion": return "<clef><sign>percussion</sign><line>2</line></clef>";
    default: return "<clef><sign>G</sign><line>2</line></clef>";
  }
}

type XmlNote = {
  step: number; // passo 0–15
  note: string; // ex.: "C#4"
  durationSteps: number;
  staff: 1 | 2;
};

/** Notas (pauta de cima + pauta de baixo) de uma composição, em ordem. */
function xmlNotesOf(comp: InstrumentComposition): XmlNote[] {
  const notes: XmlNote[] = [];
  comp.notes.forEach((note, index) => {
    if (note) notes.push({ step: index, note, durationSteps: comp.durations[index] ?? 1, staff: 1 });
  });
  comp.bassNotes.forEach((note, index) => {
    if (note) notes.push({ step: index, note, durationSteps: comp.bassDurations[index] ?? 1, staff: 2 });
  });
  return notes.sort((a, b) => a.step - b.step);
}

type Segment = {
  measure: number;
  start: number; // passo dentro do compasso
  durationSteps: number;
  note: XmlNote;
  tieStart: boolean;
  tieStop: boolean;
};

/** Divide cada nota em pedaços por compasso, com ligadura entre eles. */
function segmentsFor(notes: XmlNote[], stepsPerBar: number, subdivision: Subdivision = 16): Segment[] {
  const segs: Segment[] = [];
  for (const note of notes) {
    const pieces: { measure: number; start: number; durationSteps: number }[] = [];
    let remaining = Math.min(note.durationSteps, stepsPerBar - note.step);
    let pos = note.step;
    while (remaining > 0) {
      const measure = Math.floor(pos / stepsPerBar);
      const inBar = Math.min(remaining, (measure + 1) * stepsPerBar - pos);
      for (const chunk of splitDuration(inBar, subdivision)) {
        pieces.push({ measure, start: pos - measure * stepsPerBar, durationSteps: chunk });
        pos += chunk;
      }
      remaining -= inBar;
    }
    pieces.forEach((piece, i) => segs.push({ ...piece, note, tieStart: i < pieces.length - 1, tieStop: i > 0 }));
  }
  return segs;
}

const CHORD_KIND: Record<string, string> = {
  "": "major", m: "minor", dim: "diminished", aug: "augmented",
  sus2: "suspended-second", sus4: "suspended-fourth", "7": "dominant",
  maj7: "major-seventh", m7: "minor-seventh", m7b5: "half-diminished",
  mMaj7: "major-minor", "6": "major-sixth", m6: "minor-sixth",
  "9": "dominant-ninth", maj9: "major-ninth", "11": "dominant-11th",
  "13": "dominant-13th", maj13: "major-13th",
};

function harmonyXml(symbol: string): string {
  const match = /^([A-G])([#b]?)(.*)$/.exec(symbol.trim());
  if (!match) return "";
  const [, root, alter, rest] = match;
  const slash = /\/([A-G][#b]?)$/.exec(rest);
  const body = slash ? rest.slice(0, slash.index) : rest;
  let kind = "major";
  for (const candidate of ["mMaj7", "m7b5", "maj13", "maj9", "maj7", "sus2", "sus4", "dim", "aug", "m7", "m6", "m", "13", "11", "9", "7", "6"]) {
    if (body === candidate || body.startsWith(candidate)) { kind = CHORD_KIND[candidate] ?? "major"; break; }
  }
  const alterValue = alter === "#" ? 1 : alter === "b" ? -1 : 0;
  return `<harmony><root><root-step>${root}</root-step>${alterValue ? `<root-alter>${alterValue}</root-alter>` : ""}</root><kind text="${xmlEscape(symbol)}">${kind}</kind>${slash ? `<bass><bass-step>${slash[1][0]}</bass-step>${slash[1][1] === "#" ? "<bass-alter>1</bass-alter>" : slash[1][1] === "b" ? "<bass-alter>-1</bass-alter>" : ""}</bass>` : ""}</harmony>`;
}

function articulationsXml(values: string[]): string {
  if (!values.length) return "";
  const map: Record<string, string> = {
    accent: "<accent/>", staccato: "<staccato/>", tenuto: "<tenuto/>",
    marcato: "<strong-accent/>", cesura: "<caesura/>", breath: "<breath-mark/>",
  };
  const articulations = values.map((value) => map[value] ?? "").join("");
  const fermata = values.includes("fermata") ? "<fermata/>" : "";
  return `${articulations ? `<articulations>${articulations}</articulations>` : ""}${fermata}`;
}

function noteXml(note: XmlNote, divisions: number, opts: {
  tieStart?: boolean; tieStop?: boolean; durationSteps: number;
  articulations?: string[]; beamXml?: string; triplet?: boolean; tupletXml?: string;
}): string {
  const { type, dots } = durationMeta(opts.durationSteps, divisions);
  const duration = Math.round(opts.durationSteps * divisions * (opts.triplet ? 2 / 3 : 1));
  const tie = opts.tieStart && opts.tieStop
    ? `<tie type="stop"/><tie type="start"/>`
    : opts.tieStart ? `<tie type="start"/>` : opts.tieStop ? `<tie type="stop"/>` : "";
  const tied = opts.tieStart && opts.tieStop
    ? `<tied type="stop"/><tied type="start"/>`
    : opts.tieStart ? `<tied type="start"/>` : opts.tieStop ? `<tied type="stop"/>` : "";
  const match = /^([A-G])([#b]{0,2})(-?\d+)$/.exec(note.note);
  const stepLetter = match?.[1] ?? "C";
  const alterText = match?.[2] ?? "";
  const alter = alterText === "##" ? 2 : alterText === "#" ? 1 : alterText === "bb" ? -2 : alterText === "b" ? -1 : 0;
  const octave = Number(match?.[3] ?? 4);
  const modification = opts.triplet
    ? `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>${type}</normal-type></time-modification>`
    : "";
  const notationInner = `${tied}${opts.tupletXml ?? ""}${articulationsXml(opts.articulations ?? [])}`;
  return `<note><pitch><step>${stepLetter}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>${duration}</duration>${tie}<voice>${note.staff}</voice><type>${type}</type>${dots ? "<dot/>".repeat(dots) : ""}${modification}<staff>${note.staff}</staff>${opts.beamXml ?? ""}${notationInner ? `<notations>${notationInner}</notations>` : ""}</note>`;
}

function restXml(durationSteps: number, divisions: number, staff: 1 | 2): string {
  const { type, dots } = durationMeta(durationSteps, divisions);
  return `<note><rest/><duration>${durationSteps * divisions}</duration><voice>${staff}</voice><type>${type}</type>${dots ? "<dot/>".repeat(dots) : ""}<staff>${staff}</staff></note>`;
}

const TIMBAU_STAFF_XML: Record<number, { type: string; dots: number; triplet?: boolean }> = {
  96: { type: "whole", dots: 0 },
  72: { type: "half", dots: 1 },
  48: { type: "half", dots: 0 },
  36: { type: "quarter", dots: 1 },
  32: { type: "half", dots: 0, triplet: true },
  24: { type: "quarter", dots: 0 },
  18: { type: "eighth", dots: 1 },
  16: { type: "quarter", dots: 0, triplet: true },
  12: { type: "eighth", dots: 0 },
  9: { type: "16th", dots: 1 },
  8: { type: "eighth", dots: 0, triplet: true },
  6: { type: "16th", dots: 0 },
  4: { type: "16th", dots: 0, triplet: true },
  3: { type: "32nd", dots: 0 },
  2: { type: "32nd", dots: 0, triplet: true },
  1: { type: "32nd", dots: 0 },
};

function timbauStaffRestXml(durationTicks: number): string {
  let remaining = Math.max(0, Math.round(durationTicks));
  let out = "";
  for (const size of [72, 48, 36, 24, 18, 16, 12, 9, 8, 6, 4, 3, 2, 1]) {
    while (remaining >= size) {
      const meta = TIMBAU_STAFF_XML[size];
      const modification = meta.triplet
        ? `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>${meta.type}</normal-type></time-modification>`
        : "";
      out += `<note><rest/><duration>${size}</duration><voice>1</voice><type>${meta.type}</type>${meta.dots ? "<dot/>".repeat(meta.dots) : ""}${modification}<staff>1</staff></note>`;
      remaining -= size;
    }
  }
  return out;
}


const DYNAMIC_SOUND: Record<string, number> = {
  pp: 36, p: 52, mp: 68, mf: 84, f: 104, ff: 122, sf: 118, rf: 112, sfz: 122,
};

function directionXml(mark: NotationMark, offset: number): string {
  const offsetXml = offset ? `<offset>${offset}</offset>` : "";
  const staff = mark.staff === "bass" ? 2 : 1;
  if (mark.kind === "dynamic") {
    return `<direction placement="below"><direction-type><dynamics><${mark.value}/></dynamics></direction-type>${offsetXml}<staff>${staff}</staff><sound dynamics="${DYNAMIC_SOUND[mark.value] ?? 84}"/></direction>`;
  }
  if (mark.kind === "hairpin") {
    return `<direction placement="below"><direction-type><wedge type="${mark.value}" number="1"/></direction-type>${offsetXml}<staff>${staff}</staff></direction>`;
  }
  if (mark.kind === "swing") {
    const [, subdivision, percent] = /^swing-(8|16):(\d+)$/.exec(mark.value) ?? [];
    const label = subdivision === "16" ? "semicolcheias" : "colcheias";
    return `<direction placement="above"><direction-type><words>Swing de ${label} ${percent ?? 66}%</words></direction-type>${offsetXml}<staff>${staff}</staff></direction>`;
  }
  if (mark.kind === "rehearsal") {
    return `<direction placement="above"><direction-type><rehearsal>${xmlEscape(mark.text || mark.value)}</rehearsal></direction-type>${offsetXml}<staff>${staff}</staff></direction>`;
  }
  if (mark.kind === "navigation") {
    const words: Record<string, string> = {
      segno: "", coda: "", "to-coda": "To Coda", fine: "Fine",
      dc: "D.C.", ds: "D.S.", "dc-al-fine": "D.C. al Fine",
      "ds-al-coda": "D.S. al Coda", "dc-al-coda": "D.C. al Coda",
    };
    const glyph = mark.value === "segno" ? "<segno/>" : mark.value === "coda" ? "<coda/>" : "";
    const text = words[mark.value] ? `<words>${words[mark.value]}</words>` : "";
    const sound = mark.value.startsWith("dc") ? `<sound dacapo="yes"/>`
      : mark.value.startsWith("ds") ? `<sound dalsegno="yes"/>`
      : mark.value === "fine" ? `<sound fine="yes"/>`
      : mark.value === "to-coda" ? `<sound tocoda="yes"/>` : "";
    return `<direction placement="above"><direction-type>${glyph}${text}</direction-type>${offsetXml}<staff>${staff}</staff>${sound}</direction>`;
  }
  if (mark.kind === "clef-change" || mark.kind === "key-change" || mark.kind === "time-change") {
    const label = mark.kind === "clef-change" ? `Clave: ${mark.value.slice(5)}`
      : mark.kind === "key-change" ? `Armadura: ${mark.value.slice(4)}`
      : `Fórmula: ${mark.value.slice(5)}`;
    return `<direction placement="above"><direction-type><words>${xmlEscape(label)}</words></direction-type>${offsetXml}<staff>${staff}</staff></direction>`;
  }
  return "";
}

/** Direções, trocas de atributo e barras de um compasso. */
function measureMarksXml(
  comp: InstrumentComposition,
  measureStartTick: number,
  measureEndTick: number,
  isPercussion: boolean,
): { before: string; after: string } {
  const marks = comp.notationMarks ?? [];
  let before = "";
  let after = "";
  for (const mark of marks) {
    const endTick = mark.tick + (mark.durationTicks ?? 0);
    if (mark.kind === "hairpin" && endTick > measureStartTick && endTick <= measureEndTick) {
      before += `<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type><offset>${endTick - measureStartTick}</offset><staff>${mark.staff === "bass" ? 2 : 1}</staff></direction>`;
    }
    if (mark.tick < measureStartTick || mark.tick >= measureEndTick) continue;
    const offset = mark.tick - measureStartTick;
    if (mark.kind === "clef-change" && offset === 0) {
      const staffNumber = mark.staff === "bass" ? 2 : 1;
      before += `<attributes>${clefXml(mark.value.slice(5)).replace("<clef>", `<clef number="${staffNumber}">`)}</attributes>`;
    } else if (mark.kind === "key-change" && offset === 0) {
      const key = mark.value.slice(4);
      before += `<attributes><key><fifths>${fifthsForKey(key)}</fifths>${key.endsWith("m") ? "<mode>minor</mode>" : ""}</key></attributes>`;
    } else if (mark.kind === "time-change" && offset === 0) {
      const [top, bottom] = mark.value.slice(5).split("/");
      before += `<attributes><time><beats>${top}</beats><beat-type>${bottom}</beat-type></time></attributes>`;
    } else if (mark.kind === "ending") {
      before += `<barline location="left"><ending number="${mark.value.slice(-1)}" type="start"/></barline>`;
    } else if (mark.kind === "repeat" && mark.value === "repeat-start") {
      before += `<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`;
    } else if (["dynamic", "hairpin", "swing", "rehearsal", "navigation", "clef-change", "key-change", "time-change"].includes(mark.kind)) {
      before += directionXml(mark, offset);
    }
    void isPercussion;
  }
  for (const mark of marks) {
    const endTick = mark.tick + (mark.durationTicks ?? 0);
    if (mark.kind === "ending" && endTick > measureStartTick && endTick <= measureEndTick) {
      after += `<barline location="right"><ending number="${mark.value.slice(-1)}" type="stop"/></barline>`;
    }
    if (mark.kind !== "repeat") continue;
    const atEnd = mark.tick === measureEndTick
      || (mark.tick > measureStartTick && mark.tick < measureEndTick);
    if (!atEnd) continue;
    if (mark.value === "repeat-end") {
      after += `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>`;
    } else if (mark.value === "repeat-both") {
      after += `<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>`;
    } else if (mark.value === "barline-final") {
      after += `<barline location="right"><bar-style>light-heavy</bar-style></barline>`;
    } else if (mark.value === "barline-double") {
      after += `<barline location="right"><bar-style>light-light</bar-style></barline>`;
    }
  }
  return { before, after };
}

function beamModeAt(marks: readonly NotationMark[], tick: number): string {
  const active = marks
    .filter((mark) => mark.kind === "beam" && tick >= mark.tick
      && tick < mark.tick + Math.max(96, mark.durationTicks ?? 96))
    .sort((a, b) => b.tick - a.tick)[0];
  return active?.value.slice(5) ?? "auto";
}

/**
 * Uma parte MusicXML por naipe da seção. Cada compasso tem
 * stepsPerBarFor(fórmula) passos; o resto do compasso vira pausa e
 * notas que cruzam o compasso são ligadas (tie).
 */
export function sectionToMusicXml(section: SongSection, title: string, bpm: number): string {
  // 24 divisões por semínima: 1 passo (semicolcheia) = 6 unidades e
  // cada posição de uma tercina de semicolcheias = 4 unidades, então
  // a figura de tercina do Timbau (com pausas) cabe exata na pauta.
  const divisions = 24;
  // Uma parte por instância: dois timbaus viram "Timbau 1" e "Timbau 2".
  const present = sectionTrackEntries(section);
  const partList = present.map((entry, index) =>
    `<score-part id="P${index + 1}"><part-name>${xmlEscape(entry.label)}</part-name><part-abbreviation>${xmlEscape(entry.label)}</part-abbreviation></score-part>`).join("");
  const parts = present.map((entry, index) => {
    const item = { id: entry.voice, name: entry.label };
    const track = entry.track;
    const comp = normalizeComposition(track.composition);
    const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(item.id);
    // Subdivisão do naipe: a pauta tem 16 ou 32 células por compasso
    // (1 célula = 3 unidades em fusa, 6 em semicolcheia; 1 tick = 1
    // unidade). A pauta escrita do Timbau segue por ticks (16 passos
    // por compasso), só o total compara a grade em semicolcheias.
    const sub = trackSubdivision(track);
    const cellsPerBar = cellsPerBarFor(sub);
    const ticksPerCell = ticksPerCellFor(sub);
    const ticksPerStep = item.id === "timbau" && hasTimbauStaff(comp) ? 6 : ticksPerCell;
    const unitsPerCell = divisions / (sub / 4);
    const stepsPerBar = item.id === "timbau" && hasTimbauStaff(comp)
      ? stepsPerBarFor(comp.timeSignature ?? "4/4")
      : stepsPerBarFor(comp.timeSignature ?? "4/4") * (sub / 16);
    const totalSteps = isPercussion
      ? item.id === "timbau" && hasTimbauStaff(comp)
        ? Math.max(track.beatSteps * 16 / cellsPerBar, timbauStaffTicks(comp) / 6)
        : hasWrittenStaff(comp) ? cellsPerBar : track.beatSteps
      : cellsPerBar;
    const measureCount = Math.max(1, Math.ceil(totalSteps / stepsPerBar));
    const [tsTop, tsBottom] = (comp.timeSignature ?? "4/4").split("/");
    const fifths = fifthsForKey(comp.keySignature ?? "C");
    const mode = (comp.keySignature ?? "C").endsWith("m") ? `<mode>minor</mode>` : "";
    const staves = isPercussion ? 1 : 2;
    let out = `<part id="P${index + 1}">`;
    let skipSteps = 0; // continuações de figura que cruzou o compasso
    for (let measure = 0; measure < measureCount; measure++) {
      const barStart = measure * stepsPerBar;
      const barEnd = Math.min(totalSteps, barStart + stepsPerBar);
      const barLength = barEnd - barStart;
      // Anacruse: o primeiro compasso sai implícito (incompleto),
      // como nos editores de partitura; o número 0 é a convenção.
      const pickup = measure === 0 && (comp.pickupSteps ?? 0) > 0;
      out += pickup
        ? `<measure number="0" implicit="yes" width="${Math.round(120 * (comp.pickupSteps ?? 0) / stepsPerBar)}">`
        : `<measure number="${measure + 1}">`;
      if (measure === 0) {
        out += `<attributes><divisions>${divisions}</divisions><key><fifths>${fifths}</fifths>${mode}</key><time><beats>${tsTop}</beats><beat-type>${tsBottom}</beat-type></time><staves>${staves}</staves>${isPercussion ? clefXml("percussion") : `${clefXml(comp.trebleClef ?? "treble")}${clefXml(comp.bassClef ?? "bass")}`}</attributes>`;
        out += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
      }
      const measureMarks = measureMarksXml(comp, barStart * ticksPerStep, Math.max(barStart * ticksPerStep + 1, barEnd * ticksPerStep), isPercussion);
      out += measureMarks.before;
      if (isPercussion && item.id === "timbau" && hasTimbauStaff(comp)) {
        // Pauta escrita do Timbau: exporta o que soa (a grade não
        // dobra). 1 tick da pauta = 1 unidade MusicXML (divisions=24).
        const barStartTick = barStart * 6;
        const barEndTick = barEnd * 6;
        let cursor = barStartTick;
        const staffNotes = comp.timbauStaff.filter((note) => note.tick < barEndTick && note.tick + note.durationTicks > barStartTick);
        let tripletRun = 0;
        for (const note of staffNotes) {
          const start = Math.max(note.tick, barStartTick);
          const end = Math.min(note.tick + note.durationTicks, barEndTick);
          if (start > cursor) out += timbauStaffRestXml(start - cursor);
          const segmentTicks = Math.max(0, end - start);
          if (segmentTicks > 0) {
            const meta = TIMBAU_STAFF_XML[segmentTicks] ?? TIMBAU_STAFF_XML[note.durationTicks] ?? { type: "16th", dots: 0 };
            const isTriplet = Boolean(note.triplet && segmentTicks === note.durationTicks);
            const modification = isTriplet
              ? `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>${meta.type}</normal-type></time-modification>`
              : "";
            let tuplet = "";
            if (isTriplet) {
              if (tripletRun === 0) tuplet = `<notations><tuplet type="start" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>${meta.type}</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>${meta.type}</tuplet-type></tuplet-normal></tuplet></notations>`;
              tripletRun += 1;
              if (tripletRun === 3) { tuplet = `<notations><tuplet type="stop"/></notations>`; tripletRun = 0; }
            } else {
              tripletRun = 0;
            }
            if (note.sound === "rest") {
              out += `<note><rest/><duration>${segmentTicks}</duration><voice>1</voice><type>${meta.type}</type>${meta.dots ? "<dot/>".repeat(meta.dots) : ""}${modification}${tuplet}<staff>1</staff></note>`;
            } else {
              const display = note.sound === "slap" ? ["F", 5] : note.sound === "grave" ? ["E", 4] : ["B", 4];
              const tieStart = end < note.tick + note.durationTicks || Boolean(note.tieStart);
              const tieStop = start > note.tick || Boolean(note.tieStop);
              const tie = `${tieStop ? `<tie type="stop"/>` : ""}${tieStart ? `<tie type="start"/>` : ""}`;
              const tied = tie ? `<notations>${tieStop ? `<tied type="stop"/>` : ""}${tieStart ? `<tied type="start"/>` : ""}</notations>` : "";
              const articulationInner = articulationsXml(notationArticulationsAtTick(comp.notationMarks, note.tick, timbauStaffTicks(comp)));
              const notationParts = `${tuplet.replace(/<\/?notations>/g, "")}${tied.replace(/<\/?notations>/g, "")}${articulationInner}`;
              const notations = notationParts ? `<notations>${notationParts}</notations>` : "";
              const beamXml = (() => {
                if (note.durationTicks > 12 || beamModeAt(comp.notationMarks, note.tick) === "none") return "";
                const groupSize = beamModeAt(comp.notationMarks, note.tick) === "measure" ? 96 : 24;
                const groupStart = Math.floor(note.tick / groupSize) * groupSize;
                const peers = comp.timbauStaff.filter((peer) => peer.sound !== "rest" && peer.durationTicks <= 12
                  && peer.tick >= groupStart && peer.tick < groupStart + groupSize);
                const index = peers.findIndex((peer) => peer.tick === note.tick);
                if (peers.length < 2 || index < 0) return "";
                const type = index === 0 ? "begin" : index === peers.length - 1 ? "end" : "continue";
                const second = note.durationTicks <= 6 ? `<beam number="2">${type}</beam>` : "";
                const third = note.durationTicks <= 3 ? `<beam number="3">${type}</beam>` : "";
                return `<beam number="1">${type}</beam>${second}${third}`;
              })();
              out += `<note><unpitched><display-step>${display[0]}</display-step><display-octave>${display[1]}</display-octave></unpitched><duration>${segmentTicks}</duration>${tie}<voice>1</voice><type>${meta.type}</type>${meta.dots ? "<dot/>".repeat(meta.dots) : ""}${modification}<notehead>x</notehead><staff>1</staff>${beamXml}${notations}</note>`;
            }
          }
          cursor = Math.max(cursor, end);
        }
        if (cursor < barEndTick) out += timbauStaffRestXml(barEndTick - cursor);
      } else if (isPercussion && hasWrittenStaff(comp)) {
        // Pauta escrita de percussão: exporta o que soa (a grade não
        // dobra), na altura escrita de cada nota.
        let cursor = barStart;
        const emitRestGap = (to: number) => {
          for (const chunk of splitDuration(to - cursor, sub)) out += restXml(chunk, unitsPerCell, 1);
          cursor = Math.max(cursor, to);
        };
        for (let step = barStart; step < barEnd; step++) {
          const note = comp.notes[step]?.trim() || comp.bassNotes[step]?.trim();
          if (!note) continue;
          const inBass = !comp.notes[step]?.trim();
          const durations = inBass ? comp.bassDurations : comp.durations;
          const ties = inBass ? comp.bassTies : comp.ties;
          const notes = inBass ? comp.bassNotes : comp.notes;
          if (step < cursor) continue;
          emitRestGap(step);
          const written = Math.max(1, durations[step] ?? 1);
          const segment = Math.min(written, barEnd - step);
          const match = /^([A-G])([#b]{0,2})(-?\d+)$/.exec(note);
          const displayStep = match ? match[1] : "B";
          const displayOctave = match ? match[3] : "4";
          const tieStop = step > 0 && ties[step - 1] && notes[step - 1]?.trim() === note;
          const tieStart = Boolean(ties[step] && notes[step + 1]?.trim() === note) || segment < written;
          const tie = `${tieStop ? `<tie type="stop"/>` : ""}${tieStart ? `<tie type="start"/>` : ""}`;
          const tied = tie ? `<notations>${tieStop ? `<tied type="stop"/>` : ""}${tieStart ? `<tied type="start"/>` : ""}${articulationsXml(notationArticulationsAtTick(comp.notationMarks, step * ticksPerCell))}</notations>` : "";
          for (const chunk of splitDuration(segment, sub)) {
            const meta = durationMeta(chunk, unitsPerCell);
            out += `<note><unpitched><display-step>${displayStep}</display-step><display-octave>${displayOctave}</display-octave></unpitched><duration>${chunk * unitsPerCell}</duration>${tie}<voice>1</voice><type>${meta.type}</type>${meta.dots ? "<dot/>".repeat(meta.dots) : ""}<notehead>x</notehead><staff>1</staff>${tied}</note>`;
          }
          cursor = step + segment;
        }
        emitRestGap(barEnd);
      } else if (isPercussion) {
        // Grade de percussão: um toque por passo, na linha do meio.
        const slot = item.id === "timbau"
          ? track.soundSlots.find((candidate) => candidate.id === "sound-1") ?? track.soundSlots[0]
          : track.soundSlots[0];
        // Padrão antigo normalizado na exportação: duplo ocupa 4
        // passos e limpa as continuações, mesmo se o dado salvo
        // ainda traz células dentro da figura.
        const timbauCells = item.id === "timbau" && slot
          ? normalizeTimbauCells(Array.from({ length: track.beatSteps }, (_, cell) => timbauCellEvent(slot, cell, ticksPerCell)), sub)
          : null;
        for (let step = barStart; step < barEnd; step++) {
          if (skipSteps > 0) { skipSteps--; continue; }
          const hit = timbauCells ? timbauCells[step] ?? 0 : slot?.pattern[step] ?? 0;
          if (hit > 0 && item.id === "timbau" && isTimbauTripletEvent(hit)) {
            // Figura de tercina do Timbau: 3 posições de semicolcheia
            // em tercina (4 unidades cada), nota nas posições que
            // soam e pausa nas demais — cheia, com pausa ou só uma
            // nota. Ocupa 2 passos; se cruzar o compasso, a
            // continuação é pulada no compasso seguinte.
            const positions = timbauEventPattern(hit).positions;
            positions.forEach((sounds, position) => {
              const tuplet = position === 0
                ? `<notations><tuplet type="start" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-normal></tuplet></notations>`
                : position === 2 ? `<notations><tuplet type="stop"/></notations>` : "";
              const modification = `<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>16th</normal-type></time-modification>`;
              out += sounds
                ? `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><voice>1</voice><type>16th</type>${modification}<notehead>x</notehead>${tuplet}<staff>1</staff></note>`
                : `<note><rest/><duration>4</duration><voice>1</voice><type>16th</type>${modification}${tuplet}<staff>1</staff></note>`;
            });
            const continuations = timbauEventSpanCells(hit, sub) - 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "timbau" && isTimbauDoubleEvent(hit)) {
            // Duplo: duas colcheias espaçadas preenchendo um tempo
            // inteiro (4 passos). Se cruzar o compasso, as
            // continuações são puladas no compasso seguinte.
            const eighth = `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${unitsPerCell * (sub === 32 ? 4 : 2)}</duration><voice>1</voice><type>eighth</type><notehead>x</notehead><staff>1</staff></note>`;
            out += eighth + eighth;
            const continuations = timbauEventSpanCells(hit, sub) - 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "guira" && slot && (slot.guiraEvents?.[step * ticksPerCell] ?? 0) === 3) {
            // Tercina da Guira: 3 secos em 2 passos.
            for (let position = 0; position < 3; position++) {
              const tuplet = position === 0
                ? `<notations><tuplet type="start" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-normal></tuplet></notations>`
                : position === 2 ? `<notations><tuplet type="stop"/></notations>` : "";
              out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>16th</normal-type></time-modification><notehead>x</notehead>${tuplet}<staff>1</staff></note>`;
            }
            const continuations = sub === 32 ? 3 : 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "guira" && slot && (slot.guiraEvents?.[step * ticksPerCell] ?? 0) === 2) {
            // Arrasto da Guira: uma colcheia ocupando 2 passos.
            out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${unitsPerCell * (sub === 32 ? 4 : 2)}</duration><voice>1</voice><type>eighth</type><notehead>x</notehead><staff>1</staff></note>`;
            const advance = Math.min(sub === 32 ? 3 : 1, barEnd - step - 1);
            step += advance;
            skipSteps = (sub === 32 ? 3 : 1) - advance;
          } else if (hit > 0) {
            // Toque de 1 célula (genérico, Guira seco) ou figura do
            // Timbau (simples = 1 semicolcheia, fusa = 1 célula): a
            // duração é o tamanho da figura em células e as
            // continuações são puladas, sem pausa no meio.
            const spanCells = item.id === "timbau" ? timbauEventSpanCells(hit, sub) : 1;
            const type = spanCells === 1 && sub === 32 ? "32nd" : "16th";
            out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${spanCells * unitsPerCell}</duration><voice>1</voice><type>${type}</type><notehead>x</notehead><staff>1</staff></note>`;
            const advance = Math.min(spanCells - 1, barEnd - step - 1);
            step += advance;
            skipSteps = spanCells - 1 - advance;
          } else {
            out += restXml(1, unitsPerCell, 1);
          }
        }
      } else {
        // Duas pautas: escreve a de cima e volta com <backup> para a de baixo.
        const segments = segmentsFor(xmlNotesOf(comp), stepsPerBar, sub);
        for (const staff of [1, 2] as const) {
          if (staff === 2) out += `<backup><duration>${barLength * unitsPerCell}</duration></backup>`;
          const segs = segments.filter((seg) => seg.note.staff === staff && seg.measure === measure).sort((a, b) => a.start - b.start);
          let cursor = 0; // passos desde o início do compasso
          const emitHarmonyAt = (stepInBar: number) => {
            if (staff !== 1) return;
            const step = barStart + stepInBar;
            const chord = comp.chords[step];
            if (chord && (step === 0 || chord !== comp.chords[step - 1])) out += harmonyXml(chord);
          };
          const emitGap = (to: number) => {
            // Pausas de cursor até `to`, com a cifra no ponto exato em que muda.
            const breaks = [cursor];
            for (let s = cursor + 1; s < to; s++) {
              const chord = comp.chords[barStart + s];
              if (chord && chord !== comp.chords[barStart + s - 1]) breaks.push(s);
            }
            breaks.push(to);
            for (let i = 0; i < breaks.length - 1; i++) {
              emitHarmonyAt(breaks[i]);
              for (const chunk of splitDuration(breaks[i + 1] - breaks[i], sub)) out += restXml(chunk, unitsPerCell, staff);
            }
            cursor = to;
          };
          const tripletMarks = (comp.notationMarks ?? []).filter((mark) => mark.kind === "triplet");
          const tripletOf = (seg: Segment) => tripletMarks.find((mark) => {
            const writtenSpacing = Math.max(6, (mark.durationTicks ?? 24) / 2);
            const tick = (barStart + seg.start) * ticksPerCell;
            return tick >= mark.tick && tick <= mark.tick + writtenSpacing * 2
              && (tick - mark.tick) % writtenSpacing === 0;
          });
          for (let segIndex = 0; segIndex < segs.length; segIndex++) {
            const seg = segs[segIndex];
            const triplet = tripletOf(seg);
            if (triplet) {
              const writtenSpacing = Math.max(6, (triplet.durationTicks ?? 24) / 2);
              const memberIndex = Math.round(((barStart + seg.start) * 6 - triplet.tick) / writtenSpacing);
              if (memberIndex === 0) {
                emitGap(seg.start);
                cursor = seg.start;
              }
              emitHarmonyAt(seg.start);
              const type = DURATION_TYPES[seg.durationSteps]?.type ?? "eighth";
              const tupletXml = memberIndex === 0
                ? `<tuplet type="start" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>${type}</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>${type}</tuplet-type></tuplet-normal></tuplet>`
                : memberIndex === 2 ? `<tuplet type="stop"/>` : "";
              out += noteXml(seg.note, unitsPerCell, {
                durationSteps: seg.durationSteps, tieStart: seg.tieStart, tieStop: seg.tieStop,
                articulations: notationArticulationsAtTick(comp.notationMarks, (barStart + seg.start) * ticksPerCell),
                triplet: true, tupletXml,
              });
              if (memberIndex === 2) cursor = Math.min(barLength, seg.start + seg.durationSteps);
              continue;
            }
            emitGap(seg.start);
            emitHarmonyAt(seg.start);
            const beamXml = (() => {
              if (seg.durationSteps > (sub === 32 ? 4 : 2) || beamModeAt(comp.notationMarks, (barStart + seg.start) * ticksPerCell) === "none") return "";
              const mode = beamModeAt(comp.notationMarks, (barStart + seg.start) * ticksPerCell);
              const groupSteps = mode === "measure" ? barLength : (sub === 32 ? 8 : 4);
              const groupStart = Math.floor(seg.start / groupSteps) * groupSteps;
              const peers = segs.filter((peer) => peer.durationSteps <= (sub === 32 ? 4 : 2) && !tripletOf(peer)
                && peer.start >= groupStart && peer.start < groupStart + groupSteps
                && peer.start === (peersStart(peer, segs)));
              function peersStart(peer: Segment, all: Segment[]) { return peer.start; }
              const contiguous = peers.filter((peer, index) => index === 0
                || peer.start === peers[index - 1].start + peers[index - 1].durationSteps);
              const index = contiguous.findIndex((peer) => peer.start === seg.start);
              if (contiguous.length < 2 || index < 0) return "";
              const type = index === 0 ? "begin" : index === contiguous.length - 1 ? "end" : "continue";
              const second = seg.durationSteps === (sub === 32 ? 2 : 1) ? `<beam number="2">${type}</beam>` : "";
              return `<beam number="1">${type}</beam>${second}`;
            })();
            out += noteXml(seg.note, unitsPerCell, {
              durationSteps: seg.durationSteps, tieStart: seg.tieStart, tieStop: seg.tieStop,
              articulations: notationArticulationsAtTick(comp.notationMarks, (barStart + seg.start) * ticksPerCell),
              beamXml,
            });
            cursor = seg.start + seg.durationSteps;
          }
          emitGap(barLength);
        }
      }
      out += measureMarks.after;
      out += `</measure>`;
    }
    out += `</part>`;
    return out;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${xmlEscape(title)}</work-title></work><part-list>${partList}</part-list>${parts}</score-partwise>`;
}

// ── MIDI (SMF formato 1, 480 ppq) ─────────────────────────────

const GM_DRUMS: Partial<Record<Voice, number>> = {
  surdo: 36, surdo2: 41, dobra: 36, martelo: 38, repinique: 50, timbau: 48,
  caixa: 38, guira: 70, agogo: 56,
};

function vlq(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) { bytes.unshift((v & 0x7f) | 0x80); v >>= 7; }
  return bytes;
}

type MidiEvent = { tick: number; order: number; bytes: number[] };

function midiTrack(events: MidiEvent[], name: string): Uint8Array {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const data: number[] = [];
  const nameBytes = [...new TextEncoder().encode(name)];
  data.push(0x00, 0xff, 0x03, ...vlq(nameBytes.length), ...nameBytes);
  let lastTick = 0;
  for (const event of sorted) {
    data.push(...vlq(event.tick - lastTick), ...event.bytes);
    lastTick = event.tick;
  }
  data.push(0x00, 0xff, 0x2f, 0x00);
  const out = new Uint8Array(4 + 4 + data.length);
  out.set([0x4d, 0x54, 0x72, 0x6b], 0); // "MTrk"
  const view = new DataView(out.buffer);
  view.setUint32(4, data.length);
  out.set(data, 8);
  return out;
}


function midiVelocityFor(comp: InstrumentComposition, tick: number, cycleTicks: number, base: number): number {
  const dynamic = notationDynamicAtTick(comp.notationMarks, tick, cycleTicks);
  let velocity = dynamic === null ? base : Math.round(28 + dynamic * 19);
  const articulations = notationArticulationsAtTick(comp.notationMarks, tick, cycleTicks);
  if (articulations.includes("accent")) velocity += 14;
  if (articulations.includes("marcato")) velocity += 20;
  return Math.min(127, Math.max(1, velocity));
}

function midiDurationScale(comp: InstrumentComposition, tick: number, cycleTicks: number): number {
  const articulations = notationArticulationsAtTick(comp.notationMarks, tick, cycleTicks);
  let scale = 1;
  if (articulations.includes("staccato")) scale *= 0.45;
  if (articulations.includes("tenuto")) scale *= 1.15;
  if (articulations.includes("fermata")) scale *= 1.8;
  if (articulations.includes("cesura") || articulations.includes("breath")) scale *= 0.55;
  return scale;
}

/** Expande repetições/casas/navegação nos eventos MIDI, por compasso. */
function expandMidiRepeats(events: MidiEvent[], comp: InstrumentComposition, cycleTicks: number, ticksPerStudioTick: number): MidiEvent[] {
  const marks = (comp.notationMarks ?? []).filter((mark) =>
    mark.kind === "repeat" || mark.kind === "ending" || mark.kind === "navigation");
  if (!marks.length) return events;
  const barCount = Math.max(1, Math.ceil(cycleTicks / 96));
  const marksAtBar = (bar: number) => marks.filter((mark) => {
    const endLike = mark.value === "repeat-end" || mark.value === "repeat-both"
      || mark.value === "barline-final" || mark.value === "fine" || mark.value === "to-coda"
      || mark.value.startsWith("dc") || mark.value.startsWith("ds");
    const markBar = endLike && mark.tick > 0 && mark.tick % 96 === 0
      ? mark.tick / 96 - 1 : Math.floor(mark.tick / 96);
    return markBar === bar;
  });
  const codaBar = Array.from({ length: barCount }, (_, bar) => bar)
    .find((bar) => marksAtBar(bar).some((mark) => mark.value === "coda")) ?? -1;
  const sequence: number[] = [];
  let index = 0;
  let repeatStart = 0;
  let segno = 0;
  let pass = 1;
  let jumped = false;
  let codaJumped = false;
  const repeated = new Set<number>();
  let guard = 0;
  while (index >= 0 && index < barCount && guard < 512) {
    guard++;
    const barMarks = marksAtBar(index);
    if (barMarks.some((mark) => mark.value === "repeat-start")) repeatStart = index;
    if (barMarks.some((mark) => mark.value === "segno")) segno = index;
    const ending = barMarks.find((mark) => mark.kind === "ending");
    if (ending && Number(ending.value.slice(-1)) !== pass) { index++; continue; }
    sequence.push(index);
    if (jumped && barMarks.some((mark) => mark.value === "fine")) break;
    if (jumped && !codaJumped && codaBar >= 0 && barMarks.some((mark) => mark.value === "to-coda")) {
      codaJumped = true; index = codaBar; continue;
    }
    if (barMarks.some((mark) => mark.value === "repeat-end" || mark.value === "repeat-both") && !repeated.has(index)) {
      repeated.add(index); pass++;
      if (barMarks.some((mark) => mark.value === "repeat-both")) repeatStart = Math.min(barCount - 1, index + 1);
      index = repeatStart; continue;
    }
    const jump = barMarks.find((mark) => mark.value.startsWith("dc") || mark.value.startsWith("ds"));
    if (jump && !jumped) {
      jumped = true; pass = Math.max(pass, 2);
      index = jump.value.startsWith("ds") ? segno : 0; continue;
    }
    if (barMarks.some((mark) => mark.value === "barline-final")) break;
    index++;
  }
  if (sequence.length === barCount && sequence.every((bar, i) => bar === i)) return events;
  const barMidiTicks = 96 * ticksPerStudioTick;
  const expanded: MidiEvent[] = [];
  sequence.forEach((bar, outputBar) => {
    for (const event of events) {
      const eventBar = Math.floor(event.tick / barMidiTicks);
      if (eventBar !== bar) continue;
      expanded.push({ ...event, tick: event.tick + (outputBar - bar) * barMidiTicks });
    }
  });
  return expanded;
}

export function sectionToMidi(section: SongSection, title: string, bpm: number): Uint8Array {
  const ppq = 480;
  const ticksPerStep = ppq / 4; // 1 passo = 1 semicolcheia
  const tracks: Uint8Array[] = [];
  // Trilha 0: título e andamento.
  const tempo = Math.round(60000000 / Math.max(40, Math.min(260, bpm || 92)));
  const conductor: MidiEvent[] = [
    { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff] },
  ];
  tracks.push(midiTrack(conductor, title));
  for (const entry of sectionTrackEntries(section)) {
    const item = { id: entry.voice, name: entry.label };
    const track = entry.track;
    const comp = normalizeComposition(track.composition);
    const sub = trackSubdivision(track);
    const ticksPerCell = ticksPerCellFor(sub);
    const midiTicksPerCell = ticksPerStep / (sub / 16);
    const events: MidiEvent[] = [];
    const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(item.id);
    if (isPercussion) {
      const drum = GM_DRUMS[item.id] ?? 38;
      const cycleTicks = item.id === "timbau" && hasTimbauStaff(comp) ? timbauStaffTicks(comp) : track.beatSteps * ticksPerCell;
      const noteOn = (tick: number, length: number, velocity: number) => {
        const studioTick = tick / (ticksPerStep / 6);
        const delay = notationSwingDelayTicks(comp.notationMarks, studioTick, cycleTicks) * (ticksPerStep / 6);
        const start = Math.round(tick + delay);
        const scaledLength = Math.max(1, Math.round(length * midiDurationScale(comp, studioTick, cycleTicks)));
        events.push({ tick: start, order: 1, bytes: [0x99, drum, midiVelocityFor(comp, studioTick, cycleTicks, velocity)] });
        events.push({ tick: start + scaledLength, order: 0, bytes: [0x89, drum, 0] });
      };
      if (item.id === "timbau" && hasTimbauStaff(comp)) {
        // Pauta escrita: note-ons nos ticks/durações escritos,
        // velocidade pelo som (slap 127, open/grave 100; acento 127).
        for (const note of comp.timbauStaff) {
          if (note.sound === "rest" || note.tieStop) continue;
          const velocity = note.sound === "slap" || (note.dynamic ?? 3) >= 4 ? 127 : 100;
          noteOn(note.tick * (ticksPerStep / 6), timbauStaffSoundingDurationTicks(comp.timbauStaff, note) * (ticksPerStep / 6), velocity);
        }
      } else if (hasWrittenStaff(comp)) {
        // Pauta escrita: note-ons nos passos/durações escritos, na
        // nota GM do instrumento (a altura escrita transpõe o som
        // no site; no MIDI de bateria a nota é o instrumento).
        const emitWritten = (notes: string[], durations: number[], ties: boolean[], dynamics: number[]) => {
          notes.forEach((note, step) => {
            if (!note?.trim()) return;
            const previous = step > 0 ? notes[step - 1]?.trim() : "";
            if (step > 0 && ties[step - 1] && previous === note.trim()) return;
            let sounding = Math.max(1, durations[step] ?? 1);
            let cursor = step;
            while (ties[cursor] && cursor + 1 < notes.length && notes[cursor + 1]?.trim() === note.trim()) {
              cursor += 1;
              sounding += Math.max(1, durations[cursor] ?? 1);
            }
            noteOn(step * midiTicksPerCell, sounding * midiTicksPerCell, (dynamics[step] ?? 3) >= 4 ? 127 : 100);
          });
        };
        emitWritten(comp.notes, comp.durations, comp.ties, comp.dynamics);
        emitWritten(comp.bassNotes, comp.bassDurations, comp.bassTies, comp.bassDynamics);
      } else if (item.id === "timbau") {
        // Grade única: só o mestre (sound-1) tem eventos; as fontes
        // (sound-2/3) têm padrão zerado.
        const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0];
        const cells = master
          ? normalizeTimbauCells(Array.from({ length: track.beatSteps }, (_, cell) => timbauCellEvent(master, cell, ticksPerCell)), sub)
          : Array(track.beatSteps).fill(0);
        for (let step = 0; step < track.beatSteps; step++) {
          const event = cells[step] ?? 0;
          if (event <= 0) continue;
          const tick = step * midiTicksPerCell;
          const velocity = timbauEventVelocity(event);
          // Note-ons nos ticks dos ataques da figura (simples [0],
          // duplo [0, 12] = duas colcheias num tempo inteiro,
          // tercinas nas posições 0/4/8 que soam), velocidade pelo
          // som (slap 127, open/grave 100). A duração de cada nota
          // do duplo é uma colcheia: a segunda termina no fim do tempo.
          const length = isTimbauTripletEvent(event)
            ? Math.round(ticksPerStep * 2 / 3)
            : isTimbauDoubleEvent(event) ? ticksPerStep * 2 : ticksPerStep;
          for (const attackTick of timbauEventAttackTicks(event)) {
            noteOn(tick + Math.round(attackTick * ticksPerStep / 6), length, velocity);
          }
        }
      } else if (item.id === "guira") {
        const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0];
        for (let step = 0; step < track.beatSteps; step++) {
          const event = master?.guiraEvents?.[step * ticksPerCell] ?? 0;
          const tick = step * midiTicksPerCell;
          if (event === 3) {
            for (let hit = 0; hit < 3; hit++) {
              noteOn(tick + Math.round(hit * 4 * ticksPerStep / 6), Math.round(ticksPerStep * 2 / 3), 100);
            }
          } else if (event === 2) {
            noteOn(tick, ticksPerStep * 2, 100);
          } else if (event === 1) {
            noteOn(tick, midiTicksPerCell, 100);
          }
        }
      } else {
        for (const slot of track.soundSlots) {
          slot.pattern.forEach((value, step) => {
            if (value <= 0) return;
            const tick = step * midiTicksPerCell;
            const velocity = value === 2 ? 127 : 100;
            noteOn(tick, midiTicksPerCell, velocity);
          });
        }
      }
    } else {
      const addNote = (midi: number, startStep: number, durationSteps: number, velocity = 100) => {
        if (midi < 0 || midi > 127) return;
        const studioTick = startStep * ticksPerCell;
        const triplet = (comp.notationMarks ?? []).find((mark) => {
          if (mark.kind !== "triplet") return false;
          const spacing = Math.max(6, (mark.durationTicks ?? 24) / 2);
          return studioTick >= mark.tick && studioTick <= mark.tick + spacing * 2
            && (studioTick - mark.tick) % spacing === 0;
        });
        const tripletTick = triplet
          ? triplet.tick + (studioTick - triplet.tick) * 2 / 3
          : studioTick;
        const delay = triplet ? 0 : notationSwingDelayTicks(comp.notationMarks, studioTick, 96);
        const tick = Math.round((tripletTick + delay) * (ticksPerStep / 6));
        const length = Math.max(1, Math.round(
          durationSteps * midiTicksPerCell * (triplet ? 2 / 3 : 1)
          * midiDurationScale(comp, studioTick, 96),
        ));
        events.push({ tick, order: 1, bytes: [0x90, midi, midiVelocityFor(comp, studioTick, 96, velocity)] });
        events.push({ tick: tick + length, order: 0, bytes: [0x80, midi, 0] });
      };
      comp.notes.forEach((note, step) => {
        const midi = note ? noteToMidi(note) : null;
        if (midi !== null) addNote(midi, step, comp.durations[step] ?? 1);
      });
      comp.bassNotes.forEach((note, step) => {
        const midi = note ? noteToMidi(note) : null;
        if (midi !== null) addNote(midi, step, comp.bassDurations[step] ?? 1);
      });
      // Acordes como bloco, na duração até a próxima cifra (mín. 1 passo).
      comp.chords.forEach((chord, step) => {
        if (!chord || chord === comp.chords[step - 1]) return;
        const voicing = comp.chordVoicings?.[step]?.length
          ? comp.chordVoicings[step]
          : (chordToMidiNotes(chord, 3) ?? []);
        let length = 1;
        for (let next = step + 1; next < 16; next++) {
          if (comp.chords[next] && comp.chords[next] !== chord) break;
          length = next - step + 1;
        }
        const midis = voicing.map((note) => (typeof note === "number" ? note : noteToMidi(note))).filter((m): m is number => m !== null);
        midis.forEach((midi) => addNote(midi, step * (sub / 16), Math.min(length, 4) * (sub / 16)));
      });
    }
    const cycleTicks = isPercussion
      ? (item.id === "timbau" && hasTimbauStaff(comp) ? timbauStaffTicks(comp)
        : hasWrittenStaff(comp) ? 96 : track.beatSteps * ticksPerCell)
      : 96;
    tracks.push(midiTrack(expandMidiRepeats(events, comp, cycleTicks, ticksPerStep / 6), item.name));
  }
  const header = new Uint8Array(14);
  header.set([0x4d, 0x54, 0x68, 0x64], 0); // "MThd"
  const view = new DataView(header.buffer);
  view.setUint32(4, 6);
  view.setUint16(8, 1); // formato 1
  view.setUint16(10, tracks.length);
  view.setUint16(12, ppq);
  const total = header.length + tracks.reduce((sum, t) => sum + t.length, 0);
  const out = new Uint8Array(total);
  out.set(header, 0);
  let offset = header.length;
  for (const track of tracks) { out.set(track, offset); offset += track.length; }
  return out;
}

// ── Importar MusicXML (primeira parte) ───────────────────────

const KEY_BY_FIFTHS: Record<number, string> = {
  0: "C", 1: "G", 2: "D", 3: "A", 4: "E", 5: "B", 6: "F#", 7: "C#",
  "-1": "F", "-2": "Bb", "-3": "Eb", "-4": "Ab", "-5": "Db", "-6": "Gb", "-7": "Cb",
};

const CHORD_KIND_TO_SYMBOL: Record<string, string> = {
  major: "", minor: "m", diminished: "dim", augmented: "aug",
  "suspended-second": "sus2", "suspended-fourth": "sus4", dominant: "7",
  "major-seventh": "maj7", "minor-seventh": "m7", "half-diminished": "m7b5",
  "major-minor": "mMaj7", "major-sixth": "6", "minor-sixth": "m6",
  "dominant-ninth": "9", "major-ninth": "maj9", "dominant-11th": "11",
  "dominant-13th": "13", "major-13th": "maj13",
};

function clefFor(sign: string, line: string): string {
  if (sign === "F") return "bass";
  if (sign === "C") return line === "4" ? "tenor" : "alto";
  if (sign === "percussion") return "percussion";
  return "treble";
}

export function musicXmlToComposition(xmlText: string): Partial<InstrumentComposition> | null {
  if (typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  if (doc.querySelector("parsererror")) return null;
  const part = doc.querySelector("score-partwise > part, score-timewise > part, part");
  if (!part) return null;
  const notes: string[] = Array(16).fill("");
  const bassNotes: string[] = Array(16).fill("");
  const durations: number[] = Array(16).fill(1);
  const bassDurations: number[] = Array(16).fill(1);
  const chords: string[] = Array(16).fill("");
  const notationMarks: NotationMark[] = [];
  let keySignature = "C";
  let timeSignature = "4/4";
  let trebleClef = "treble";
  let bassClef = "bass";
  let divisions = 4; // por semínima; 1 passo = divisions/4
  let currentStepsPerBar = 16;
  let globalOffset = 0; // passos desde o início da parte
  const measures = [...part.querySelectorAll(":scope > measure")];
  if (!measures.length) return null;
  const stepOf = (divs: number) => Math.round((divs * 4) / divisions);
  const tickOf = (divs: number) => Math.round((divs * 24) / divisions);
  let measureIndex = 0;
  for (const measure of measures) {
    const attributes = measure.querySelector(":scope > attributes");
    if (attributes) {
      const div = attributes.querySelector(":scope > divisions");
      if (div?.textContent) divisions = Math.max(1, Number(div.textContent) || 4);
      const fifths = attributes.querySelector(":scope > key > fifths")?.textContent;
      const mode = attributes.querySelector(":scope > key > mode")?.textContent;
      if (fifths !== undefined && fifths !== null && fifths !== "") {
        const base = KEY_BY_FIFTHS[Number(fifths)] ?? "C";
        const nextKey = mode === "minor" ? `${base}m` : base;
        if (measureIndex > 0 && nextKey !== keySignature) {
          notationMarks.push({ id: `import-key-${globalOffset}`, kind: "key-change", value: `key:${nextKey}`, tick: globalOffset * 6 });
        }
        keySignature = nextKey;
      }
      const beats = attributes.querySelector(":scope > time > beats")?.textContent;
      const beatType = attributes.querySelector(":scope > time > beat-type")?.textContent;
      if (beats && beatType) {
        const candidate = `${beats}/${beatType}`;
        if (/^\d{1,2}\/(2|4|8|16)$/.test(candidate)) {
          if (measureIndex > 0 && candidate !== timeSignature) {
            notationMarks.push({ id: `import-time-${globalOffset}`, kind: "time-change", value: `time:${candidate}`, tick: globalOffset * 6 });
          }
          timeSignature = candidate;
          currentStepsPerBar = stepsPerBarFor(candidate);
        }
      }
      const clefs = [...attributes.querySelectorAll(":scope > clef")];
      clefs.forEach((clef) => {
        const sign = clef.querySelector("sign")?.textContent ?? "G";
        const line = clef.querySelector("line")?.textContent ?? "2";
        const number = clef.getAttribute("number");
        const nextClef = clefFor(sign, line);
        if (measureIndex > 0) {
          notationMarks.push({
            id: `import-clef-${globalOffset}-${number ?? "1"}`,
            kind: "clef-change", value: `clef:${nextClef}`, tick: globalOffset * 6,
            staff: number === "2" ? "bass" : "treble",
          });
        }
        if (number === "2") bassClef = nextClef;
        else trebleClef = nextClef;
      });
    }
    // Notas, cifras, backup e forward do compasso, na ordem do arquivo.
    let cursor = 0; // em divisões, desde o início do compasso
    for (const child of [...measure.children]) {
      if (child.tagName === "direction") {
        const offset = Number(child.querySelector(":scope > offset")?.textContent ?? 0);
        const tick = globalOffset * 6 + tickOf(cursor + offset);
        const staffNumber = Number(child.querySelector(":scope > staff")?.textContent ?? 1);
        const staff = staffNumber === 2 ? "bass" as const : "treble" as const;
        const dynamics = child.querySelector("direction-type > dynamics");
        if (dynamics?.firstElementChild) {
          const value = dynamics.firstElementChild.tagName.toLowerCase();
          if (["pp", "p", "mp", "mf", "f", "ff", "sf", "rf", "sfz"].includes(value)) {
            notationMarks.push({ id: `import-dynamic-${tick}-${value}`, kind: "dynamic", value, tick, staff });
          }
        }
        const wedge = child.querySelector("direction-type > wedge");
        if (wedge) {
          const type = wedge.getAttribute("type");
          if (type === "crescendo" || type === "diminuendo") {
            notationMarks.push({ id: `import-hairpin-${tick}`, kind: "hairpin", value: type, tick, durationTicks: 96, staff });
          } else if (type === "stop") {
            const open = [...notationMarks].reverse().find((mark) => mark.kind === "hairpin" && mark.tick <= tick);
            if (open) open.durationTicks = Math.max(6, tick - open.tick);
          }
        }
        const rehearsal = child.querySelector("direction-type > rehearsal")?.textContent?.trim();
        if (rehearsal) {
          notationMarks.push({ id: `import-rehearsal-${tick}`, kind: "rehearsal", value: rehearsal.slice(0, 4), text: rehearsal, tick, staff });
        }
        if (child.querySelector("direction-type > segno")) {
          notationMarks.push({ id: `import-segno-${tick}`, kind: "navigation", value: "segno", tick, staff });
        }
        if (child.querySelector("direction-type > coda")) {
          notationMarks.push({ id: `import-coda-${tick}`, kind: "navigation", value: "coda", tick, staff });
        }
        const words = child.querySelector("direction-type > words")?.textContent?.trim() ?? "";
        const swing = /swing.*?(colcheias|semicolcheias).*?(\d+)%/i.exec(words);
        if (swing) {
          notationMarks.push({
            id: `import-swing-${tick}`, kind: "swing",
            value: `swing-${swing[1].toLowerCase().startsWith("semi") ? "16" : "8"}:${swing[2]}`,
            tick, durationTicks: 96, staff,
          });
        } else if (/^D\.C\. al Fine/i.test(words)) {
          notationMarks.push({ id: `import-dc-${tick}`, kind: "navigation", value: "dc-al-fine", tick, staff });
        } else if (/^D\.S\. al Coda/i.test(words)) {
          notationMarks.push({ id: `import-ds-${tick}`, kind: "navigation", value: "ds-al-coda", tick, staff });
        } else if (/^D\.C\./i.test(words)) {
          notationMarks.push({ id: `import-dc-${tick}`, kind: "navigation", value: "dc", tick, staff });
        } else if (/^D\.S\./i.test(words)) {
          notationMarks.push({ id: `import-ds-${tick}`, kind: "navigation", value: "ds", tick, staff });
        } else if (/^To Coda/i.test(words)) {
          notationMarks.push({ id: `import-tocoda-${tick}`, kind: "navigation", value: "to-coda", tick, staff });
        } else if (/^Fine/i.test(words)) {
          notationMarks.push({ id: `import-fine-${tick}`, kind: "navigation", value: "fine", tick, staff });
        }
      } else if (child.tagName === "barline") {
        const location = child.getAttribute("location") ?? "right";
        const tick = location === "left" ? globalOffset * 6 : (globalOffset + currentStepsPerBar) * 6;
        const repeat = child.querySelector("repeat")?.getAttribute("direction");
        const ending = child.querySelector("ending");
        if (ending && ending.getAttribute("type") === "start") {
          const number = ending.getAttribute("number") ?? "1";
          notationMarks.push({
            id: `import-ending-${tick}-${number}`, kind: "ending",
            value: `ending-${number}`, tick: globalOffset * 6, durationTicks: currentStepsPerBar * 6,
          });
        }
        if (repeat === "forward") {
          notationMarks.push({ id: `import-repeat-start-${tick}`, kind: "repeat", value: "repeat-start", tick: globalOffset * 6 });
        } else if (repeat === "backward") {
          notationMarks.push({ id: `import-repeat-end-${tick}`, kind: "repeat", value: "repeat-end", tick });
        } else if (child.querySelector("bar-style")?.textContent === "light-heavy" && location === "right") {
          notationMarks.push({ id: `import-final-${tick}`, kind: "repeat", value: "barline-final", tick });
        } else if (child.querySelector("bar-style")?.textContent === "light-light") {
          notationMarks.push({ id: `import-double-${tick}`, kind: "repeat", value: "barline-double", tick });
        }
      } else if (child.tagName === "harmony") {
        const rootStep = child.querySelector("root > root-step")?.textContent ?? "";
        if (rootStep) {
          const rootAlter = Number(child.querySelector("root > root-alter")?.textContent ?? 0);
          const kind = child.querySelector("kind")?.textContent ?? "major";
          const bassStep = child.querySelector("bass > bass-step")?.textContent ?? "";
          const bassAlter = Number(child.querySelector("bass > bass-alter")?.textContent ?? 0);
          const symbol = `${rootStep}${rootAlter === 1 ? "#" : rootAlter === -1 ? "b" : ""}${CHORD_KIND_TO_SYMBOL[kind] ?? ""}${bassStep ? `/${bassStep}${bassAlter === 1 ? "#" : bassAlter === -1 ? "b" : ""}` : ""}`;
          const step = globalOffset + stepOf(cursor);
          if (step >= 0 && step < 16 && !chords[step]) chords[step] = symbol;
        }
      } else if (child.tagName === "note") {
        const isChord = Boolean(child.querySelector(":scope > chord"));
        const isRest = Boolean(child.querySelector(":scope > rest"));
        const isGrace = Boolean(child.querySelector(":scope > grace"));
        const duration = Number(child.querySelector(":scope > duration")?.textContent ?? 0);
        const staff = Number(child.querySelector(":scope > staff")?.textContent ?? 1);
        if (!isGrace && !isRest && !isChord) {
          const step = globalOffset + stepOf(cursor);
          if (step >= 0 && step < 16) {
            const pitchStep = child.querySelector(":scope > pitch > step")?.textContent ?? "";
            const alter = Number(child.querySelector(":scope > pitch > alter")?.textContent ?? 0);
            const octave = child.querySelector(":scope > pitch > octave")?.textContent ?? "4";
            const name = `${pitchStep}${alter === 1 ? "#" : alter === -1 ? "b" : alter === 2 ? "##" : alter === -2 ? "bb" : ""}${octave}`;
            const durSteps = Math.max(1, Math.min(16, stepOf(duration)));
            if (staff === 2) { bassNotes[step] = name; bassDurations[step] = durSteps; }
            else { notes[step] = name; durations[step] = durSteps; }
          }
        }
        if (!isGrace && !isChord) {
          const tick = globalOffset * 6 + tickOf(cursor);
          const staffName = staff === 2 ? "bass" as const : "treble" as const;
          const articulationMap: Record<string, string> = {
            accent: "accent", staccato: "staccato", tenuto: "tenuto",
            "strong-accent": "marcato", caesura: "cesura", "breath-mark": "breath",
          };
          child.querySelectorAll("notations > articulations > *").forEach((node) => {
            const value = articulationMap[node.tagName.toLowerCase()];
            if (value) notationMarks.push({ id: `import-art-${tick}-${value}`, kind: "articulation", value, tick, staff: staffName });
          });
          if (child.querySelector("notations > fermata")) {
            notationMarks.push({ id: `import-fermata-${tick}`, kind: "articulation", value: "fermata", tick, staff: staffName });
          }
          const tuplet = child.querySelector("notations > tuplet");
          if (tuplet?.getAttribute("type") === "start") {
            notationMarks.push({
              id: `import-triplet-${tick}`, kind: "triplet", value: "triplet", tick,
              durationTicks: Math.max(12, tickOf(duration) * 3), staff: staffName,
            });
          }
          if (isRest && duration > 0) {
            notationMarks.push({
              id: `import-rest-${tick}`, kind: "rest", value: "rest", tick,
              durationTicks: Math.max(1, tickOf(duration)), staff: staffName,
            });
          }
        }
        if (!isGrace) cursor += duration;
      } else if (child.tagName === "backup") {
        cursor -= Number(child.querySelector("duration")?.textContent ?? 0);
      } else if (child.tagName === "forward") {
        cursor += Number(child.querySelector("duration")?.textContent ?? 0);
      }
    }
    globalOffset += currentStepsPerBar;
    measureIndex++;
    if (globalOffset >= 16 && measureIndex >= 4) break;
  }
  if (!notes.some(Boolean) && !bassNotes.some(Boolean) && !chords.some(Boolean) && !notationMarks.length) return null;
  return {
    notes, bassNotes, durations, bassDurations, chords, notationMarks,
    keySignature, timeSignature, trebleClef: trebleClef as InstrumentComposition["trebleClef"],
    bassClef: bassClef as InstrumentComposition["bassClef"],
  };
}
