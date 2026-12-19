import {
  cellsPerBarFor,
  hasTimbauStaff,
  normalizeComposition,
  normalizeTimbauStaff,
  sectionTrackEntries,
  ticksPerCellFor,
  timbauCellEvent,
  timbauStaffBars,
  timbauStaffFromGridCells,
  timbauStaffTicks,
  trackSubdivision,
  type InstrumentComposition,
  type NotationMark,
  type SongSection,
  type SongTrack,
  type SoundSlot,
  type Subdivision,
  type TimbauStaffNote,
  type Voice,
} from "./music";

/**
 * Seleção de trecho da partitura: um intervalo de tempo da parte
 * ativa (ticks; 96 por compasso, 6 por passo) atravessando um ou
 * vários instrumentos/instâncias. Todos os instrumentos incluídos
 * compartilham exatamente o mesmo intervalo, para copiar, apagar e
 * tocar em loop sincronizados.
 */
export type ScoreSelection = {
  sectionId: string;
  startTick: number;
  endTick: number;
  trackIds: string[];
};

type GenericCompositionSlice = Pick<
  InstrumentComposition,
  | "notes" | "bassNotes" | "techniques" | "bassTechniques"
  | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations"
  | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings"
>;

type GenericSlotSlice = {
  id: string;
  pattern: number[];
  scrapeSteps: number[];
  guiraEvents?: number[];
  guiraDurations?: number[];
  timbauEvents?: number[];
  timbauDurations?: number[];
};

export type StaffClipboardTrack =
  | {
      kind: "timbau";
      trackId: string;
      voice: Voice;
      label: string;
      notes: TimbauStaffNote[];
      notationMarks: NotationMark[];
    }
  | {
      kind: "generic";
      trackId: string;
      voice: Voice;
      label: string;
      composition: GenericCompositionSlice;
      notationMarks: NotationMark[];
      slots: GenericSlotSlice[];
    };

export type StaffClipboard = {
  /** Versão da régua dos ticks (2 = 96/compasso; ausência = v1). */
  rulerVersion?: number;
  durationTicks: number;
  sourceSectionId: string;
  sourceStartTick: number;
  sourceTrackIds: string[];
  tracks: StaffClipboardTrack[];
};

export type StaffOperationResult = {
  section: SongSection;
  changedTrackIds: string[];
  warnings: string[];
};

