import {
  DEFAULT_SONG_MIXER,
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  cellsPerBarFor,
  normalizeBeatSteps,
  normalizeComposition,
  normalizeSoundSlots,
  normalizeSubdivision,
  normalizeTimbauCells,
  ticksPerCellFor,
  timbauEventsFromCells,
  trackSizeLabel,
  trackSubdivision,
  type BeatSteps,
  type SongArrangement,
  type SongTrack,
  type SoundSlot,
  type Subdivision,
  type Voice,
} from "./music";
import { migrateClipboardToRulerV2, type StaffClipboard } from "./staff-selection";

/**
 * Biblioteca local do estúdio: trechos da pauta e padrões do editor
 * de batidas salvos com nome neste aparelho (localStorage), para
 * reutilizar em outras músicas/destinos e mandar como exemplo aos
 * alunos. Nada aqui chama o servidor: salvar, ouvir e inserir são
 * operações do aparelho; o servidor só entra no enviar de propósito.
 */
const STORAGE_KEY = "bsp:studio-library:v1";
const MAX_ITEMS = 200;

export type LibraryPatternSlot = {
  id: string;
  name: string;
  pattern: number[];
  scrapeSteps: number[];
  guiraEvents?: number[];
  guiraDurations?: number[];
  timbauEvents?: number[];
  timbauDurations?: number[];
};

export type LibraryPattern = {
  voice: Voice;
  label: string;
  beatSteps: BeatSteps;
  /** 32 = grade em fusas (3 ticks por célula); ausente = 16. */
  subdivision?: Subdivision;
  slots: LibraryPatternSlot[];
};

