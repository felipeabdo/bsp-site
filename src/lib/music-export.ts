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
  timbauStaffSoundingDurationTicks,
  normalizeComposition,
  normalizeTimbauCells,
  timbauCellEvent,
  timbauEventAttackTicks,
  timbauEventPattern,
  timbauEventSpanSteps,
  timbauEventVelocity,
  stepsPerBarFor,
  type InstrumentComposition,
  type SongSection,
  type Voice,
} from "./music";
import { KEY_SIGNATURES, chordToMidiNotes, noteToMidi } from "./music-theory";

const DURATION_TYPES: Record<number, { type: string; dots: number }> = {
  1: { type: "16th", dots: 0 },
  2: { type: "eighth", dots: 0 },
  3: { type: "eighth", dots: 1 },
  4: { type: "quarter", dots: 0 },
  6: { type: "quarter", dots: 1 },
  8: { type: "half", dots: 0 },
  12: { type: "half", dots: 1 },
  16: { type: "whole", dots: 0 },
};

/** Divide uma duração em pedaços padrão (16, 12, 8, 6, 4, 3, 2, 1). */
function splitDuration(steps: number): number[] {
  const chunks: number[] = [];
  let rest = Math.max(0, Math.round(steps));
  for (const size of [16, 12, 8, 6, 4, 3, 2, 1]) {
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
function segmentsFor(notes: XmlNote[], stepsPerBar: number): Segment[] {
  const segs: Segment[] = [];
  for (const note of notes) {
    const pieces: { measure: number; start: number; durationSteps: number }[] = [];
    let remaining = Math.min(note.durationSteps, 16 - note.step);
    let pos = note.step;
    while (remaining > 0) {
      const measure = Math.floor(pos / stepsPerBar);
      const inBar = Math.min(remaining, (measure + 1) * stepsPerBar - pos);
      for (const chunk of splitDuration(inBar)) {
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

function noteXml(note: XmlNote, divisions: number, opts: { tieStart?: boolean; tieStop?: boolean; durationSteps: number }): string {
  const { type, dots } = DURATION_TYPES[opts.durationSteps] ?? { type: "16th", dots: 0 };
  const duration = opts.durationSteps * divisions;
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
  return `<note><pitch><step>${stepLetter}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>${duration}</duration>${tie}<voice>${note.staff}</voice><type>${type}</type>${dots ? "<dot/>".repeat(dots) : ""}${tied ? `<notations>${tied}</notations>` : ""}<staff>${note.staff}</staff></note>`;
}

function restXml(durationSteps: number, divisions: number, staff: 1 | 2): string {
  const { type, dots } = DURATION_TYPES[durationSteps] ?? { type: "16th", dots: 0 };
  return `<note><rest/><duration>${durationSteps * divisions}</duration><voice>${staff}</voice><type>${type}</type>${dots ? "<dot/>".repeat(dots) : ""}<staff>${staff}</staff></note>`;
}

const TIMBAU_STAFF_XML: Record<number, { type: string; dots: number; triplet?: boolean }> = {
  48: { type: "whole", dots: 0 },
  36: { type: "half", dots: 1 },
  24: { type: "half", dots: 0 },
  18: { type: "quarter", dots: 1 },
  16: { type: "half", dots: 0, triplet: true },
  12: { type: "quarter", dots: 0 },
  9: { type: "eighth", dots: 1 },
  8: { type: "quarter", dots: 0, triplet: true },
  6: { type: "eighth", dots: 0 },
  4: { type: "eighth", dots: 0, triplet: true },
  3: { type: "16th", dots: 0 },
  2: { type: "16th", dots: 0, triplet: true },
  1: { type: "32nd", dots: 0 },
};

function timbauStaffRestXml(durationTicks: number): string {
  let remaining = Math.max(0, Math.round(durationTicks));
  let out = "";
  for (const size of [36, 24, 18, 12, 9, 6, 3, 2, 1]) {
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

/**
 * Uma parte MusicXML por naipe da seção. Cada compasso tem
 * stepsPerBarFor(fórmula) passos; o resto do compasso vira pausa e
 * notas que cruzam o compasso são ligadas (tie).
 */
export function sectionToMusicXml(section: SongSection, title: string, bpm: number): string {
  // 12 divisões por semínima: 1 passo (semicolcheia) = 3 unidades e
  // cada posição de uma tercina de semicolcheias = 2 unidades, então
  // a figura de tercina do Timbau (com pausas) cabe exata na pauta.
  const divisions = 12;
  const unitsPerStep = divisions / 4;
  // Uma parte por instância: dois timbaus viram "Timbau 1" e "Timbau 2".
  const present = sectionTrackEntries(section);
  const partList = present.map((entry, index) =>
    `<score-part id="P${index + 1}"><part-name>${xmlEscape(entry.label)}</part-name><part-abbreviation>${xmlEscape(entry.label)}</part-abbreviation></score-part>`).join("");
  const parts = present.map((entry, index) => {
    const item = { id: entry.voice, name: entry.label };
    const track = entry.track;
    const comp = normalizeComposition(track.composition);
    const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(item.id);
    const stepsPerBar = stepsPerBarFor(comp.timeSignature ?? "4/4");
    // Percussão exporta o trecho inteiro (16/32/64) ou a pauta
    // inteira do Timbau; melódicos seguem com o compasso de 16.
    const totalSteps = isPercussion
      ? Math.max(track.beatSteps, item.id === "timbau" && hasTimbauStaff(comp) ? timbauStaffTicks(comp) / 3 : 0)
      : 16;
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
      out += `<measure number="${measure + 1}">`;
      if (measure === 0) {
        out += `<attributes><divisions>${divisions}</divisions><key><fifths>${fifths}</fifths>${mode}</key><time><beats>${tsTop}</beats><beat-type>${tsBottom}</beat-type></time><staves>${staves}</staves>${isPercussion ? clefXml("percussion") : `${clefXml(comp.trebleClef ?? "treble")}${clefXml(comp.bassClef ?? "bass")}`}</attributes>`;
        out += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
      }
      if (isPercussion && item.id === "timbau" && hasTimbauStaff(comp)) {
        // Pauta escrita do Timbau: exporta o que soa (a grade não
        // dobra). 1 tick da pauta = 1 unidade MusicXML (divisions=12).
        const barStartTick = barStart * 3;
        const barEndTick = barEnd * 3;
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
              const notations = tuplet && tied ? tuplet.replace("</notations>", `${tied.replace(/<\/?notations>/g, "")}</notations>`) : `${tuplet}${tied}`;
              out += `<note><unpitched><display-step>${display[0]}</display-step><display-octave>${display[1]}</display-octave></unpitched><duration>${segmentTicks}</duration>${tie}<voice>1</voice><type>${meta.type}</type>${meta.dots ? "<dot/>".repeat(meta.dots) : ""}${modification}<notehead>x</notehead>${notations}<staff>1</staff></note>`;
            }
          }
          cursor = Math.max(cursor, end);
        }
        if (cursor < barEndTick) out += timbauStaffRestXml(barEndTick - cursor);
      } else if (isPercussion) {
        // Grade de percussão: um toque por passo, na linha do meio.
        const slot = item.id === "timbau"
          ? track.soundSlots.find((candidate) => candidate.id === "sound-1") ?? track.soundSlots[0]
          : track.soundSlots[0];
        // Padrão antigo normalizado na exportação: duplo ocupa 4
        // passos e limpa as continuações, mesmo se o dado salvo
        // ainda traz células dentro da figura.
        const timbauCells = item.id === "timbau" && slot
          ? normalizeTimbauCells(Array.from({ length: track.beatSteps }, (_, cell) => timbauCellEvent(slot, cell)))
          : null;
        for (let step = barStart; step < barEnd; step++) {
          if (skipSteps > 0) { skipSteps--; continue; }
          const hit = timbauCells ? timbauCells[step] ?? 0 : slot?.pattern[step] ?? 0;
          if (hit > 0 && item.id === "timbau" && isTimbauTripletEvent(hit)) {
            // Figura de tercina do Timbau: 3 posições de semicolcheia
            // em tercina (2 unidades cada), nota nas posições que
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
                ? `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>2</duration><voice>1</voice><type>16th</type>${modification}<notehead>x</notehead>${tuplet}<staff>1</staff></note>`
                : `<note><rest/><duration>2</duration><voice>1</voice><type>16th</type>${modification}${tuplet}<staff>1</staff></note>`;
            });
            const continuations = timbauEventSpanSteps(hit) - 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "timbau" && isTimbauDoubleEvent(hit)) {
            // Duplo: duas colcheias espaçadas preenchendo um tempo
            // inteiro (4 passos). Se cruzar o compasso, as
            // continuações são puladas no compasso seguinte.
            const eighth = `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${unitsPerStep * 2}</duration><voice>1</voice><type>eighth</type><notehead>x</notehead><staff>1</staff></note>`;
            out += eighth + eighth;
            const continuations = timbauEventSpanSteps(hit) - 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "guira" && slot && (slot.guiraEvents?.[step * 3] ?? 0) === 3) {
            // Tercina da Guira: 3 secos em 2 passos.
            for (let position = 0; position < 3; position++) {
              const tuplet = position === 0
                ? `<notations><tuplet type="start" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-normal></tuplet></notations>`
                : position === 2 ? `<notations><tuplet type="stop"/></notations>` : "";
              out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>2</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>16th</normal-type></time-modification><notehead>x</notehead>${tuplet}<staff>1</staff></note>`;
            }
            const continuations = 1;
            const advance = Math.min(continuations, barEnd - step - 1);
            step += advance;
            skipSteps = continuations - advance;
          } else if (hit > 0 && item.id === "guira" && slot && (slot.guiraEvents?.[step * 3] ?? 0) === 2) {
            // Arrasto da Guira: uma colcheia ocupando 2 passos.
            out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${unitsPerStep * 2}</duration><voice>1</voice><type>eighth</type><notehead>x</notehead><staff>1</staff></note>`;
            const advance = Math.min(1, barEnd - step - 1);
            step += advance;
            skipSteps = 1 - advance;
          } else if (hit > 0) {
            out += `<note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>${unitsPerStep}</duration><voice>1</voice><type>16th</type><notehead>x</notehead><staff>1</staff></note>`;
          } else {
            out += restXml(1, unitsPerStep, 1);
          }
        }
      } else {
        // Duas pautas: escreve a de cima e volta com <backup> para a de baixo.
        const segments = segmentsFor(xmlNotesOf(comp), stepsPerBar);
        for (const staff of [1, 2] as const) {
          if (staff === 2) out += `<backup><duration>${barLength * unitsPerStep}</duration></backup>`;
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
              for (const chunk of splitDuration(breaks[i + 1] - breaks[i])) out += restXml(chunk, unitsPerStep, staff);
            }
            cursor = to;
          };
          for (const seg of segs) {
            emitGap(seg.start);
            emitHarmonyAt(seg.start);
            out += noteXml(seg.note, unitsPerStep, { durationSteps: seg.durationSteps, tieStart: seg.tieStart, tieStop: seg.tieStop });
            cursor = seg.start + seg.durationSteps;
          }
          emitGap(barLength);
        }
      }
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
    const events: MidiEvent[] = [];
    const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(item.id);
    if (isPercussion) {
      const drum = GM_DRUMS[item.id] ?? 38;
      const noteOn = (tick: number, length: number, velocity: number) => {
        events.push({ tick, order: 1, bytes: [0x99, drum, velocity] });
        events.push({ tick: tick + length, order: 0, bytes: [0x89, drum, 0] });
      };
      if (item.id === "timbau" && hasTimbauStaff(comp)) {
        // Pauta escrita: note-ons nos ticks/durações escritos,
        // velocidade pelo som (slap 127, open/grave 100; acento 127).
        for (const note of comp.timbauStaff) {
          if (note.sound === "rest" || note.tieStop) continue;
          const velocity = note.sound === "slap" || (note.dynamic ?? 3) >= 4 ? 127 : 100;
          noteOn(note.tick * (ticksPerStep / 3), timbauStaffSoundingDurationTicks(comp.timbauStaff, note) * (ticksPerStep / 3), velocity);
        }
      } else if (item.id === "timbau") {
        // Grade única: só o mestre (sound-1) tem eventos; as fontes
        // (sound-2/3) têm padrão zerado.
        const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0];
        const cells = master
          ? normalizeTimbauCells(Array.from({ length: track.beatSteps }, (_, cell) => timbauCellEvent(master, cell)))
          : Array(track.beatSteps).fill(0);
        for (let step = 0; step < track.beatSteps; step++) {
          const event = cells[step] ?? 0;
          if (event <= 0) continue;
          const tick = step * ticksPerStep;
          const velocity = timbauEventVelocity(event);
          // Note-ons nos ticks dos ataques da figura (simples [0],
          // duplo [0, 6] = duas colcheias num tempo inteiro,
          // tercinas nas posições 0/2/4 que soam), velocidade pelo
          // som (slap 127, open/grave 100). A duração de cada nota
          // do duplo é uma colcheia: a segunda termina no fim do tempo.
          const length = isTimbauTripletEvent(event)
            ? Math.round(ticksPerStep * 2 / 3)
            : isTimbauDoubleEvent(event) ? ticksPerStep * 2 : ticksPerStep;
          for (const attackTick of timbauEventAttackTicks(event)) {
            noteOn(tick + Math.round(attackTick * ticksPerStep / 3), length, velocity);
          }
        }
      } else if (item.id === "guira") {
        const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0];
        for (let step = 0; step < track.beatSteps; step++) {
          const event = master?.guiraEvents?.[step * 3] ?? 0;
          const tick = step * ticksPerStep;
          if (event === 3) {
            for (let hit = 0; hit < 3; hit++) {
              noteOn(tick + Math.round(hit * 2 * ticksPerStep / 3), Math.round(ticksPerStep * 2 / 3), 100);
            }
          } else if (event === 2) {
            noteOn(tick, ticksPerStep * 2, 100);
          } else if (event === 1) {
            noteOn(tick, ticksPerStep, 100);
          }
        }
      } else {
        for (const slot of track.soundSlots) {
          slot.pattern.forEach((value, step) => {
            if (value <= 0) return;
            const tick = step * ticksPerStep;
            const velocity = value === 2 ? 127 : 100;
            noteOn(tick, ticksPerStep, velocity);
          });
        }
      }
    } else {
      const addNote = (midi: number, startStep: number, durationSteps: number, velocity = 100) => {
        if (midi < 0 || midi > 127) return;
        const tick = startStep * ticksPerStep;
        const length = Math.max(1, Math.round(durationSteps * ticksPerStep));
        events.push({ tick, order: 1, bytes: [0x90, midi, velocity] });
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
        midis.forEach((midi) => addNote(midi, step, Math.min(length, 4)));
      });
    }
    tracks.push(midiTrack(events, item.name));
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
  for (const measure of measures) {
    const attributes = measure.querySelector(":scope > attributes");
    if (attributes) {
      const div = attributes.querySelector(":scope > divisions");
      if (div?.textContent) divisions = Math.max(1, Number(div.textContent) || 4);
      const fifths = attributes.querySelector(":scope > key > fifths")?.textContent;
      const mode = attributes.querySelector(":scope > key > mode")?.textContent;
      if (fifths !== undefined && fifths !== null && fifths !== "") {
        const base = KEY_BY_FIFTHS[Number(fifths)] ?? "C";
        keySignature = mode === "minor" ? `${base}m` : base;
      }
      const beats = attributes.querySelector(":scope > time > beats")?.textContent;
      const beatType = attributes.querySelector(":scope > time > beat-type")?.textContent;
      if (beats && beatType) {
        const candidate = `${beats}/${beatType}`;
        const known = ["2/4", "3/4", "4/4", "6/8", "12/8"];
        if (known.includes(candidate)) {
          timeSignature = candidate;
          currentStepsPerBar = stepsPerBarFor(candidate);
        }
      }
      const clefs = [...attributes.querySelectorAll(":scope > clef")];
      clefs.forEach((clef) => {
        const sign = clef.querySelector("sign")?.textContent ?? "G";
        const line = clef.querySelector("line")?.textContent ?? "2";
        const number = clef.getAttribute("number");
        if (number === "2") bassClef = clefFor(sign, line);
        else trebleClef = clefFor(sign, line);
      });
    }
    // Notas, cifras, backup e forward do compasso, na ordem do arquivo.
    let cursor = 0; // em divisões, desde o início do compasso
    for (const child of [...measure.children]) {
      if (child.tagName === "harmony") {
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
        if (!isGrace) cursor += duration;
      } else if (child.tagName === "backup") {
        cursor -= Number(child.querySelector("duration")?.textContent ?? 0);
      } else if (child.tagName === "forward") {
        cursor += Number(child.querySelector("duration")?.textContent ?? 0);
      }
    }
    globalOffset += currentStepsPerBar;
    if (globalOffset >= 16) break;
  }
  if (!notes.some(Boolean) && !bassNotes.some(Boolean) && !chords.some(Boolean)) return null;
  return {
    notes, bassNotes, durations, bassDurations, chords,
    keySignature, timeSignature, trebleClef: trebleClef as InstrumentComposition["trebleClef"],
    bassClef: bassClef as InstrumentComposition["bassClef"],
  };
}