const COMPOSITION_KEYS = [
  "notes", "bassNotes", "techniques", "bassTechniques",
  "techniqueAmounts", "bassTechniqueAmounts", "durations", "bassDurations",
  "ties", "bassTies", "dynamics", "bassDynamics", "chords", "guitarBase", "chordVoicings",
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Marcas de notação que começam dentro do intervalo, já relativas
 *  ao início dele. Marcas de trecho que cruzam a borda entram com a
 *  duração cortada; as que começam antes não são copiadas pela metade. */
function clipNotationMarks(marks: readonly NotationMark[], startTick: number, endTick: number): NotationMark[] {
  return marks.flatMap((mark) => {
    if (mark.tick < startTick || mark.tick >= endTick) return [];
    const durationTicks = mark.durationTicks
      ? Math.max(1, Math.min(mark.durationTicks, endTick - mark.tick))
      : undefined;
    return [{ ...clone(mark), tick: mark.tick - startTick, ...(durationTicks ? { durationTicks } : {}) }];
  });
}

function removeNotationMarks(marks: readonly NotationMark[], startTick: number, endTick: number): NotationMark[] {
  return marks.filter((mark) => mark.tick < startTick || mark.tick >= endTick).map((mark) => clone(mark));
}

function pasteNotationMarks(
  marks: readonly NotationMark[],
  copied: readonly NotationMark[],
  startTick: number,
  endTick: number,
): NotationMark[] {
  return [
    ...removeNotationMarks(marks, startTick, endTick),
    ...copied.map((mark) => ({ ...clone(mark), tick: mark.tick + startTick })),
  ];
}

export function clampScoreSelection(
  selection: ScoreSelection,
  section: SongSection,
): ScoreSelection {
  const totalTicks = Math.max(96, section.bars * 96);
  const startTick = Math.max(0, Math.min(totalTicks - 6, Math.floor(selection.startTick / 6) * 6));
  const endTick = Math.max(startTick + 6, Math.min(totalTicks, Math.ceil(selection.endTick / 6) * 6));
  const present = new Set(sectionTrackEntries(section).map((entry) => entry.id));
  return {
    sectionId: section.id,
    startTick,
    endTick,
    trackIds: [...new Set(selection.trackIds)].filter((trackId) => present.has(trackId)),
  };
}

export function scoreSelectionLabel(selection: ScoreSelection): string {
  const startStep = selection.startTick / 6;
  const endStep = selection.endTick / 6;
  const steps = endStep - startStep;
  const bar = Math.floor(startStep / 16) + 1;
  const stepInBar = (startStep % 16) + 1;
  return `compasso ${bar}, passo ${stepInBar} · ${steps} ${steps === 1 ? "passo" : "passos"}`;
}

/** Decompõe um segmento de nota do Timbau em valores que a pauta
 *  escreve. Segmentos de menos de 3 ticks (pedaço de tercina
 *  cortado pela borda da seleção) não têm valor escrito e são
 *  descartados — 3 ticks é a fusa, o menor valor da pauta. */
function decomposeTimbauSegment(
  note: TimbauStaffNote,
  segmentStart: number,
  segmentEnd: number,
  offset: number,
): TimbauStaffNote[] {
  let remaining = segmentEnd - segmentStart;
  if (remaining < 3) return [];
  const durations = [96, 72, 48, 36, 32, 24, 18, 16, 12, 9, 8, 6, 4, 3];
  const pieces: { tick: number; durationTicks: number }[] = [];
  let cursor = segmentStart;
  while (remaining >= 3) {
    const duration = durations.find((item) => item <= remaining && remaining - item !== 1) ?? 3;
    pieces.push({ tick: cursor - offset, durationTicks: duration });
    cursor += duration;
    remaining -= duration;
  }
  return pieces.map((piece, index) => ({
    tick: piece.tick,
    durationTicks: piece.durationTicks,
    sound: note.sound,
    triplet: [4, 8, 16, 32].includes(piece.durationTicks) ? true : undefined,
    dynamic: note.dynamic ?? 3,
    tieStart: note.sound !== "rest" && (index < pieces.length - 1
      || (segmentEnd === note.tick + note.durationTicks && Boolean(note.tieStart))),
    tieStop: note.sound !== "rest" && (index > 0
      || (segmentStart === note.tick && Boolean(note.tieStop))),
  }));
}

function clipTimbauNotes(
  notes: readonly TimbauStaffNote[],
  startTick: number,
  endTick: number,
  offset = startTick,
): TimbauStaffNote[] {
  const clipped = notes.flatMap((note) => {
    const segmentStart = Math.max(startTick, note.tick);
    const segmentEnd = Math.min(endTick, note.tick + note.durationTicks);
    if (segmentEnd <= segmentStart) return [];
    return decomposeTimbauSegment(note, segmentStart, segmentEnd, offset);
  });
  return normalizeTimbauStaff(clipped, Math.max(96, endTick - offset));
}

function removeTimbauInterval(
  notes: readonly TimbauStaffNote[],
  startTick: number,
  endTick: number,
  totalTicks: number,
): TimbauStaffNote[] {
  const kept = notes.flatMap((note) => {
    const noteEnd = note.tick + note.durationTicks;
    if (noteEnd <= startTick || note.tick >= endTick) return [clone(note)];
    return [
      ...decomposeTimbauSegment(note, note.tick, Math.min(noteEnd, startTick), 0),
      ...decomposeTimbauSegment(note, Math.max(note.tick, endTick), noteEnd, 0),
    ];
  });
  return normalizeTimbauStaff(kept, totalTicks);
}

/** Notas que de fato soam num Timbau ao longo da parte: pauta
 *  escrita repetida pelo ciclo dela, ou grade materializada compasso
 *  a compasso quando a pauta está vazia. */
function timbauOccurrenceNotes(track: SongTrack, sectionBars: number): TimbauStaffNote[] {
  const composition = normalizeComposition(track.composition);
  const sectionTicks = sectionBars * 96;
  if (hasTimbauStaff(composition)) {
    const cycleTicks = timbauStaffTicks(composition);
    const notes: TimbauStaffNote[] = [];
    for (let cycleStart = 0; cycleStart < sectionTicks; cycleStart += cycleTicks) {
      for (const note of composition.timbauStaff) {
        const tick = cycleStart + note.tick;
        if (tick < sectionTicks) notes.push({ ...clone(note), tick });
      }
    }
    return normalizeTimbauStaff(notes, Math.max(96, sectionTicks));
  }
  const subdivision = trackSubdivision(track);
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0];
  const cells = Array.from(
    { length: track.beatSteps },
    (_, index) => master ? timbauCellEvent(master, index, ticksPerCell) : 0,
  );
  const notes: TimbauStaffNote[] = [];
  for (let bar = 0; bar < sectionBars; bar++) {
    const barCells = Array.from(
      { length: cellsPerBar },
      (_, index) => cells[(bar * cellsPerBar + index) % track.beatSteps] ?? 0,
    );
    notes.push(...timbauStaffFromGridCells(barCells, bar * 96, ticksPerCell));
  }
  return normalizeTimbauStaff(notes, Math.max(96, sectionTicks));
}