export type LibraryItem = {
  id: string;
  kind: "trecho" | "padrao";
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  timeSignature: string;
  keySignature: string;
  /** Trecho da pauta (um ou vários instrumentos, mesmo intervalo). */
  excerpt?: StaffClipboard;
  /** Padrão do editor de batidas de um instrumento (16/32/64). */
  pattern?: LibraryPattern;
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function libraryItemId(): string {
  return `lib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberArray(value: unknown, maxLength: number): number[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxLength).map((item) =>
    typeof item === "number" && Number.isFinite(item) ? item : 0);
}

/** Eventos em ticks guardados na régua v1 (3 por passo): expande
 *  para 6 por passo. Só expande quando o comprimento casa com
 *  `beatSteps * 3`; qualquer outro formato passa intacto. Em modo 32
 *  nunca expande: 3 ticks por célula é o formato nativo da fusa,
 *  não régua v1. */
function expandSavedTickEvents(events: number[], beatSteps: number, subdivision: Subdivision = 16): number[] {
  if (subdivision === 32) return events;
  if (events.length === beatSteps * 3) {
    const next = Array(beatSteps * 6).fill(0);
    events.forEach((value, index) => { if (index % 3 === 0) next[index * 2] = value; });
    return next;
  }
  return events;
}

function sanitizeItem(raw: unknown): LibraryItem | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind === "padrao" ? "padrao" : raw.kind === "trecho" ? "trecho" : null;
  if (!kind) return null;
  const name = typeof raw.name === "string" && raw.name.trim()
    ? raw.name.trim().slice(0, 80)
    : kind === "trecho" ? "Trecho sem nome" : "Padrão sem nome";
  const base: LibraryItem = {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 64) : libraryItemId(),
    kind,
    name,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
    bpm: typeof raw.bpm === "number" && Number.isFinite(raw.bpm)
      ? Math.min(220, Math.max(40, Math.round(raw.bpm)))
      : 92,
    timeSignature: typeof raw.timeSignature === "string" ? raw.timeSignature.slice(0, 8) : "4/4",
    keySignature: typeof raw.keySignature === "string" ? raw.keySignature.slice(0, 8) : "C",
  };
  if (kind === "trecho") {
    const excerpt = raw.excerpt;
    if (!isRecord(excerpt) || !Array.isArray(excerpt.tracks) || !excerpt.tracks.length) return null;
    // Trecho guardado antes da régua de 96 ticks (v1) migra ×2 na
    // leitura; trecho novo já traz `rulerVersion: 2` (carimbado ao
    // copiar) e passa intacto.
    const source = (excerpt.rulerVersion === 2 ? excerpt : migrateClipboardToRulerV2(excerpt as StaffClipboard)) as StaffClipboard;
    const durationTicks = typeof source.durationTicks === "number" && source.durationTicks > 0
      ? Math.min(96 * 64, Math.round(source.durationTicks / 6) * 6)
      : 96;
    // O trecho guardado é o mesmo formato do copiar/colar: colar de
    // volta é o mesmo caminho, com os mesmos avisos de incompatibilidade.
    base.excerpt = {
      durationTicks,
      rulerVersion: 2,
      sourceSectionId: typeof source.sourceSectionId === "string" ? source.sourceSectionId : "",
      sourceStartTick: typeof source.sourceStartTick === "number" ? source.sourceStartTick : 0,
      sourceTrackIds: Array.isArray(source.sourceTrackIds)
        ? source.sourceTrackIds.filter((item): item is string => typeof item === "string").slice(0, 32)
        : [],
      tracks: clone(source.tracks).slice(0, 32),
    } as StaffClipboard;
    return base;
  }
  const pattern = raw.pattern;
  if (!isRecord(pattern) || !Array.isArray(pattern.slots) || !pattern.slots.length) return null;
  const voice = INSTRUMENTS.find((item) => item.id === pattern.voice)?.id;
  if (!voice) return null;
  const beatSteps = normalizeBeatSteps(pattern.beatSteps);
  const subdivision = normalizeSubdivision(pattern.subdivision);
  base.pattern = {
    voice,
    label: typeof pattern.label === "string" && pattern.label.trim()
      ? pattern.label.trim().slice(0, 48)
      : INSTRUMENTS.find((item) => item.id === voice)?.name ?? voice,
    beatSteps,
    subdivision,
    slots: pattern.slots.slice(0, 10).flatMap((slot, index) => {
      if (!isRecord(slot)) return [];
      return [{
        id: typeof slot.id === "string" && slot.id ? slot.id.slice(0, 32) : `sound-${index + 1}`,
        name: typeof slot.name === "string" ? slot.name.slice(0, 36) : `Som ${index + 1}`,
        pattern: numberArray(slot.pattern, 128),
        scrapeSteps: numberArray(slot.scrapeSteps, 128),
        ...(Array.isArray(slot.guiraEvents) ? { guiraEvents: expandSavedTickEvents(numberArray(slot.guiraEvents, 384), beatSteps, subdivision) } : {}),
        ...(Array.isArray(slot.guiraDurations) ? { guiraDurations: expandSavedTickEvents(numberArray(slot.guiraDurations, 384), beatSteps, subdivision) } : {}),
        ...(Array.isArray(slot.timbauEvents) ? { timbauEvents: expandSavedTickEvents(numberArray(slot.timbauEvents, 384), beatSteps, subdivision) } : {}),
        ...(Array.isArray(slot.timbauDurations) ? { timbauDurations: expandSavedTickEvents(numberArray(slot.timbauDurations, 384), beatSteps, subdivision) } : {}),
      }];
    }),
  };
  return base.pattern.slots.length ? base : null;
}

export function loadStudioLibrary(): LibraryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeItem)
      .filter((item): item is LibraryItem => Boolean(item))
      .slice(0, MAX_ITEMS)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/** Grava a biblioteca no aparelho. Devolve false se o armazenamento
 *  local estiver bloqueado/cheio (a tela avisa; nada vai ao servidor). */
export function saveStudioLibrary(items: LibraryItem[]): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    return true;
  } catch {
    return false;
  }
}

/** Padrão atual do editor de batidas de uma trilha, pronto para a biblioteca. */
export function patternFromTrack(track: SongTrack, label: string): LibraryPattern {
  return {
    voice: track.voice,
    label,
    beatSteps: track.beatSteps,
    subdivision: trackSubdivision(track),
    slots: track.soundSlots.map((slot) => ({
      id: slot.id,
      name: slot.name,
      pattern: [...slot.pattern],
      scrapeSteps: [...(slot.scrapeSteps ?? [])],
      ...(slot.guiraEvents ? { guiraEvents: [...slot.guiraEvents] } : {}),
      ...(slot.guiraDurations ? { guiraDurations: [...slot.guiraDurations] } : {}),
      ...(slot.timbauEvents ? { timbauEvents: [...slot.timbauEvents] } : {}),
      ...(slot.timbauDurations ? { timbauDurations: [...slot.timbauDurations] } : {}),
    })),
  };
}

function guiraEventsFromPattern(pattern: number[], scrapeSteps: number[], subdivision: Subdivision = 16) {
  const ticksPerCell = ticksPerCellFor(subdivision);
  const guiraEvents = Array(pattern.length * ticksPerCell).fill(0);
  const guiraDurations = Array(pattern.length * ticksPerCell).fill(0);
  pattern.forEach((value, index) => {
    if (!value) return;
    const scrape = scrapeSteps[index] ?? 0;
    const event = scrape === 3 ? 3 : scrape > 0 ? 2 : 1;
    guiraEvents[index * ticksPerCell] = event;
    guiraDurations[index * ticksPerCell] = event === 1 ? ticksPerCell / 24 : 0.5;
  });
  return { guiraEvents, guiraDurations };
}

/**
 * Carrega um padrão salvo numa trilha: o tamanho vira o do padrão e
 * os toques substituem os atuais, mantendo timbre/fonte de cada tipo
 * de som da instância de destino. A pauta não é apagada — no Timbau,
 * se a pauta estiver escrita ela continua assumindo o som até
 * "Transpor pra pauta" ou limpar a pauta (a tela avisa).
 */
export function applyPatternToTrack(track: SongTrack, pattern: LibraryPattern): SongTrack {
  const beatSteps = pattern.beatSteps;
  const subdivision = pattern.subdivision ?? trackSubdivision(track);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const instrument = INSTRUMENTS.find((item) => item.id === track.voice)!;
  const soundSlots = track.soundSlots.map((slot, index) => {
    const source = pattern.slots.find((item) => item.id === slot.id) ?? pattern.slots[index];
    const next: SoundSlot = {
      ...slot,
      pattern: Array.from({ length: beatSteps }, (_, step) => source?.pattern[step] ?? 0),
      scrapeSteps: Array.from({ length: beatSteps }, (_, step) => source?.scrapeSteps[step] ?? 0),
      ...(track.voice === "guira"
        ? { ...guiraEventsFromPattern(
            Array.from({ length: beatSteps }, (_, step) => source?.pattern[step] ?? 0),
            Array.from({ length: beatSteps }, (_, step) => source?.scrapeSteps[step] ?? 0),
            subdivision,
          ), guiraSubdivision: "straight" as const }
        : {}),
      ...(track.voice === "timbau"
        ? timbauEventsFromCells(normalizeTimbauCells(
            Array.from({ length: beatSteps }, (_, step) =>
              source?.timbauEvents?.[step * ticksPerCell] ?? source?.pattern[step] ?? 0),
            subdivision,
          ), subdivision)
        : {}),
    };
    if (track.voice === "timbau" && slot.id === "sound-1") {
      next.pattern = normalizeTimbauCells(next.pattern, subdivision);
      next.scrapeSteps = next.pattern.map((event) => event >= 4 && event !== 7 && event !== 8 && event !== 9 ? 3 : 0);
    }
    return next;
  });
  const nextTrack: SongTrack = {
    ...track,
    beatSteps,
    soundSlots: normalizeSoundSlots(soundSlots, instrument, beatSteps, undefined, subdivision),
  };
  // A subdivisão do padrão vale; se o padrão é 16, o naipe volta a
  // 16 (não herda o 32 anterior).
  if (subdivision === 32) nextTrack.subdivision = 32;
  else delete nextTrack.subdivision;
  return nextTrack;
}

function defaultSlots(voice: Voice, beatSteps: BeatSteps, subdivision: Subdivision = 16): SoundSlot[] {
  const instrument = INSTRUMENTS.find((item) => item.id === voice)!;
  const ticksPerCell = ticksPerCellFor(subdivision);
  // Grade zerada: quem soa é o trecho/padrão salvo, nunca o padrão
  // de fábrica do instrumento por baixo dele.
  return normalizeSoundSlots(undefined, instrument, beatSteps, undefined, subdivision).map((slot) => ({
    ...slot,
    pattern: Array(beatSteps).fill(0),
    scrapeSteps: Array(beatSteps).fill(0),
    ...(slot.guiraEvents ? { guiraEvents: Array(beatSteps * ticksPerCell).fill(0), guiraDurations: Array(beatSteps * ticksPerCell).fill(0) } : {}),
    ...(slot.timbauEvents ? { timbauEvents: Array(beatSteps * ticksPerCell).fill(0), timbauDurations: Array(beatSteps * ticksPerCell).fill(0) } : {}),
  }));
}

/**
 * Monta um arranjo tocável/enviável a partir do item da biblioteca:
 * uma parte com os instrumentos do trecho (ou o instrumento do
 * padrão), no andamento e na fórmula de origem. Serve para ouvir em
 * loop sem sair do editor e para o caminho de enviar como exemplo.
 */
export function libraryItemArrangement(item: LibraryItem): {
  arrangement: SongArrangement;
  durationTicks: number;
  trackIds: string[];
} {
  if (item.kind === "padrao" && item.pattern) {
    const { voice, label, beatSteps } = item.pattern;
    const subdivision = item.pattern.subdivision ?? 16;
    const base: SongTrack = {
      id: voice,
      voice,
      beatSteps,
      ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
      soundSlots: defaultSlots(voice, beatSteps, subdivision),
      composition: normalizeComposition({
        ...EMPTY_COMPOSITION,
        timeSignature: item.timeSignature,
        keySignature: item.keySignature,
        trebleClef: voice === "timbau" ? "percussion" : EMPTY_COMPOSITION.trebleClef,
      }),
    };
    const track = { ...applyPatternToTrack(base, item.pattern), label };
    return {
      arrangement: {
        sections: [{ id: "parte-biblioteca", name: item.name, bars: beatSteps / cellsPerBarFor(subdivision), tracks: { [voice]: track } }],
        mixer: clone(DEFAULT_SONG_MIXER),
      },
      durationTicks: beatSteps * ticksPerCellFor(subdivision),
      trackIds: [voice],
    };
  }
  const excerpt = item.excerpt!;
  const bars = Math.max(1, Math.ceil(excerpt.durationTicks / 96));
  const tracks: Record<string, SongTrack> = {};
  for (const source of excerpt.tracks) {
    const voice = source.voice;
    // A subdivisão do trecho vem dos slots/pauta copiados (o timbau
    // não guarda slots no trecho: fica em 16, a pauta é que soa).
    const subdivision = source.kind === "generic"
      ? trackSubdivision({ soundSlots: source.slots, composition: source.composition })
      : 16;
    const beatSteps = normalizeBeatSteps(Math.ceil(excerpt.durationTicks / ticksPerCellFor(subdivision)));
    if (source.kind === "timbau") {
      tracks[source.trackId] = {
        id: source.trackId,
        voice,
        label: source.label,
        beatSteps,
        soundSlots: defaultSlots(voice, beatSteps, subdivision),
        composition: normalizeComposition({
          ...EMPTY_COMPOSITION,
          timeSignature: item.timeSignature,
          keySignature: item.keySignature,
          trebleClef: "percussion",
          timbauStaff: clone(source.notes),
          timbauStaffBars: bars,
          notationMarks: clone(source.notationMarks ?? []),
        }),
      };
    } else {
      const composition = clone(EMPTY_COMPOSITION) as unknown as Record<string, unknown>;
      for (const [key, values] of Object.entries(source.composition)) {
        composition[key] = Array.from({ length: (values as unknown[]).length }, (_, step) =>
          clone((values as unknown[])[step]));
      }
      const base: SongTrack = {
        id: source.trackId,
        voice,
        label: source.label,
        beatSteps,
        ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
        soundSlots: defaultSlots(voice, beatSteps, subdivision),
        composition: normalizeComposition({
          ...(composition as typeof EMPTY_COMPOSITION),
          timeSignature: item.timeSignature,
          keySignature: item.keySignature,
          notationMarks: clone(source.notationMarks ?? []),
        }),
      };
      tracks[source.trackId] = applyPatternToTrack(base, {
        voice,
        label: source.label,
        beatSteps,
        subdivision,
        slots: source.slots.map((slot) => ({
          id: slot.id,
          name: slot.id,
          pattern: [...slot.pattern],
          scrapeSteps: [...slot.scrapeSteps],
          ...(slot.guiraEvents ? { guiraEvents: [...slot.guiraEvents] } : {}),
          ...(slot.guiraDurations ? { guiraDurations: [...slot.guiraDurations] } : {}),
          ...(slot.timbauEvents ? { timbauEvents: [...slot.timbauEvents] } : {}),
          ...(slot.timbauDurations ? { timbauDurations: [...slot.timbauDurations] } : {}),
        })),
      });
    }
  }
  return {
    arrangement: {
      sections: [{ id: "parte-biblioteca", name: item.name, bars, tracks }],
      mixer: clone(DEFAULT_SONG_MIXER),
    },
    durationTicks: excerpt.durationTicks,
    trackIds: Object.keys(tracks),
  };
}

export function libraryItemInstruments(item: LibraryItem): string {
  if (item.kind === "padrao") return item.pattern?.label ?? "Instrumento";
  return item.excerpt?.tracks.map((track) => track.label).join(", ") ?? "";
}

export function libraryItemSizeLabel(item: LibraryItem): string {
  if (item.kind === "padrao") {
    const steps = item.pattern?.beatSteps ?? 16;
    return `padrão de ${trackSizeLabel(steps, item.pattern?.subdivision ?? 16)}`;
  }
  const first = item.excerpt?.tracks[0];
  const subdivision = first && first.kind === "generic"
    ? trackSubdivision({ soundSlots: first.slots, composition: first.composition })
    : 16;
  const steps = Math.round((item.excerpt?.durationTicks ?? 96) / ticksPerCellFor(subdivision));
  const bars = steps / cellsPerBarFor(subdivision);
  const unit = subdivision === 32 ? (steps === 1 ? "célula" : "células") : (steps === 1 ? "passo" : "passos");
  return `trecho de ${steps} ${unit}${Number.isInteger(bars) ? ` · ${bars} ${bars === 1 ? "compasso" : "compassos"}` : ""}`;
}