function clearTimbauGrid(track: SongTrack): SoundSlot[] {
  const ticksPerCell = ticksPerCellFor(trackSubdivision(track));
  return track.soundSlots.map((slot) => ({
    ...slot,
    pattern: Array(track.beatSteps).fill(0),
    scrapeSteps: Array(track.beatSteps).fill(0),
    timbauEvents: Array(track.beatSteps * ticksPerCell).fill(0),
    timbauDurations: Array(track.beatSteps * ticksPerCell).fill(0),
  }));
}

/** Materializa a pauta do Timbau ao longo da parte para editar um
 *  trecho sem a grade antiga ressuscitar fora dele. */
function materializeTimbauTrack(
  track: SongTrack,
  sectionBars: number,
  endTick: number,
): { track: SongTrack; notes: TimbauStaffNote[]; totalTicks: number } {
  const bars = Math.min(16, Math.max(sectionBars, Math.ceil(endTick / 96), timbauStaffBars(track.composition)));
  const totalTicks = bars * 96;
  const notes = timbauOccurrenceNotes(track, bars);
  return {
    totalTicks,
    notes,
    track: {
      ...clone(track),
      composition: normalizeComposition({
        ...track.composition,
        notes: Array(16).fill(""),
        durations: Array(16).fill(1),
        timbauStaff: notes,
        timbauStaffBars: bars,
        trebleClef: "percussion",
      }),
    },
  };
}

function withTimbauNotes(
  track: SongTrack,
  notes: TimbauStaffNote[],
  totalTicks: number,
): SongTrack {
  const normalized = normalizeTimbauStaff(notes, totalTicks);
  return {
    ...track,
    // Pauta esvaziada pelo apagar/colar não pode fazer a grade antiga
    // voltar a soar: silêncio escrito é silêncio.
    soundSlots: normalized.length ? track.soundSlots : clearTimbauGrid(track),
    composition: normalizeComposition({
      ...track.composition,
      timbauStaff: normalized,
      timbauStaffBars: Math.min(16, Math.max(1, totalTicks / 96)),
      trebleClef: "percussion",
    }),
  };
}

function genericLimitWarning(label: string, subdivision: Subdivision = 16): string {
  const cellsPerBar = cellsPerBarFor(subdivision);
  return `${label}: a pauta melódica/genérica ainda guarda 1 compasso repetindo, então copiar vale para ouvir o trecho, mas apagar/colar só entra no compasso 1 e com até ${cellsPerBar} ${subdivision === 32 ? "células" : "passos"}. Nada foi alterado nesse instrumento.`;
}

function genericEditable(selection: ScoreSelection): boolean {
  return selection.startTick < 96 && selection.endTick <= 96;
}

function copyGenericTrack(
  track: SongTrack,
  label: string,
  selection: ScoreSelection,
): StaffClipboardTrack {
  // Notas/durações em células (fusa = 1 em 32); cifras, base de
  // guitarra e voicings continuam em semicolcheias (16 por compasso).
  const subdivision = trackSubdivision(track);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const columns = cellsPerBarFor(subdivision);
  const durationTicks = selection.endTick - selection.startTick;
  const durationCells = durationTicks / ticksPerCell;
  const startCell = selection.startTick / ticksPerCell;
  const durationSixteenths = durationTicks / 6;
  const startSixteenth = selection.startTick / 6;
  const composition = normalizeComposition(track.composition);
  const slice = {} as GenericCompositionSlice;
  for (const key of COMPOSITION_KEYS) {
    const source = composition[key] as unknown[];
    const isChordKey = key === "chords" || key === "guitarBase" || key === "chordVoicings";
    const length = isChordKey ? durationSixteenths : durationCells;
    const start = isChordKey ? startSixteenth : startCell;
    const modulo = isChordKey ? 16 : columns;
    (slice as Record<string, unknown[]>)[key] = Array.from(
      { length },
      (_, offset) => clone(source[(start + offset) % modulo]),
    );
  }
  // Cifra ativa vinda de antes do trecho acompanha a cópia, para o
  // trecho colado soar com o acorde certo desde o primeiro passo.
  if (!slice.chords[0]) {
    for (let back = 1; back <= 16; back++) {
      const chord = composition.chords[((startSixteenth - back) % 16 + 16) % 16];
      if (chord) { slice.chords[0] = chord; break; }
    }
  }
  if (!slice.chordVoicings[0]?.length) {
    for (let back = 1; back <= 16; back++) {
      const voicing = composition.chordVoicings[((startSixteenth - back) % 16 + 16) % 16];
      if (voicing?.length) { slice.chordVoicings[0] = clone(voicing); break; }
    }
  }
  const slots = track.soundSlots.map((slot) => {
    const eventSlice = (events?: number[]) => events
      ? Array.from(
          { length: durationTicks },
          (_, offset) => events[(selection.startTick + offset) % (track.beatSteps * ticksPerCell)] ?? 0,
        )
      : undefined;
    return {
      id: slot.id,
      pattern: Array.from(
        { length: durationCells },
        (_, offset) => slot.pattern[(startCell + offset) % track.beatSteps] ?? 0,
      ),
      scrapeSteps: Array.from(
        { length: durationCells },
        (_, offset) => slot.scrapeSteps?.[(startCell + offset) % track.beatSteps] ?? 0,
      ),
      guiraEvents: eventSlice(slot.guiraEvents),
      guiraDurations: eventSlice(slot.guiraDurations),
      timbauEvents: eventSlice(slot.timbauEvents),
      timbauDurations: eventSlice(slot.timbauDurations),
    } satisfies GenericSlotSlice;
  });
  return { kind: "generic", trackId: track.id, voice: track.voice, label, composition: slice, notationMarks: clipNotationMarks(composition.notationMarks, selection.startTick, selection.endTick), slots };
}

/** Migração v1→v2 de um trecho copiado (biblioteca): tick e
 *  durationTicks dobram; os arrays de eventos (endereçados em
 *  ticks) expandem de 3 para 6 por passo. Trechos novos já
 *  trazem `rulerVersion: 2` e não passam por aqui. */
export function migrateClipboardToRulerV2(clipboard: StaffClipboard): StaffClipboard {
  const migrated = clone(clipboard);
  migrated.durationTicks *= 2;
  migrated.sourceStartTick *= 2;
  migrated.rulerVersion = 2;
  const migrateMarks = (marks: NotationMark[]): NotationMark[] =>
    marks.map((mark) => ({
      ...mark,
      tick: mark.tick * 2,
      ...(typeof mark.durationTicks === "number" ? { durationTicks: mark.durationTicks * 2 } : {}),
    }));
  const expandEvents = (events?: number[]): number[] | undefined => {
    if (!events) return undefined;
    const next = Array(events.length * 2).fill(0);
    events.forEach((value, index) => { if (index % 3 === 0) next[index * 2] = value; });
    return next;
  };
  for (const track of migrated.tracks) {
    if (track.kind === "timbau") {
      track.notes = track.notes.map((note) => ({ ...note, tick: note.tick * 2, durationTicks: note.durationTicks * 2 }));
      track.notationMarks = migrateMarks(track.notationMarks);
    } else {
      track.notationMarks = migrateMarks(track.notationMarks);
      track.slots = track.slots.map((slot) => ({
        ...slot,
        guiraEvents: expandEvents(slot.guiraEvents),
        guiraDurations: expandEvents(slot.guiraDurations),
        timbauEvents: expandEvents(slot.timbauEvents),
        timbauDurations: expandEvents(slot.timbauDurations),
      }));
    }
  }
  return migrated;
}

export function copyScoreSelection(
  section: SongSection,
  selectionInput: ScoreSelection,
): StaffClipboard | null {
  const selection = clampScoreSelection(selectionInput, section);
  if (!selection.trackIds.length) return null;
  const entries = sectionTrackEntries(section).filter((entry) => selection.trackIds.includes(entry.id));
  // Mantém a ordem escolhida na tela, não só a ordem da partitura.
  entries.sort((a, b) => selection.trackIds.indexOf(a.id) - selection.trackIds.indexOf(b.id));
  return {
    rulerVersion: 2,
    durationTicks: selection.endTick - selection.startTick,
    sourceSectionId: section.id,
    sourceStartTick: selection.startTick,
    sourceTrackIds: [...selection.trackIds],
    tracks: entries.map((entry) => entry.voice === "timbau"
      ? {
          kind: "timbau" as const,
          trackId: entry.id,
          voice: entry.voice,
          label: entry.label,
          notes: clipTimbauNotes(
            timbauOccurrenceNotes(entry.track, section.bars),
            selection.startTick,
            selection.endTick,
          ),
          notationMarks: clipNotationMarks(
            normalizeComposition(entry.track.composition).notationMarks,
            selection.startTick,
            selection.endTick,
          ),
        }
      : copyGenericTrack(entry.track, entry.label, selection)),
  };
}

function rebuildGuiraSlot(slot: SoundSlot, beatSteps: number, subdivision: Subdivision = 16): SoundSlot {
  const ticksPerCell = ticksPerCellFor(subdivision);
  // Arrasto cobre 2 células em 16 e 4 em 32: nada pode soar dentro dele.
  const dragSpan = subdivision === 32 ? 4 : 2;
  if (slot.id !== "sound-1") {
    return {
      ...slot,
      pattern: Array(beatSteps).fill(0),
      scrapeSteps: Array(beatSteps).fill(0),
      guiraEvents: Array(beatSteps * ticksPerCell).fill(0),
      guiraDurations: Array(beatSteps * ticksPerCell).fill(0),
    };
  }
  const pattern = Array.from({ length: beatSteps }, (_, index) => slot.pattern[index] ?? 0);
  const scrapeSteps = Array.from({ length: beatSteps }, (_, index) => {
    const scrape = slot.scrapeSteps?.[index] ?? 0;
    if (!pattern[index] || scrape <= 0 || index >= beatSteps - 1) return 0;
    return scrape === 3 ? 3 : 2;
  });
  for (let index = 1; index < beatSteps; index++) {
    for (let back = 1; back < dragSpan && index - back >= 0; back++) {
      if (pattern[index - back] && scrapeSteps[index - back] > 0) {
        pattern[index] = 0;
        scrapeSteps[index] = 0;
        break;
      }
    }
  }
  const guiraEvents = Array(beatSteps * ticksPerCell).fill(0);
  const guiraDurations = Array(beatSteps * ticksPerCell).fill(0);
  pattern.forEach((value, index) => {
    if (!value) return;
    const event = scrapeSteps[index] === 3 ? 3 : scrapeSteps[index] > 0 ? 2 : 1;
    guiraEvents[index * ticksPerCell] = event;
    guiraDurations[index * ticksPerCell] = event === 1 ? ticksPerCell / 24 : 0.5;
  });
  return { ...slot, pattern, scrapeSteps, guiraEvents, guiraDurations, guiraSubdivision: "straight" };
}

function deleteGenericInterval(track: SongTrack, selection: ScoreSelection): SongTrack {
  // A pauta é contada em células (fusa = 1 em 32); cifras, base e
  // voicings continuam em semicolcheias (16 por compasso).
  const subdivision = trackSubdivision(track);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const startCell = selection.startTick / ticksPerCell;
  const endCell = selection.endTick / ticksPerCell;
  const startSixteenth = selection.startTick / 6;
  const endSixteenth = selection.endTick / 6;
  const composition = clone(normalizeComposition(track.composition));
  for (const key of COMPOSITION_KEYS) {
    const values = composition[key] as unknown[];
    const isChordKey = key === "chords" || key === "guitarBase" || key === "chordVoicings";
    const start = isChordKey ? startSixteenth : startCell;
    const end = isChordKey ? endSixteenth : endCell;
    for (let step = start; step < end; step++) {
      values[step] = key === "notes" || key === "bassNotes" || key === "chords" ? ""
        : key === "techniques" || key === "bassTechniques" ? "none"
        : key === "techniqueAmounts" || key === "bassTechniqueAmounts" || key === "durations" || key === "bassDurations" ? 1
        : key === "ties" || key === "bassTies" ? false
        : key === "dynamics" || key === "bassDynamics" ? 3
        : key === "chordVoicings" ? []
        : 0;
    }
  }
  if (startCell > 0) {
    composition.ties[startCell - 1] = false;
    composition.bassTies[startCell - 1] = false;
  }
  composition.notationMarks = removeNotationMarks(composition.notationMarks, selection.startTick, selection.endTick);
  const soundSlots = track.soundSlots.map((slot) => {
    const pattern = [...slot.pattern];
    const scrapeSteps = [...(slot.scrapeSteps ?? [])];
    for (let step = 0; step < track.beatSteps; step++) {
      const span = track.voice === "guira" && pattern[step] && (scrapeSteps[step] ?? 0) > 0 ? (subdivision === 32 ? 4 : 2) : 1;
      if (step < endCell && step + span > startCell) {
        pattern[step] = 0;
        scrapeSteps[step] = 0;
      }
    }
    const clearEvents = (events?: number[]) => events?.map(
      (value, tick) => tick >= selection.startTick && tick < selection.endTick ? 0 : value,
    );
    const next: SoundSlot = {
      ...slot,
      pattern,
      scrapeSteps,
      guiraEvents: clearEvents(slot.guiraEvents),
      guiraDurations: clearEvents(slot.guiraDurations),
      timbauEvents: clearEvents(slot.timbauEvents),
      timbauDurations: clearEvents(slot.timbauDurations),
    };
    return track.voice === "guira" ? rebuildGuiraSlot(next, track.beatSteps, subdivision) : next;
  });
  return { ...clone(track), composition: normalizeComposition(composition), soundSlots };
}

export function deleteScoreSelection(
  section: SongSection,
  selectionInput: ScoreSelection,
): StaffOperationResult {
  const selection = clampScoreSelection(selectionInput, section);
  const tracks = { ...section.tracks };
  const changedTrackIds: string[] = [];
  const warnings: string[] = [];
  for (const entry of sectionTrackEntries(section)) {
    if (!selection.trackIds.includes(entry.id)) continue;
    if (entry.voice === "timbau") {
      if (selection.endTick > 96 * 16) {
        warnings.push(`${entry.label}: a pauta do Timbau guarda até 16 compassos; o trecho além disso não foi apagado.`);
        continue;
      }
      const materialized = materializeTimbauTrack(entry.track, section.bars, selection.endTick);
      const notes = removeTimbauInterval(
        materialized.notes,
        selection.startTick,
        selection.endTick,
        materialized.totalTicks,
      );
      const deleted = withTimbauNotes(materialized.track, notes, materialized.totalTicks);
      tracks[entry.id] = {
        ...deleted,
        composition: normalizeComposition({
          ...deleted.composition,
          notationMarks: removeNotationMarks(deleted.composition.notationMarks, selection.startTick, selection.endTick),
        }),
      };
      changedTrackIds.push(entry.id);
    } else if (!genericEditable(selection)) {
      warnings.push(genericLimitWarning(entry.label, trackSubdivision(entry.track)));
    } else {
      tracks[entry.id] = deleteGenericInterval(entry.track, selection);
      changedTrackIds.push(entry.id);
    }
  }
  return { section: { ...section, tracks }, changedTrackIds, warnings };
}

function pasteGenericInterval(
  track: SongTrack,
  source: Extract<StaffClipboardTrack, { kind: "generic" }>,
  selection: ScoreSelection,
): SongTrack {
  // Células para notas/durações; semicolcheias para cifras e base.
  const subdivision = trackSubdivision(track);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const startCell = selection.startTick / ticksPerCell;
  const durationCells = (selection.endTick - selection.startTick) / ticksPerCell;
  const startSixteenth = selection.startTick / 6;
  const durationSixteenths = (selection.endTick - selection.startTick) / 6;
  const composition = clone(normalizeComposition(track.composition));
  for (const key of COMPOSITION_KEYS) {
    const values = composition[key] as unknown[];
    const sourceValues = source.composition[key] as unknown[];
    const isChordKey = key === "chords" || key === "guitarBase" || key === "chordVoicings";
    const start = isChordKey ? startSixteenth : startCell;
    const length = isChordKey ? durationSixteenths : durationCells;
    for (let offset = 0; offset < length; offset++) {
      values[start + offset] = clone(sourceValues[offset]);
    }
  }
  // Ligadura só dentro do trecho colado: nada liga para fora dele
  // sem a pessoa escrever isso depois.
  if (startCell > 0) {
    composition.ties[startCell - 1] = false;
    composition.bassTies[startCell - 1] = false;
  }
  composition.ties[startCell + durationCells - 1] = false;
  composition.bassTies[startCell + durationCells - 1] = false;
  composition.notationMarks = pasteNotationMarks(
    composition.notationMarks,
    source.notationMarks ?? [],
    selection.startTick,
    selection.endTick,
  );

  const soundSlots = track.soundSlots.map((slot, slotIndex) => {
    const sourceSlot = source.slots.find((item) => item.id === slot.id) ?? source.slots[slotIndex];
    const pattern = [...slot.pattern];
    const scrapeSteps = [...(slot.scrapeSteps ?? [])];
    for (let offset = 0; offset < durationCells; offset++) {
      pattern[startCell + offset] = sourceSlot?.pattern[offset] ?? 0;
      scrapeSteps[startCell + offset] = sourceSlot?.scrapeSteps[offset] ?? 0;
    }
    const writeEvents = (events: number[] | undefined, sourceEvents: number[] | undefined) => {
      if (!events && !sourceEvents) return undefined;
      const next = events ? [...events] : Array(track.beatSteps * ticksPerCell).fill(0);
      for (let offset = 0; offset < selection.endTick - selection.startTick; offset++) {
        next[selection.startTick + offset] = sourceEvents?.[offset] ?? 0;
      }
      return next;
    };
    const next: SoundSlot = {
      ...slot,
      pattern,
      scrapeSteps,
      guiraEvents: writeEvents(slot.guiraEvents, sourceSlot?.guiraEvents),
      guiraDurations: writeEvents(slot.guiraDurations, sourceSlot?.guiraDurations),
      timbauEvents: writeEvents(slot.timbauEvents, sourceSlot?.timbauEvents),
      timbauDurations: writeEvents(slot.timbauDurations, sourceSlot?.timbauDurations),
    };
    return track.voice === "guira" ? rebuildGuiraSlot(next, track.beatSteps, subdivision) : next;
  });
  return { ...clone(track), composition: normalizeComposition(composition), soundSlots };
}

export function pasteScoreSelection(
  section: SongSection,
  destinationInput: ScoreSelection,
  clipboard: StaffClipboard,
): StaffOperationResult & { pastedSelection: ScoreSelection } {
  const destination = clampScoreSelection({
    ...destinationInput,
    endTick: destinationInput.startTick + clipboard.durationTicks,
  }, section);
  const tracks = { ...section.tracks };
  const changedTrackIds: string[] = [];
  const warnings: string[] = [];
  if (destination.endTick - destination.startTick < clipboard.durationTicks) {
    warnings.push("O trecho copiado não cabe inteiro até o fim da parte; cole mais para o início ou aumente os compassos da parte.");
    return { section, changedTrackIds, warnings, pastedSelection: destination };
  }
  if (clipboard.tracks.length !== destination.trackIds.length) {
    warnings.push(
      `A cópia tem ${clipboard.tracks.length} instrumento(s) e o destino tem ${destination.trackIds.length}: colei na ordem escolhida, até onde deu.`,
    );
  }
  const entries = sectionTrackEntries(section);
  destination.trackIds.forEach((trackId, index) => {
    const source = clipboard.tracks[index];
    const entry = entries.find((item) => item.id === trackId);
    if (!source || !entry) return;
    if (source.kind === "timbau" && entry.voice !== "timbau") {
      warnings.push(`${source.label} → ${entry.label}: trecho de Timbau só cola em Timbau; esse destino ficou como estava.`);
      return;
    }
    if (source.kind === "generic" && entry.voice === "timbau") {
      warnings.push(`${source.label} → ${entry.label}: trecho de outro instrumento não cola na pauta do Timbau; esse destino ficou como estava.`);
      return;
    }
    if (source.kind === "timbau") {
      if (destination.endTick > 96 * 16) {
        warnings.push(`${entry.label}: a pauta do Timbau guarda até 16 compassos; nada foi colado além disso.`);
        return;
      }
      const materialized = materializeTimbauTrack(entry.track, section.bars, destination.endTick);
      const outside = removeTimbauInterval(
        materialized.notes,
        destination.startTick,
        destination.endTick,
        materialized.totalTicks,
      );
      const pasted = source.notes.map((note) => ({ ...clone(note), tick: note.tick + destination.startTick }));
      const pastedTrack = withTimbauNotes(
        materialized.track,
        [...outside, ...pasted],
        materialized.totalTicks,
      );
      tracks[entry.id] = {
        ...pastedTrack,
        composition: normalizeComposition({
          ...pastedTrack.composition,
          notationMarks: pasteNotationMarks(
            pastedTrack.composition.notationMarks,
            source.notationMarks ?? [],
            destination.startTick,
            destination.endTick,
          ),
        }),
      };
      changedTrackIds.push(entry.id);
      return;
    }
    if (!genericEditable(destination)) {
      warnings.push(genericLimitWarning(entry.label, trackSubdivision(entry.track)));
      return;
    }
    tracks[entry.id] = pasteGenericInterval(entry.track, source, destination);
    changedTrackIds.push(entry.id);
  });
  return {
    section: { ...section, tracks },
    changedTrackIds,
    warnings,
    pastedSelection: destination,
  };
}
