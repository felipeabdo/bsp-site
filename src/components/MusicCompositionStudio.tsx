"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from "react";
import MusicStaveEditor, { StaffSourceIndicator } from "@/components/MusicStaveEditor";
import {
  DEFAULT_WRITING_TOOL,
  NotationPalettes,
  NotationToolbar,
  notationMarkLabel,
  writingDurationSteps,
  writingDurationTicks,
  type NotationMarkInput,
  type WritingTool,
} from "@/components/NotationTools";
import { STUDIO_DESTINATIONS, StudioDestinationSelect, StudioMenu, StudioRotateGate, studioDestinationMeta, useStudioFullscreen, useStudioLandscape, useStudioMaximized, useStudioPanels, type StudioDestination, type StudioLeftPanel, type StudioRightPanel } from "@/components/StudioChrome";
import { MelodicKeyboard, NewScoreWizard, ScoreLibraryList, type NewScoreConfig } from "@/components/StudioScoreFlow";
import StudioLibrary from "@/components/StudioLibrary";
import ReceivedStudies from "@/components/ReceivedStudies";
import MyLibrary from "@/components/MyLibrary";
import { BackArrow } from "@/components/BackArrow";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  BookIcon,
  CloseIcon,
  DownloadIcon,
  ExpandIcon,
  FolderIcon,
  HomeIcon,
  ListIcon,
  MailIcon,
  MetronomeIcon,
  MusicNoteIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  SaveIcon,
  SlidersIcon,
  SparkleIcon,
  StopIcon,
  SurdoIcon,
  UndoIcon,
} from "@/components/BspIcons";
import ChordBuilder, { KeyTransposeControls, compositionKeySignature, compositionVoicings, transposeComposition } from "@/components/ChordBuilder";
import TimbauPatternPanel, { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import { TimbauSourceIndicator } from "@/components/TimbauStaffEditor";
import {
  BEAT_STEP_OPTIONS,
  BPM_DEFAULT,
  arrangementTrackEntries,
  beatStartsFor,
  beatStepsForLength,
  cellIsBeatStart,
  cellStepLabel,
  cellsPerBarFor,
  DEFAULT_SONG_MIXER,
  DEFAULT_TRACK_MIXER,
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  createDefaultSoundSlot,
  genericPercussionBarFromGrid,
  genericStaffGridCellsFromStaff,
  gridLaterBarsDifferingSteps,
  hasTimbauStaff,
  hasWrittenStaff,
  isGenericPercussionContinuation,
  melodicBarFromGrid,
  melodicStaffGridCellsFromStaff,
  nearestStaffPitch,
  nextDuplicateTrackId,
  normalizeBeatSteps,
  normalizeComposition,
  normalizeNotationMarks,
  normalizeSongArrangement,
  normalizeSoundSlots,
  preservedNoteTick,
  resizeCompositionColumns,
  sameGridCell,
  sectionTrackEntries,
  songTrackLabel,
  ticksPerCellFor,
  trackSizeLabel,
  trackSubdivision,
  slotReferencePitch,
  timbauGridCellsFromStaff,
  timbauStaffBars,
  timbauStaffDurationLabel,
  voiceFromTrackId,
  isTimbauContinuation,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  isValidTimbauEvent,
  normalizeTimbauCells,
  timbauCellClass,
  timbauCellEvent,
  timbauContinuationEvent,
  timbauContinuationStart,
  timbauEventFitsAt,
  timbauEventFor,
  timbauEventLabel,
  timbauEventPatternKind,
  timbauEventSpanCells,
  timbauEventsFromCells,
  timbauStaffFromGridCells,
  TIMBAU_EVENT_DOUBLE_GRAVE,
  TIMBAU_EVENT_DOUBLE_OPEN,
  TIMBAU_EVENT_DOUBLE_SLAP,
  TIMBAU_EVENT_GRAVE,
  TIMBAU_EVENT_OPEN,
  TIMBAU_EVENT_SLAP,
  TIMBAU_EVENT_TRIPLET_GRAVE,
  TIMBAU_EVENT_TRIPLET_OPEN,
  TIMBAU_EVENT_TRIPLET_SLAP,
  TIMBAU_MAX_EVENT,
  PERCUSSION_VOICES,
  type BeatSteps,
  type Subdivision,
  type GenericPreservedNote,
  type InstrumentComposition,
  type NotationMark,
  type PreservedStaffNote,
  type SongArrangement,
  type SongMixer,
  type SongSection,
  type SongTrack,
  type SoundSlot,
  type TimbauStaffNote,
  type TrackMixer,
  type Voice,
} from "@/lib/music";
import { auditionBeatCell, auditionStaffNote, outOfRangeNotes, startSongArrangementPreview, type MusicPreviewHandle } from "@/lib/music-preview";
import { musicXmlToComposition, sectionToMidi, sectionToMusicXml } from "@/lib/music-export";
import { loadStudioDraft, saveStudioDraft } from "@/lib/studio-draft";
import {
  clampScoreSelection,
  copyScoreSelection,
  deleteScoreSelection,
  pasteScoreSelection,
  scoreSelectionLabel,
  type ScoreSelection,
  type StaffClipboard,
} from "@/lib/staff-selection";
import {
  applyPatternToTrack,
  libraryItemArrangement,
  libraryItemId,
  libraryItemInstruments,
  libraryItemSizeLabel,
  loadStudioLibrary,
  patternFromTrack,
  saveStudioLibrary,
  type LibraryItem,
} from "@/lib/studio-library";

type StudioInstrument = {
  id: Voice;
  /** Id da instância quando a configuração é de um naipe repetido. */
  trackId?: string;
  name: string;
  family: string;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
};
type SharePerson = {
  id: number;
  memberId: string;
  displayName: string;
  category: string;
  instrument: string | null;
  hasPortrait: boolean;
  photoVersion: number;
};

type SavedSong = {
  id: number;
  title: string;
  bpm: number;
  arrangement: SongArrangement;
  updatedAt: string;
};

const STEP_NAMES = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];

export type StudioDocumentSnapshot = {
  title: string;
  bpm: number;
  arrangement: SongArrangement;
  activeSectionId: string;
  selectedVoice: Voice;
  /** Instância selecionada ("timbau", "timbau#2"…). */
  selectedTrackId: string;
  selectedSlotId: string;
};

export type StudioDestinationPanelContext = {
  snapshot: StudioDocumentSnapshot;
  replaceTrack: (trackId: string, track: SongTrack) => void;
  selectVoice: (voice: Voice) => void;
  selectTrack: (trackId: string) => void;
  setTitle: (title: string) => void;
  setBpm: (bpm: number) => void;
  openDetails: () => void;
};

type MusicCompositionStudioProps = {
  instruments: StudioInstrument[];
  showShare?: boolean;
  destination?: StudioDestination;
  onDestinationChange?: (destination: StudioDestination) => void;
  canUseAdminDestinations?: boolean;
  /** Modo estudo controlado pelo pai (admin, ao atravessar destinos);
   *  sem ele, o estúdio controla internamente. */
  studyMode?: boolean;
  onStudyModeChange?: (study: boolean) => void;
  destinationAction?: {
    label: string;
    busyLabel: string;
    busy: boolean;
    disabled?: boolean;
    onClick: (snapshot: StudioDocumentSnapshot) => Promise<boolean | void> | boolean | void;
  };
  destinationPanel?: (context: StudioDestinationPanelContext) => ReactNode;
  draftKey?: string;
  initialDocument?: Partial<StudioDocumentSnapshot>;
  /** Começar no modo estudo (cópia de um estudo recebido). */
  initialStudyMode?: boolean;
  /** Composição já salva no servidor (cópia transposta). */
  initialSongId?: number | null;
  restoreDraft?: boolean;
  persistDraft?: boolean;
  showSavedSongs?: boolean;
  onSnapshotChange?: (snapshot: StudioDocumentSnapshot) => void;
};

// Guira no estúdio de composição: 3 toques.
// Seco = 1 dos 16 tempos (pattern 1, sem arrasto). Arrastado = 2 dos
// 16 tempos (scrapeSteps 2; pattern 1 ao editar, 2 após
// normalizar uma composição salva) e ocupa o passo em que começa
// e o passo seguinte. Tercina = 3 secos no espaço de 2 tempos
// (scrapeSteps 3), com ataques a cada 2 dos 6 ticks do trecho.
// O passo seguinte de um arrasto ou de uma tercina é a
// "continuação": não tem som próprio e não começa outro toque.
const GUIRA_DRAG_SCRAPE_STEPS = 2;
const GUIRA_TRIPLET_SCRAPE_STEPS = 3;

type GuiraCellKind = "empty" | "dry" | "drag" | "triplet" | "continuation";

function guiraCellKind(slot: SoundSlot, index: number, subdivision: Subdivision = 16): GuiraCellKind {
  const value = slot.pattern[index] ?? 0;
  const scrape = slot.scrapeSteps?.[index] ?? 0;
  // Após carregar uma composição salva, o arrastado volta com pattern 2
  // (legacyPattern guarda o tipo do evento); o que define o arrasto é
  // scrapeSteps > 0, não o valor do pattern.
  if (value > 0 && scrape === GUIRA_TRIPLET_SCRAPE_STEPS) return "triplet";
  if (value > 0 && scrape > 0) return "drag";
  if (value > 0) return "dry";
  if (index > 0) {
    // Arrasto e tercina ocupam 2 células em 16 e 4 em 32: as
    // células seguintes são continuação, sem som próprio.
    const spanCells = subdivision === 32 ? 4 : 2;
    for (let back = 1; back < spanCells && index - back >= 0; back++) {
      const prevValue = slot.pattern[index - back] ?? 0;
      const prevScrape = slot.scrapeSteps?.[index - back] ?? 0;
      if (prevValue > 0 && prevScrape > 0) return "continuation";
      if (prevValue > 0) break; // seco começa figura nova: não é continuação
    }
  }
  return "empty";
}

// Eventos de reprodução derivados do painel de células: seco dura
// 1 célula (0,25 tempo de compasso em 16; 0,125 em 32), arrastado
// e tercina duram 2 células em 16 e 4 em 32 (0,5) — a tercina toca
// 3 secos dentro desses 2 passos —, como as raspadas curta e longa
// do Guira — o próximo ataque pode vir logo depois da continuação,
// sem sobreposição.
function guiraEventsFromPattern(pattern: number[], scrapeSteps: number[], subdivision: Subdivision = 16) {
  const totalSteps = pattern.length;
  const ticksPerCell = ticksPerCellFor(subdivision);
  const guiraEvents = Array(totalSteps * ticksPerCell).fill(0);
  const guiraDurations = Array(totalSteps * ticksPerCell).fill(0);
  const spanCells = subdivision === 32 ? 4 : 2;
  let coveredUntil = 0;
  for (let index = 0; index < totalSteps; index++) {
    if (!pattern[index] || index < coveredUntil) continue;
    const scrape = scrapeSteps[index] ?? 0;
    const triplet = scrape === GUIRA_TRIPLET_SCRAPE_STEPS && index <= totalSteps - spanCells;
    const drag = !triplet && scrape > 0 && index <= totalSteps - spanCells;
    guiraEvents[index * ticksPerCell] = triplet ? 3 : drag ? 2 : 1;
    guiraDurations[index * ticksPerCell] = triplet || drag ? 0.5 : ticksPerCell / 24;
    coveredUntil = index + (triplet || drag ? spanCells : 1);
  }
  return { guiraEvents, guiraDurations };
}

function syncGuiraSlot(slot: SoundSlot, subdivision: Subdivision = 16): SoundSlot {
  if (slot.id !== "sound-1") return slot;
  const totalSteps = slot.pattern.length;
  // Arrasto e tercina ocupam 2 células em 16 e 4 em 32.
  const spanCells = subdivision === 32 ? 4 : 2;
  const scrapeSteps = Array.from({ length: totalSteps }, (_, index) => {
    const scrape = slot.scrapeSteps?.[index] ?? 0;
    if (scrape <= 0 || index > totalSteps - spanCells) return 0;
    return scrape === GUIRA_TRIPLET_SCRAPE_STEPS ? GUIRA_TRIPLET_SCRAPE_STEPS : GUIRA_DRAG_SCRAPE_STEPS;
  });
  const pattern = slot.pattern.map((value, index) => {
    if (index <= 0) return value;
    for (let back = 1; back < spanCells && index - back >= 0; back++) {
      if (scrapeSteps[index - back] > 0 && slot.pattern[index - back]) return 0;
      if (slot.pattern[index - back]) break;
    }
    return value;
  });
  return {
    ...slot,
    pattern,
    scrapeSteps,
    ...guiraEventsFromPattern(pattern, scrapeSteps, subdivision),
    guiraSubdivision: "straight" as const,
  };
}
// Timbau — grade única: 27 tipos de som num só painel de 16 passos
// (open/slap/grave × simples, duplo e 7 figuras de tercina), escolhidos
// no painel de figuras acima da grade (arrastar ou pincel). Cores:
// open = lago (azul), slap = sol (laranja), grave = azul-petróleo bem
// escuro; tercina = cor do som + anel laranja + desenho da figura.
const STARTER_SECTIONS = ["Introdução", "Parte A", "Parte B", "Refrão", "Ponte", "Final"];

function makeId() {
  return `section-${Math.random().toString(36).slice(2, 10)}`;
}
/** Redimensiona os arrays da grade para 16/32/64 (em 16) ou
 *  32/64/128 (em 32) preservando o início. Os arrays de eventos são
 *  endereçados em ticks: o total não muda com a subdivisão. */
function resizeSlotToSteps(slot: SoundSlot, steps: BeatSteps, subdivision: Subdivision = 16): SoundSlot {
  const ticksPerCell = ticksPerCellFor(subdivision);
  const fit = <T,>(values: T[] | undefined, length: number, fill: T): T[] =>
    Array.from({ length }, (_, index) => values?.[index] ?? fill);
  return {
    ...slot,
    pattern: fit(slot.pattern, steps, 0),
    scrapeSteps: fit(slot.scrapeSteps, steps, 0),
    guiraEvents: slot.guiraEvents ? fit(slot.guiraEvents, steps * ticksPerCell, 0) : undefined,
    guiraDurations: slot.guiraDurations ? fit(slot.guiraDurations, steps * ticksPerCell, 0) : undefined,
    timbauEvents: slot.timbauEvents ? fit(slot.timbauEvents, steps * ticksPerCell, 0) : undefined,
    timbauDurations: slot.timbauDurations ? fit(slot.timbauDurations, steps * ticksPerCell, 0) : undefined,
  };
}
function cloneTrack(track: SongTrack): SongTrack {
  return {
    ...track,
    soundSlots: track.soundSlots.map((slot) => ({
      ...slot,
      pattern: [...slot.pattern],
      scrapeSteps: [...(slot.scrapeSteps ?? Array(track.beatSteps).fill(0))],
      guiraEvents: slot.guiraEvents ? [...slot.guiraEvents] : undefined,
      guiraDurations: slot.guiraDurations ? [...slot.guiraDurations] : undefined,
      timbauEvents: slot.timbauEvents ? [...slot.timbauEvents] : undefined,
      timbauDurations: slot.timbauDurations ? [...slot.timbauDurations] : undefined,
      synth: { ...slot.synth },
      samplePlayback: { ...slot.samplePlayback },
    })),
    composition: normalizeComposition(track.composition),
  };
}
function copyPublishedTrack(instrument: StudioInstrument, trackId: string = instrument.id): SongTrack {
  const definition = INSTRUMENTS.find((item) => item.id === instrument.id)!;
  const copiedSlots = instrument.soundSlots.length
    ? instrument.soundSlots.map((slot) => {
        const copied = { ...slot, pattern: [...slot.pattern], scrapeSteps: [...(slot.scrapeSteps ?? Array(slot.pattern.length).fill(0))], guiraEvents: slot.guiraEvents ? [...slot.guiraEvents] : undefined, guiraDurations: slot.guiraDurations ? [...slot.guiraDurations] : undefined, timbauEvents: slot.timbauEvents ? [...slot.timbauEvents] : undefined, timbauDurations: slot.timbauDurations ? [...slot.timbauDurations] : undefined, synth: { ...slot.synth }, samplePlayback: { ...slot.samplePlayback } };
        // No estúdio de composição o Guira segue o painel de
        // células (seco 1 célula, arrastado e tercina 2 células em
        // 16 e 4 em 32), mesmo que o arranjo público traga arrastos
        // longos do editor avançado.
        return instrument.id === "guira" ? syncGuiraSlot(copied) : copied;
      })
    : instrument.id === "voz" ? [] : [createDefaultSoundSlot(definition)];
  // O naipe novo já nasce normalizado: sem isso, vozes com sons reais
  // embarcados (timbau: open/slap/grave; surdos: gravação real)
  // chegavam com 1 slot "Base" sintético e os sons reais só apareciam
  // depois de salvar e recarregar (a normalização só rodava no
  // salvar/carregar). A Guira fica fora: a normalização genérica não
  // preserva a tercina (evento 3), então ela mantém o syncGuiraSlot.
  // O tamanho vem do padrão salvo; a subdivisão, dos slots
  // (marcador ou formato dos eventos) e da composição — um padrão de
  // 32 células pode ser 2 compassos em 16 ou 1 compasso em 32.
  const beatSteps = normalizeBeatSteps(undefined, beatStepsForLength(copiedSlots[0]?.pattern.length ?? 16));
  const subdivision = trackSubdivision({ soundSlots: copiedSlots, composition: instrument.composition });
  const soundSlots = instrument.id === "guira"
    ? copiedSlots.map((slot) => syncGuiraSlot(resizeSlotToSteps(slot, beatSteps, subdivision), subdivision))
    : normalizeSoundSlots(copiedSlots, definition, beatSteps, undefined, subdivision);
  return {
    id: trackId,
    voice: instrument.id,
    beatSteps,
    ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
    soundSlots,
    composition: normalizeComposition(instrument.composition ?? EMPTY_COMPOSITION),
  };
}
function initialArrangement(): SongArrangement {
  return { sections: [{ id: "section-intro", name: "Introdução", bars: 2, tracks: {} }], mixer: { ...DEFAULT_SONG_MIXER, tracks: {} } };
}

/** Tem som ou nota escrita no arranjo? Uma composicao vazia (so a
 *  parte "Introdução", sem naipes com conteudo) nao conta. */
function arrangementHasContent(arrangement: SongArrangement): boolean {
  return arrangement.sections.some((section) =>
    Object.values(section.tracks).some((track) => track && (
      track.soundSlots.some((slot) => slot.pattern.some((value) => value > 0))
      || track.composition.notes.some(Boolean)
      || track.composition.bassNotes.some(Boolean)
      || (track.composition.timbauStaff ?? []).length > 0
    )));
}
/** Nova composição nasce vazia (decisão do Felipe, 2026-12-15):
 *  nenhuma pauta, nenhum instrumento — os naipes entram um a um
 *  pelo ＋, ou todos de uma vez pela Base pronta. Composições salvas
 *  e rascunhos locais continuam abrindo como estavam; só o estado
 *  inicial de uma composição nova é vazio. */
function initialScoreArrangement(): SongArrangement {
  return initialArrangement();
}
function durationLabel(totalBars: number, bpm: number) {
  const seconds = Math.round(totalBars * 4 * 60 / Math.max(40, bpm));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}


function panLabel(pan: number) {
  if (Math.abs(pan) < 0.005) return "centro";
  return pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`;
}

function knobArcPath(startAngle: number, endAngle: number) {
  const radius = 16;
  const point = (angle: number) => {
    const radians = angle * Math.PI / 180;
    return `${(22 + radius * Math.sin(radians)).toFixed(2)} ${(22 - radius * Math.cos(radians)).toFixed(2)}`;
  };
  if (Math.abs(endAngle - startAngle) < 0.5) return "";
  return `M ${point(startAngle)} A ${radius} ${radius} 0 ${Math.abs(endAngle - startAngle) > 180 ? 1 : 0} ${endAngle > startAngle ? 1 : 0} ${point(endAngle)}`;
}

// Rodinha de mixagem da trilha: arrastar para cima/direita aumenta,
// para baixo/esquerda diminui; roda do mouse e setas também giram;
// duplo clique/toque volta ao padrão. Cada mudança chama o mesmo
// updateMixer síncrono dos botões M/S, então vale ao vivo no play
// e só mexe na pista girada.
function TrackKnob({ label, shortLabel, value, min, max, step, defaultValue, format, onChange, accent, bipolar = false }: {
  label: string;
  shortLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
  accent: "lago" | "sol";
  bipolar?: boolean;
}) {
  const dragRef = useRef<{ x: number; y: number; value: number } | null>(null);
  const lastTapRef = useRef(0);
  const clampStep = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    return Math.round((Math.round((clamped - min) / step) * step + min) * 1000) / 1000;
  };
  const emit = (next: number) => {
    const stepped = clampStep(next);
    if (Math.abs(stepped - value) > 1e-9) onChange(stepped);
  };
  const angle = -135 + ((value - min) / (max - min)) * 270;
  const arc = bipolar ? knobArcPath(0, angle) : knobArcPath(-135, angle);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      lastTapRef.current = 0;
      dragRef.current = null;
      emit(defaultValue);
      return;
    }
    lastTapRef.current = now;
    dragRef.current = { x: event.clientX, y: event.clientY, value };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = (drag.y - event.clientY) + (event.clientX - drag.x);
    const fine = event.shiftKey ? 0.25 : 1;
    emit(drag.value + (delta / 150) * (max - min) * fine);
  }
  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function onWheel(event: ReactWheelEvent<HTMLDivElement>) {
    emit(value + (event.deltaY < 0 ? step * 5 : -step * 5));
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, number> = {
      ArrowUp: value + step * 5,
      ArrowRight: value + step * 5,
      ArrowDown: value - step * 5,
      ArrowLeft: value - step * 5,
      PageUp: value + step * 20,
      PageDown: value - step * 20,
      Home: min,
      End: max,
    };
    if (event.key in keys) { event.preventDefault(); emit(keys[event.key]); }
  }
  return <span className="studio-knob-wrap">
    <span
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value * 100) / 100}
      aria-valuetext={format(value)}
      title={`${label}: ${format(value)} — arraste para girar, duplo clique volta ao padrão`}
      className={`studio-knob studio-knob-${accent}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onWheel={onWheel}
      onKeyDown={onKeyDown}
      onDoubleClick={() => emit(defaultValue)}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true" className="studio-knob-svg">
        <path d={knobArcPath(-135, 135)} className="studio-knob-track" />
        {arc && <path d={arc} className="studio-knob-arc" />}
        <circle cx="22" cy="22" r="11.5" className="studio-knob-body" />
        <line x1="22" y1="22" x2={22 + 9 * Math.sin(angle * Math.PI / 180)} y2={22 - 9 * Math.cos(angle * Math.PI / 180)} className="studio-knob-pointer" />
        {bipolar && <><text x="3" y="10" className="studio-knob-lr">L</text><text x="36" y="10" className="studio-knob-lr">R</text></>}
      </svg>
    </span>
    <span className="studio-knob-label">{shortLabel} {format(value)}</span>
  </span>;
}

export default function MusicCompositionStudio({
  instruments,
  showShare = true,
  destination = "composition",
  onDestinationChange,
  canUseAdminDestinations = false,
  studyMode: studyModeProp,
  onStudyModeChange,
  destinationAction,
  destinationPanel,
  draftKey = "composicao",
  initialDocument,
  initialStudyMode,
  initialSongId,
  restoreDraft = true,
  persistDraft = true,
  showSavedSongs = destination === "composition",
  onSnapshotChange,
}: MusicCompositionStudioProps) {
  const destinationMeta = studioDestinationMeta(destination);
  const [title, setTitle] = useState(initialDocument?.title ?? "Nova composição BSP");
  const [bpm, setBpm] = useState(initialDocument?.bpm ?? BPM_DEFAULT);
  const [arrangement, setArrangement] = useState<SongArrangement>(() => initialDocument?.arrangement ? normalizeSongArrangement(initialDocument.arrangement) : initialScoreArrangement());
  const [savedSongs, setSavedSongs] = useState<SavedSong[]>([]);
  // Biblioteca propria: so as criacoes de quem esta logado. O admin ve
  // todas em savedSongs; aqui nunca entra composicao alheia.
  const [mySongs, setMySongs] = useState<SavedSong[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<number | null>(initialSongId ?? null);
  const [activeSectionId, setActiveSectionId] = useState(initialDocument?.activeSectionId ?? initialDocument?.arrangement?.sections[0]?.id ?? "section-intro");
  const [selectedTrackId, setSelectedTrackId] = useState<string>(initialDocument?.selectedTrackId ?? initialDocument?.selectedVoice ?? "surdo");
  const selectedVoice: Voice = voiceFromTrackId(selectedTrackId) ?? "surdo";
  const [selectedSlotId, setSelectedSlotId] = useState(initialDocument?.selectedSlotId ?? "sound-1");
  const [sourceMode, setSourceMode] = useState<"synth" | "real" | "experimental">("real");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewMode, setPreviewMode] = useState<"individual" | "arrangement" | "selected" | "excerpt" | "library" | null>(null);
  // null = todos os naipes do arranjo selecionados para ouvir.
  const [listenSelection, setListenSelection] = useState<string[] | null>(null);
  // Trecho da pauta carregado no editor de batidas (base para as
  // fases de copiar/colar/loop): onde ele mora, o que a grade não
  // representa (preservado na pauta) e avisos da ida. `sentPattern` /
  // `sentScrapeSteps` são as células enviadas: na volta, os passos
  // que a grade não mexeu voltam com a nota original da pauta.
  type BeatExcerpt = {
    sectionId: string;
    trackId: string;
    startTick: number;
    steps: BeatSteps;
    /** Pentagrama do trecho (só nas melódicas: a conversão é por pentagrama). */
    staff?: "treble" | "bass";
    preserved: PreservedStaffNote[];
    warnings: string[];
    sentPattern: number[];
    sentScrapeSteps: number[];
  };
  const [beatExcerpt, setBeatExcerpt] = useState<BeatExcerpt | null>(null);
  const [staffSelection, setStaffSelection] = useState<{ startTick: number; steps: BeatSteps } | null>(null);
  // Seleção de trecho da partitura (etapa de edição): intervalo de
  // tempo + instrumentos/instâncias incluídos, tudo local.
  const [scoreSelection, setScoreSelection] = useState<ScoreSelection | null>(null);
  const [scoreClipboard, setScoreClipboard] = useState<StaffClipboard | null>(null);
  const scoreDragRef = useRef<{ anchorStep: number } | null>(null);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [previewSection, setPreviewSection] = useState(-1);
  const [previewStep, setPreviewStep] = useState(-1);
  const [previewBar, setPreviewBar] = useState(-1);
  const [loopMode, setLoopMode] = useState<"none" | "section" | "song">("none");
  const [mixerOpen, setMixerOpen] = useState(false);
  // Organização tipo Flat: fluxo de nova partitura e lista organizada.
  const [newScoreOpen, setNewScoreOpen] = useState(false);
  const [homeOpen, setHomeOpen] = useState(false);
  const [myLibraryOpen, setMyLibraryOpen] = useState(false);
  // Biblioteca local de trechos/padrões (neste aparelho, sem servidor).
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Coleção de estudos recebidos (trilho direito / Menu).
  const [receivedOpen, setReceivedOpen] = useState(false);
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [libraryPreviewId, setLibraryPreviewId] = useState<string | null>(null);
  const [librarySave, setLibrarySave] = useState<{ kind: "trecho" | "padrao" } | null>(null);
  const [librarySaveName, setLibrarySaveName] = useState("");
  const [duplicatingSongId, setDuplicatingSongId] = useState<number | null>(null);
  const [sharePayload, setSharePayload] = useState<{
    title: string;
    bpm: number;
    arrangement: SongArrangement;
  } | null>(null);
  const [sharePeople, setSharePeople] = useState<SharePerson[]>([]);
  const [shareSearch, setShareSearch] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [shareLoading, setShareLoading] = useState(false);
  const [shareSendingId, setShareSendingId] = useState<number | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  // Tela cheia (Fase 2): overlay fixo acima da navbar, com o X para
  // voltar; as gavetas laterais continuam recolhíveis por cima dele.
  const { maximized, toggleMaximized } = useStudioMaximized();
  // Celular deitado + menu minimalista (rodada 2, frente 6): no celular
  // só pauta/batidas + play ficam fixos; o resto mora num único Menu.
  const { isPhone, isPortrait, showRotateGate, dismiss: dismissRotateGate, tryLockLandscape, lockSupported, lockFailed } = useStudioLandscape();
  // Tela cheia de verdade no celular em paisagem: fullscreen no
  // elemento do estúdio (some header, rail e faixa "Você está em")
  // com navigationUI 'hide' (some a navegação do Android) + trava
  // em paisagem. A saída por qualquer caminho desfaz tudo.
  const sectionRef = useRef<HTMLElement | null>(null);
  const fs = useStudioFullscreen();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Layout deitado (referência Flat.io adaptada): barras laterais
  // retráteis — esquerda = ferramentas de escrita e som; direita =
  // ações de arquivo e detalhes — com a preferência guardada no
  // aparelho (useStudioPanels). A pauta manda: as barras só aparecem
  // quando o usuário chama; no celular nascem recolhidas.
  const panels = useStudioPanels();
  const openLeftPanel = (panel: StudioLeftPanel) => {
    // No estudo, Notas/Símbolos escrevem na pauta: abrir um dos dois
    // troca a aba para "pauta" junto (a grade não é alvo de escrita).
    // Na música completa nada muda (a aba já é Pauta por padrão).
    if (studyMode && (panel === "notas" || panel === "simbolos")) setEditorTab("pauta");
    panels.setLeftPanel(panel); panels.setLeftOpen(true);
  };
  const toggleLeftPanel = (panel: StudioLeftPanel) => {
    if (panels.leftPanel === panel && panels.leftOpen) panels.setLeftOpen(false);
    else {
      if (studyMode && (panel === "notas" || panel === "simbolos")) setEditorTab("pauta");
      panels.setLeftPanel(panel); panels.setLeftOpen(true);
    }
  };
  const openRightPanel = (panel: StudioRightPanel) => { panels.setRightPanel(panel); panels.setRightOpen(true); };
  const toggleRightPanel = (panel: StudioRightPanel) => {
    if (panels.rightPanel === panel && panels.rightOpen) panels.setRightOpen(false);
    else { panels.setRightPanel(panel); panels.setRightOpen(true); }
  };
  // Modo estudo: batida rápida de 16/32/64 tempos para mandar para o
  // bloco, sem pauta nem destinos. Controlado quando o pai passa a
  // prop (admin atravessando destinos); senão interno. O rascunho do
  // estudo usa a chave própria "estudo" e NUNCA sobrescreve o
  // rascunho da composição — nem vice-versa.
  const [studyModeInternal, setStudyModeInternal] = useState(initialStudyMode ?? false);
  const studyMode = studyModeProp ?? studyModeInternal;
  const setStudyMode = (value: boolean) => { setStudyModeInternal(value); onStudyModeChange?.(value); };
  const effectiveDraftKey = studyMode ? "estudo" : draftKey;
  // Estado vazio (regra do Felipe): o estúdio NUNCA começa com música.
  // Nada de rascunho restaurado sozinho nem partitura padrão — só o
  // convite com o + Nova composição. A pauta só aparece quando uma
  // composição é criada (startFreshComposition) ou aberta (loadSong /
  // createScoreFromWizard). Destinos com initialDocument (admin) já
  // nascem iniciados. Com studyMode prop (admin voltando do exemplo
  // público), nasce iniciado e o efeito de rascunho restaura o
  // "estudo" se existir — sem ele, cai na entrada do estudo.
  const [started, setStarted] = useState(() => Boolean(initialDocument) || studyModeProp === true);
  const [draftAvailable, setDraftAvailable] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  // Escolha de modo na entrada: "choose" mostra os dois cartões;
  // "composition" é a entrada atual; "study" é o painel do estudo.
  const [entryMode, setEntryMode] = useState<"choose" | "composition" | "study">(() => studyModeProp ? "study" : "choose");
  const [studyVoice, setStudyVoice] = useState<Voice>("surdo");
  const [studySteps, setStudySteps] = useState<BeatSteps>(16);
  const [studyDraftAvailable, setStudyDraftAvailable] = useState(false);
  const [studyDraftTitle, setStudyDraftTitle] = useState("");
  const [nameOpen, setNameOpen] = useState(false);
  // Confirmacao dentro do app, no tema do site — nunca dialogo nativo
  // do navegador (window.confirm/alert/prompt). A acao pendente fica
  // no ref e so roda quando a pessoa aperta o botao de confirmar.
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
  } | null>(null);
  const confirmActionRef = useRef<(() => void) | null>(null);
  function requestConfirm(dialog: { title: string; message: string; confirmLabel: string }, onConfirm: () => void) {
    confirmActionRef.current = onConfirm;
    setConfirmDialog(dialog);
  }
  function closeConfirm() {
    confirmActionRef.current = null;
    setConfirmDialog(null);
  }
  function runConfirm() {
    const action = confirmActionRef.current;
    confirmActionRef.current = null;
    setConfirmDialog(null);
    action?.();
  }
  const openRight = () => openRightPanel("detalhes");
  // Tela cheia: trava a rolagem da página atrás do overlay.
  useEffect(() => {
    if (!maximized) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [maximized]);
  // A partitura é a casa: o espaço sempre abre na pauta. O editor de
  // batidas é a ferramenta de trecho, a um toque na aba ao lado.
  const [editorTab, setEditorTab] = useState<"grade" | "pauta" | "acordes">("pauta");
  // Sub-aba do painel Símbolos no estudo (Som / Forma / Notação / Aplicados):
  // só o estudo divide as paletas — a música completa mostra tudo junto.
  // "Estrutura" foi dividida em Forma + Notação na correção do validador
  // (2026-12-20): 6 seções numa só sub-aba não cabiam sem rolagem a 768 px.
  const [studySymbolTab, setStudySymbolTab] = useState<"som" | "forma" | "notacao" | "aplicados">("som");
  const [selectedStep, setSelectedStep] = useState(0);
  // Pincel do painel do Timbau: evento selecionado para pintar os
  // tempos (0 = borracha); null = sem pincel, clique cicla como antes.
  const [timbauBrush, setTimbauBrush] = useState<number | null>(null);
  const [writingTool, setWritingTool] = useState<WritingTool>(DEFAULT_WRITING_TOOL);
  const [timbauBrushSound, setTimbauBrushSound] = useState("open");
  const [timbauDragHover, setTimbauDragHover] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const stopPreviewRef = useRef<MusicPreviewHandle | null>(null);
  const mixerCloseRef = useRef<HTMLButtonElement | null>(null);
  // Espelhos síncronos do estado de mixagem: o clique em mute/solo/
  // chip empurra o estado NOVO para o áudio na hora, sem depender
  // do useEffect pós-render nem de closure possivelmente antiga.
  const mixerRef = useRef<SongMixer>(DEFAULT_SONG_MIXER);
  const selectedListenVoicesRef = useRef<string[]>([]);
  const previewingRef = useRef(false);
  const previewModeRef = useRef<"individual" | "arrangement" | "selected" | "excerpt" | "library" | null>(null);
  function pushLiveMix(nextMixer: SongMixer, nextSelectedTrackIds?: string[]) {
    if (!previewingRef.current) return;
    stopPreviewRef.current?.updateMix({
      mixer: nextMixer,
      ...(previewModeRef.current === "selected"
        ? { onlyTrackIds: nextSelectedTrackIds ?? selectedListenVoicesRef.current }
        : previewModeRef.current === "arrangement"
          ? { onlyTrackIds: null }
          : {}),
    });
  }
  // Rascunho local persistente: editar não chama o servidor; o
  // estado fica no aparelho e volta ao recarregar. Salvar continua
  // sendo o botão Salvar, de propósito.
  // Estado vazio (regra do Felipe): NADA abre sozinho ao entrar —
  // nem rascunho, nem partitura padrão. Na montagem só espiamos se
  // existe rascunho, para oferecer "Continuar rascunho" como ação
  // explícita no estado vazio. O rascunho continua sendo salvo
  // localmente enquanto se compõe (efeito abaixo).
  const draftRestoredRef = useRef(false);
  const studyAutoRestoredRef = useRef(false);
  useEffect(() => {
    if (restoreDraft) {
      const draft = loadStudioDraft<{
        title: string; bpm: number; arrangement: SongArrangement;
        selectedSongId: number | null; activeSectionId: string;
        selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
      }>(effectiveDraftKey);
      if (draft?.arrangement?.sections?.length) {
        setDraftAvailable(true);
        setDraftTitle(draft.title || "");
      } else {
        setDraftAvailable(false);
        setDraftTitle("");
      }
      // O painel do estudo precisa saber do rascunho "estudo" mesmo
      // antes do modo estudo ligar (a chave efetiva ainda é a da
      // composição enquanto a pessoa só escolheu o cartão).
      const studyDraft = loadStudioDraft<{
        title: string; bpm: number; arrangement: SongArrangement;
        selectedSongId: number | null; activeSectionId: string;
        selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
      }>("estudo");
      if (studyDraft?.arrangement?.sections?.length) {
        setStudyDraftAvailable(true);
        setStudyDraftTitle(studyDraft.title || "");
      } else {
        setStudyDraftAvailable(false);
        setStudyDraftTitle("");
      }
    }
    // Volta do exemplo público com estudo ativo (admin) ou cópia
    // de estudo recebido (initialStudyMode): o compositor remonta
    // em modo estudo. Com rascunho "estudo", restaura direto para
    // a grade; sem ele, cai na entrada do estudo. Só roda uma vez,
    // na montagem — nunca ao trocar de modo por dentro. O modo
    // estudo pode chegar pela prop studyMode OU por
    // initialStudyMode (cópia de recebido, que não passa a prop) —
    // sem o segundo, a cópia abria na Pauta (aba padrão) em vez
    // da grade, e o rascunho "estudo" era sobrescrito com "pauta".
    if (!studyAutoRestoredRef.current) {
      studyAutoRestoredRef.current = true;
      if (studyModeProp === true || initialStudyMode === true) {
        const studyDraft = loadStudioDraft<{
          title: string; bpm: number; arrangement: SongArrangement;
          selectedSongId: number | null; activeSectionId: string;
          selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
        }>("estudo");
        if (studyDraft?.arrangement?.sections?.length) {
          restoreStudyDraftNow();
        } else {
          setStarted(false);
        }
      }
    }
    draftRestoredRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveDraftKey, entryMode]);
  useEffect(() => {
    // Estado vazio: enquanto nada foi criado nem aberto (started=false),
    // o arranjo em memória é o inicial vazio — persistir aqui apagaria
    // o rascunho real por cima dele antes do usuário clicar em
    // "Continuar rascunho". Só persiste depois de iniciado. E uma
    // composição vazia recém-criada também não apaga o rascunho: criar
    // "+ Nova composição" na entrada não destrói o trabalho anterior —
    // o rascunho segue listado até a pessoa escrever algo novo nele.
    if (!started || !draftRestoredRef.current || !persistDraft) return;
    if (!arrangementHasContent(arrangement) && loadStudioDraft(effectiveDraftKey)) return;
    const timer = window.setTimeout(() => {
      saveStudioDraft(effectiveDraftKey, { title, bpm, arrangement, selectedSongId, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId, editorTab });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [started, title, bpm, arrangement, selectedSongId, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId, editorTab, effectiveDraftKey, persistDraft]);
  useEffect(() => {
    setLibraryItems(loadStudioLibrary());
  }, []);
  // O destino (público/privado) acompanha o documento sem virar outra
  // fonte da verdade: ele só lê o snapshot para publicar/enviar.
  useEffect(() => {
    if (!draftRestoredRef.current || !onSnapshotChange) return;
    onSnapshotChange({ title, bpm, arrangement, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId });
  }, [title, bpm, arrangement, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId, onSnapshotChange]);

  const historyRef = useRef<{ past: string[]; future: string[]; restoring: boolean }>({ past: [], future: [], restoring: false });
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  useEffect(() => {
    if (historyRef.current.restoring) { historyRef.current.restoring = false; return; }
    const snapshot = JSON.stringify({ title, bpm, arrangement });
    const timer = window.setTimeout(() => {
      const history = historyRef.current;
      if (history.past[history.past.length - 1] !== snapshot) {
        history.past = [...history.past.slice(-49), snapshot];
        history.future = [];
        setHistoryCounts({ past: historyRef.current.past.length, future: historyRef.current.future.length });
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [title, bpm, arrangement]);
  /** Registra anterior e posterior na hora, sem esperar o debounce
   *  de 700 ms: Del/colar seguidos de Ctrl+Z desfazem a operação,
   *  não um estado mais antigo. */
  function applyArrangementWithHistory(nextArrangement: SongArrangement): boolean {
    const before = JSON.stringify({ title, bpm, arrangement });
    const after = JSON.stringify({ title, bpm, arrangement: nextArrangement });
    if (before === after) return false;
    const history = historyRef.current;
    if (history.past[history.past.length - 1] !== before) {
      history.past = [...history.past.slice(-48), before];
    }
    history.past = [...history.past.slice(-49), after];
    history.future = [];
    setHistoryCounts({ past: history.past.length, future: 0 });
    setArrangement(nextArrangement);
    return true;
  }
  function restoreSnapshot(snapshot: string) {
    const data = JSON.parse(snapshot) as { title: string; bpm: number; arrangement: SongArrangement };
    historyRef.current.restoring = true;
    stopPreview();
    setTitle(data.title); setBpm(data.bpm); setArrangement(normalizeSongArrangement(data.arrangement));
  }
  function undo() {
    const history = historyRef.current;
    if (history.past.length < 2) return;
    const current = history.past.pop()!;
    history.future.push(current);
    restoreSnapshot(history.past[history.past.length - 1]);
    setHistoryCounts({ past: historyRef.current.past.length, future: historyRef.current.future.length });
  }
  function redo() {
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next) return;
    history.past.push(next);
    restoreSnapshot(next);
    setHistoryCounts({ past: historyRef.current.past.length, future: historyRef.current.future.length });
  }

  const activeSection = useMemo(
    () => arrangement.sections.find((section) => section.id === activeSectionId) ?? arrangement.sections[0],
    [arrangement.sections, activeSectionId],
  );
  const currentTrack = activeSection?.tracks[selectedTrackId] ?? null;
  // Subdivisão do naipe selecionado (16 = semicolcheia, 32 = fusa):
  // decide o tamanho das células da grade e da pauta. `previewCell`
  // é a célula da grade que o cursor do play marca (o play avança em
  // semicolcheias; em 32 marca a 1ª fusa da semicolcheia).
  const subdivision = trackSubdivision(currentTrack);
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const cellsPerStep = subdivision === 32 ? 2 : 1;
  const beatCells = subdivision === 32 ? 8 : 4;
  const sizeOptions: BeatSteps[] = subdivision === 32 ? [32, 64, 128] : BEAT_STEP_OPTIONS;
  const previewCell = previewStep >= 0 ? previewStep * cellsPerStep : -1;
  const activeEntries = sectionTrackEntries(activeSection);
  const currentEntry = activeEntries.find((entry) => entry.id === selectedTrackId) ?? null;
  const selectedLabel = currentEntry?.label
    ?? songTrackLabel(
      currentTrack ?? { id: selectedTrackId, voice: selectedVoice, beatSteps: 16, soundSlots: [], composition: normalizeComposition(EMPTY_COMPOSITION) },
      activeEntries.map((entry) => entry.track),
    );
  const activeScoreSelection = scoreSelection && activeSection && scoreSelection.sectionId === activeSection.id
    ? clampScoreSelection(scoreSelection, activeSection)
    : null;
  const scoreSelectionEntries = activeScoreSelection
    ? activeScoreSelection.trackIds
        .map((trackId) => activeEntries.find((entry) => entry.id === trackId))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    : [];
  const currentSlot = currentTrack?.soundSlots.find((slot) => slot.id === selectedSlotId) ?? currentTrack?.soundSlots[0] ?? null;
  // O Guira tem 2 slots no banco (sound-1 seco, sound-2 arrastado),
  // mas um só painel de 16 passos: os dois toques vivem no slot mestre
  // sound-1. O padrão do sound-2 é zerado ao normalizar, então editar
  // a grade com ele selecionado perderia os toques ao salvar.
  const gridSlot = selectedVoice === "guira" || selectedVoice === "timbau"
    ? (currentTrack?.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot)
    : currentSlot;
  const selectedInstrument = instruments.find((item) => item.id === selectedVoice) ?? instruments[0];
  const isMelodic = ["baixo", "guitarra", "metais", "piano", "teclado", "madeiras", "cordas"].includes(selectedVoice);
  const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(selectedVoice);
  // Trecho melódico ativo neste naipe: a grade mostra "Transpor pra
  // pauta" mesmo sem ser percussão — só com trecho, porque sem ele a
  // volta escreveria C4 e apagaria as alturas da pauta.
  const melodicExcerptActive = !isPercussion
    && beatExcerpt != null
    && beatExcerpt.sectionId === activeSection?.id
    && beatExcerpt.trackId === selectedTrackId
    && beatExcerpt.staff !== undefined;
  // Pincel segue a nota selecionada (Parte 2, passo 3): ao trocar o passo
  // para um passo COM nota, o valor do pincel passa a ser o da nota
  // (duração + ponto/tercina). Passos vazios não mexem no pincel, e o
  // pincel nunca reescreve a nota aqui — só o `setWritingTool` direto.
  // O Timbau fica fora: a pauta dele guarda ticks, não `durations`.
  useEffect(() => {
    if (!currentTrack || selectedVoice === "timbau") return;
    const step = selectedStep % cellsPerBar;
    const comp = currentTrack.composition;
    const inBass = Boolean(comp.bassNotes[step]) && !comp.notes[step];
    const note = inBass ? comp.bassNotes[step] : comp.notes[step];
    if (!note) return;
    const cells = (inBass ? comp.bassDurations : comp.durations)[step] ?? 1;
    const staff = isPercussion ? "percussion" as const : inBass ? "bass" as const : "treble" as const;
    const triplet = (comp.notationMarks ?? []).some((mark) => mark.kind === "triplet"
      && mark.tick === step * ticksPerCell && (mark.staff ?? staff) === staff);
    const dotted = (subdivision === 32 ? [3, 6, 12, 24] : [3, 6, 12]).includes(cells);
    const baseCells = dotted ? cells / 1.5 : cells;
    const durationSteps = Math.max(0.5, baseCells / (subdivision === 32 ? 2 : 1));
    setWritingTool((tool) => (tool.durationSteps === durationSteps && tool.dotted === dotted && tool.triplet === triplet
      ? tool
      : { ...tool, durationSteps, dotted, triplet }));
  }, [selectedStep, currentTrack, selectedVoice, cellsPerBar, ticksPerCell, subdivision, isPercussion]);
  const totalBars = arrangement.sections.reduce((sum, section) => sum + section.bars, 0);
  const activeVoices = activeEntries.map((entry) => entry.id);
  const arrangementEntries = arrangementTrackEntries(arrangement);
  const arrangementTrackIds = arrangementEntries.map((entry) => entry.id);
  const selectedListenVoices = listenSelection === null
    ? arrangementTrackIds
    : arrangementTrackIds.filter((trackId) => listenSelection.includes(trackId));
  function toggleListenVoice(trackId: string) {
    const nextSelected = selectedListenVoices.includes(trackId)
      ? selectedListenVoices.filter((item) => item !== trackId)
      : [...selectedListenVoices, trackId];
    selectedListenVoicesRef.current = nextSelected;
    setListenSelection(nextSelected);
    pushLiveMix(mixerRef.current, nextSelected);
  }
  function selectAllListenVoices() {
    selectedListenVoicesRef.current = arrangementTrackIds;
    setListenSelection(null);
    pushLiveMix(mixerRef.current, arrangementTrackIds);
  }
  function selectNoListenVoices() {
    selectedListenVoicesRef.current = [];
    setListenSelection([]);
    pushLiveMix(mixerRef.current, []);
  }

  // Falha ao carregar as salvas: lista vazia volta 200 com [],
  // nunca cai aqui — o erro só aparece na tela de entrada do
  // estúdio (savedLoadFailed / savedSessionExpired), com retry e
  // sem bloquear a composição. O erro some sozinho quando o
  // carregamento volta a funcionar (o ref espelha o estado para
  // o loader assíncrono). Nada aqui escreve em `message`: dentro
  // da pauta não há aviso de lista.
  const [savedLoadFailed, setSavedLoadFailed] = useState(false);
  const [savedSessionExpired, setSavedSessionExpired] = useState(false);
  const savedLoadFailedRef = useRef(false);

  const loadSavedSongs = useCallback(async (attempt = 1): Promise<boolean> => {
    try {
      const [response, mineResponse] = await Promise.all([
        fetch("/api/music/compositions", { cache: "no-store" }),
        fetch("/api/music/compositions?minhas=1", { cache: "no-store" }),
      ]);
      if (response.status === 401) {
        setSavedSessionExpired(true);
        savedLoadFailedRef.current = false;
        setSavedLoadFailed(false);
        return false;
      }
      if (!response.ok) throw new Error("Não foi possível carregar suas composições salvas.");
      const data = await response.json() as { compositions?: SavedSong[] };
      setSavedSongs(data.compositions ?? []);
      // Biblioteca propria: so as criacoes de quem pede. Se a lista
      // propria falhar, quem nao e admin ja so ve as proprias em
      // savedSongs; para o admin, melhor lista vazia do que alheia.
      if (mineResponse.ok) {
        const mineData = await mineResponse.json() as { compositions?: SavedSong[] };
        setMySongs(mineData.compositions ?? []);
      } else {
        setMySongs(canUseAdminDestinations ? [] : (data.compositions ?? []));
      }
      setSavedSessionExpired(false);
      savedLoadFailedRef.current = false;
      setSavedLoadFailed(false);
      return true;
    } catch {
      // Falha passageira (rede instável, servidor acordando): uma
      // segunda tentativa resolve a maioria dos casos sem o usuário
      // precisar fazer nada.
      if (attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        return loadSavedSongs(attempt + 1);
      }
      setSavedSessionExpired(false);
      savedLoadFailedRef.current = true;
      setSavedLoadFailed(true);
      return false;
    }
  }, [canUseAdminDestinations]);

  const refreshSaved = useCallback(() => loadSavedSongs(1), [loadSavedSongs]);

  useEffect(() => {
    let alive = true;
    if (!showSavedSongs) {
      setLoading(false);
      return () => { alive = false; stopPreviewRef.current?.(); };
    }
    // A carga inicial ocorre de forma assíncrona. Mantê-la neste fluxo de
    // fetch evita atualizar estado de forma síncrona durante a montagem.
    void loadSavedSongs(1).finally(() => {
      if (alive) setLoading(false);
    });
    return () => {
      alive = false;
      stopPreviewRef.current?.();
    };
  }, [showSavedSongs, loadSavedSongs]);


  function selectTrack(trackId: string) {
    setSelectedTrackId(trackId);
    setSelectedSlotId(activeSection?.tracks[trackId]?.soundSlots[0]?.id ?? "sound-1");
    setStaffSelection(null);
  }
  function selectVoice(voice: Voice) {
    selectTrack(voice);
  }
  function replaceTrack(trackId: string, track: SongTrack) {
    if (!activeSection) return;
    const voice = voiceFromTrackId(trackId) ?? track.voice;
    const nextTrack: SongTrack = { ...track, id: trackId, voice, beatSteps: normalizeBeatSteps(track.beatSteps) };
    const existing = activeSection.tracks[trackId];
    if (existing && JSON.stringify(existing) === JSON.stringify(nextTrack)) return;
    updateSection((section) => ({ ...section, tracks: { ...section.tracks, [trackId]: nextTrack } }));
    setSelectedTrackId(trackId);
    setSelectedSlotId((previous) => nextTrack.soundSlots.some((slot) => slot.id === previous) ? previous : (nextTrack.soundSlots[0]?.id ?? "sound-1"));
  }
  async function runDestinationAction() {
    if (!destinationAction) {
      await saveSong();
      return;
    }
    const result = await destinationAction.onClick({ title, bpm, arrangement, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId });
    if (result === false) openRight();
  }
  function updateSection(update: (section: SongSection) => SongSection) {
    setArrangement((previous) => ({
      ...previous,
      sections: previous.sections.map((section) => section.id === activeSectionId ? update(section) : section),
    }));
  }

  function stopPreview() {
    stopPreviewRef.current?.();
    stopPreviewRef.current = null;
    setPreviewing(false);
    setPreviewMode(null);
    setLibraryPreviewId(null);
    setPreviewSection(-1);
    setPreviewStep(-1);
    setPreviewBar(-1);
  }

  function addSection() {
    if (arrangement.sections.length >= 32 || totalBars >= 256) return;
    const index = arrangement.sections.length;
    const section: SongSection = {
      id: makeId(),
      name: STARTER_SECTIONS[index] ?? `Parte ${index + 1}`,
      bars: Math.min(2, Math.max(1, 256 - totalBars)),
      tracks: {},
    };
    if (totalBars >= 256) return;
    setArrangement((previous) => ({ ...previous, sections: [...previous.sections, section] }));
    setActiveSectionId(section.id);
    setMessage("Parte adicionada. Inclua os instrumentos que devem tocar nela.");
    setIsError(false);
  }

  function duplicateSection() {
    if (!activeSection) return;
    const duplicate: SongSection = {
      ...activeSection,
      id: makeId(),
      name: `${activeSection.name} · cópia`,
      tracks: Object.fromEntries(Object.entries(activeSection.tracks).map(([trackId, track]) => [trackId, track ? cloneTrack(track) : track])) as SongSection["tracks"],
    };
    setArrangement((previous) => ({ ...previous, sections: [...previous.sections, duplicate] }));
    setActiveSectionId(duplicate.id);
  }

  function removeSection() {
    if (!activeSection || arrangement.sections.length <= 1) return;
    const remaining = arrangement.sections.filter((section) => section.id !== activeSection.id);
    setArrangement((previous) => ({ ...previous, sections: remaining }));
    setActiveSectionId(remaining[0].id);
  }

  function moveSection(sectionId: string, direction: -1 | 1) {
    stopPreview();
    setArrangement((previous) => {
      const index = previous.sections.findIndex((section) => section.id === sectionId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= previous.sections.length) return previous;
      const sections = [...previous.sections];
      [sections[index], sections[target]] = [sections[target], sections[index]];
      return { ...previous, sections };
    });
  }

  function addTrack(voice: Voice = selectedVoice) {
    const instrument = instruments.find((item) => item.id === voice && !item.trackId) ?? instruments.find((item) => item.id === voice);
    if (!activeSection || !instrument) return;
    // ＋ de novo no mesmo instrumento cria outra instância (Timbau 2),
    // reutilizando um id que já existe em outra parte quando ele
    // ainda não está nesta parte.
    let trackId = voice as string;
    if (activeSection.tracks[trackId]) {
      const elsewhere = arrangementEntries.find((entry) => entry.voice === voice && !activeSection.tracks[entry.id]);
      trackId = elsewhere?.id ?? nextDuplicateTrackId(arrangement, voice);
    }
    const published = instruments.find((item) => item.trackId === trackId);
    const track = copyPublishedTrack(published ?? instrument, trackId);
    updateSection((section) => ({ ...section, tracks: { ...section.tracks, [trackId]: track } }));
    setSelectedTrackId(trackId);
    setSelectedSlotId(track.soundSlots[0]?.id ?? "");
    const label = songTrackLabel(track, [...activeEntries.map((entry) => entry.track), track]);
    setMessage(`${label} adicionado à parte ${activeSection.name}, com a configuração atual como ponto de partida.`);
    setIsError(false);
  }

  function removeTrack(trackId: string) {
    if (!activeSection) return;
    const label = activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId;
    const nextArrangement: SongArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => {
        if (section.id !== activeSection.id) return section;
        const tracks = { ...section.tracks };
        delete tracks[trackId];
        return { ...section, tracks };
      }),
    };
    applyArrangementWithHistory(nextArrangement);
    if (selectedTrackId === trackId) {
      const next = activeEntries.find((entry) => entry.id !== trackId && !entry.track.hidden)
        ?? activeEntries.find((entry) => entry.id !== trackId);
      if (next) selectTrack(next.id);
    }
    if (beatExcerpt?.trackId === trackId) setBeatExcerpt(null);
    setMessage(`${label} removido desta parte. Ctrl+Z desfaz.`);
    setIsError(false);
  }

  function duplicateTrackInstance(trackId: string) {
    if (!activeSection) return;
    const source = activeSection.tracks[trackId];
    if (!source) return;
    const nextId = nextDuplicateTrackId(arrangement, source.voice);
    const sourceLabel = activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId;
    const copy: SongTrack = {
      ...cloneTrack(source),
      id: nextId,
      hidden: false,
      label: `${sourceLabel} · cópia`,
    };
    const nextArrangement: SongArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => section.id === activeSection.id
        ? { ...section, tracks: { ...section.tracks, [nextId]: copy } }
        : section),
    };
    applyArrangementWithHistory(nextArrangement);
    setSelectedTrackId(nextId);
    setSelectedSlotId(copy.soundSlots[0]?.id ?? "sound-1");
    setMessage(`${copy.label} criado como instância independente. Ctrl+Z desfaz.`);
    setIsError(false);
  }

  function renameTrackInstance(trackId: string, label: string) {
    const clean = label.trim().slice(0, 48);
    updateSection((section) => {
      const track = section.tracks[trackId];
      if (!track) return section;
      return {
        ...section,
        tracks: { ...section.tracks, [trackId]: { ...track, label: clean || undefined } },
      };
    });
  }

  function toggleTrackHidden(trackId: string) {
    if (!activeSection) return;
    const track = activeSection.tracks[trackId];
    if (!track) return;
    const hiding = !track.hidden;
    const nextArrangement: SongArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => section.id === activeSection.id
        ? { ...section, tracks: { ...section.tracks, [trackId]: { ...track, hidden: hiding } } }
        : section),
    };
    applyArrangementWithHistory(nextArrangement);
    if (hiding && selectedTrackId === trackId) {
      const next = activeEntries.find((entry) => entry.id !== trackId && !entry.track.hidden);
      if (next) selectTrack(next.id);
    }
    const label = activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId;
    setMessage(hiding
      ? `Pauta de ${label} oculta na partitura. Ela continua tocando; mostre de novo no painel de instrumentos.`
      : `Pauta de ${label} visível de novo.`);
    setIsError(false);
  }

  function setSectionBars(nextBarsRaw: number, confirmed = false) {
    if (!activeSection) return;
    const maxBars = Math.min(64, Math.max(1, 256 - (totalBars - activeSection.bars)));
    const nextBars = Math.min(maxBars, Math.max(1, Math.round(nextBarsRaw) || 1));
    if (nextBars === activeSection.bars) return;
    const cutoffTick = nextBars * 96;
    const contentBeyond = nextBars < activeSection.bars && activeEntries.some((entry) => {
      const comp = entry.track.composition;
      return (comp.timbauStaff ?? []).some((note) => note.tick >= cutoffTick)
        || (comp.notationMarks ?? []).some((mark) => mark.tick > cutoffTick
          || (mark.tick === cutoffTick && !["repeat-end", "repeat-both", "barline-final"].includes(mark.value)));
    });
    if (contentBeyond && !confirmed) {
      requestConfirm({
        title: `Reduzir ${activeSection.name}?`,
        message: `Reduzir para ${nextBars} ${nextBars === 1 ? "compasso" : "compassos"} apaga notas e símbolos depois do compasso ${nextBars}. Dá para desfazer com Ctrl+Z.`,
        confirmLabel: "Reduzir",
      }, () => setSectionBars(nextBarsRaw, true));
      return;
    }
    const nextArrangement: SongArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => {
        if (section.id !== activeSection.id) return section;
        const tracks = Object.fromEntries(Object.entries(section.tracks).map(([trackId, track]) => {
          if (!track) return [trackId, track];
          const comp = track.composition;
          const marks = nextBars < section.bars
            ? (comp.notationMarks ?? []).filter((mark) => mark.tick <= cutoffTick)
            : comp.notationMarks;
          if (track.voice !== "timbau") {
            return [trackId, { ...track, composition: normalizeComposition({ ...comp, notationMarks: marks }) }];
          }
          const staffBars = timbauStaffBars(comp);
          const nextStaffBars = nextBars > section.bars && staffBars === section.bars
            ? nextBars
            : Math.min(staffBars, nextBars);
          return [trackId, {
            ...track,
            composition: normalizeComposition({
              ...comp,
              notationMarks: marks,
              timbauStaffBars: Math.max(1, nextStaffBars),
              timbauStaff: (comp.timbauStaff ?? []).filter((note) => note.tick < cutoffTick),
            }),
          }];
        })) as SongSection["tracks"];
        return { ...section, bars: nextBars, tracks };
      }),
    };
    applyArrangementWithHistory(nextArrangement);
    setMessage(nextBars > activeSection.bars
      ? `Compasso adicionado: ${activeSection.name} agora tem ${nextBars} compassos.`
      : `${activeSection.name} agora tem ${nextBars} ${nextBars === 1 ? "compasso" : "compassos"}. Ctrl+Z desfaz.`);
    setIsError(false);
  }

  function updateTrack(update: (track: SongTrack) => SongTrack) {
    if (!currentTrack) return;
    updateSection((section) => {
      const existing = section.tracks[selectedTrackId];
      if (!existing) return section;
      return { ...section, tracks: { ...section.tracks, [selectedTrackId]: update(existing) } };
    });
  }

  /** Tamanho do editor de batidas da instância (16/32/64 em 16;
   *  32/64/128 em 32). Diminuir
   *  com som fora do novo tamanho pede confirmação: nada some calado. */
  function changeBeatSteps(nextSteps: BeatSteps, confirmed = false) {
    if (!currentTrack || currentTrack.beatSteps === nextSteps) return;
    if (nextSteps < currentTrack.beatSteps) {
      const hasSoundBeyond = currentTrack.soundSlots.some((slot) =>
        slot.pattern.slice(nextSteps).some((value) => value > 0)
        || (slot.guiraEvents ?? []).slice(nextSteps * ticksPerCell).some((value) => value > 0)
        || (slot.timbauEvents ?? []).slice(nextSteps * ticksPerCell).some((value) => value > 0));
      if (hasSoundBeyond && !confirmed) {
        requestConfirm({
          title: `Reduzir ${selectedLabel} para ${nextSteps} passos?`,
          message: `Os toques dos passos ${nextSteps + 1}–${currentTrack.beatSteps} do editor de batidas serão apagados. A pauta não é apagada.`,
          confirmLabel: "Reduzir",
        }, () => changeBeatSteps(nextSteps, true));
        return;
      }
    }
    updateTrack((track) => ({
      ...track,
      beatSteps: nextSteps,
      soundSlots: track.soundSlots.map((slot) => {
        const resized = resizeSlotToSteps(slot, nextSteps, subdivision);
        return track.voice === "guira" ? syncGuiraSlot(resized, subdivision) : resized;
      }),
    }));
    if (beatExcerpt?.trackId === selectedTrackId && beatExcerpt.steps !== nextSteps) setBeatExcerpt(null);
    setMessage(`Editor de batidas de ${selectedLabel}: ${trackSizeLabel(nextSteps, subdivision)}. A pauta continua sendo a música inteira.`);
    setIsError(false);
  }

  /** Subdivisão do editor de batidas e da pauta da instância (16 =
   *  semicolcheia, 32 = fusa). 16→32 é exata (cada passo vira 2
   *  células; a pauta espalha cada passo na célula par e dobra as
   *  durações); 32→16 só acontece sem perda. A tercina não alinha
   *  com as células de fusa (4 ticks não é múltiplo de 3): em 32 ela
   *  fica preservada na pauta, nunca arredondada — e a troca para 32
   *  é recusada enquanto a grade tiver tercina. Sem diálogo de
   *  confirmação: a troca sem perda não apaga nada e a recusa é só
   *  uma mensagem. */
  function changeSubdivision(next: Subdivision) {
    if (!currentTrack || subdivision === next) return;
    if (next === 32) {
      // A grade tem tercina? (Guira: scrape 3; Timbau: evento de
      // tercina; genérica: scrape 3.) A pauta não bloqueia: a
      // conversão preserva as tercinas da pauta.
      const hasTriplet = currentTrack.soundSlots.some((slot) =>
        (slot.scrapeSteps ?? []).some((scrape) => scrape === 3)
        || (slot.timbauEvents ?? []).some((event) => isTimbauTripletEvent(event)));
      if (hasTriplet) {
        setMessage(`Não dá para passar ${selectedLabel} para 32 (fusa) agora: a grade tem tercina, e os ataques da tercina (4 ticks) não alinham com as células de fusa (3 ticks). Apague a tercina da grade (ela continua na pauta, se veio de lá) ou mantenha em 16.`);
        setIsError(false);
        return;
      }
    } else {
      // 32→16: perda se algum toque estiver numa célula ímpar, se
      // alguma figura de fusa existir, ou se alguma nota da pauta
      // estiver numa célula ímpar ou com duração ímpar (em células).
      const lossyGrid = currentTrack.soundSlots.some((slot) =>
        slot.pattern.some((value, index) => value > 0 && index % 2 === 1)
        || slot.pattern.some((value) => isValidTimbauEvent(value) && timbauEventPatternKind(value) === "fusa")
        || (slot.scrapeSteps ?? []).some((scrape, index) => scrape > 0 && index % 2 === 1)
        || (slot.guiraEvents ?? []).some((event, tick) => event > 0 && tick % 6 === 3)
        || (slot.timbauEvents ?? []).some((event, tick) => event > 0 && (tick % 6 === 3 || (isValidTimbauEvent(event) && timbauEventPatternKind(event) === "fusa"))));
      const comp = currentTrack.composition;
      const lossyStaff = comp.notes.some((note, index) => note?.trim() && (index % 2 === 1 || (comp.durations[index] ?? 1) % 2 === 1))
        || comp.bassNotes.some((note, index) => note?.trim() && (index % 2 === 1 || (comp.bassDurations[index] ?? 1) % 2 === 1))
        || (comp.timbauStaff ?? []).some((note) => note.tick % 6 === 3 || note.durationTicks % 6 === 3);
      if (lossyGrid || lossyStaff) {
        setMessage(`Não dá para voltar ${selectedLabel} para 16 (semicolcheia) sem perder: há ${lossyGrid ? "toques na grade" : "notas na pauta"} em fusas ímpares, que não existem em 16. Mova-os para células pares ou apague-os antes.`);
        setIsError(false);
        return;
      }
    }
    const fromSteps = currentTrack.beatSteps;
    updateTrack((track) => {
      const nextBeatSteps = (next === 32 ? track.beatSteps * 2 : track.beatSteps / 2) as BeatSteps;
      const remapCells = <T,>(values: T[] | undefined, fill: T): T[] | undefined => {
        if (!values) return undefined;
        if (next === 32) {
          return Array.from({ length: track.beatSteps * 2 }, (_, i) => (i % 2 === 0 ? values[i / 2] ?? fill : fill));
        }
        return Array.from({ length: track.beatSteps / 2 }, (_, i) => values[i * 2] ?? fill);
      };
      return {
        ...track,
        beatSteps: nextBeatSteps,
        ...(next === 32 ? { subdivision: 32 as const } : { subdivision: undefined }),
        soundSlots: track.soundSlots.map((slot) => ({
          ...slot,
          pattern: remapCells(slot.pattern, 0) ?? Array(nextBeatSteps).fill(0),
          scrapeSteps: remapCells(slot.scrapeSteps, 0) ?? Array(nextBeatSteps).fill(0),
          // Os arrays de eventos são endereçados em ticks: o total
          // não muda (passos dobram, ticks por célula caem pela metade).
          guiraEvents: slot.guiraEvents ? [...slot.guiraEvents] : undefined,
          guiraDurations: slot.guiraDurations ? [...slot.guiraDurations] : undefined,
          timbauEvents: slot.timbauEvents ? [...slot.timbauEvents] : undefined,
          timbauDurations: slot.timbauDurations ? [...slot.timbauDurations] : undefined,
          ...(next === 32 ? { subdivision: 32 as const } : { subdivision: undefined }),
        })),
        composition: resizeCompositionColumns(track.composition, next),
      };
    });
    setSelectedStep((step) => next === 32 ? step * 2 : Math.floor(step / 2));
    setBeatExcerpt(null);
    setWritingTool((tool) => ({ ...tool, triplet: false }));
    setMessage(`${selectedLabel} agora em ${next === 32 ? "fusa (32 células por compasso)" : "semicolcheia (16 passos por compasso)"}: o trecho passou de ${fromSteps} para ${next === 32 ? fromSteps * 2 : fromSteps / 2} células sem perder nada. A pauta do naipe acompanha.`);
    setIsError(false);
  }

  /** Coloca um evento do Timbau num passo (painel: arrastar/pincel;
   *  clique sem pincel: próximo do ciclo). Soltar sobre uma
   *  continuação vale para o passo em que a figura começa (tercina:
   *  1 continuação; duplo: 3). A tercina não cabe no passo 16 e o
   *  duplo, que ocupa um tempo inteiro (4 passos), só cabe começando
   *  nos passos 1–13. A normalização limpa as continuações da figura
   *  colocada (e qualquer figura coberta por ela). */
  function placeTimbauEvent(index: number, event: number) {
    if (!gridSlot || selectedVoice !== "timbau") return;
    if (!Number.isInteger(event) || event < 0 || event > TIMBAU_MAX_EVENT) return;
    const totalSteps = currentTrack?.beatSteps ?? 16;
    const target = timbauContinuationStart(gridSlot, index) ?? index;
    if (event > 0 && !timbauEventFitsAt(event, target, totalSteps, cellsPerStep)) {
      const unit = subdivision === 32 ? "célula" : "passo";
      const span = timbauEventSpanCells(event, subdivision);
      setMessage(isTimbauDoubleEvent(event)
        ? `O duplo do Timbau ocupa um tempo inteiro (${span} ${span === 1 ? "célula" : "células"}) e não cabe começando ${subdivision === 32 ? "na" : "no"} ${unit} ${target + 1}. Comece o duplo até ${subdivision === 32 ? "a" : "o"} ${unit} ${totalSteps - span + 1} ou escolha outra figura.`
        : `A tercina do Timbau ocupa 2 passos e não cabe no passo ${totalSteps}. Comece a tercina no passo ${totalSteps - 1} ou escolha um toque simples para o passo ${totalSteps}.`);
      setIsError(false);
      return;
    }
    setSelectedStep(target);
    updateTrack((track) => ({
      ...track,
      soundSlots: track.soundSlots.map((slot) => {
        if (slot.id !== gridSlot.id) return slot;
        const rawCells = Array.from({ length: track.beatSteps }, (_, cell) => cell === target ? event : timbauCellEvent(slot, cell));
        const cells = normalizeTimbauCells(rawCells, subdivision);
        const { timbauEvents, timbauDurations } = timbauEventsFromCells(cells, subdivision);
        return {
          ...slot,
          pattern: [...cells],
          scrapeSteps: cells.map((cellEvent) => isTimbauTripletEvent(cellEvent) ? 3 : 0),
          timbauEvents,
          timbauDurations,
        };
      }),
    }));
  }

  function updateCell(index: number) {
    if (!gridSlot) return;
    if (selectedVoice === "guira") {
      const kind = guiraCellKind(gridSlot, index, subdivision);
      // A continuação de um arrasto não começa um toque novo.
      if (kind === "continuation") return;
      const totalSteps = currentTrack?.beatSteps ?? 16;
      // Arrasto e tercina ocupam 2 células em 16 e 4 em 32.
      const spanCells = subdivision === 32 ? 4 : 2;
      let next = 0;
      let nextScrape = 0;
      if (kind === "empty") {
        next = 1; // seco · 1 tempo
      } else if (kind === "dry") {
        if (index > totalSteps - spanCells) {
          setMessage(`O arrastado${subdivision === 16 ? " e a tercina" : ""} da Guira ocupa${subdivision === 16 ? "m 2 tempos" : " 4 células"} e não cabe ${subdivision === 32 ? "na célula" : "no passo"} ${totalSteps}. O toque voltou para silêncio — para um arrasto${subdivision === 16 ? " ou uma tercina" : ""}, comece ${subdivision === 32 ? "na célula" : "no passo"} ${totalSteps - spanCells + 1}.`);
          setIsError(false);
          next = 0;
        } else {
          next = 1; // arrastado · 2 tempos
          nextScrape = GUIRA_DRAG_SCRAPE_STEPS;
        }
      } else if (kind === "drag") {
        // Em 32 não há tercina na grade (não alinha com as células
        // de fusa): arrasto -> silêncio.
        if (subdivision === 32) {
          next = 0;
        } else {
          next = 1; // tercina · 3 secos em 2 tempos
          nextScrape = GUIRA_TRIPLET_SCRAPE_STEPS;
        }
      } else {
        next = 0; // tercina -> silêncio
      }
      const clearsNext = nextScrape > 0;
      updateTrack((track) => ({
        ...track,
        soundSlots: track.soundSlots.map((slot) => {
          if (slot.id !== gridSlot.id) return slot;
          const pattern = slot.pattern.map((old, cell) => cell === index ? next : clearsNext && cell > index && cell < index + spanCells ? 0 : old);
          const scrapeSteps = Array.from({ length: track.beatSteps }, (_, cell) => {
            if (cell === index) return nextScrape;
            if (clearsNext && cell > index && cell < index + spanCells) return 0;
            const scrape = slot.scrapeSteps?.[cell] ?? 0;
            if (scrape <= 0 || cell > track.beatSteps - spanCells) return 0;
            return scrape === GUIRA_TRIPLET_SCRAPE_STEPS ? GUIRA_TRIPLET_SCRAPE_STEPS : GUIRA_DRAG_SCRAPE_STEPS;
          });
          // Mantém os eventos de reprodução em sincronia com o painel:
          // sem isso, normalizar ao salvar/ouvir reusaria os eventos
          // antigos e a edição da grade seria ignorada.
          return {
            ...slot,
            pattern,
            scrapeSteps,
            ...guiraEventsFromPattern(pattern, scrapeSteps, subdivision),
            guiraSubdivision: "straight" as const,
          };
        }),
      }));
      // Referência de ouvido: toca o som do estado que ficou na célula.
      if (next > 0) {
        void auditionBeatCell({
          voice: "guira",
          slot: gridSlot,
          soundSlots: currentTrack?.soundSlots ?? [],
          bpm,
          sourceMode,
          subdivision,
          guiraKind: nextScrape === GUIRA_TRIPLET_SCRAPE_STEPS ? "triplet" : nextScrape > 0 ? "drag" : "dry",
        });
      }
      return;
    }
    if (selectedVoice === "timbau") {
      // Com pincel selecionado no painel, tocar num tempo pinta a
      // figura escolhida (0 = borracha). Sem pincel, o clique continua
      // ciclando pelos 9 toques originais, como antes do painel; uma
      // variante nova de tercina volta para silêncio no clique.
      if (timbauBrush !== null) {
        // Só toca a referência se a figura couber no passo (senão o
        // placeTimbauEvent só avisa e não coloca nada).
        const brushTarget = timbauContinuationStart(gridSlot, index) ?? index;
        const brushFits = timbauBrush === 0 || timbauEventFitsAt(timbauBrush, brushTarget, currentTrack?.beatSteps ?? 16, cellsPerStep);
        placeTimbauEvent(index, timbauBrush);
        if (brushFits && timbauBrush > 0) {
          void auditionBeatCell({
            voice: "timbau",
            slot: gridSlot,
            soundSlots: currentTrack?.soundSlots ?? [],
            bpm,
            sourceMode,
            subdivision,
            timbauEvent: timbauBrush,
          });
        }
        return;
      }
      if (isTimbauContinuation(gridSlot, index)) return;
      // Em 32 o ciclo troca as tercinas pelas fusas (a tercina não
      // alinha com as células de fusa e fica preservada na pauta).
      const order = subdivision === 32
        ? [0, TIMBAU_EVENT_OPEN, TIMBAU_EVENT_SLAP, TIMBAU_EVENT_GRAVE, timbauEventFor(0, "fusa"), timbauEventFor(1, "fusa"), timbauEventFor(2, "fusa"), TIMBAU_EVENT_DOUBLE_OPEN, TIMBAU_EVENT_DOUBLE_SLAP, TIMBAU_EVENT_DOUBLE_GRAVE]
        : [0, TIMBAU_EVENT_OPEN, TIMBAU_EVENT_SLAP, TIMBAU_EVENT_GRAVE, TIMBAU_EVENT_TRIPLET_OPEN, TIMBAU_EVENT_TRIPLET_SLAP, TIMBAU_EVENT_TRIPLET_GRAVE, TIMBAU_EVENT_DOUBLE_OPEN, TIMBAU_EVENT_DOUBLE_SLAP, TIMBAU_EVENT_DOUBLE_GRAVE];
      const current = timbauCellEvent(gridSlot, index);
      let next = 0;
      if (order.includes(current)) {
        let nextPos = (order.indexOf(current) + 1) % order.length;
        // Pula figuras que não cabem nesta célula (tercina no
        // último passo em 16; duplo sem 4 passos livres em 16 e sem
        // 8 células livres em 32).
        while (!timbauEventFitsAt(order[nextPos], index, currentTrack?.beatSteps ?? 16, cellsPerStep)) nextPos = (nextPos + 1) % order.length;
        next = order[nextPos];
      }
      placeTimbauEvent(index, next);
      if (next > 0) {
        void auditionBeatCell({
          voice: "timbau",
          slot: gridSlot,
          soundSlots: currentTrack?.soundSlots ?? [],
          bpm,
          sourceMode,
          subdivision,
          timbauEvent: next,
        });
      }
      return;
    }
    // A continuação de uma nota de 2 passos não começa um toque novo.
    if (isGenericPercussionContinuation(gridSlot, index)) return;
    const value = gridSlot.pattern[index] ?? 0;
    const nextValue = (value + 1) % 3;
    updateTrack((track) => ({
      ...track,
      soundSlots: track.soundSlots.map((slot) => slot.id === gridSlot.id
        ? {
            ...slot,
            pattern: slot.pattern.map((old, cell) => cell === index ? nextValue : old),
            // Apagar o toque apaga a figura de 2 passos junto: sem
            // isso o `scrapeSteps` órfão voltaria como nota na pauta.
            scrapeSteps: (slot.scrapeSteps ?? Array(track.beatSteps).fill(0))
              .map((old, cell) => cell === index && nextValue === 0 ? 0 : old),
          }
        : slot),
    }));
    // Referência de ouvido: toca o som da cor que ficou na célula.
    if (nextValue > 0) {
      void auditionBeatCell({
        voice: selectedVoice,
        slot: gridSlot,
          soundSlots: currentTrack?.soundSlots ?? [],
          bpm,
          sourceMode,
          subdivision,
        value: nextValue,
      });
    }
  }

  function updateComposition<K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) {
    updateTrack((track) => ({
      ...track,
      composition: { ...track.composition, [key]: track.composition[key].map((old, cell) => cell === index ? value : old) },
    }));
  }

  /** Conteúdo na partitura aberta (ou partitura salva aberta): o que
   *  se perderia ao criar outra no lugar sem salvar. */
  function hasOpenContent() {
    return selectedSongId !== null || arrangementHasContent(arrangement);
  }

  function newSong() {
    stopPreview();
    setTitle("Nova composição BSP");
    setBpm(BPM_DEFAULT);
    setArrangement(initialArrangement());
    setActiveSectionId("section-intro");
    setSelectedSongId(null);
    setEditorTab("pauta");
    setStarted(true);
    setMessage("Nova composição criada. As partes e os instrumentos serão salvos separadamente dos arranjos públicos.");
    setIsError(false);
  }

  /** Botão + do estado vazio e "Nova" do trilho: cria uma composição
   *  vazia e mostra a pauta. Na tela de entrada não há partitura aberta
   *  para perder — cria direto, sem perguntar; o rascunho local segue
   *  listado ("Continuar rascunho") e não é apagado. Dentro do estúdio,
   *  com conteúdo aberto, a confirmação acontece no diálogo do app. */
  function startFreshComposition() {
    // No estudo, "Nova" = novo estudo vazio (mesmo naipe e tamanho do
    // estudo aberto, ou os da entrada), com a confirmação de sempre
    // quando há conteúdo. Fora do estudo, "Nova" continua igual.
    if (studyMode) {
      const startNewStudy = () => startStudy(selectedVoice, currentTrack?.beatSteps ?? studySteps);
      if (!started) {
        startNewStudy();
        return;
      }
      if (hasOpenContent() || draftAvailable) {
        requestConfirm({
          title: "Criar um novo estudo?",
          message: "O estudo aberto neste aparelho será substituído. O que já foi enviado continua enviado.",
          confirmLabel: "Criar novo estudo",
        }, startNewStudy);
        return;
      }
      startNewStudy();
      return;
    }
    if (!started) {
      newSong();
      return;
    }
    if (hasOpenContent() || draftAvailable) {
      requestConfirm({
        title: "Criar uma nova composição?",
        message: "A partitura aberta neste aparelho será substituída. O que já foi salvo no servidor continua salvo.",
        confirmLabel: "Criar nova",
      }, () => newSong());
      return;
    }
    newSong();
  }

  /** Aplica os campos de um rascunho local ao estado, sem decidir
   *  aba nem modo — quem chama completa. */
  function applyDraft(draft: {
    title: string; bpm: number; arrangement: SongArrangement;
    selectedSongId: number | null; activeSectionId: string;
    selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
  }) {
    stopPreview();
    setTitle(draft.title || initialDocument?.title || "Nova composição BSP");
    setBpm(draft.bpm || BPM_DEFAULT);
    setArrangement(normalizeSongArrangement(draft.arrangement));
    setSelectedSongId(draft.selectedSongId ?? null);
    setActiveSectionId(draft.activeSectionId || draft.arrangement.sections[0]?.id || "section-intro");
    if (draft.selectedTrackId) setSelectedTrackId(draft.selectedTrackId);
    else if (draft.selectedVoice) setSelectedTrackId(draft.selectedVoice);
    if (draft.selectedSlotId) setSelectedSlotId(draft.selectedSlotId);
  }

  /** Ação explícita "Continuar rascunho" do estado vazio: restaura o
   *  rascunho local deste aparelho e mostra a pauta. Nunca automática. */
  function restoreDraftNow() {
    const draft = loadStudioDraft<{
      title: string; bpm: number; arrangement: SongArrangement;
      selectedSongId: number | null; activeSectionId: string;
      selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
    }>(effectiveDraftKey);
    if (!draft?.arrangement?.sections?.length) return;
    applyDraft(draft);
    setEditorTab(studyMode ? "grade" : "pauta");
    setStarted(true);
    setMessage("Rascunho local restaurado deste aparelho. Nada foi enviado ao servidor; publicar, enviar ou salvar continua no botão próprio do destino.");
    setIsError(false);
  }

  /** Ação "Continuar estudo" da entrada do estudo: restaura o
   *  rascunho "estudo" (nunca o da composição) e volta direto
   *  para a grade, com o modo estudo ligado. */
  function restoreStudyDraftNow() {
    const draft = loadStudioDraft<{
      title: string; bpm: number; arrangement: SongArrangement;
      selectedSongId: number | null; activeSectionId: string;
      selectedVoice: Voice; selectedTrackId?: string; selectedSlotId?: string; editorTab: "grade" | "pauta" | "acordes";
    }>("estudo");
    if (!draft?.arrangement?.sections?.length) return;
    applyDraft(draft);
    setEditorTab("grade");
    setStudyMode(true);
    setStarted(true);
    setMessage("Estudo restaurado deste aparelho. Nada foi enviado ao servidor; envie quando estiver pronto.");
    setIsError(false);
  }

  /** Entrada do estudo: monta um estudo de 1 parte e 1 naipe (o
   *  escolhido, padrão zerado com os passos pedidos), na grade, com
   *  o modo estudo ligado. Na entrada não há nada para perder — cria
   *  direto, sem confirmar; o rascunho da composição segue intacto
   *  na chave dele. */
  function startStudy(voice: Voice, steps: BeatSteps) {
    const studioInstrument = instruments.find((item) => item.id === voice && !item.trackId)
      ?? instruments.find((item) => item.id === voice);
    if (!studioInstrument) return;
    stopPreview();
    const base = copyPublishedTrack(studioInstrument, voice);
    const track: SongTrack = {
      ...base,
      beatSteps: steps,
      soundSlots: base.soundSlots.map((slot) => ({
        ...slot,
        pattern: Array(steps).fill(0),
        scrapeSteps: Array(steps).fill(0),
        guiraEvents: slot.guiraEvents ? Array(steps * 6).fill(0) : undefined,
        guiraDurations: slot.guiraDurations ? Array(steps * 6).fill(0) : undefined,
        timbauEvents: slot.timbauEvents ? Array(steps * 6).fill(0) : undefined,
        timbauDurations: slot.timbauDurations ? Array(steps * 6).fill(0) : undefined,
      })),
      composition: normalizeComposition({
        ...EMPTY_COMPOSITION,
        trebleClef: voice === "baixo" ? "bass" : "treble",
      }),
    };
    const sectionId = makeId();
    setTitle(`Estudo · ${studioInstrument.name}`);
    setArrangement({
      sections: [{ id: sectionId, name: "Estudo", bars: 1, tracks: { [voice]: track } }],
      mixer: { ...DEFAULT_SONG_MIXER, tracks: {} },
    });
    setActiveSectionId(sectionId);
    setSelectedSongId(null);
    setSelectedTrackId(voice);
    setSelectedSlotId(track.soundSlots[0]?.id ?? "sound-1");
    setSelectedStep(0);
    setBeatExcerpt(null);
    setStaffSelection(null);
    setScoreSelection(null);
    setEditorTab("grade");
    setStudyMode(true);
    setStarted(true);
    openLeftPanel("instrumentos");
    setMessage(`Estudo de ${studioInstrument.name} criado neste aparelho, com ${steps} passos. Nada foi enviado ao servidor; envie quando estiver pronto.`);
    setIsError(false);
  }

  /** Botão Início: no estudo volta para a escolha de modo (e desliga
   *  o modo estudo); na composição abre o diálogo Início de sempre. */
  function goToEntryOrHome() {
    if (studyMode) {
      stopPreview();
      setStudyMode(false);
      setEntryMode("choose");
      setStarted(false);
      return;
    }
    setHomeOpen(true);
  }

  function loadSong(song: SavedSong) {
    // Abrir uma composição salva sai do estudo: a partitura passa a
    // persistir na chave da composição, e o rascunho "estudo" segue
    // intacto para continuar depois pela entrada.
    if (studyMode) setStudyMode(false);
    stopPreview();
    const normalized = normalizeSongArrangement(song.arrangement);
    // Guira carregado segue o painel de 16 passos: eventos
    // derivados do pattern (seco 1 passo, arrastado e tercina 2 passos).
    const synced: SongArrangement = {
      mixer: normalized.mixer,
      sections: normalized.sections.map((section) => ({
        ...section,
        tracks: Object.fromEntries(Object.entries(section.tracks).map(([trackId, track]) => [
          trackId,
          track.voice === "guira"
            ? { ...track, soundSlots: track.soundSlots.map((slot) => syncGuiraSlot(resizeSlotToSteps(slot, track.beatSteps))) }
            : track,
        ])),
      })),
    };
    setTitle(song.title);
    setBpm(song.bpm);
    setArrangement(synced);
    setActiveSectionId(normalized.sections[0]?.id ?? "section-intro");
    setSelectedSongId(song.id);
    const firstTrackId = sectionTrackEntries(normalized.sections[0])[0]?.id;
    if (firstTrackId) setSelectedTrackId(firstTrackId);
    setBeatExcerpt(null);
    setStaffSelection(null);
    setEditorTab("pauta");
    setStarted(true);
    setMessage(`Composição “${song.title}” carregada.`);
    setIsError(false);
  }

  async function saveSong() {
    setSaving(true);
    setMessage("");
    try {
      const normalized = normalizeSongArrangement(arrangement);
      const response = await fetch(selectedSongId ? `/api/music/compositions/${selectedSongId}` : "/api/music/compositions", {
        method: selectedSongId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, bpm, arrangement: normalized }),
      });
      const data = await response.json() as { error?: string; id?: number };
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a composição.");
      if (data.id) setSelectedSongId(data.id);
      await refreshSaved();
      setMessage("Composição salva. Ela permanece independente dos instrumentos publicados na página de Inspirações.");
      setIsError(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erro ao salvar composição.");
      setIsError(true);
    } finally {
      setSaving(false);
    }
  }

  function deleteSong(song: SavedSong) {
    requestConfirm({
      title: `Excluir “${song.title}”?`,
      message: "A composição some da sua conta e não dá para desfazer.",
      confirmLabel: "Excluir",
    }, () => void deleteSongNow(song));
  }

  async function deleteSongNow(song: SavedSong) {
    const response = await fetch(`/api/music/compositions/${song.id}`, { method: "DELETE" });
    if (!response.ok) {
      setMessage("Não foi possível excluir a composição.");
      setIsError(true);
      return;
    }
    if (selectedSongId === song.id) newSong();
    await refreshSaved();
    setMessage("Composição excluída.");
    setIsError(false);
  }

  /** Fluxo de nova partitura (título → instrumentos → configuração):
   *  monta a partitura vazia neste aparelho, no destino atual, sem
   *  escrever no servidor. Salvar/publicar/enviar continua no botão
   *  do destino. Instrumento repetido vira outra instância. */
  function createScoreFromWizard(config: NewScoreConfig, confirmed = false) {
    // Na tela de entrada não há partitura aberta para perder: o wizard
    // cria direto, sem perguntar. Dentro do estúdio, com conteúdo
    // aberto, a confirmação acontece no diálogo do app.
    if (started && hasOpenContent() && !confirmed) {
      requestConfirm({
        title: `Criar “${config.title}”?`,
        message: "A partitura aberta neste aparelho será substituída. O que já foi salvo no servidor continua salvo.",
        confirmLabel: "Criar partitura",
      }, () => createScoreFromWizard(config, true));
      return;
    }
    stopPreview();
    // Criar uma partitura nova pelo wizard sai do estudo, pelo mesmo
    // motivo de loadSong: o rascunho "estudo" não é sobrescrito.
    if (studyMode) setStudyMode(false);
    const tracks: SongSection["tracks"] = {};
    let firstTrackId = "";
    for (const instrument of INSTRUMENTS) {
      const count = Math.min(8, Math.max(0, config.counts[instrument.id] ?? 0));
      const studioInstrument = instruments.find((item) => item.id === instrument.id && !item.trackId)
        ?? instruments.find((item) => item.id === instrument.id);
      if (!studioInstrument) continue;
      for (let index = 0; index < count; index++) {
        const trackId = index === 0 ? instrument.id : `${instrument.id}#${index + 1}`;
        const base = copyPublishedTrack(studioInstrument, trackId);
        tracks[trackId] = {
          ...base,
          beatSteps: 16,
          soundSlots: base.soundSlots.map((slot) => ({
            ...slot,
            pattern: Array(16).fill(0),
            scrapeSteps: Array(16).fill(0),
            guiraEvents: slot.guiraEvents ? Array(96).fill(0) : undefined,
            guiraDurations: slot.guiraDurations ? Array(96).fill(0) : undefined,
            timbauEvents: slot.timbauEvents ? Array(96).fill(0) : undefined,
            timbauDurations: slot.timbauDurations ? Array(96).fill(0) : undefined,
          })),
          composition: normalizeComposition({
            ...EMPTY_COMPOSITION,
            keySignature: config.keySignature,
            timeSignature: config.timeSignature,
            pickupSteps: config.pickupSteps,
            trebleClef: instrument.id === "baixo" ? "bass" : "treble",
          }),
        };
        if (!firstTrackId) firstTrackId = trackId;
      }
    }
    const sectionId = makeId();
    setTitle(config.title);
    setBpm(config.bpm);
    setArrangement({
      sections: [{ id: sectionId, name: "Introdução", bars: config.bars, tracks }],
      mixer: { ...DEFAULT_SONG_MIXER, tracks: {} },
    });
    setActiveSectionId(sectionId);
    setSelectedSongId(null);
    if (firstTrackId) {
      setSelectedTrackId(firstTrackId);
      setSelectedSlotId(tracks[firstTrackId]?.soundSlots[0]?.id ?? "sound-1");
    }
    setSelectedStep(0);
    setBeatExcerpt(null);
    setStaffSelection(null);
    setScoreSelection(null);
    setEditorTab("pauta");
    setStarted(true);
    setNewScoreOpen(false);
    setMyLibraryOpen(false);
    setMessage(`Partitura “${config.title}” criada neste aparelho, com ${Object.keys(tracks).length} pauta(s) vazia(s) em ${config.bars} compasso(s)${config.pickupSteps > 0 ? ` e anacruse de ${config.pickupSteps} passo(s)` : ""}. Nada foi enviado ao servidor; ${destinationMeta.actionLabel.toLocaleLowerCase("pt-BR")} continua no botão do destino.`);
    setIsError(false);
  }

  async function duplicateSong(song: SavedSong) {
    if (duplicatingSongId !== null) return;
    setDuplicatingSongId(song.id);
    try {
      const response = await fetch("/api/music/compositions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `${song.title} · cópia`.slice(0, 100),
          bpm: song.bpm,
          arrangement: normalizeSongArrangement(song.arrangement),
        }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível duplicar a partitura.");
      await refreshSaved();
      setMessage(`Partitura “${song.title}” duplicada. A cópia está salva na sua conta.`);
      setIsError(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erro ao duplicar a partitura.");
      setIsError(true);
    } finally {
      setDuplicatingSongId(null);
    }
  }

  /** Teclado embaixo da pauta: escreve a nota no passo selecionado,
   *  no valor atual da barra de escrita, toca o som real do
   *  instrumento e avança o cursor. Nota grave vai para a pauta de
   *  baixo; o baixo escreve sempre nela. */
  function writeKeyboardNote(note: string, midi: number) {
    if (!currentTrack || !isMelodic) return;
    const step = selectedStep % cellsPerBar;
    const staff = selectedVoice === "baixo" || midi < 60 ? "bass" as const : "treble" as const;
    if (writingTool.rest) setWritingTool((tool) => ({ ...tool, rest: false }));
    updateComposition(staff === "bass" ? "bassNotes" : "notes", step, note);
    applyWritingToStep(step, staff);
    auditionWrittenNote(step, note, staff);
    setSelectedStep((step + writingDurationCells()) % cellsPerBar);
  }

  async function openShareStudy(payload: {
    title: string;
    bpm: number;
    arrangement: SongArrangement;
  }) {
    setSharePayload(payload);
    setShareSearch("");
    setShareNote("");
    setShareError(null);
    setShareLoading(true);
    try {
      const response = await fetch("/api/chat/people?estudo=1", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as {
        people?: SharePerson[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar as pessoas.");
      setSharePeople(data.people ?? []);
    } catch (error) {
      setShareError(
        error instanceof Error ? error.message : "Não foi possível carregar as pessoas.",
      );
    } finally {
      setShareLoading(false);
    }
  }

  async function sendShareStudy(person: SharePerson) {
    if (!sharePayload || shareSendingId !== null) return;
    setShareSendingId(person.id);
    setShareError(null);
    try {
      const response = await fetch("/api/chat/share-arrangement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientId: person.id,
          title: sharePayload.title,
          bpm: sharePayload.bpm,
          arrangement: sharePayload.arrangement,
          note: shareNote.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        conversationId?: number;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o estudo.");
      setSharePayload(null);
      setMessage(
        `Estudo “${sharePayload.title}” enviado para ${person.displayName}. ` +
          `Ele aparece na conversa privada de vocês e na notificação dela.`,
      );
      setIsError(false);
      window.dispatchEvent(new Event("bsp:notifications-changed"));
      window.dispatchEvent(new Event("bsp:chat-changed"));
    } catch (error) {
      setShareError(
        error instanceof Error ? error.message : "Não foi possível enviar o estudo.",
      );
    } finally {
      setShareSendingId(null);
    }
  }

  function stopScoreLoop() {
    if (previewModeRef.current === "excerpt") stopPreview();
  }
  function updateScoreSelection(next: ScoreSelection | null) {
    stopScoreLoop();
    setScoreSelection(next && activeSection ? clampScoreSelection(next, activeSection) : next);
  }
  function toggleScoreSelection() {
    if (!activeSection || !activeEntries.length) return;
    if (activeScoreSelection) {
      updateScoreSelection(null);
      setMessage("Seleção de trecho limpa. Nada foi alterado na música.");
      setIsError(false);
      return;
    }
    const startStep = Math.min(activeSection.bars * 16 - 1, Math.max(0, selectedStep));
    const trackIds = activeEntries.some((entry) => entry.id === selectedTrackId)
      ? [selectedTrackId]
      : [activeEntries[0].id];
    setEditorTab("pauta");
    updateScoreSelection({
      sectionId: activeSection.id,
      startTick: startStep * 6,
      endTick: Math.min(activeSection.bars * 96, startStep * 6 + 96),
      trackIds,
    });
    setMessage("Trecho selecionado na pauta. Arraste na régua para ajustar o tempo e toque nos instrumentos para incluir vários no mesmo trecho.");
    setIsError(false);
  }
  function toggleScoreTrack(trackId: string) {
    if (!activeSection) return;
    if (!activeScoreSelection) {
      const startStep = Math.min(activeSection.bars * 16 - 1, Math.max(0, selectedStep));
      updateScoreSelection({
        sectionId: activeSection.id,
        startTick: startStep * 6,
        endTick: Math.min(activeSection.bars * 96, startStep * 6 + 96),
        trackIds: [trackId],
      });
      return;
    }
    const trackIds = activeScoreSelection.trackIds.includes(trackId)
      ? activeScoreSelection.trackIds.filter((item) => item !== trackId)
      : [...activeScoreSelection.trackIds, trackId];
    updateScoreSelection({ ...activeScoreSelection, trackIds });
  }
  function adjustScoreSelection(edge: "start" | "end", deltaSteps: number) {
    if (!activeScoreSelection || !activeSection) return;
    const totalTicks = activeSection.bars * 96;
    const next = { ...activeScoreSelection };
    if (edge === "start") {
      next.startTick = Math.max(0, Math.min(next.endTick - 6, next.startTick + deltaSteps * 6));
    } else {
      next.endTick = Math.max(next.startTick + 6, Math.min(totalTicks, next.endTick + deltaSteps * 6));
    }
    updateScoreSelection(next);
  }
  function scoreRulerStep(event: ReactPointerEvent<HTMLDivElement>): number {
    const bounds = event.currentTarget.getBoundingClientRect();
    const totalSteps = Math.max(1, (activeSection?.bars ?? 1) * 16);
    const ratio = bounds.width ? (event.clientX - bounds.left) / bounds.width : 0;
    return Math.max(0, Math.min(totalSteps - 1, Math.floor(ratio * totalSteps)));
  }
  function handleScoreRulerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!activeSection || !activeEntries.length) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const step = scoreRulerStep(event);
    scoreDragRef.current = { anchorStep: step };
    const trackIds = activeScoreSelection?.trackIds.length
      ? activeScoreSelection.trackIds
      : activeEntries.some((entry) => entry.id === selectedTrackId)
        ? [selectedTrackId]
        : [activeEntries[0].id];
    updateScoreSelection({
      sectionId: activeSection.id,
      startTick: step * 6,
      endTick: (step + 1) * 6,
      trackIds,
    });
  }
  function handleScoreRulerPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!scoreDragRef.current || !activeSection || !activeScoreSelection) return;
    const step = scoreRulerStep(event);
    const anchor = scoreDragRef.current.anchorStep;
    updateScoreSelection({
      ...activeScoreSelection,
      startTick: Math.min(anchor, step) * 6,
      endTick: (Math.max(anchor, step) + 1) * 6,
    });
  }
  function handleScoreRulerPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    scoreDragRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* já solto */ }
  }
  function copyScoreExcerpt() {
    if (!activeSection || !activeScoreSelection?.trackIds.length) return;
    const clipboard = copyScoreSelection(activeSection, activeScoreSelection);
    if (!clipboard) return;
    setScoreClipboard(clipboard);
    const labels = clipboard.tracks.map((track) => track.label).join(", ");
    setMessage(`Trecho copiado (${scoreSelectionLabel(activeScoreSelection)} · ${labels}). Arraste a seleção para onde quer colar — inclusive em outros instrumentos — e aperte Colar ou Ctrl+V. Colar substitui o que estiver no destino e dá para desfazer.`);
    setIsError(false);
  }
  function pasteScoreExcerpt() {
    if (!activeSection || !activeScoreSelection?.trackIds.length || !scoreClipboard) return;
    stopScoreLoop();
    const sameAsSource = scoreClipboard.sourceSectionId === activeSection.id
      && scoreClipboard.sourceStartTick === activeScoreSelection.startTick
      && scoreClipboard.sourceTrackIds.join(",") === activeScoreSelection.trackIds.join(",");
    const destinationStart = sameAsSource ? activeScoreSelection.endTick : activeScoreSelection.startTick;
    if (destinationStart + scoreClipboard.durationTicks > activeSection.bars * 96) {
      setMessage(sameAsSource
        ? "O trecho copiado não cabe logo depois da seleção, até o fim da parte. Arraste a seleção para o destino ou aumente os compassos da parte."
        : "O trecho copiado não cabe inteiro a partir da seleção, até o fim da parte. Cole mais para o início ou aumente os compassos da parte.");
      setIsError(true);
      return;
    }
    const result = pasteScoreSelection(activeSection, {
      ...activeScoreSelection,
      startTick: destinationStart,
      endTick: destinationStart + scoreClipboard.durationTicks,
    }, scoreClipboard);
    if (!result.changedTrackIds.length) {
      setMessage(result.warnings.join(" ") || "Nada foi colado.");
      setIsError(true);
      return;
    }
    const nextArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => section.id === activeSection.id ? result.section : section),
    };
    applyArrangementWithHistory(nextArrangement);
    setScoreSelection(result.pastedSelection);
    const labels = result.changedTrackIds
      .map((trackId) => activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId)
      .join(", ");
    setMessage(`Trecho colado em ${labels} (${scoreSelectionLabel(result.pastedSelection)}), substituindo o que estava lá.${sameAsSource ? " Como o destino era a própria seleção, colei logo depois dela, duplicando o trecho." : ""} Ctrl+Z desfaz.${result.warnings.length ? ` ${result.warnings.join(" ")}` : ""}`);
    setIsError(false);
  }
  function deleteScoreExcerpt() {
    if (!activeSection || !activeScoreSelection?.trackIds.length) return;
    stopScoreLoop();
    const result = deleteScoreSelection(activeSection, activeScoreSelection);
    if (!result.changedTrackIds.length) {
      setMessage(result.warnings.join(" ") || "Nada foi apagado.");
      setIsError(true);
      return;
    }
    const nextArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => section.id === activeSection.id ? result.section : section),
    };
    applyArrangementWithHistory(nextArrangement);
    const labels = result.changedTrackIds
      .map((trackId) => activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId)
      .join(", ");
    setMessage(`Trecho apagado em ${labels} (${scoreSelectionLabel(activeScoreSelection)}). A seleção continua no lugar para colar ali; Ctrl+Z restaura.${result.warnings.length ? ` ${result.warnings.join(" ")}` : ""}`);
    setIsError(false);
  }
  async function playScoreExcerpt() {
    if (previewing && previewMode === "excerpt") { stopPreview(); return; }
    if (!activeSection || !activeScoreSelection?.trackIds.length) return;
    if (previewing) stopPreview();
    const sectionIndex = arrangement.sections.findIndex((section) => section.id === activeSection.id);
    try {
      setPreparingPreview(true);
      const labels = scoreSelectionEntries.map((entry) => entry.label).join(", ");
      setMessage(`Tocando o trecho em loop (${scoreSelectionLabel(activeScoreSelection)} · ${labels}), sincronizado no mesmo tempo. Aperte “Parar loop” para sair; o play da música inteira continua na barra superior.`);
      setIsError(false);
      const stop = await startSongArrangementPreview({
        arrangement: normalizeSongArrangement(arrangement),
        bpm,
        sourceMode,
        loopMode: "none",
        onlyTrackIds: [...activeScoreSelection.trackIds],
        excerpt: {
          sectionIndex,
          startTick: activeScoreSelection.startTick,
          endTick: activeScoreSelection.endTick,
        },
        onPosition: (nextSectionIndex, step, bar) => {
          setPreviewSection(nextSectionIndex);
          setPreviewStep(step);
          setPreviewBar(bar ?? -1);
          if (nextSectionIndex < 0) {
            stopPreviewRef.current = null;
            setPreviewing(false);
            setPreviewMode(null);
          }
        },
      });
      stopPreviewRef.current = stop;
      setPreviewing(true);
      setPreviewMode("excerpt");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível tocar o trecho selecionado.");
      setIsError(true);
    } finally {
      setPreparingPreview(false);
    }
  }

  // ---- Biblioteca local de trechos e padrões (neste aparelho) ----
  function updateLibraryItems(next: LibraryItem[]) {
    setLibraryItems(next);
    if (!saveStudioLibrary(next)) {
      setMessage("Não consegui gravar a biblioteca neste aparelho (armazenamento local bloqueado ou cheio). Nada foi enviado ao servidor.");
      setIsError(true);
      return false;
    }
    return true;
  }
  function openLibrarySave(kind: "trecho" | "padrao") {
    if (kind === "trecho") {
      if (!activeSection || !activeScoreSelection?.trackIds.length) return;
      const labels = scoreSelectionEntries.map((entry) => entry.label).join(" + ");
      const steps = (activeScoreSelection.endTick - activeScoreSelection.startTick) / 6;
      setLibrarySaveName(`${labels} · ${steps} passos`);
    } else {
      if (!currentTrack) return;
      setLibrarySaveName(`${selectedLabel} · ${currentTrack.beatSteps} passos`);
    }
    setLibrarySave({ kind });
  }
  function confirmLibrarySave() {
    const name = librarySaveName.trim();
    if (!librarySave || !name) return;
    let item: LibraryItem | null = null;
    if (librarySave.kind === "trecho") {
      if (!activeSection || !activeScoreSelection?.trackIds.length) return;
      const excerpt = copyScoreSelection(activeSection, activeScoreSelection);
      if (!excerpt) return;
      const firstTrack = activeSection.tracks[activeScoreSelection.trackIds[0]];
      item = {
        id: libraryItemId(),
        kind: "trecho",
        name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        bpm,
        timeSignature: firstTrack?.composition.timeSignature ?? "4/4",
        keySignature: firstTrack?.composition.keySignature ?? "C",
        excerpt,
      };
    } else {
      if (!currentTrack) return;
      item = {
        id: libraryItemId(),
        kind: "padrao",
        name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        bpm,
        timeSignature: currentTrack.composition.timeSignature ?? "4/4",
        keySignature: currentTrack.composition.keySignature ?? "C",
        pattern: patternFromTrack(currentTrack, selectedLabel),
      };
    }
    if (updateLibraryItems([item, ...libraryItems])) {
      setMessage(item.kind === "trecho"
        ? `Trecho “${item.name}” salvo na biblioteca deste aparelho (${libraryItemInstruments(item)} · ${libraryItemSizeLabel(item)}). Sem banda nem armazenamento do servidor.`
        : `Padrão “${item.name}” salvo na biblioteca deste aparelho (${libraryItemSizeLabel(item)}). Sem banda nem armazenamento do servidor.`);
      setIsError(false);
    }
    setLibrarySave(null);
    setLibraryOpen(true);
  }
  async function previewLibraryItem(item: LibraryItem) {
    if (previewing && previewMode === "library" && libraryPreviewId === item.id) {
      stopPreview();
      return;
    }
    if (previewing) stopPreview();
    const built = libraryItemArrangement(item);
    try {
      setPreparingPreview(true);
      const stop = await startSongArrangementPreview({
        arrangement: normalizeSongArrangement(built.arrangement),
        bpm: item.bpm,
        sourceMode,
        loopMode: "none",
        onlyTrackIds: built.trackIds,
        excerpt: { sectionIndex: 0, startTick: 0, endTick: built.durationTicks },
        onPosition: (sectionIndex, step, bar) => {
          if (sectionIndex < 0) {
            stopPreviewRef.current = null;
            setPreviewing(false);
            setPreviewMode(null);
            setLibraryPreviewId(null);
            setPreviewStep(-1);
            setPreviewBar(-1);
            return;
          }
          setPreviewStep(step);
          setPreviewBar(bar ?? -1);
        },
      });
      stopPreviewRef.current = stop;
      setPreviewing(true);
      setPreviewMode("library");
      setLibraryPreviewId(item.id);
      setMessage(`Ouvindo “${item.name}” em loop (${libraryItemInstruments(item)} · ${libraryItemSizeLabel(item)} · ${item.bpm} BPM), sem sair do editor.`);
      setIsError(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível ouvir o item da biblioteca.");
      setIsError(true);
    } finally {
      setPreparingPreview(false);
    }
  }
  function insertLibraryItem(item: LibraryItem) {
    if (!activeSection) return;
    stopPreview();
    if (item.kind === "padrao" && item.pattern) {
      const pattern = item.pattern;
      const targetEntry = currentTrack && selectedVoice === pattern.voice
        ? activeEntries.find((entry) => entry.id === selectedTrackId)
        : activeEntries.find((entry) => entry.voice === pattern.voice);
      if (!targetEntry) {
        const instrumentName = instruments.find((entry) => entry.id === pattern.voice)?.name ?? pattern.voice;
        setMessage(`O padrão “${item.name}” é de ${instrumentName}, que ainda não está nesta parte. Adicione ${instrumentName} à parte (botão ＋ em Instrumentos) e carregue de novo — nada foi alterado.`);
        setIsError(true);
        return;
      }
      const nextTrack = applyPatternToTrack(targetEntry.track, pattern);
      const nextArrangement = {
        ...arrangement,
        sections: arrangement.sections.map((section) => section.id === activeSection.id
          ? { ...section, tracks: { ...section.tracks, [targetEntry.id]: nextTrack } }
          : section),
      };
      if (!applyArrangementWithHistory(nextArrangement)) {
        setMessage(`O editor de batidas de ${targetEntry.label} já está com o padrão “${item.name}”.`);
        setIsError(false);
        setLibraryOpen(false);
        return;
      }
      if (beatExcerpt?.trackId === targetEntry.id) setBeatExcerpt(null);
      setSelectedTrackId(targetEntry.id);
      setSelectedSlotId(nextTrack.soundSlots[0]?.id ?? "sound-1");
      setEditorTab("grade");
      setLibraryOpen(false);
      const staffWritten = targetEntry.voice === "timbau" && hasTimbauStaff(targetEntry.track.composition);
      setMessage(`Padrão “${item.name}” carregado no editor de batidas de ${targetEntry.label} (${pattern.beatSteps} passos), substituindo os toques anteriores. Ctrl+Z desfaz.${staffWritten ? " Atenção: a pauta do Timbau está escrita e continua assumindo o som — use “Transpor pra pauta” para o padrão virar notação, ou limpe a pauta para a grade voltar a soar." : ""}`);
      setIsError(false);
      return;
    }
    if (!item.excerpt) return;
    const excerpt = item.excerpt;
    const destinationTrackIds = activeScoreSelection?.trackIds.length
      ? activeScoreSelection.trackIds
      : excerpt.tracks.map((track) => track.trackId).filter((trackId) => activeSection.tracks[trackId]);
    const trackIds = destinationTrackIds.length
      ? destinationTrackIds
      : currentTrack ? [selectedTrackId] : activeEntries.length ? [activeEntries[0].id] : [];
    if (!trackIds.length) {
      setMessage("Esta parte ainda não tem instrumentos para receber o trecho. Adicione um naipe e tente de novo.");
      setIsError(true);
      return;
    }
    const startTick = activeScoreSelection?.trackIds.length ? activeScoreSelection.startTick : 0;
    if (startTick + excerpt.durationTicks > activeSection.bars * 96) {
      setMessage(`O trecho “${item.name}” (${excerpt.durationTicks / 6} passos) não cabe inteiro a partir da seleção, até o fim da parte. Arraste a seleção mais para o início ou aumente os compassos da parte — nada foi alterado.`);
      setIsError(true);
      return;
    }
    const result = pasteScoreSelection(activeSection, {
      sectionId: activeSection.id,
      startTick,
      endTick: startTick + excerpt.durationTicks,
      trackIds,
    }, excerpt);
    if (!result.changedTrackIds.length) {
      setMessage(result.warnings.join(" ") || "Nada foi inserido.");
      setIsError(true);
      return;
    }
    const nextArrangement = {
      ...arrangement,
      sections: arrangement.sections.map((section) => section.id === activeSection.id ? result.section : section),
    };
    applyArrangementWithHistory(nextArrangement);
    setScoreSelection(result.pastedSelection);
    setEditorTab("pauta");
    setLibraryOpen(false);
    const labels = result.changedTrackIds
      .map((trackId) => activeEntries.find((entry) => entry.id === trackId)?.label ?? trackId)
      .join(", ");
    setMessage(`Trecho “${item.name}” inserido em ${labels} (${scoreSelectionLabel(result.pastedSelection)}), substituindo o que estava lá. Ctrl+Z desfaz.${result.warnings.length ? ` ${result.warnings.join(" ")}` : ""}`);
    setIsError(false);
  }
  function sendLibraryItemToPerson(item: LibraryItem) {
    stopPreview();
    setLibraryOpen(false);
    const built = libraryItemArrangement(item);
    void openShareStudy({ title: item.name, bpm: item.bpm, arrangement: built.arrangement });
  }
  function sendLibraryItemPrivate(item: LibraryItem) {
    if (!canUseAdminDestinations) return;
    stopPreview();
    const built = libraryItemArrangement(item);
    const firstTrackId = built.trackIds[0];
    const firstVoice = voiceFromTrackId(firstTrackId) ?? "surdo";
    const multiNote = built.trackIds.length > 1
      ? " O envio privado leva o instrumento selecionado; para mandar todos juntos, use “Enviar para uma pessoa” na biblioteca."
      : "";
    if (destination === "private") {
      applyArrangementWithHistory(built.arrangement);
      setTitle(item.name);
      setBpm(item.bpm);
      setActiveSectionId("parte-biblioteca");
      setSelectedTrackId(firstTrackId);
      setSelectedSlotId("sound-1");
      setScoreSelection(null);
      setBeatExcerpt(null);
      setEditorTab("pauta");
      openRight();
      setLibraryOpen(false);
      setMessage(`“${item.name}” aberto no destino Enviar estudo privado. Escolha os alunos em Detalhes e aperte “Enviar estudo privado”.${multiNote}`);
      setIsError(false);
      return;
    }
    // Trocar de destino remonta o compositor: o item viaja pelo
    // rascunho local do destino privado, sem tocar o servidor.
    saveStudioDraft("privado", {
      title: item.name,
      bpm: item.bpm,
      arrangement: built.arrangement,
      selectedSongId: null,
      activeSectionId: "parte-biblioteca",
      selectedVoice: firstVoice,
      selectedTrackId: firstTrackId,
      selectedSlotId: "sound-1",
      editorTab: "pauta",
    });
    setLibraryOpen(false);
    onDestinationChange?.("private");
  }
  function renameLibraryItem(item: LibraryItem, name: string) {
    if (updateLibraryItems(libraryItems.map((entry) =>
      entry.id === item.id ? { ...entry, name, updatedAt: Date.now() } : entry))) {
      setMessage(`Renomeado para “${name}” na biblioteca deste aparelho.`);
      setIsError(false);
    }
  }
  function deleteLibraryItem(item: LibraryItem) {
    if (libraryPreviewId === item.id) stopPreview();
    if (updateLibraryItems(libraryItems.filter((entry) => entry.id !== item.id))) {
      setMessage(`“${item.name}” apagado da biblioteca deste aparelho. A música atual não mudou.`);
      setIsError(false);
    }
  }

  async function playPreview(mode: "individual" | "arrangement" | "selected") {
    if (previewing && previewMode === mode) { stopPreview(); return; }
    if (!arrangement.sections.length || totalBars < 1) return;
    const onlyTrackIds = mode === "individual"
      ? [selectedTrackId]
      : mode === "selected" ? selectedListenVoices : undefined;
    if (mode === "selected" && selectedListenVoices.length === 0) {
      setMessage("Selecione pelo menos um instrumento nos chips \u201cOuvir só os selecionados\u201d para tocar a seleção.");
      setIsError(true);
      return;
    }
    if (mode === "individual" && !arrangementTrackIds.includes(selectedTrackId)) {
      setMessage(`${selectedLabel} ainda não está em nenhuma parte da música. Adicione o naipe para ouvir só ele.`);
      setIsError(true);
      return;
    }
    // Nunca duas reproduções ao mesmo tempo: troca de modo para a anterior.
    if (previewing) stopPreview();
    try {
      setPreparingPreview(true);
      const missing = sourceMode !== "synth" ? outOfRangeNotes(normalizeSongArrangement(arrangement), sourceMode === "experimental") : [];
      const modeLabel = mode === "individual"
        ? `Ouvindo só ${selectedLabel}.`
        : mode === "selected"
          ? `Ouvindo só os selecionados: ${selectedListenVoices.map((trackId) => arrangementEntries.find((entry) => entry.id === trackId)?.label ?? trackId).join(", ")}.`
          : "Ouvindo o arranjo completo, com todos os instrumentos.";
      setMessage(sourceMode === "real"
        ? missing.length
          ? `${modeLabel} Gravações reais; fora da tessitura gravada ficam em silêncio, sem síntese disfarçada: ${missing.join(", ")}.`
          : `${modeLabel} Gravações reais nota a nota (baixo, guitarra e seção de metais).`
        : sourceMode === "experimental"
          ? missing.length
            ? `${modeLabel} Sons experimentais (provisórios); fora da tessitura gravada ficam em silêncio, sem síntese disfarçada: ${missing.join(", ")}.`
            : `${modeLabel} Sons experimentais (provisórios): sons do bloco + piano, teclado, madeiras, cordas e metais novos.`
          : `${modeLabel} Timbres sintéticos do estúdio.`);
      setIsError(false);
      const stop = await startSongArrangementPreview({
        arrangement: normalizeSongArrangement(arrangement),
        bpm,
        sourceMode,
        loopMode,
        onlyTrackIds,
        liveSelection: mode === "selected",
        startSectionIndex: loopMode === "section" ? Math.max(0, arrangement.sections.findIndex((section) => section.id === activeSectionId)) : 0,
        onPosition: (sectionIndex, step, bar) => {
          setPreviewSection(sectionIndex);
          setPreviewStep(step);
          setPreviewBar(bar ?? -1);
          if (sectionIndex < 0) {
            stopPreviewRef.current = null;
            setPreviewing(false);
            setPreviewMode(null);
          }
        },
      });
      stopPreviewRef.current = stop;
      setPreviewing(true);
      setPreviewMode(mode);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível reproduzir a composição.");
      setIsError(true);
    } finally {
      setPreparingPreview(false);
    }
  }

  function playFullSong() {
    return playPreview("arrangement");
  }

  function replaceComposition(next: InstrumentComposition) {
    updateTrack((track) => ({ ...track, composition: next }));
  }
  /** A grade tem som depois do 1º compasso (passos 17–32 ou mais)?
   *  Vale para pattern (percussão/melódica), timbauEvents e guiraEvents. */
  function gridHasSoundBeyondFirstBar(): boolean {
    if (!gridSlot) return false;
    if ((gridSlot.pattern ?? []).slice(cellsPerBar).some((value) => value > 0)) return true;
    const ticksBeyond = cellsPerBar * ticksPerCell;
    if ((gridSlot.timbauEvents ?? []).slice(ticksBeyond).some((value) => value > 0)) return true;
    if ((gridSlot.guiraEvents ?? []).slice(ticksBeyond).some((value) => value > 0)) return true;
    return false;
  }
  /** Rótulo da duração guardada na pauta, igual ao do select "Duração". */
  function staffDurationLabel(cells: number): string {
    const labels: Record<number, string> = subdivision === 32
      ? { 1: "Fusa", 2: "Semicolcheia", 3: "Semicolcheia pontuada", 4: "Colcheia", 6: "Colcheia pontuada", 8: "Semínima", 12: "Semínima pontuada", 16: "Mínima", 24: "Mínima pontuada", 32: "Semibreve" }
      : { 1: "Semicolcheia", 2: "Colcheia", 3: "Colcheia pontuada", 4: "Semínima", 6: "Semínima pontuada", 8: "Mínima", 12: "Mínima pontuada", 16: "Semibreve" };
    const unit = subdivision === 32 ? "células" : "passos";
    const single = subdivision === 32 ? "célula" : "passo";
    return `${labels[cells] ?? `${cells} ${unit}`} (${cells} ${cells === 1 ? single : unit})`;
  }
  /** Notas da pauta de percussão que a reconstrução a partir da grade
   *  apagaria ou mudaria (altura ou duração diferente do que a grade gera). */
  function lostPercussionStaffNotes(current: InstrumentComposition, nextNotes: string[], nextDurations: number[]): string[] {
    const lost: string[] = [];
    for (let index = 0; index < cellsPerBar; index++) {
      const note = current.notes[index];
      if (!note) continue;
      if (nextNotes[index] !== note || (nextDurations[index] ?? 1) !== (current.durations[index] ?? 1)) {
        lost.push(`passo ${index + 1}: ${note} (${staffDurationLabel(current.durations[index] ?? 1)})`);
      }
    }
    return lost;
  }
  /** Timbau: a primeira nota da pauta também avisa do 2º compasso mudo
   *  (o Timbau escreve via onReplaceComposition, não via applyWritingToStep). */
  function replaceCompositionWithFirstNoteWarning(next: InstrumentComposition) {
    if (studyMode && selectedVoice === "timbau" && currentTrack
      && !hasTimbauStaff(currentTrack.composition) && hasTimbauStaff(next)
      && gridHasSoundBeyondFirstBar()) {
      setMessage(`Primeira nota na pauta de ${selectedLabel}: a pauta passa a soar no play e a grade fica muda — os toques dos passos ${cellsPerBar + 1}–${currentTrack.beatSteps} continuam na grade, mas sem som, até a pauta ser limpa.`);
      setIsError(false);
    }
    replaceComposition(next);
  }

  const notationSelection = activeScoreSelection?.trackIds.includes(selectedTrackId)
    ? activeScoreSelection
    : null;
  const notationTick = notationSelection
    ? notationSelection.startTick
    : selectedVoice === "timbau"
      ? Math.max(0, selectedStep) * ticksPerCell
      : (selectedStep % cellsPerBar) * ticksPerCell;
  const notationRangeTicks = notationSelection
    ? Math.max(6, notationSelection.endTick - notationSelection.startTick)
    : 96;
  const notationPositionLabel = `${selectedLabel} · compasso ${Math.floor(notationTick / 96) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${Math.floor((notationTick % 96) / ticksPerCell) + 1}${notationSelection ? ` · trecho de ${notationRangeTicks / ticksPerCell} ${subdivision === 32 ? "células" : "passos"}` : ""}`;

  function updateNotationMarks(update: (marks: NotationMark[]) => NotationMark[]) {
    updateTrack((track) => ({
      ...track,
      composition: normalizeComposition({
        ...track.composition,
        notationMarks: normalizeNotationMarks(update(track.composition.notationMarks ?? [])),
      }),
    }));
  }

  function toggleNotationMark(input: NotationMarkInput) {
    if (!currentTrack) return;
    let tick = notationTick;
    if (["repeat-end", "repeat-both", "barline-final"].includes(input.value) && tick === 0) tick = 96;
    const staff = selectedVoice === "timbau" ? "percussion" as const : input.staff;
    const existing = (currentTrack.composition.notationMarks ?? []).find((mark) =>
      mark.kind === input.kind && mark.value === input.value && mark.tick === tick
      && (mark.staff ?? staff) === staff);
    if (existing) {
      updateNotationMarks((marks) => marks.filter((mark) => mark.id !== existing.id));
      setMessage(`${notationMarkLabel(existing)} removido.`);
      setIsError(false);
      return;
    }
    const mark: NotationMark = {
      id: `mark-${input.kind}-${tick}-${input.value}-${Date.now().toString(36)}`,
      kind: input.kind,
      value: input.value,
      tick,
      durationTicks: input.durationTicks,
      staff,
      text: input.text,
    };
    updateNotationMarks((marks) => {
      const replaceKinds: NotationMark["kind"][] = ["dynamic", "beam", "swing", "clef-change", "key-change", "time-change"];
      const kept = replaceKinds.includes(input.kind)
        ? marks.filter((item) => !(item.kind === input.kind && item.tick === tick && (item.staff ?? staff) === staff))
        : marks;
      return [...kept, mark];
    });
    setMessage(`${notationMarkLabel(mark)} aplicado em ${selectedLabel}. Fica salvo no rascunho local; nada foi enviado ao servidor.`);
    setIsError(false);
  }

  function removeNotationMark(mark: NotationMark) {
    updateNotationMarks((marks) => marks.filter((item) => item.id !== mark.id));
    setMessage(`${notationMarkLabel(mark)} removido.`);
    setIsError(false);
  }

  function writeRest(step: number, staff: "treble" | "bass" | "percussion") {
    if (studyMode && currentTrack && !hasWrittenStaff(currentTrack.composition) && gridHasSoundBeyondFirstBar()) {
      setMessage(`Primeira marca na pauta de ${selectedLabel}: a pauta passa a soar no play e a grade fica muda — os toques dos passos ${cellsPerBar + 1}–${currentTrack.beatSteps} continuam na grade, mas sem som, até a pauta ser limpa.`);
      setIsError(false);
    }
    const tick = (step % cellsPerBar) * ticksPerCell;
    const durationTicks = writingDurationTicks(writingTool);
    updateNotationMarks((marks) => [
      ...marks.filter((mark) => !(mark.kind === "rest" && mark.tick === tick && (mark.staff ?? staff) === staff)),
      {
        id: `rest-${tick}-${staff}`,
        kind: "rest" as const,
        value: "rest",
        tick,
        durationTicks,
        staff,
      },
    ]);
  }

  /** Duração da barra de escrita, em células da grade/pauta do naipe
   *  (1 = fusa em 32, 2 = semicolcheia, 3 = semicolcheia pontuada…).
   *  A semicolcheia pontuada (3 células) não passa por
   *  `writingDurationSteps` — ele arredonda 1,5 passo para 2. */
  function writingDurationCells(tool: WritingTool = writingTool): number {
    if (tool.triplet) return Math.max(1, tool.durationSteps) * cellsPerStep;
    if (tool.dotted && tool.durationSteps === 1 && subdivision === 32) return 3;
    // Fusa (0,5 passo): 1 célula em 32. Sem este caso, o `Math.max(1, …)`
    // abaixo arredondaria para 1 passo = 2 células e a fusa da barra de
    // escrita sairia como semicolcheia.
    if (tool.durationSteps === 0.5) return 1;
    return Math.max(1, writingDurationSteps(tool)) * cellsPerStep;
  }

  function applyWritingToStep(step: number, staff: "treble" | "bass" | "percussion") {
    if (!currentTrack || selectedVoice === "timbau") return;
    const index = step % cellsPerBar;
    // Primeira nota na pauta de um estudo com som no 2º compasso: a pauta
    // passa a soar e a grade fica muda — avisar antes, porque os toques
    // dos passos 17–32 somem do som (não são apagados). O `currentTrack`
    // aqui ainda é o da renderização anterior ao clique, então o teste
    // "pauta vazia" vale para o momento antes desta nota.
    if (studyMode && !hasWrittenStaff(currentTrack.composition) && gridHasSoundBeyondFirstBar()) {
      setMessage(`Primeira nota na pauta de ${selectedLabel}: a pauta passa a soar no play e a grade fica muda — os toques dos passos ${cellsPerBar + 1}–${currentTrack.beatSteps} continuam na grade, mas sem som, até a pauta ser limpa.`);
      setIsError(false);
    }
    const durationSteps = writingDurationCells();
    updateTrack((track) => {
      const comp = { ...track.composition };
      const inBass = staff === "bass";
      const durations = [...(inBass ? comp.bassDurations : comp.durations)];
      durations[index] = durationSteps;
      if (inBass) comp.bassDurations = durations; else comp.durations = durations;
      const ties = [...(inBass ? comp.bassTies : comp.ties)];
      ties[index] = writingTool.tie;
      if (inBass) comp.bassTies = ties; else comp.ties = ties;
      comp.notationMarks = normalizeNotationMarks((comp.notationMarks ?? []).filter((mark) =>
        !(mark.kind === "rest" && mark.tick === index * ticksPerCell && (mark.staff ?? staff) === staff)));
      return { ...track, composition: normalizeComposition(comp) };
    });
  }

  function applyWritingTool(next: WritingTool) {
    setWritingTool(next);
    if (!currentTrack) return;
    if (selectedVoice === "timbau") {
      if (next.rest) setTimbauBrushSound("rest");
      else if (timbauBrushSound === "rest") setTimbauBrushSound("open");
      if (next.tie !== writingTool.tie) {
        const tick = Math.max(0, selectedStep) * ticksPerCell;
        updateTrack((track) => {
          const notes = [...(track.composition.timbauStaff ?? [])];
          const index = notes.findIndex((note) => note.tick === tick && note.sound !== "rest");
          if (index < 0) return track;
          const note = notes[index];
          const followingIndex = notes.findIndex((item) =>
            item.tick === note.tick + note.durationTicks && item.sound === note.sound);
          if (followingIndex < 0) return track;
          notes[index] = { ...note, tieStart: next.tie || undefined };
          notes[followingIndex] = { ...notes[followingIndex], tieStop: next.tie || undefined };
          return {
            ...track,
            composition: normalizeComposition({ ...track.composition, timbauStaff: notes }),
          };
        });
      }
      return;
    }
    const step = selectedStep % cellsPerBar;
    const comp = currentTrack.composition;
    const inBass = Boolean(comp.bassNotes[step]) && !comp.notes[step];
    const staff = isPercussion ? "percussion" as const : inBass ? "bass" as const : "treble" as const;
    if (next.rest && !writingTool.rest) {
      updateComposition(inBass ? "bassNotes" : "notes", step, "");
      const tick = step * ticksPerCell;
      const durationTicks = writingDurationTicks(next);
      updateNotationMarks((marks) => [
        ...marks.filter((mark) => !(mark.kind === "rest" && mark.tick === tick && (mark.staff ?? staff) === staff)),
        { id: `rest-${tick}-${staff}`, kind: "rest" as const, value: "rest", tick, durationTicks, staff },
      ]);
      return;
    }
    if (!next.rest && writingTool.rest) {
      updateNotationMarks((marks) => marks.filter((mark) =>
        !(mark.kind === "rest" && mark.tick === step * ticksPerCell && (mark.staff ?? staff) === staff)));
    }
    if (next.triplet !== writingTool.triplet) {
      const tick = step * ticksPerCell;
      if (next.triplet) {
        updateNotationMarks((marks) => [
          ...marks.filter((mark) => !(mark.kind === "triplet" && mark.tick === tick)),
          {
            id: `triplet-${tick}-${staff}`,
            kind: "triplet" as const,
            value: "triplet",
            tick,
            durationTicks: next.durationSteps * 12,
            staff,
          },
        ]);
      } else {
        updateNotationMarks((marks) => marks.filter((mark) =>
          !(mark.kind === "triplet" && mark.tick === tick)));
      }
    }
    const note = inBass ? comp.bassNotes[step] : comp.notes[step];
    if (note) {
      const durationSteps = writingDurationCells(next);
      updateComposition(inBass ? "bassDurations" : "durations", step, durationSteps);
      if (next.tie !== writingTool.tie) {
        updateComposition(inBass ? "bassTies" : "ties", step, next.tie);
      }
      if (next.accidental !== writingTool.accidental) {
        const match = /^([A-G])([#b]{0,2})(-?\d{1,2})$/i.exec(note);
        if (match) {
          const accidentalText = next.accidental === "sharp" ? "#"
            : next.accidental === "flat" ? "b"
            : next.accidental === "doubleSharp" ? "##"
            : next.accidental === "doubleFlat" ? "bb" : "";
          updateComposition(inBass ? "bassNotes" : "notes", step, `${match[1].toUpperCase()}${accidentalText}${match[3]}`);
        }
      }
    }
  }

  function auditionWrittenNote(step: number, note: string, staff: "treble" | "bass" | "percussion") {
    if (!currentTrack || selectedVoice === "timbau" || !note) return;
    const comp = currentTrack.composition;
    const index = step % cellsPerBar;
    const inBass = staff === "bass";
    void auditionStaffNote({
      voice: selectedVoice,
      note,
      durationSteps: (inBass ? comp.bassDurations : comp.durations)[index] ?? writingDurationCells(),
      subdivision,
      dynamic: (inBass ? comp.bassDynamics : comp.dynamics)[index] ?? 3,
      technique: (inBass ? comp.bassTechniques : comp.techniques)[index] ?? "none",
      sourceMode,
      soundSlots: currentTrack.soundSlots,
    }).catch(() => {});
  }

  function openNotationPalettes() {
    openLeftPanel("simbolos");
  }

  function describePreservedNote(note: PreservedStaffNote): string {
    if (note.kind === "timbau") {
      const item = note.note;
      const sound = item.sound === "rest" ? "pausa" : item.sound;
      const bar = Math.floor(item.tick / 96) + 1;
      const stepInBar = Math.floor((item.tick % 96) / ticksPerCell) + 1;
      const tie = item.tieStart || item.tieStop ? ", com ligadura" : "";
      return `${sound} (${timbauStaffDurationLabel(item.durationTicks)}${tie}) no compasso ${bar}, ${subdivision === 32 ? "célula" : "passo"} ${stepInBar}`;
    }
    const item = note.note;
    const reason = item.reason === "long"
      ? `nota longa de ${item.durationSteps} ${subdivision === 32 ? "células" : "passos"}`
      : item.reason === "tie"
        ? "nota com ligadura"
        : item.reason === "triplet"
          ? "nota em tercina"
          : item.reason === "edge"
            ? "nota de 2 células no fim do trecho (a figura não cabe)"
            : item.reason === "noFigure"
              ? `nota de ${item.durationSteps} células sem figura na grade`
              : "nota coberta pela continuação da nota anterior";
    const staffText = item.staff === "bass" ? " (pauta de baixo)" : item.staff === "treble" ? " (pauta de cima)" : "";
    return `${item.pitch} (${reason}) no ${subdivision === 32 ? "célula" : "passo"} ${item.step + 1}${staffText}`;
  }

  /** Manda o trecho selecionado da pauta do Timbau ao editor de
   *  batidas da MESMA instância. O que a grade não representa fica
   *  preservado na pauta e é avisado — nada some calado. */
  function sendStaffExcerptToBeatEditor(selection: { startTick: number; steps: BeatSteps; staff?: "treble" | "bass" }) {
    if (!activeSection || !currentTrack) return;
    if (selectedVoice !== "timbau") {
      // Percussão genérica + Guira: a pauta tem 1 compasso repetindo,
      // então o trecho é sempre o compasso, do passo 1.
      if (isPercussion) {
        sendGenericStaffExcerptToBeatEditor(selection.steps);
        return;
      }
      // Vozes melódicas (Parte 2): a conversão é por pentagrama.
      sendMelodicStaffExcerptToBeatEditor(selection.steps, selection.staff ?? "treble");
      return;
    }
    const startTick = Math.max(0, Math.floor(selection.startTick / ticksPerCell) * ticksPerCell);
    const steps = normalizeBeatSteps(selection.steps);
    const endTick = startTick + steps * ticksPerCell;
    const warnings: string[] = [];
    let composition = normalizeComposition(currentTrack.composition);
    if (!hasTimbauStaff(composition)) {
      // Quem soa é a grade: materializa a pauta a partir dela,
      // repetida até cobrir o trecho, para a volta não apagar o
      // que está fora do trecho.
      const master = currentTrack.soundSlots.find((slot) => slot.id === "sound-1") ?? currentTrack.soundSlots[0];
      const cells = Array.from({ length: currentTrack.beatSteps }, (_, index) => master ? timbauCellEvent(master, index) : 0);
      const barsNeeded = Math.max(1, Math.ceil(endTick / 96));
      const notes: TimbauStaffNote[] = [];
      for (let bar = 0; bar < barsNeeded; bar++) {
        const offset = bar * 96;
        const barCells = Array.from({ length: cellsPerBar }, (_, index) => cells[(bar * cellsPerBar + index) % currentTrack.beatSteps] ?? 0);
        notes.push(...timbauStaffFromGridCells(barCells, offset, ticksPerCell));
      }
      composition = normalizeComposition({
        ...composition,
        notes: Array(16).fill(""),
        durations: Array(16).fill(1),
        timbauStaff: notes,
        timbauStaffBars: barsNeeded,
        trebleClef: "percussion",
      });
      warnings.push("A pauta estava vazia e quem soava era a grade: a pauta foi montada a partir da grade (repetida) e agora é ela que soa.");
    }
    const { cells, unrepresented } = timbauGridCellsFromStaff(composition.timbauStaff, steps, startTick, subdivision);
    const { timbauEvents, timbauDurations } = timbauEventsFromCells(cells, subdivision);
    const barsNeeded = Math.max(timbauStaffBars(composition), Math.ceil(endTick / 96));
    setArrangement((previous) => ({
      ...previous,
      sections: previous.sections.map((section) => {
        if (section.id !== activeSection.id) return section;
        const track = section.tracks[selectedTrackId];
        if (!track) return section;
        return {
          ...section,
          bars: Math.max(section.bars, Math.ceil(endTick / 96)),
          tracks: {
            ...section.tracks,
            [selectedTrackId]: {
              ...track,
              beatSteps: steps,
              composition: normalizeComposition({ ...composition, timbauStaffBars: barsNeeded }),
              soundSlots: track.soundSlots.map((slot) => {
                const resized = resizeSlotToSteps(slot, steps, subdivision);
                if (slot.id !== "sound-1") return resized;
                return {
                  ...resized,
                  pattern: [...cells],
                  scrapeSteps: cells.map((event) => isTimbauTripletEvent(event) ? 3 : 0),
                  timbauEvents,
                  timbauDurations,
                };
              }),
            },
          },
        };
      }),
    }));
    setBeatExcerpt({
      sectionId: activeSection.id,
      trackId: selectedTrackId,
      startTick,
      steps,
      preserved: unrepresented.map((note): PreservedStaffNote => ({ kind: "timbau", note })),
      warnings,
      sentPattern: [...cells],
      sentScrapeSteps: cells.map((event) => isTimbauTripletEvent(event) ? 3 : 0),
    });
    setStaffSelection({ startTick, steps });
    setEditorTab("grade");
    const barStart = Math.floor(startTick / 96) + 1;
    setMessage(unrepresented.length
      ? `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} de ${selectedLabel} (a partir do compasso ${barStart}) carregado no editor de batidas. ${unrepresented.length} nota(s) que a grade não representa ficaram preservadas na pauta e continuam soando — veja o aviso no editor.`
      : `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} de ${selectedLabel} (a partir do compasso ${barStart}) carregado no editor de batidas. Edite com o painel e use “Transpor pra pauta” para devolver só este trecho.`);
    setIsError(false);
  }

  /** Manda a pauta de percussão genérica (ou Guira) ao editor de
   *  batidas da MESMA instância. A pauta tem 1 compasso repetindo,
   *  então o trecho é sempre o compasso inteiro (startTick 0, steps =
   *  tamanho da grade). O que a grade não representa fica preservado
   *  na pauta e é avisado — nada some calado. */
  function sendGenericStaffExcerptToBeatEditor(stepsInput: BeatSteps) {
    if (!activeSection || !currentTrack || !gridSlot) return;
    const steps = normalizeBeatSteps(stepsInput);
    const startTick = 0;
    const warnings: string[] = [];
    let composition = normalizeComposition(currentTrack.composition);
    if (!hasWrittenStaff(composition)) {
      // Quem soa é a grade: materializa a pauta a partir dela (1º
      // compasso), para a volta não apagar o que está fora do trecho.
      const bar = genericPercussionBarFromGrid(selectedVoice, gridSlot, 0, subdivision);
      const laterDiffering = gridLaterBarsDifferingSteps(gridSlot, currentTrack.beatSteps, subdivision);
      composition = normalizeComposition({
        ...composition,
        notes: bar.notes,
        durations: bar.durations,
        dynamics: bar.dynamics,
        notationMarks: [
          ...(composition.notationMarks ?? []).filter((mark) => mark.kind !== "triplet"),
          ...bar.marks,
        ],
        trebleClef: "percussion",
      });
      warnings.push("A pauta estava vazia e quem soava era a grade: a pauta foi montada a partir da grade (1º compasso) e agora é ela que soa.");
      if (laterDiffering.length > 0) {
        warnings.push(`Os compassos 2+ da grade diferiam do 1º (passos ${laterDiffering.join(", ")}) e foram substituídos pela repetição do 1º compasso — a pauta repete um só compasso. Dá para desfazer com Ctrl+Z.`);
      }
    }
    const { pattern, scrapeSteps, guiraEvents, guiraDurations, unrepresented } =
      genericStaffGridCellsFromStaff(composition, selectedVoice, steps, subdivision);
    const isGuira = selectedVoice === "guira";
    setArrangement((previous) => ({
      ...previous,
      sections: previous.sections.map((section) => {
        if (section.id !== activeSection.id) return section;
        const track = section.tracks[selectedTrackId];
        if (!track) return section;
        return {
          ...section,
          tracks: {
            ...section.tracks,
            [selectedTrackId]: {
              ...track,
              beatSteps: steps,
              composition,
              soundSlots: track.soundSlots.map((slot) => {
                const resized = resizeSlotToSteps(slot, steps, subdivision);
                if (slot.id !== gridSlot.id) return resized;
                return {
                  ...resized,
                  pattern: [...pattern],
                  scrapeSteps: [...scrapeSteps],
                  ...(isGuira ? { guiraEvents: [...guiraEvents], guiraDurations: [...guiraDurations] } : {}),
                };
              }),
            },
          },
        };
      }),
    }));
    setBeatExcerpt({
      sectionId: activeSection.id,
      trackId: selectedTrackId,
      startTick,
      steps,
      preserved: unrepresented.map((note): PreservedStaffNote => ({ kind: "generic", note })),
      warnings,
      sentPattern: [...pattern],
      sentScrapeSteps: [...scrapeSteps],
    });
    setStaffSelection({ startTick, steps });
    setEditorTab("grade");
    setMessage(unrepresented.length
      ? `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} de ${selectedLabel} carregado no editor de batidas. ${unrepresented.length} nota(s) que a grade não representa ficaram preservadas na pauta e continuam soando — veja o aviso no editor.`
      : `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} de ${selectedLabel} carregado no editor de batidas. Edite na grade e use “Transpor pra pauta” para devolver só este trecho.`);
    setIsError(false);
  }

  /** Manda um pentagrama da pauta melódica ao editor de batidas da
   *  MESMA instância. SÓ O RITMO vai para a grade; a altura fica na
   *  pauta. A pauta tem 1 compasso repetindo, então o trecho é sempre
   *  o compasso inteiro (startTick 0, steps = tamanho da grade). O
   *  que a grade não representa fica preservado na pauta e é avisado
   *  — nada some calado. Acordes e batida base ficam fora. */
  function sendMelodicStaffExcerptToBeatEditor(stepsInput: BeatSteps, staff: "treble" | "bass") {
    if (!activeSection || !currentTrack || !gridSlot) return;
    const steps = normalizeBeatSteps(stepsInput);
    const startTick = 0;
    const staffLabel = staff === "bass" ? "pauta de baixo" : "pauta de cima";
    const notesKey = staff === "bass" ? "bassNotes" : "notes";
    const warnings: string[] = [];
    let composition = normalizeComposition(currentTrack.composition);
    if (!(composition[notesKey] ?? []).some((note) => note?.trim())) {
      // O pentagrama estava vazio e quem soava era a grade:
      // materializa a pauta a partir dela (1º compasso), com a altura
      // de referência do naipe — a grade não tem altura para inventar
      // melodia, e a nota nova soa na altura que a grade já tocava.
      const referencePitch = slotReferencePitch(gridSlot);
      const bar = melodicBarFromGrid(gridSlot, referencePitch, subdivision);
      const laterDiffering = gridLaterBarsDifferingSteps(gridSlot, currentTrack.beatSteps, subdivision);
      composition = normalizeComposition({
        ...composition,
        ...(staff === "bass"
          ? { bassNotes: bar.notes, bassDurations: bar.durations, bassDynamics: bar.dynamics }
          : { notes: bar.notes, durations: bar.durations, dynamics: bar.dynamics }),
      });
      warnings.push(`A ${staffLabel} estava vazia e quem soava era a grade: a pauta foi montada a partir da grade (1º compasso) com a altura de referência do naipe (${referencePitch}) e agora é ela que soa.`);
      if (laterDiffering.length > 0) {
        warnings.push(`Os compassos 2+ da grade diferiam do 1º (passos ${laterDiffering.join(", ")}) e foram substituídos pela repetição do 1º compasso — a pauta repete um só compasso. Dá para desfazer com Ctrl+Z.`);
      }
    }
    const { pattern, scrapeSteps, unrepresented } =
      melodicStaffGridCellsFromStaff(composition, staff, steps, subdivision);
    setArrangement((previous) => ({
      ...previous,
      sections: previous.sections.map((section) => {
        if (section.id !== activeSection.id) return section;
        const track = section.tracks[selectedTrackId];
        if (!track) return section;
        return {
          ...section,
          tracks: {
            ...section.tracks,
            [selectedTrackId]: {
              ...track,
              beatSteps: steps,
              composition,
              soundSlots: track.soundSlots.map((slot) => {
                const resized = resizeSlotToSteps(slot, steps, subdivision);
                if (slot.id !== gridSlot.id) return resized;
                return {
                  ...resized,
                  pattern: [...pattern],
                  scrapeSteps: [...scrapeSteps],
                };
              }),
            },
          },
        };
      }),
    }));
    setBeatExcerpt({
      sectionId: activeSection.id,
      trackId: selectedTrackId,
      startTick,
      steps,
      staff,
      preserved: unrepresented.map((note): PreservedStaffNote => ({ kind: "generic", note })),
      warnings,
      sentPattern: [...pattern],
      sentScrapeSteps: [...scrapeSteps],
    });
    setStaffSelection({ startTick, steps });
    setEditorTab("grade");
    setMessage(unrepresented.length
      ? `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} da ${staffLabel} de ${selectedLabel} carregado no editor de batidas. A grade mostra só o ritmo — as alturas ficam na pauta. ${unrepresented.length} nota(s) que a grade não representa ficaram preservadas na pauta e continuam soando — veja o aviso no editor.`
      : `Trecho de ${steps} ${subdivision === 32 ? "células" : "passos"} da ${staffLabel} de ${selectedLabel} carregado no editor de batidas. A grade mostra só o ritmo — as alturas ficam na pauta. Edite na grade e use “Transpor pra pauta” para devolver só este trecho; ataques novos ganham a altura da nota escrita mais próxima na mesma pauta.`);
    setIsError(false);
  }

  /** Transpõe a grade melódica de volta à pauta, só no intervalo do
   *  trecho ativo, e recoloca as notas preservadas. A pauta repete um
   *  só compasso: o 1º compasso da grade vira a pauta; se os
   *  compassos 2+ diferirem, o site avisa e eles continuam na grade.
   *  Passos que a grade não mexeu voltam com a nota atual da pauta
   *  (altura, duração, dinâmica, ligadura e técnica). Ataques
   *  apagados apagam a nota. Ataques novos ganham a altura da nota
   *  escrita mais próxima no mesmo pentagrama (ou a altura de
   *  referência do naipe, se não houver nota escrita) — e a tela diz
   *  qual altura cada um ganhou, para ninguém achar que a grade
   *  escreveu melodia sozinha. Nota preservada vence toque novo no
   *  mesmo passo, e o site avisa. */
  function importMelodicExcerptToStaff(excerpt: BeatExcerpt) {
    if (!currentTrack || !gridSlot || !activeSection) return;
    const staff = excerpt.staff ?? "treble";
    const staffLabel = staff === "bass" ? "pauta de baixo" : "pauta de cima";
    const inBass = staff === "bass";
    const comp = currentTrack.composition;
    const staffNotes = inBass ? comp.bassNotes : comp.notes;
    const staffDurations = inBass ? comp.bassDurations : comp.durations;
    const staffDynamics = inBass ? comp.bassDynamics : comp.dynamics;
    const staffTies = inBass ? comp.bassTies : comp.ties;
    const staffTechniques = inBass ? comp.bassTechniques : comp.techniques;
    const staffTechniqueAmounts = inBass ? comp.bassTechniqueAmounts : comp.techniqueAmounts;
    const referencePitch = slotReferencePitch(gridSlot);
    const notes = [...staffNotes];
    const durations = [...staffDurations];
    const dynamics = [...staffDynamics];
    const ties = [...staffTies];
    const techniques = [...staffTechniques];
    const techniqueAmounts = [...staffTechniqueAmounts];
    // Ataques novos: só os que não existiam na pauta — a tela diz a
    // altura herdada de cada um (os que caírem sobre preservada são
    // filtrados depois, porque a preservada vence).
    const newAttacks: { step: number; pitch: string }[] = [];
    for (let step = 0; step < cellsPerBar; step++) {
      const changed = !sameGridCell(
        selectedVoice,
        gridSlot.pattern[step] ?? 0,
        gridSlot.scrapeSteps?.[step] ?? 0,
        excerpt.sentPattern[step] ?? 0,
        excerpt.sentScrapeSteps[step] ?? 0,
      );
      if (!changed) continue; // passo intocado: nota atual fica como está
      const value = gridSlot.pattern[step] ?? 0;
      const scrape = gridSlot.scrapeSteps?.[step] ?? 0;
      const hadNote = Boolean(staffNotes[step]?.trim());
      if (value <= 0) {
        // Ataque apagado na grade → apaga a nota.
        notes[step] = "";
        durations[step] = 1;
        dynamics[step] = 3;
        ties[step] = false;
        techniques[step] = "none";
        continue;
      }
      // Ataque novo (ou só com o acento mudado): a altura é a da nota
      // escrita mais próxima — a própria nota, quando ela existe.
      const pitch = nearestStaffPitch(staffNotes, step, referencePitch);
      notes[step] = pitch;
      durations[step] = scrape > 0 ? 2 : 1;
      dynamics[step] = value === 2 ? 4 : 3;
      ties[step] = hadNote ? staffTies[step] : false;
      techniques[step] = hadNote ? staffTechniques[step] : "none";
      if (!hadNote) newAttacks.push({ step, pitch });
    }
    // Notas preservadas: as do trecho (que ainda estão na pauta) mais
    // as que a pauta atual não representa (ex.: escritas na pauta
    // depois do envio). Vencem toque novo da grade no mesmo passo.
    const expected = melodicStaffGridCellsFromStaff(comp, staff, cellsPerBar, subdivision);
    const preservedByStep = new Map<number, GenericPreservedNote>();
    for (const note of expected.unrepresented) preservedByStep.set(note.step, note);
    for (const item of excerpt.preserved) {
      if (item.kind !== "generic") continue;
      if (item.note.staff !== undefined && item.note.staff !== staff) continue;
      if (!staffNotes[item.note.step]?.trim()) continue;
      if (!preservedByStep.has(item.note.step)) preservedByStep.set(item.note.step, item.note);
    }
    const preserved = [...preservedByStep.values()].sort((a, b) => a.step - b.step);
    const conflicts: GenericPreservedNote[] = [];
    for (const note of preserved) {
      const step = note.step;
      if (step < 0 || step >= cellsPerBar) continue;
      const gridChanged = !sameGridCell(
        selectedVoice,
        gridSlot.pattern[step] ?? 0,
        gridSlot.scrapeSteps?.[step] ?? 0,
        excerpt.sentPattern[step] ?? 0,
        excerpt.sentScrapeSteps[step] ?? 0,
      );
      if (!gridChanged) continue;
      if (notes[step]) conflicts.push(note);
      notes[step] = note.pitch;
      durations[step] = note.durationSteps;
      dynamics[step] = note.dynamic;
      ties[step] = note.tie;
      if (note.technique !== undefined) techniques[step] = note.technique;
      if (note.techniqueAmount !== undefined) techniqueAmounts[step] = note.techniqueAmount;
    }
    // Marcas: as tercinas vêm das preservadas; as do outro pentagrama
    // e as fora do trecho são mantidas; pausa explícita só fica onde
    // a pauta final não tem nota.
    const marks: NotationMark[] = [];
    for (const note of preserved) {
      if (note.triplet && note.tripletTick !== undefined
        && !marks.some((mark) => mark.kind === "triplet" && mark.tick === note.tripletTick)) {
        marks.push({
          id: `preserved-triplet-${note.tripletTick}`,
          kind: "triplet",
          value: "triplet",
          tick: note.tripletTick,
          durationTicks: note.tripletDurationTicks ?? 12,
          ...(note.tripletStaff ? { staff: note.tripletStaff } : {}),
        });
      }
    }
    for (const mark of comp.notationMarks ?? []) {
      const inExcerpt = mark.tick >= 0 && mark.tick < 96;
      if (!inExcerpt) {
        marks.push(mark);
        continue;
      }
      // Marca do outro pentagrama: não é deste trecho.
      if (mark.staff !== undefined && mark.staff !== staff) {
        marks.push(mark);
        continue;
      }
      if (mark.kind === "triplet") continue; // regenerada acima
      if (mark.kind === "rest") {
        const step = Math.round(mark.tick / ticksPerCell);
        if (step >= 0 && step < cellsPerBar && !notes[step]) marks.push(mark);
        continue;
      }
      marks.push(mark);
    }
    const laterDiffering = gridLaterBarsDifferingSteps(gridSlot, currentTrack.beatSteps, subdivision);
    const enteredAttacks = newAttacks.filter((attack) => !conflicts.some((note) => note.step === attack.step));
    replaceComposition(normalizeComposition({
      ...comp,
      ...(inBass
        ? { bassNotes: notes, bassDurations: durations, bassDynamics: dynamics, bassTies: ties, bassTechniques: techniques, bassTechniqueAmounts: techniqueAmounts }
        : { notes, durations, dynamics, ties, techniques, techniqueAmounts }),
      notationMarks: marks,
    }));
    setEditorTab("pauta");
    const newAttackText = enteredAttacks.length
      ? ` Ataques novos da grade ganharam a altura da nota escrita mais próxima na ${staffLabel} (a grade edita só o ritmo, não escreve melodia): ${enteredAttacks.map((attack) => `${subdivision === 32 ? "célula" : "passo"} ${attack.step + 1} → ${attack.pitch}`).join("; ")}.`
      : "";
    const conflictText = conflicts.length
      ? ` ${conflicts.length} toque(s) novo(s) da grade caía(m) em cima de nota(s) preservada(s) e não entrou(aram), para nada sumir: ${conflicts.map((note) => describePreservedNote({ kind: "generic", note })).join("; ")}. As notas preservadas continuam na pauta.`
      : "";
    const laterText = laterDiffering.length
      ? ` Os compassos 2+ da grade diferem do 1º (passos ${laterDiffering.join(", ")}) e a pauta repete um só compasso: só o 1º compasso voltou para a pauta; os toques diferentes continuam na grade e voltam a soar se a pauta for apagada.`
      : "";
    setMessage(`Trecho de ${excerpt.steps} passos devolvido à ${staffLabel} de ${selectedLabel}; o resto da pauta ficou como estava${preserved.length ? `, incluindo ${preserved.length} nota(s) preservada(s)` : ""}.${newAttackText}${conflictText}${laterText}`);
    setIsError(false);
  }

  /** Transpõe a grade de percussão genérica (ou Guira) de volta à
   *  pauta, só no intervalo do trecho ativo, e recoloca as notas
   *  preservadas. A pauta genérica repete um só compasso: o 1º
   *  compasso da grade vira a pauta; se os compassos 2+ diferirem, o
   *  site avisa e eles continuam na grade. Passos que a grade não
   *  mexeu voltam com a nota original da pauta (altura, duração e
   *  dinâmica); toques novos da grade viram notas novas (linha do
   *  meio = som natural). Nota preservada vence toque novo no mesmo
   *  passo, e o site avisa. */
  function importGenericExcerptToStaff(excerpt: BeatExcerpt) {
    if (!currentTrack || !gridSlot || !activeSection) return;
    const comp = currentTrack.composition;
    const bar = genericPercussionBarFromGrid(selectedVoice, gridSlot, 0, subdivision);
    const expected = genericStaffGridCellsFromStaff(comp, selectedVoice, cellsPerBar, subdivision);
    const notes = [...bar.notes];
    const durations = [...bar.durations];
    const dynamics = [...bar.dynamics];
    const ties = Array(cellsPerBar).fill(false);
    // Passos que a grade não mexeu voltam com a nota atual da pauta.
    for (let step = 0; step < cellsPerBar; step++) {
      if (!comp.notes[step]) continue;
      if (!sameGridCell(
        selectedVoice,
        gridSlot.pattern[step] ?? 0,
        gridSlot.scrapeSteps?.[step] ?? 0,
        excerpt.sentPattern[step] ?? 0,
        excerpt.sentScrapeSteps[step] ?? 0,
      )) continue;
      notes[step] = comp.notes[step];
      durations[step] = comp.durations[step];
      dynamics[step] = comp.dynamics[step];
      ties[step] = comp.ties[step];
    }
    // Notas preservadas: as do trecho (que ainda estão na pauta) mais
    // as que a pauta atual não representa (ex.: escritas na pauta
    // depois do envio). Vencem toque novo da grade no mesmo passo.
    const preservedByStep = new Map<number, GenericPreservedNote>();
    for (const note of expected.unrepresented) preservedByStep.set(note.step, note);
    for (const item of excerpt.preserved) {
      if (item.kind !== "generic") continue;
      if (!comp.notes[item.note.step]?.trim()) continue;
      if (!preservedByStep.has(item.note.step)) preservedByStep.set(item.note.step, item.note);
    }
    const preserved = [...preservedByStep.values()].sort((a, b) => a.step - b.step);
    const conflicts: GenericPreservedNote[] = [];
    for (const note of preserved) {
      const step = note.step;
      if (step < 0 || step >= cellsPerBar) continue;
      const gridChanged = !sameGridCell(
        selectedVoice,
        gridSlot.pattern[step] ?? 0,
        gridSlot.scrapeSteps?.[step] ?? 0,
        excerpt.sentPattern[step] ?? 0,
        excerpt.sentScrapeSteps[step] ?? 0,
      );
      if (!gridChanged) continue;
      if (bar.notes[step]) conflicts.push(note);
      notes[step] = note.pitch;
      durations[step] = note.durationSteps;
      dynamics[step] = note.dynamic;
      ties[step] = note.tie;
    }
    // Marcas: as tercinas vêm da grade (derivadas) e das preservadas;
    // as demais marcas do compasso são mantidas; pausa explícita só
    // fica onde a pauta final não tem nota.
    const marks: NotationMark[] = [...bar.marks];
    for (const note of preserved) {
      if (note.triplet && note.tripletTick !== undefined
        && !marks.some((mark) => mark.kind === "triplet" && mark.tick === note.tripletTick)) {
        marks.push({
          id: `preserved-triplet-${note.tripletTick}`,
          kind: "triplet",
          value: "triplet",
          tick: note.tripletTick,
          durationTicks: note.tripletDurationTicks ?? 12,
          ...(note.tripletStaff ? { staff: note.tripletStaff } : {}),
        });
      }
    }
    for (const mark of comp.notationMarks ?? []) {
      const inExcerpt = mark.tick >= 0 && mark.tick < 96;
      if (!inExcerpt) {
        marks.push(mark);
        continue;
      }
      if (mark.kind === "triplet") continue; // regenerada acima
      if (mark.kind === "rest") {
        const step = Math.round(mark.tick / ticksPerCell);
        if (step >= 0 && step < cellsPerBar && !notes[step]) marks.push(mark);
        continue;
      }
      marks.push(mark);
    }
    const laterDiffering = gridLaterBarsDifferingSteps(gridSlot, currentTrack.beatSteps, subdivision);
    replaceComposition(normalizeComposition({
      ...comp,
      notes,
      durations,
      dynamics,
      ties,
      notationMarks: marks,
      trebleClef: "percussion",
    }));
    setEditorTab("pauta");
    const conflictText = conflicts.length
      ? ` ${conflicts.length} toque(s) novo(s) da grade caía(m) em cima de nota(s) preservada(s) e não entrou(aram), para nada sumir: ${conflicts.map((note) => describePreservedNote({ kind: "generic", note })).join("; ")}. As notas preservadas continuam na pauta.`
      : "";
    const laterText = laterDiffering.length
      ? ` Os compassos 2+ da grade diferem do 1º (passos ${laterDiffering.join(", ")}) e a pauta repete um só compasso: só o 1º compasso voltou para a pauta; os toques diferentes continuam na grade e voltam a soar se a pauta for apagada.`
      : "";
    setMessage(`Trecho de ${excerpt.steps} passos devolvido à pauta de ${selectedLabel}; o resto da pauta ficou como estava${preserved.length ? `, incluindo ${preserved.length} nota(s) preservada(s)` : ""}.${conflictText}${laterText}`);
    setIsError(false);
  }

  // Transpõe a grade para a pauta. Com trecho ativo da mesma
  // instância, substitui só o intervalo dele e recoloca as notas
  // preservadas; sem trecho, a grade vira a pauta inteira.
  function importGridToStaff() {
    if (!currentTrack || !gridSlot || !activeSection) return;
    if (selectedVoice === "timbau") {
      const cells = Array.from({ length: currentTrack.beatSteps }, (_, index) => timbauCellEvent(gridSlot, index));
      const excerpt = beatExcerpt
        && beatExcerpt.sectionId === activeSection.id
        && beatExcerpt.trackId === selectedTrackId
        && beatExcerpt.steps === currentTrack.beatSteps
        ? beatExcerpt
        : null;
      if (excerpt) {
        const startTick = excerpt.startTick;
        const endTick = startTick + excerpt.steps * ticksPerCell;
        const generated = timbauStaffFromGridCells(cells, startTick, ticksPerCell);
        const outside = currentTrack.composition.timbauStaff.filter(
          (note) => note.tick + note.durationTicks <= startTick || note.tick >= endTick,
        );
        const preservedTimbau = excerpt.preserved
          .filter((item): item is { kind: "timbau"; note: TimbauStaffNote } => item.kind === "timbau")
          .map((item) => item.note);
        const conflicts: TimbauStaffNote[] = [];
        const keptGenerated = generated.filter((note) => {
          const collides = preservedTimbau.some(
            (kept) => note.tick < kept.tick + kept.durationTicks && kept.tick < note.tick + note.durationTicks,
          );
          if (collides) conflicts.push(note);
          return !collides;
        });
        const notes = [...outside, ...keptGenerated, ...preservedTimbau]
          .sort((a, b) => a.tick - b.tick);
        replaceComposition(normalizeComposition({
          ...currentTrack.composition,
          notes: Array(16).fill(""),
          durations: Array(16).fill(1),
          timbauStaff: notes,
          timbauStaffBars: Math.max(timbauStaffBars(currentTrack.composition), Math.ceil(endTick / 96)),
          trebleClef: "percussion",
        }));
        setEditorTab("pauta");
        setMessage(conflicts.length
          ? `Trecho devolvido à pauta de ${selectedLabel}. ${conflicts.length} toque(s) novos da grade caíam em cima de notas preservadas e não entraram, para nada sumir: ${conflicts.map((note) => describePreservedNote({ kind: "timbau", note })).join("; ")}. As notas preservadas continuam na pauta.`
          : `Trecho de ${excerpt.steps} passos devolvido à pauta de ${selectedLabel}; o resto da pauta ficou como estava${excerpt.preserved.length ? `, incluindo ${excerpt.preserved.length} nota(s) preservada(s)` : ""}.`);
        setIsError(false);
        return;
      }
      const rebuilt = timbauStaffFromGridCells(cells, 0, ticksPerCell);
      const doTimbauImport = () => {
        replaceComposition(normalizeComposition({
          ...currentTrack.composition,
          notes: Array(16).fill(""),
          durations: Array(16).fill(1),
          timbauStaff: rebuilt,
          timbauStaffBars: currentTrack.beatSteps / cellsPerBar,
          trebleClef: "percussion",
        }));
        setBeatExcerpt(null);
        setEditorTab("pauta");
        setMessage(`Grade de ${selectedLabel} (${currentTrack.beatSteps} passos) transposta pra pauta. Agora quem soa é a pauta; limpe a pauta para a grade voltar.`);
        setIsError(false);
      };
      // Sem trecho ativo a pauta é refeita a partir da grade: nada de
      // apagar calado as notas que estavam escritas — listar o que
      // sumiria e pedir confirmação no diálogo do app.
      const lostTimbau = currentTrack.composition.timbauStaff.filter((note) =>
        !rebuilt.some((item) => item.tick === note.tick && item.sound === note.sound && item.durationTicks === note.durationTicks));
      if (lostTimbau.length) {
        requestConfirm({
          title: "Transpor a grade pra pauta?",
          message: `A pauta de ${selectedLabel} será refeita a partir da grade e estas notas escritas vão sumir: ${lostTimbau.map((note) => describePreservedNote({ kind: "timbau", note })).join("; ")}. Para manter as duas, envie antes a pauta à grade (“Transpor para batidas”) e volte com o trecho.`,
          confirmLabel: "Transpor mesmo assim",
        }, doTimbauImport);
        return;
      }
      doTimbauImport();
      return;
    }
    // Percussão genérica + Guira com trecho ativo: a volta escreve só
    // o intervalo do trecho e recoloca as preservadas. Sem trecho, a
    // grade vira a pauta inteira (comportamento de antes).
    if (PERCUSSION_VOICES.has(selectedVoice)) {
      const excerpt = beatExcerpt
        && beatExcerpt.sectionId === activeSection.id
        && beatExcerpt.trackId === selectedTrackId
        && beatExcerpt.steps === currentTrack.beatSteps
        ? beatExcerpt
        : null;
      if (excerpt) {
        importGenericExcerptToStaff(excerpt);
        return;
      }
    }
    // Melódica com trecho ativo: a volta escreve só o intervalo do
    // trecho, preserva as alturas e herda altura para ataques novos.
    if (!PERCUSSION_VOICES.has(selectedVoice)) {
      const excerpt = beatExcerpt
        && beatExcerpt.sectionId === activeSection.id
        && beatExcerpt.trackId === selectedTrackId
        && beatExcerpt.steps === currentTrack.beatSteps
        ? beatExcerpt
        : null;
      if (excerpt) {
        importMelodicExcerptToStaff(excerpt);
        return;
      }
      // Sem trecho não há transpor para melódica: o caminho sem trecho
      // escreveria C4 em tudo e apagaria as alturas da pauta. O botão
      // só aparece com trecho ativo; aqui é só rede de segurança.
      setMessage(`Para transpor a grade de ${selectedLabel} pra pauta, envie primeiro a pauta à grade (“Enviar pauta de cima” ou “Enviar pauta de baixo”): a grade melódica guarda só o ritmo e precisa do trecho para saber de qual pentagrama herdar as alturas.`);
      setIsError(true);
      return;
    }
    const notes = Array(cellsPerBar).fill("");
    const durations = Array(cellsPerBar).fill(1);
    gridSlot.pattern.slice(0, cellsPerBar).forEach((step, index) => {
      if (step <= 0) return;
      notes[index] = "C4";
      durations[index] = (gridSlot.scrapeSteps?.[index] ?? 0) > 0 ? 2 : 1;
    });
    const doPercussionImport = () => {
      replaceComposition(normalizeComposition({ ...currentTrack.composition, notes, durations, trebleClef: "percussion" }));
      setEditorTab("pauta");
      setMessage(currentTrack.beatSteps > cellsPerBar
        ? `Grade transposta pra pauta de ${selectedLabel} (linha do meio = som natural; clique acima/abaixo para alturas diferentes). A pauta guarda o primeiro compasso e passa a soar no play, com a grade muda; ${subdivision === 32 ? "as células" : "os passos"} ${cellsPerBar + 1}–${currentTrack.beatSteps} continuam na grade.`
        : `Grade de ${selectedLabel} transposta pra pauta (linha do meio = som natural; clique acima/abaixo para alturas diferentes). Agora quem soa no play é a pauta; apague as notas para a grade voltar.`);
      setIsError(false);
    };
    // Sem trecho ativo a pauta é refeita a partir da grade: nada de
    // apagar calado as notas que estavam escritas — listar o que sumiria
    // e pedir confirmação no diálogo do app.
    const lostPercussion = lostPercussionStaffNotes(currentTrack.composition, notes, durations);
    if (lostPercussion.length) {
      requestConfirm({
        title: "Transpor a grade pra pauta?",
        message: `A pauta de ${selectedLabel} será refeita a partir da grade e estas notas escritas vão sumir: ${lostPercussion.join("; ")}. Para manter as duas, envie antes a pauta à grade (“Enviar trecho à grade”) e volte com o trecho.`,
        confirmLabel: "Transpor mesmo assim",
      }, doPercussionImport);
      return;
    }
    doPercussionImport();
  }

  const importFileRef = useRef<HTMLInputElement | null>(null);

  function downloadFile(name: string, content: string | Uint8Array, type: string) {
    const blob = content instanceof Uint8Array ? new Blob([content as BlobPart], { type }) : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportMusicXml() {
    if (!activeSection) return;
    downloadFile(`${activeSection.name || "parte"}.musicxml`, sectionToMusicXml(activeSection, activeSection.name, bpm), "application/vnd.recordare.musicxml+xml");
    setMessage("Partitura exportada em MusicXML.");
    setIsError(false);
  }

  function exportMidi() {
    if (!activeSection) return;
    downloadFile(`${activeSection.name || "parte"}.mid`, sectionToMidi(activeSection, activeSection.name, bpm), "audio/midi");
    setMessage("MIDI exportado.");
    setIsError(false);
  }

  async function importMusicXmlFile(file: File) {
    if (!currentTrack) {
      setMessage("Escolha um naipe nesta parte antes de importar.");
      setIsError(true);
      return;
    }
    try {
      const text = await file.text();
      const imported = musicXmlToComposition(text);
      if (!imported) {
        setMessage("Não consegui ler esse arquivo MusicXML.");
        setIsError(true);
        return;
      }
      replaceComposition(normalizeComposition({ ...currentTrack.composition, ...imported }));
      setMessage("Partitura importada para o naipe selecionado.");
      setIsError(false);
    } catch {
      setMessage("Não consegui ler esse arquivo MusicXML.");
      setIsError(true);
    }
  }

  function applyChord(step: number, symbol: string, voicing: string[]) {
    if (!currentTrack) return;
    const voicings = compositionVoicings(currentTrack.composition);
    replaceComposition({
      ...currentTrack.composition,
      chords: currentTrack.composition.chords.map((old, cell) => cell === step ? symbol : old),
      chordVoicings: voicings.map((old, cell) => cell === step ? voicing : old),
    });
  }

  function applyChordToSection(symbol: string, voicing: string[], confirmed = false) {
    if (!activeSection) return;
    if (!confirmed) {
      requestConfirm({
        title: `Aplicar ${symbol} à parte inteira?`,
        message: `Aplica ${symbol} aos 16 passos de todos os naipes melódicos da parte “${activeSection.name}”. As cifras atuais dessa parte serão substituídas.`,
        confirmLabel: "Aplicar",
      }, () => applyChordToSection(symbol, voicing, true));
      return;
    }
    updateSection((section) => ({
      ...section,
      tracks: Object.fromEntries(Object.entries(section.tracks).map(([trackId, track]) => {
        if (!track || (track.voice !== "baixo" && track.voice !== "guitarra" && track.voice !== "metais")) return [trackId, track];
        return [trackId, {
          ...track,
          composition: {
            ...track.composition,
            chords: Array(16).fill(symbol),
            chordVoicings: Array.from({ length: 16 }, () => [...voicing]),
          },
        }];
      })) as SongSection["tracks"],
    }));
    setMessage(`Acorde ${symbol} aplicado à parte ${activeSection.name} inteira.`);
    setIsError(false);
  }

  function transposeSection(semitones: number) {
    updateSection((section) => ({
      ...section,
      tracks: Object.fromEntries(Object.entries(section.tracks).map(([trackId, track]) => {
        if (!track || (track.voice !== "baixo" && track.voice !== "guitarra" && track.voice !== "metais")) return [trackId, track];
        return [trackId, { ...track, composition: transposeComposition(track.composition, semitones) }];
      })) as SongSection["tracks"],
    }));
  }

  const mixer = arrangement.mixer ?? DEFAULT_SONG_MIXER;
  function updateMixer(trackId: string, patch: Partial<TrackMixer>) {
    const current = mixerRef.current;
    const nextMixer: SongMixer = {
      ...current,
      tracks: { ...current.tracks, [trackId]: { ...(current.tracks[trackId] ?? DEFAULT_TRACK_MIXER), ...patch } },
    };
    mixerRef.current = nextMixer;
    setArrangement((previous) => ({ ...previous, mixer: nextMixer }));
    // Síncrono no clique: só a pista clicada muda de ganho; as
    // outras seguem tocando no mesmo compasso.
    pushLiveMix(nextMixer);
  }
  function updateMasterVolume(masterVolume: number) {
    const nextMixer: SongMixer = { ...mixerRef.current, masterVolume };
    mixerRef.current = nextMixer;
    setArrangement((previous) => ({ ...previous, mixer: nextMixer }));
    pushLiveMix(nextMixer);
  }
  // Mixagem ao vivo: o clique já empurra o estado novo de forma
  // síncrona (updateMixer/chips/master). Este efeito só mantém os
  // espelhos em dia (carregar composição, trocar de modo) e serve
  // de rede de segurança; como o roteamento só toca nos parâmetros
  // cujo alvo mudou, empurrar o mesmo estado de novo é no-op.
  const selectedListenKey = selectedListenVoices.join(",");
  useEffect(() => {
    mixerRef.current = mixer;
    selectedListenVoicesRef.current = selectedListenKey ? selectedListenKey.split(",") : [];
    previewingRef.current = previewing;
    previewModeRef.current = previewMode;
    if (!previewing) return;
    stopPreviewRef.current?.updateMix({
      mixer,
      ...(previewMode === "selected"
        ? { onlyTrackIds: selectedListenKey ? selectedListenKey.split(",") : [] }
        : previewMode === "arrangement"
          ? { onlyTrackIds: null }
          : {}),
    });
  }, [previewing, previewMode, mixer, selectedListenKey]);
  function quickStart(): boolean {
    if (!activeSection) return false;
    // Sem confirmação: a Base pronta só adiciona instrumentos, sem
    // apagar nada — e Ctrl+Z desfaz.
    const voices: Voice[] = ["surdo", "caixa", "guira", "baixo", "guitarra", "metais"];
    updateSection((section) => {
      const tracks = { ...section.tracks };
      for (const voice of voices) {
        const instrument = instruments.find((item) => item.id === voice && !item.trackId) ?? instruments.find((item) => item.id === voice);
        if (instrument && !tracks[voice]) tracks[voice] = copyPublishedTrack(instrument, voice);
      }
      return { ...section, tracks };
    });
    setMessage("Base pronta: Surdo 1, caixa, Guira, baixo, guitarra e metais nesta parte. Aperte o botão Arranjo completo e ajuste o que quiser.");
    setIsError(false);
    return true;
  }
  useEffect(() => {
    const onScoreKey = (event: KeyboardEvent) => {
      if (!activeScoreSelection?.trackIds.length) return;
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (typing || target?.closest('[role="dialog"]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "c" && !event.shiftKey) {
        if (window.getSelection()?.toString()) return;
        event.preventDefault();
        event.stopPropagation();
        copyScoreExcerpt();
      } else if ((event.ctrlKey || event.metaKey) && key === "v" && scoreClipboard) {
        event.preventDefault();
        event.stopPropagation();
        pasteScoreExcerpt();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        deleteScoreExcerpt();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        updateScoreSelection(null);
      }
    };
    window.addEventListener("keydown", onScoreKey, true);
    return () => window.removeEventListener("keydown", onScoreKey, true);
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return; }
      if (typing) return;
      if (event.code === "Space") { event.preventDefault(); void playFullSong(); }
      else if (event.key.toLowerCase() === "l") setLoopMode((mode) => mode === "none" ? "section" : mode === "section" ? "song" : "none");
      else if (event.key === "Home") { stopPreview(); setActiveSectionId(arrangement.sections[0]?.id ?? activeSectionId); }
      else if (event.key.toLowerCase() === "m") updateMixer(selectedTrackId, { mute: !(mixer.tracks[selectedTrackId]?.mute) });
      else if (event.key.toLowerCase() === "s") updateMixer(selectedTrackId, { solo: !(mixer.tracks[selectedTrackId]?.solo) });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Modal do mixer: Esc fecha, foco vai para o × ao abrir e a
  // página atrás não rola enquanto ele está aberto.
  useEffect(() => {
    if (!mixerOpen) return;
    mixerCloseRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMixerOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mixerOpen]);
  useEffect(() => {
    if (!homeOpen && !panels.leftOpen && !panels.rightOpen && !nameOpen && !mobileMenuOpen && !libraryOpen && !myLibraryOpen && !receivedOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setHomeOpen(false);
      panels.setLeftOpen(false);
      panels.setRightOpen(false);
      setNameOpen(false);
      setMobileMenuOpen(false);
      setLibraryOpen(false);
      setMyLibraryOpen(false);
      setReceivedOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [homeOpen, panels.leftOpen, panels.rightOpen, nameOpen, mobileMenuOpen, libraryOpen, myLibraryOpen, receivedOpen]);
  const laneEntries = arrangementEntries;
  const previewSectionName = previewSection >= 0 ? arrangement.sections[previewSection]?.name : "";

  // Modo estudo: só a grade de batidas — sem acordes e sem régua
  // de seleção de trecho — e a aba Pauta SEMPRE (decisão do Felipe,
  // 2026-12-20, Parte 6 da leva dos menus laterais): é o alvo das
  // ferramentas de Notas e Símbolos, que no estudo escrevem na
  // pauta. A grade continua sendo a aba inicial do estudo criado
  // do zero (startStudy usa "grade"); a pauta nasce vazia.
  // Quem pode enviar o estudo é quem já podia (showShare) ou quem
  // está no modo estudo.
  const canSendStudy = studyMode || showShare;
  const editorTabs = studyMode
    ? [
        { key: "pauta" as const, label: "Pauta" },
        { key: "grade" as const, label: "Batidas" },
      ]
    : [
        ...(isMelodic || isPercussion || selectedVoice === "voz" ? [{ key: "pauta" as const, label: "Pauta" }] : []),
        { key: "grade" as const, label: currentTrack ? `Editor de batidas · ${trackSizeLabel(currentTrack.beatSteps, trackSubdivision(currentTrack))}` : "Editor de batidas" },
        ...(selectedVoice === "baixo" || selectedVoice === "guitarra" ? [{ key: "acordes" as const, label: "Acordes" }] : []),
      ];
  const visibleTab = editorTabs.some((item) => item.key === editorTab) ? editorTab : studyMode ? "grade" : "pauta";
  const scoreEntries = activeEntries.filter((entry) => !entry.track.hidden);
  // Carrossel de pautas (só ponteiro grosso, celular): no celular as
  // pautas viram páginas lado a lado com snap; deslizar NÃO troca o
  // naipe em edição — só rola. O indicador sincroniza pela rolagem e
  // trocar de naipe rola até a pauta dele.
  const stackRef = useRef<HTMLDivElement>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setIsCoarsePointer(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const carouselActive = isCoarsePointer && scoreEntries.length > 1;
  const selectedScoreIndex = Math.max(0, scoreEntries.findIndex((entry) => entry.id === selectedTrackId));
  function scrollCarouselTo(index: number) {
    const stack = stackRef.current;
    if (!stack) return;
    const clamped = Math.max(0, Math.min(scoreEntries.length - 1, index));
    stack.scrollTo({ left: clamped * stack.clientWidth, behavior: "smooth" });
  }
  function handleStackScroll() {
    const stack = stackRef.current;
    if (!stack || !stack.clientWidth) return;
    setCarouselIndex(Math.round(stack.scrollLeft / stack.clientWidth));
  }
  useEffect(() => {
    if (!carouselActive) return;
    scrollCarouselTo(selectedScoreIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScoreIndex, activeSectionId, carouselActive]);
  const hiddenEntries = activeEntries.filter((entry) => entry.track.hidden);
  const destinationContext: StudioDestinationPanelContext = {
    snapshot: { title, bpm, arrangement, activeSectionId, selectedVoice, selectedTrackId, selectedSlotId },
    replaceTrack,
    selectVoice,
    selectTrack,
    setTitle,
    setBpm,
    openDetails: openRight,
  };

  // Conteúdo do menu "Ouvir": é o mesmo na topbar e no painel Áudio do
  // trilho esquerdo — quando a topbar some, o ouvir continua lá, sem
  // duplicar lógica (os dois leem o mesmo estado).
  const listenMenuContent = (<>
    <div className="studio-menu-section">
      <button type="button" data-studio-menu-close onClick={() => void playPreview("individual")} disabled={preparingPreview} className="studio-menu-action" aria-label={previewing && previewMode === "individual" ? "Parar" : `Ouvir só ${selectedLabel}`}>{previewing && previewMode === "individual" ? "Parar" : `Só ${selectedLabel}`}</button>
      <button type="button" data-studio-menu-close onClick={() => void playPreview("selected")} disabled={preparingPreview || (selectedListenVoices.length === 0 && !(previewing && previewMode === "selected"))} className="studio-menu-action" aria-label={previewing && previewMode === "selected" ? "Parar a seleção" : "Ouvir só os instrumentos selecionados"}>{previewing && previewMode === "selected" ? "Parar seleção" : `Só selecionados (${selectedListenVoices.length})`}</button>
      <label className="studio-menu-label">Repetir
        <select aria-label="Modo de repetição" className="input mt-1 !py-2 text-sm" value={loopMode} onChange={(event) => setLoopMode(event.target.value as typeof loopMode)}>
          <option value="none">Não repetir</option><option value="section">Repetir esta parte</option><option value="song">Repetir a música</option>
        </select>
      </label>
    </div>
    <div className="studio-menu-section" aria-label="Instrumentos selecionados para ouvir">
      <p className="studio-menu-title">Ouvir só os selecionados</p>
      <div className="flex flex-wrap gap-1.5">
        {arrangementEntries.length === 0
          ? <span className="text-xs text-tinta/60">Adicione instrumentos à música para selecionar.</span>
          : arrangementEntries.map((entry) => {
              const included = selectedListenVoices.includes(entry.id);
              const muted = Boolean(mixer.tracks[entry.id]?.mute);
              return <button key={entry.id} type="button" aria-pressed={included} data-transport-chip="true" data-track-id={entry.id} aria-label={`${entry.label}${included ? ", selecionado para ouvir" : ", fora da seleção"}${muted ? ", mudo no mixer" : ""}`} onClick={() => toggleListenVoice(entry.id)} className={`inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-black leading-none ${included ? "bg-sol text-creme" : "bg-areia text-tinta/70"}`}><span aria-hidden="true" className="w-3 shrink-0 text-center">{included ? <CheckIcon className="h-3 w-3" /> : null}</span><span>{entry.label}</span>{muted && <span className="text-[10px] font-bold">· mudo</span>}</button>;
            })}
      </div>
      {arrangementEntries.length > 0 && <div className="mt-2 flex gap-3">
        <button type="button" onClick={selectAllListenVoices} data-transport-chip-action="true" className="min-h-9 text-xs font-bold text-lago underline">Todos</button>
        <button type="button" onClick={selectNoListenVoices} data-transport-chip-action="true" className="min-h-9 text-xs font-bold text-lago underline">Nenhum</button>
      </div>}
      <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Volume, pan, mute, solo, master e estes chips podem ser regulados durante a reprodução, sem parar o play.</p>
    </div>
  </>);

  const leftPanelMeta = {
    notas: { title: "Notas", subtitle: "Valores, pausas, ponto, ligadura e tercina." },
    simbolos: { title: "Símbolos", subtitle: `Paletas de notação de ${selectedLabel}.` },
    instrumentos: { title: "Instrumentos", subtitle: "Estrutura da música e naipes desta parte." },
    audio: { title: "Áudio", subtitle: "Fonte da prévia, andamento e mixer." },
  }[panels.leftPanel];

  return <section ref={sectionRef} className={`studio-scope studio-composition mt-4${maximized ? " studio-maximized" : ""}${started ? "" : " studio-entry"}${studyMode ? " studio-study" : ""}`} aria-labelledby="full-song-title">
    <style>{`.studio-scope .studio-mobile-minimal { display: none; }
.studio-scope .studio-mobile-menu-sheet { display: none; }
.studio-scope .studio-fullscreen-invite { display: none; }
.studio-scope .studio-topbar-menu-btn { display: none; }
/* Tela cheia de verdade (celular em paisagem): o elemento em
   fullscreen vira a janela toda — header, rail e faixa "Você está
   em" ficam fora dele e somem sozinhos. O position:fixed com
   inset:0 é obrigatório aqui: sem ele o 'position: sticky' do
   desktop seguraria o elemento no lugar original. */
.studio-scope:fullscreen { position: fixed; inset: 0; width: 100%; height: 100dvh; max-height: 100dvh; min-height: 0; margin: 0; padding: 0.75rem; overflow-y: auto; overflow-x: hidden; background: var(--color-creme); }
@media (min-width: 640px) {
  .studio-scope:fullscreen { overflow-y: hidden; }
}
/* Entrada em tela cheia: sem pauta aberta não há rolagem interna
   (canvas e trilhos) — a seção precisa rolar para a entrada inteira
   (cartões de modo, lista de salvas, grade do estudo, "Começar
   estudo") ser alcançável. Sem isto, em paisagem (≥640px) o
   overflow-y: hidden acima cortava a entrada e nenhum gesto rolava
   nada: a seção ficava com scrollHeight maior que o clientHeight e
   scrollTop travado em 0. Só vale na entrada (studio-entry); com a
   pauta aberta o hidden segue valendo e o canvas rola por dentro. */
.studio-scope.studio-entry:fullscreen { overflow-y: auto; }
/* Layout deitado (referência Flat.io adaptada): topbar slim, trilhos
   retráteis e barra de status; a pauta domina o centro. A seção já
   tem altura própria no desktop (globals .studio-composition): o
   layout só preenche, e a pauta rola dentro do canvas. */
.studio-scope .studio-layout { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
/* Topbar com cores explícitas por tema (não var(--color-tinta)): a
   variável é um token de TEXTO — no escuro ela vira creme #F2EFE3 e a
   barra ficava creme com os botões (texto creme fixo) invisíveis, 1,08:1.
   Claro: lago profundo #14506E + creme = 8,23:1. Escuro: superfície
   #0F2C3E + creme #F2EFE3 = 12,57:1. A legenda (caption) a 80% fica
   5,90:1 no claro e 8,56:1 no escuro (a 65% era 4,50:1 no claro). */
.studio-scope .studio-topbar { display: flex; flex-wrap: wrap; align-items: stretch; gap: 0.375rem; border-radius: 1rem; background: #14506E; color: #F9F9EA; padding: 0.5rem; box-shadow: 0 10px 30px rgba(14,46,62,0.25); }
.dark .studio-scope .studio-topbar { background: #0F2C3E; color: #F2EFE3; border: 1px solid rgba(140,200,220,0.2); }
.studio-scope .studio-topbar .studio-top-name-caption { opacity: 0.8; }
.studio-scope .studio-topbar .studio-top-btn { min-height: 2.75rem; }
.studio-scope .studio-topbar .studio-top-name { max-width: 13rem; }
.studio-scope .studio-topbar .studio-top-btn-play { width: 5.4rem; }
.studio-scope .studio-hamburger { display: grid; gap: 3px; width: 1.1rem; }
.studio-scope .studio-hamburger span { display: block; height: 2px; border-radius: 2px; background: currentColor; }
.studio-scope .studio-topbar-divider { width: 1px; align-self: stretch; margin: 0.25rem 0.1rem; background: rgba(249,249,234,0.35); }
.dark .studio-scope .studio-topbar-divider { background: rgba(140,200,220,0.35); }
/* Abas da folha com texto escuro de verdade no claro: inativa #14506E
   sobre creme = 8,23:1; ativa creme sobre #14506E = 8,23:1 (antes o
   lago #28799F dava 4,57:1 nos dois casos). No escuro, 12,57:1. */
.studio-scope .studio-sheet-tab { color: #14506E; }
.dark .studio-scope .studio-sheet-tab { color: #F2EFE3; }
.studio-scope .studio-sheet-tab-active { background: #14506E; color: #F9F9EA; }
/* "Parado · N compassos" herda a cor da barra com 75% de opacidade:
   5,28:1 no claro e 7,68:1 no escuro (o text-tinta/60 era 2,33:1 no claro). */
.studio-scope .studio-status-idle { opacity: 0.75; }
/* Barra mínima do celular (retrato) tinha o mesmo bug da topbar:
   bg-tinta vira creme no escuro e o título (text-creme) sumia. */
.studio-scope .studio-mobile-minimal { background: #14506E; color: #F9F9EA; }
.dark .studio-scope .studio-mobile-minimal { background: #0F2C3E; color: #F2EFE3; border: 1px solid rgba(140,200,220,0.2); }
/* Barras retráteis, nível 2: topbar e statusbar somem por completo e
   deixam só uma faixa fina na borda — igual aos trilhos laterais.
   As faixas ficam EM FLUXO no layout (uma fileira fina na borda),
   fora do canvas: nunca cobrem a pauta. A versão anterior usava
   aba absoluta e tapava o texto do centro ("A pauta está vazia nesta
   parte" ficava por baixo da aba "Barra inferior"). Um toque na faixa
   traz a barra de volta (o play volta junto com a topbar). */
.studio-scope .studio-bar-edge-tab { display: flex; flex: 0 0 auto; align-items: center; justify-content: center; gap: 0.25rem; height: 1.75rem; min-height: 1.75rem; padding: 0.25rem 0.75rem; border: 1px solid rgba(23,61,78,0.12); background: #F9F9EA; color: #173D4E; font-size: 0.62rem; font-weight: 850; white-space: nowrap; overflow: hidden; cursor: pointer; touch-action: manipulation; transition: height 260ms cubic-bezier(0.2, 0.8, 0.2, 1), min-height 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, padding-top 260ms cubic-bezier(0.2, 0.8, 0.2, 1), padding-bottom 260ms cubic-bezier(0.2, 0.8, 0.2, 1), border-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s; }
.studio-scope .studio-bar-edge-tab-top { top: 0; border-top: 0; border-radius: 0 0 0.9rem 0.9rem; }
.studio-scope .studio-bar-edge-tab-bottom { bottom: 0; border-bottom: 0; border-radius: 0.9rem 0.9rem 0 0; }
.dark .studio-scope .studio-bar-edge-tab { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
.studio-scope .studio-status-hide { display: inline-flex; align-items: center; justify-content: center; min-width: 2.25rem; min-height: 2.25rem; margin-left: auto; border-radius: 0.85rem; background: transparent; color: inherit; cursor: pointer; }
.studio-scope .studio-status-hide:hover { background: rgba(23,61,78,0.08); }
.dark .studio-scope .studio-status-hide:hover { background: rgba(140,200,220,0.15); }
.studio-scope .studio-rail-edge-tab { display: flex; flex: 0 0 auto; align-self: stretch; align-items: center; justify-content: center; gap: 0.25rem; width: 2rem; min-height: 6rem; padding: 0.5rem 0.3rem; border: 1px solid rgba(23,61,78,0.12); background: #F9F9EA; color: #173D4E; font-size: 0.62rem; font-weight: 850; writing-mode: vertical-rl; overflow: hidden; cursor: pointer; touch-action: manipulation; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, padding-left 260ms cubic-bezier(0.2, 0.8, 0.2, 1), padding-right 260ms cubic-bezier(0.2, 0.8, 0.2, 1), border-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s; }
.studio-scope .studio-rail-edge-tab-left { left: 0; border-left: 0; border-radius: 0 0.9rem 0.9rem 0; }
.studio-scope .studio-rail-edge-tab-right { right: 0; border-right: 0; border-radius: 0.9rem 0 0 0.9rem; }
.dark .studio-scope .studio-rail-edge-tab { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
/* Faixas recolhidas dentro do canvas (cabeçalho da parte e linha de
   seleção): o próprio bloco vira o puxador — faixa fina em fluxo, no
   lugar exato do bloco, nunca flutuando sobre a pauta. Mesmo idioma
   visual das faixas de borda: mesma cor, mesmo raio, mesma tipografia
   e seta indicando o sentido (para baixo = abrir). */
.studio-scope .studio-canvas-strip { display: flex; width: 100%; align-items: center; gap: 0.5rem; min-height: 2rem; padding: 0.25rem 0.75rem; border: 1px solid rgba(23,61,78,0.12); border-radius: 0.9rem; background: #F9F9EA; color: #173D4E; font-size: 0.78rem; font-weight: 800; text-align: left; cursor: pointer; touch-action: manipulation; }
.dark .studio-scope .studio-canvas-strip { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
.studio-scope .studio-canvas-strip:hover { background: #FFFFFF; }
.dark .studio-scope .studio-canvas-strip:hover { background: #123043; }
.studio-scope .studio-canvas-strip:focus-visible { outline: 3px solid rgba(249,131,78,0.75); outline-offset: 2px; }
/* Botão pequeno de recolher um bloco do canvas (cabeçalho da parte,
   linha de seleção): mesmo gesto do "Ocultar" da statusbar. */
.studio-scope .studio-collapse-btn { display: inline-flex; align-items: center; justify-content: center; min-width: 2.25rem; min-height: 2.25rem; margin-left: auto; border-radius: 0.85rem; background: transparent; color: inherit; cursor: pointer; }
.studio-scope .studio-collapse-btn:hover { background: rgba(23,61,78,0.08); }
.dark .studio-scope .studio-collapse-btn:hover { background: rgba(140,200,220,0.15); }
.studio-scope .studio-body { position: relative; display: flex; align-items: stretch; gap: 0.5rem; margin-top: 0.5rem; flex: 1 1 auto; min-height: 0; }
.studio-scope .studio-canvas-wrap { flex: 1 1 auto; min-width: 0; }
.studio-scope .studio-canvas { display: block; margin-top: 0; }
@media (min-width: 640px) {
  .studio-scope .studio-canvas-wrap { overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; }
  .studio-scope .studio-rail-panel-inner { overflow-y: auto; scrollbar-width: thin; }
}
.studio-scope .studio-rail { display: flex; flex: 0 0 auto; align-self: stretch; gap: 0.375rem; transition: gap 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 0s; }
.studio-scope .studio-rail-strip { display: flex; flex-direction: column; gap: 0.25rem; width: 4.25rem; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 0s; }
.studio-scope .studio-rail-strip::-webkit-scrollbar { display: none; width: 0; height: 0; }
.studio-scope .studio-rail-strip-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem; width: 4.25rem; min-height: 3.25rem; padding: 0.4rem 0.2rem; border: 1px solid rgba(23,61,78,0.12); border-radius: 0.9rem; background: #F9F9EA; color: #173D4E; font-size: 0.6rem; font-weight: 850; line-height: 1.1; text-align: center; cursor: pointer; touch-action: manipulation; }
.studio-scope .studio-rail-strip-btn:hover { background: #FFFFFF; }
.studio-scope .studio-rail-strip-btn[aria-pressed="true"] { background: #28799F; border-color: #28799F; color: #F9F9EA; }
.studio-scope .studio-rail-strip-btn:focus-visible { outline: 3px solid rgba(249,131,78,0.75); outline-offset: 2px; }
.studio-scope .studio-rail-strip-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.studio-scope .studio-rail-strip-btn .studio-rail-glyph { font-size: 1.15rem; line-height: 1; }
.studio-scope .studio-rail-panel { --studio-rail-panel-width: 17.5rem; display: flex; flex-direction: column; width: var(--studio-rail-panel-width); max-width: min(var(--studio-rail-panel-width), calc(100vw - 8rem)); overflow: hidden; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), max-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 0s; }
.studio-scope .studio-rail-panel-wide { --studio-rail-panel-width: 22rem; }
.studio-scope .studio-rail-panel-closed { width: 0; max-width: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), max-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 260ms; }
.studio-scope .studio-rail-panel-inner { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; width: var(--studio-rail-panel-width); max-width: calc(100vw - 8rem); overflow-y: auto; scrollbar-width: thin; border: 1px solid rgba(23,61,78,0.12); border-radius: 1.1rem; background: #F9F9EA; color: #173D4E; padding: 0.75rem; }
.studio-scope .studio-rail-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem; }
.studio-scope .studio-rail-panel-head h4 { font-size: 1.1rem; }
.studio-scope .studio-rail-panel .studio-write-rail { position: static; flex: none; width: auto; max-height: none; overflow: visible; border: 0; padding: 0; background: transparent; }
.studio-scope .studio-rail-panel .studio-menu-section { display: grid; gap: 0.75rem; }
.studio-scope .studio-rail-panel .studio-menu-label { font-size: 0.75rem; }
.dark .studio-scope .studio-rail-strip-btn { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
.dark .studio-scope .studio-rail-strip-btn:hover { background: #123043; }
.dark .studio-scope .studio-rail-strip-btn[aria-pressed="true"] { background: #28799F; border-color: #28799F; color: #F9F9EA; }
.dark .studio-scope .studio-rail-panel-inner { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
/* Recolher com a mesma transição de expandir (260ms, mesma curva
   nos dois sentidos): antes o painel, o trilho e as barras eram
   desmontados do DOM no clique e sumiam num frame só, enquanto
   expandir montava o conteúdo — por isso recolher parecia
   abrupto. Agora tudo fica montado e só encolhe: a largura (ou
   a altura, nas barras) anima e a pauta cresce junto, sem salto.
   O visibility com atraso esconde o bloco só depois da animação
   (e volta na hora ao abrir), para os botões não ficarem
   focáveis enquanto fechados. */
.studio-scope .studio-rail-hidden { gap: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: gap 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 260ms; }
.studio-scope .studio-rail-strip-hidden { width: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 260ms; }
.studio-scope .studio-rail-edge-tab-hidden { width: 0; padding-left: 0; padding-right: 0; border-width: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, padding-left 260ms cubic-bezier(0.2, 0.8, 0.2, 1), padding-right 260ms cubic-bezier(0.2, 0.8, 0.2, 1), border-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 260ms; }
.studio-scope .studio-bar-collapse { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 0s; }
.studio-scope .studio-bar-collapse-closed { grid-template-rows: 0fr; opacity: 0; visibility: hidden; pointer-events: none; transition: grid-template-rows 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 260ms; }
.studio-scope .studio-bar-collapse-inner { overflow: hidden; min-height: 0; }
.studio-scope .studio-bar-edge-tab-hidden { height: 0; min-height: 0; padding-top: 0; padding-bottom: 0; border-width: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: height 260ms cubic-bezier(0.2, 0.8, 0.2, 1), min-height 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, padding-top 260ms cubic-bezier(0.2, 0.8, 0.2, 1), padding-bottom 260ms cubic-bezier(0.2, 0.8, 0.2, 1), border-width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 260ms; }
@media (prefers-reduced-motion: reduce) {
  .studio-scope .studio-rail, .studio-scope .studio-rail-hidden, .studio-scope .studio-rail-panel, .studio-scope .studio-rail-panel-closed, .studio-scope .studio-rail-strip, .studio-scope .studio-rail-strip-hidden, .studio-scope .studio-rail-edge-tab, .studio-scope .studio-rail-edge-tab-hidden, .studio-scope .studio-bar-collapse, .studio-scope .studio-bar-collapse-closed, .studio-scope .studio-bar-edge-tab, .studio-scope .studio-bar-edge-tab-hidden { transition: none; }
}
.studio-scope .studio-statusbar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; margin-top: 0.5rem; border-radius: 1rem; background: #F9F9EA; border: 1px solid rgba(23,61,78,0.12); color: #173D4E; padding: 0.4rem 0.75rem; font-size: 0.78rem; font-weight: 700; }
.dark .studio-scope .studio-statusbar { background: #0F2C3E; border-color: rgba(140,200,220,0.2); color: #F2EFE3; }
.studio-scope .studio-status-tabs { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.studio-scope .studio-status-tabs .studio-sheet-tab { min-height: 2.25rem; padding: 0.35rem 0.7rem; font-size: 0.75rem; }
.studio-scope .studio-status-section { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
.studio-scope .studio-status-progress { display: flex; flex: 1 1 12rem; min-width: 0; align-items: center; gap: 0.5rem; font-size: 0.72rem; }
.studio-scope .studio-status-progress .studio-status-bars { display: flex; flex: 1 1 auto; gap: 2px; }
.studio-scope .studio-status-progress .studio-status-bars span { height: 0.5rem; flex: 1 1 0; border-radius: 9999px; background: rgba(23,61,78,0.15); }
.studio-scope .studio-status-progress .studio-status-bars span.on { background: #F9834E; }
.studio-scope .studio-status-progress .studio-status-bars span.beat { background: rgba(23,61,78,0.35); }
.studio-scope .studio-status-loop select { border: 1px solid rgba(23,61,78,0.2); border-radius: 0.6rem; background: transparent; color: inherit; padding: 0.25rem 0.4rem; font-size: 0.75rem; font-weight: 800; }
.studio-scope .studio-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; min-height: min(28rem, 70dvh); border-radius: 1.5rem; border: 1px dashed rgba(23,61,78,0.25); background: #F9F9EA; color: #173D4E; padding: 2rem 1rem; text-align: center; flex-shrink: 0; }
/* A seção tem altura fixa a partir de 640px (globals .studio-composition):
   sem o flex-shrink: 0, a entrada — agora bem mais alta por causa da
   lista inline — encolhia para caber na seção e, com justify-content:
   center, o topo transbordava PARA CIMA, acima da origem de rolagem
   (inalcançável). No celular deitado (915x412) isso cortava o título
   "Comece uma música do zero". Sem encolher, o excesso desce para
   baixo e a rolagem da página alcança tudo. */
.dark .studio-scope .studio-empty { background: #0F2C3E; border-color: rgba(140,200,220,0.3); color: #F2EFE3; }
.studio-scope .studio-empty h3 { font-size: 1.5rem; }
.studio-scope .studio-empty-new { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 3.5rem; padding: 0.75rem 1.75rem; border-radius: 9999px; background: #F9834E; color: #0E2E3E; font-size: 1rem; font-weight: 900; box-shadow: 0 10px 24px rgba(249,131,78,0.35); cursor: pointer; }
.studio-scope .studio-empty-new:hover { filter: brightness(0.97); }
.studio-scope .studio-empty-new:focus-visible { outline: 3px solid rgba(40,121,159,0.75); outline-offset: 2px; }
.studio-scope .studio-empty-open { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 2.75rem; padding: 0.5rem 1.25rem; border-radius: 9999px; border: 1px solid rgba(23,61,78,0.2); background: transparent; color: inherit; font-size: 0.85rem; font-weight: 850; cursor: pointer; }
.studio-scope .studio-entry-library { width: 100%; max-width: 56rem; margin-top: 0.5rem; border-top: 1px solid rgba(23,61,78,0.15); padding-top: 1.25rem; text-align: left; }
.studio-scope .studio-entry-library h4 { color: #14506E; }
.studio-scope .studio-entry-refresh { color: #28799F; }
.dark .studio-scope .studio-entry-library { border-top-color: rgba(140,200,220,0.2); }
.dark .studio-scope .studio-entry-library h4 { color: #8ACBDF; }
.dark .studio-scope .studio-entry-refresh { color: #8ACBDF; }
@media (max-width: 1023.98px) and (pointer: coarse) {
  .studio-scope .studio-topbar { display: none; }
  .studio-scope .studio-rail { display: none; }
  .studio-scope .studio-statusbar { display: none; }
  .studio-scope .studio-bar-edge-tab { display: none; }
  .studio-scope .studio-rail-edge-tab { display: none; }
  .studio-scope .studio-body { margin-top: 0; }
  .studio-scope .studio-canvas-wrap { overflow: visible; }
  .studio-scope .studio-mobile-minimal { display: flex; }
  .studio-scope .studio-mobile-menu-sheet { display: block; }
  .studio-scope .studio-mobile-minimal { position: fixed; left: 0.5rem; right: 0.5rem; bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px)); z-index: 40; }
  .studio-scope { padding-bottom: 4.75rem; }
  .studio-scope:fullscreen { padding: 0.5rem; padding-bottom: 4rem; }
  .studio-scope:fullscreen .studio-canvas { margin-top: 0.25rem; }
  .studio-scope:fullscreen .studio-canvas > main { padding: 0.5rem 0.75rem; }
  .studio-scope:fullscreen .studio-mobile-minimal { padding: 0.375rem; bottom: calc(0.375rem + env(safe-area-inset-bottom, 0px)); }
  .studio-scope .studio-fullscreen-invite { display: flex; position: fixed; left: 0.5rem; right: 0.5rem; bottom: 4.75rem; z-index: 41; align-items: center; gap: 0.5rem; border-radius: 9999px; background: var(--color-tinta); color: var(--color-creme); padding: 0.375rem 0.375rem 0.375rem 0.875rem; box-shadow: 0 8px 24px rgba(14,46,62,0.35); }
}
@media (max-width: 1023.98px) and (pointer: coarse) and (orientation: landscape) {
  .studio-scope .studio-topbar { display: flex; }
  .studio-scope .studio-topbar .studio-top-btn-label { display: none; }
  .studio-scope .studio-topbar .studio-top-btn { min-width: 2.75rem; padding-inline: 0.3rem; }
  .studio-scope .studio-topbar .studio-top-name { max-width: 8.5rem; }
  .studio-scope .studio-topbar .studio-top-name .studio-top-name-caption { display: none; }
  .studio-scope .studio-topbar .studio-top-btn-play { width: 2.75rem; min-width: 2.75rem; }
  .studio-scope .studio-topbar .studio-topbar-menu-btn { display: inline-flex; }
  .studio-scope .studio-rail { display: flex; }
  .studio-scope .studio-rail-strip { width: 3.25rem; }
  .studio-scope .studio-rail-strip-btn { width: 3.25rem; min-height: 2.75rem; font-size: 0.55rem; }
  .studio-scope .studio-rail-strip-btn .studio-rail-label { display: none; }
  .studio-scope .studio-rail-panel { position: fixed; top: 0.5rem; bottom: 4.5rem; z-index: 76; box-shadow: 0 24px 60px rgba(14,46,62,0.35); }
  .studio-scope .studio-rail-left .studio-rail-panel { left: 0.5rem; }
  .studio-scope .studio-rail-right .studio-rail-panel { right: 0.5rem; }
  .studio-scope .studio-statusbar { display: flex; padding: 0.3rem 0.6rem; font-size: 0.72rem; }
  .studio-scope .studio-statusbar .studio-status-progress { display: none; }
  .studio-scope .studio-bar-edge-tab { display: flex; }
  .studio-scope .studio-rail-edge-tab { display: flex; }
  .studio-scope .studio-mobile-minimal { display: none; }
  .studio-scope .studio-mobile-menu-sheet { display: none; }
  .studio-scope { padding-bottom: 0; }
  /* Em paisagem o canvas volta a ser o contêiner rolável (a regra
     de retrato zera o overflow do wrap): a pauta rola dentro dele e
     a topbar e a barra de status ficam paradas. Sem isso, a única
     rolagem era a da seção inteira, que arrastava a topbar junto e
     não respondia a gestos. */
  .studio-scope .studio-canvas-wrap { overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; }
  /* Em paisagem a barra mínima some, então o respiro de 4rem do
     fullscreen (reservado para ela) não vale: sem ele a barra de
     status volta para o rodapé e a pauta ocupa a altura toda. */
  .studio-scope:fullscreen { padding-bottom: 0.5rem; }
}
/* Modo estudo, Parte 3 (menus laterais): painéis compactos para
   caber sem rolagem no desktop. Tudo sob .studio-study — a música
   completa não muda. A rolagem de .studio-rail-panel-inner continua
   como fallback para telas baixas (não removida). */
.studio-scope.studio-study .studio-study-add-instrument { margin-top: 0.5rem; border: 1px solid rgba(23,61,78,0.13); border-radius: 1rem; background: #FFFFFF; overflow: hidden; }
.studio-scope.studio-study .studio-study-add-instrument > summary { display: flex; align-items: center; min-height: 2.75rem; padding: 0.5rem 0.8rem; cursor: pointer; color: #28799F; font-size: 0.85rem; font-weight: 900; list-style: none; }
.studio-scope.studio-study .studio-study-add-instrument > summary::-webkit-details-marker { display: none; }
.studio-scope.studio-study .studio-study-add-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem; padding: 0 0.7rem 0.7rem; }
.studio-scope.studio-study .studio-study-add-grid button { display: flex; align-items: center; justify-content: space-between; gap: 0.35rem; min-height: 2.5rem; padding: 0.4rem 0.6rem; border: 1px solid rgba(23,61,78,0.16); border-radius: 0.8rem; background: #F9F9EA; color: #173D4E; font-size: 0.75rem; font-weight: 800; text-align: left; cursor: pointer; }
.studio-scope.studio-study .studio-study-add-grid button:focus-visible { outline: 3px solid #F9834E; outline-offset: 2px; }
.dark .studio-scope.studio-study .studio-study-add-instrument { background: #0F2C3E; border-color: rgba(140,200,220,0.22); }
.dark .studio-scope.studio-study .studio-study-add-instrument > summary { color: #8ACBDF; }
.dark .studio-scope.studio-study .studio-study-add-grid button { background: #123043; border-color: rgba(140,200,220,0.28); color: #F2EFE3; }
@media (min-width: 1024px) and (pointer: fine) {
  /* Trilho em linha no estudo (correção do validador, 2026-12-20): o
     trilho era coluna por herança de .studio-rail em globals.css
     (tira em cima, painel embaixo, com só ~260 px a 768 px de altura),
     e nenhum painel cabia sem rolagem. Em linha, a tira fica ao lado
     do painel e o painel ganha a altura toda do corpo (~470 px). */
  .studio-scope.studio-study .studio-rail-left { flex-direction: row; }
  /* Notas: valores e modificadores em 2 colunas, acidentes em 1 linha. */
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-group[data-notation-group="values"],
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-group[data-notation-group="modifiers"] { display: grid; grid-template-columns: 1fr 1fr; gap: 0.28rem; }
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-group[data-notation-group="accidentals"] { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.28rem; }
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-end { flex-direction: row; align-items: center; justify-content: space-between; }
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-end .btn { width: auto; }
  /* Compactação extra do validador para caber a 768 px de altura. */
  .studio-scope.studio-study .studio-rail-panel-inner { padding: 0.5rem; }
  .studio-scope.studio-study .studio-rail-panel-inner > .rounded-3xl { padding: 0.75rem; }
  .studio-scope.studio-study .studio-rail-panel .notation-tool-button { min-height: 2.35rem; }
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar { gap: 0.3rem; }
  .studio-scope.studio-study .studio-rail-panel .studio-write-rail .notation-toolbar-group { padding-bottom: 0.3rem; }
  /* Símbolos: 4 sub-abas; botões e resumos compactos e acordeão
     exclusivo (1 seção aberta por vez) para caber. */
  .studio-scope.studio-study .studio-symbol-tabs { grid-template-columns: repeat(4, 1fr); margin-top: 0.4rem; }
  .studio-scope.studio-study .studio-symbol-tabs button { min-height: 2.25rem; padding: 0.3rem 0.15rem; font-size: 0.72rem; line-height: 1.1; }
  .studio-scope.studio-study .notation-palette-head h4 { display: none; }
  .studio-scope.studio-study .notation-palette-head { gap: 0.4rem; }
  .studio-scope.studio-study .notation-palette-head p { display: none; }
  .studio-scope.studio-study .notation-symbol-button { min-height: 2.1rem; padding: 0.25rem 0.35rem; }
  .studio-scope.studio-study .notation-symbol-button .notation-glyph { font-size: 0.95rem; }
  .studio-scope.studio-study .notation-symbol-grid { gap: 0.3rem; }
  .studio-scope.studio-study .notation-symbol-pair { gap: 0.25rem; }
  .studio-scope.studio-study .notation-palette-note { display: none; }
  .studio-scope.studio-study .notation-palette-section { margin-top: 0.3rem; }
  .studio-scope.studio-study .notation-palette-section > summary { min-height: 2.1rem; padding: 0.35rem 0.7rem; }
  .studio-scope.studio-study .notation-palette-body { padding: 0 0.6rem 0.6rem; }
  /* Dinâmicas e armaduras no estudo: o glifo JÁ É o símbolo (f, C, G);
     esconder o rótulo repetido deixa os botões de 1 linha e a grade em
     5 colunas. Crescendo e diminuendo mantêm o rótulo (o glifo < > só
     é ambíguo). O rótulo completo segue no title e no aria-label. */
  .studio-scope.studio-study .notation-symbol-grid-dynamics,
  .studio-scope.studio-study .notation-symbol-grid-keys { grid-template-columns: repeat(5, 1fr); }
  .studio-scope.studio-study .notation-symbol-grid-dynamics .notation-symbol-button span:not(.notation-glyph),
  .studio-scope.studio-study .notation-symbol-grid-keys .notation-symbol-button span:not(.notation-glyph) { display: none; }
  .studio-scope.studio-study .notation-symbol-grid-dynamics .notation-symbol-button[aria-label="Crescendo"] span:not(.notation-glyph),
  .studio-scope.studio-study .notation-symbol-grid-dynamics .notation-symbol-button[aria-label="Diminuendo"] span:not(.notation-glyph) { display: inline; }
  /* Lista de aplicados em 2 colunas no estudo (a lista cresce com as
     marcas; em 1 coluna 10 marcas já estouravam a altura). */
  .studio-scope.studio-study .notation-mark-list { grid-template-columns: 1fr 1fr; gap: 0.3rem; }
  .studio-scope.studio-study .notation-mark-list li { padding: 0.35rem 0.6rem; }
  .studio-scope.studio-study .notation-mark-list button { min-height: 1.9rem; }
  /* Fórmula personalizada compacta no estudo. */
  .studio-scope.studio-study .notation-palette-body input.input,
  .studio-scope.studio-study .notation-palette-body select.input { padding-top: 0.3rem !important; padding-bottom: 0.3rem !important; }
  /* Estágio 3: teto de altura — abas, cabeçalhos e cartões mais baixos.
     O efeito do resumo some no estudo (o título já diz a seção; o efeito
     fazia o resumo das Fórmulas quebrar em 2 linhas). */
  .studio-scope.studio-study .studio-rail-panel-head { margin-bottom: 0.35rem; }
  .studio-scope.studio-study .studio-rail-panel-inner { padding: 0.4rem; }
  .studio-scope.studio-study .studio-rail-panel-inner > .rounded-3xl { padding: 0.6rem; }
  .studio-scope.studio-study .studio-symbol-tabs button { min-height: 2rem; padding: 0.25rem 0.15rem; }
  .studio-scope.studio-study .notation-palette-head label { display: inline-flex; align-items: center; gap: 0.4rem; }
  .studio-scope.studio-study .notation-palette-head label select { margin-top: 0 !important; }
  .studio-scope.studio-study .notation-palette-effect { display: none; }
  /* Grades de 4 colunas nas seções de poucos itens (Articulações,
     Agrupamento, Repetições): 1 fileira a menos por seção. */
  .studio-scope.studio-study .notation-symbol-grid-4col { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  /* Pares inicial/neste ponto lado a lado no estudo: 2 botões empilhados
     faziam cada par ter ~95 px; lado a lado o par fica ~50 px. */
  .studio-scope.studio-study .notation-symbol-pair { grid-template-columns: 1fr 1fr; }
  .studio-scope.studio-study .notation-symbol-pair .notation-symbol-button span:not(.notation-glyph) { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  /* Armaduras: 30 teclas em 10 colunas (6 fileiras viram 3); botões
     baixos com só o glifo (o rótulo já está escondido). */
  .studio-scope.studio-study .notation-symbol-grid-keys { grid-template-columns: repeat(10, minmax(0, 1fr)); }
  .studio-scope.studio-study .notation-symbol-grid-keys .notation-symbol-button { min-height: 1.8rem; padding: 0.15rem 0.2rem; }
  .studio-scope.studio-study .notation-symbol-grid-keys .notation-glyph { font-size: 0.85rem; }
  /* Tonalidade (Armaduras) em 1 linha: rótulo ao lado do select. */
  .studio-scope.studio-study .notation-palette-body > label { display: inline-flex; align-items: center; gap: 0.4rem; }
  .studio-scope.studio-study .notation-palette-body > label select { margin-top: 0 !important; width: auto !important; }
  /* Linha "Marca de ensaio" (Segno) em 1 linha no estudo. */
  .studio-scope.studio-study .notation-rehearsal-row { flex-wrap: nowrap; gap: 0.4rem; }
  .studio-scope.studio-study .notation-rehearsal-row label { display: inline-flex; align-items: center; gap: 0.35rem; }
  .studio-scope.studio-study .notation-rehearsal-row label input { margin-top: 0 !important; width: 4rem !important; }
  .studio-scope.studio-study .notation-rehearsal-row button { padding-top: 0.4rem !important; padding-bottom: 0.4rem !important; }
  /* Formulário da fórmula personalizada: sem título interno (a seção já
     se chama "Fórmula personalizada"), caixa e controles menores. */
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl { margin-top: 0.5rem; padding: 0.5rem; }
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl > p:first-child { display: none; }
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl label { font-size: 10px; }
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl input.input { width: 3.5rem !important; }
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl select.input { width: 5rem !important; }
  /* Estágio 4 (validador, 2026-12-20): medição real a 1366×768 mostrou
     4 estouros — Notação/Armaduras (+25 px), Fórmulas (+44 px), Fórmula
     personalizada (+105 px), Segno (+38 px) e Aplicados com 10 marcas
     (+348 px). Tudo abaixo só vale no estudo, sob .studio-study. */
  .studio-scope.studio-study .studio-symbol-tabs { margin-top: 0.25rem; }
  .studio-scope.studio-study .studio-symbol-tabs button { min-height: 1.8rem; }
  .studio-scope.studio-study .notation-palette-section { margin-top: 0.2rem; }
  .studio-scope.studio-study .notation-palette-section > summary { min-height: 1.9rem; padding: 0.3rem 0.6rem; }
  /* Pares: o botão "neste ponto" mostra só o glifo (o rótulo "Trocar para
     X neste ponto" quebrava em 3 linhas e cada par tinha ~80 px; o texto
     completo segue no title e no aria-label). */
  .studio-scope.studio-study .notation-symbol-pair .notation-symbol-button:last-child span:not(.notation-glyph) { display: none; }
  /* Armaduras: teclas um pouco mais baixas (3 fileiras). */
  .studio-scope.studio-study .notation-symbol-grid-keys .notation-symbol-button { min-height: 1.6rem; }
  /* Fórmula personalizada: botões menores cabem numa só linha. */
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl { margin-top: 0.35rem; padding: 0.4rem; }
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl .btn { padding: 0.35rem 0.55rem !important; font-size: 0.7rem; }
  /* Aplicados: 1 linha por marca, com reticências (o rótulo completo fica
     no title); sem isso cada item tinha 100–118 px e 10 marcas davam 815 px. */
  .studio-scope.studio-study .notation-mark-list li { flex-wrap: nowrap; padding: 0.25rem 0.5rem; }
  .studio-scope.studio-study .notation-mark-list li > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .studio-scope.studio-study .notation-mark-list button { flex-shrink: 0; min-height: 1.6rem; padding: 0.2rem 0.5rem; font-size: 0.7rem; }
  /* Fórmula personalizada: rótulo em coluna (texto acima do campo) para
     os dois campos caberem numa só fileira (antes: 3 fileiras, 219 px). */
  .studio-scope.studio-study .notation-palette-body > .rounded-2xl label { display: flex; flex-direction: column; align-items: flex-start; }
  /* Segno: 5 colunas (9 botões em 2 fileiras; 4 colunas davam 3 fileiras
     com botões de 67 px). */
  .studio-scope.studio-study .notation-symbol-grid-5col { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .studio-scope.studio-study .notation-symbol-grid-5col .notation-symbol-button { font-size: 0.7rem; }
  /* Segno: glifo ao lado do rótulo (em coluna cada botão tinha 68–83 px). */
  .studio-scope.studio-study .notation-symbol-grid-5col .notation-symbol-button { flex-direction: row; gap: 0.25rem; }
  /* Painéis no lugar do menu (Partes A–C, 2026-12-21): no desktop, com
     painel aberto a tira some e o painel ocupa o slot dela, numa coluna
     única estreita de 13 rem — a pauta não encolhe como antes (tira +
     painel largo). No celular nada muda: o painel continua gaveta fixa
     e a tira fica. A rolagem de .studio-rail-panel-inner continua como
     fallback para painéis que não cabem na coluna única. */
  @media (min-width: 1024px) and (pointer: fine) {
    .studio-scope .studio-rail-panel-open { flex-direction: row; gap: 0; }
    .studio-scope .studio-rail-right.studio-rail-panel-open { flex-direction: row-reverse; }
    .studio-scope .studio-rail-panel-open .studio-rail-strip { width: 0; opacity: 0; visibility: hidden; pointer-events: none; transition: width 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease, visibility 0s linear 260ms; }
    .studio-scope .studio-rail-panel-open .studio-rail-panel { --studio-rail-panel-width: 13rem; }
    /* Cabeçalho do painel: o botão de voltar pode cair para a linha de
       baixo quando o título é comprido. */
    .studio-scope .studio-rail-panel-open .studio-rail-panel-head { flex-wrap: wrap; }
    .studio-scope .studio-rail-panel-open .studio-rail-panel-head h4 { font-size: 1rem; }
    /* Notas: a grade de 2 colunas do estudo volta a 1 coluna (na música
       completa a base já é coluna); acidentes seguem em 1 linha de 5.
       Botões um pouco mais baixos: em 1 coluna são 13 botões empilhados
       e a 1440×900 o painel ficava exatamente no limite (599/599). */
    .studio-scope .studio-rail-panel-open .studio-rail-panel .studio-write-rail .notation-toolbar-group[data-notation-group="values"],
    .studio-scope .studio-rail-panel-open .studio-rail-panel .studio-write-rail .notation-toolbar-group[data-notation-group="modifiers"] { display: grid; grid-template-columns: 1fr; gap: 0.28rem; }
    .studio-scope .studio-rail-panel-open .studio-rail-panel .notation-tool-button { min-height: 2.1rem; }
    .studio-scope .studio-rail-panel-open .studio-rail-panel .studio-write-rail .notation-toolbar-end { flex-wrap: wrap; }
    /* Símbolos: sub-abas do estudo em 2 colunas; armaduras de 10 para 5
       colunas (a 13 rem, 10 colunas dariam botões de ~18 px); grades de
       4 colunas para 2; Segno de 5 para 3; aplicados em 1 coluna. */
    .studio-scope .studio-rail-panel-open .studio-symbol-tabs { grid-template-columns: 1fr 1fr; }
    .studio-scope .studio-rail-panel-open .studio-rail-panel .notation-symbol-grid-keys { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .studio-scope .studio-rail-panel-open .studio-rail-panel .notation-symbol-grid-4col { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .studio-scope .studio-rail-panel-open .studio-rail-panel .notation-symbol-grid-5col { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .studio-scope .studio-rail-panel-open .notation-mark-list { grid-template-columns: 1fr; }
    /* Instrumentos: sliders de volume/reverb empilham e a linha da
       instância pode quebrar (o nome trunca, os botões não somem). */
    .studio-scope .studio-rail-panel-open .instrument-instance-sliders { grid-template-columns: 1fr; }
    .studio-scope .studio-rail-panel-open .instrument-instance > div:first-child { flex-wrap: wrap; }
    /* Áudio/Exportar: fileiras de botões quebram em vez de estourar. */
    .studio-scope .studio-rail-panel-open .studio-menu-section .flex { flex-wrap: wrap; }
    /* Cabeçalho do painel: o subtítulo some no painel estreito (o título
       e o conteúdo já dizem do que se trata). */
    .studio-scope .studio-rail-panel-open .studio-rail-panel-head p { display: none; }
    /* Símbolos: rótulos dos botões em no máximo 2 linhas (o texto
       completo segue no title e no aria-label). */
    .studio-scope .studio-rail-panel-open .notation-symbol-button span:not(.notation-glyph) { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    /* Áudio: menos respiro entre as seções do menu. */
    .studio-scope .studio-rail-panel-open .studio-rail-panel .studio-menu-section { gap: 0.4rem; }
  }
}`}</style>
    {showRotateGate && <StudioRotateGate
          onDismiss={dismissRotateGate}
          onTryLock={() => void (fs.fullscreenSupported ? fs.enterFullscreen(sectionRef.current) : tryLockLandscape())}
          lockSupported={lockSupported}
          lockFailed={fs.fullscreenSupported ? fs.lockFailed : lockFailed}
          fullscreenSupported={fs.fullscreenSupported}
        />}
    {!started ? (
      entryMode === "choose" ? (
      <div className="studio-empty" aria-label="Escolha o modo do estúdio">
        <p className="text-[11px] font-extrabold uppercase tracking-widest text-tinta/55">Estúdio do Bloco Santo Pecado</p>
        <h3 className="font-display">O que você vai fazer no estúdio?</h3>
        <p className="max-w-md text-sm leading-relaxed text-tinta/65">Componha uma música inteira na pauta ou crie um estudo de batida rápido para mandar para o bloco.</p>
        <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setEntryMode("composition")} className="rounded-3xl border border-tinta/10 bg-creme/70 p-4 text-left hover:border-lago/50">
            <span className="block font-display text-xl text-lago">Composição completa</span>
            <span className="mt-1 block text-sm font-semibold leading-relaxed text-tinta/65">Pauta, vários instrumentos, salvar na conta.</span>
          </button>
          <button type="button" onClick={() => setEntryMode("study")} className="rounded-3xl border border-tinta/10 bg-creme/70 p-4 text-left hover:border-lago/50">
            <span className="block font-display text-xl text-lago">Criar estudo</span>
            <span className="mt-1 block text-sm font-semibold leading-relaxed text-tinta/65">Batida rápida de 16 tempos, para mandar para o bloco.</span>
          </button>
        </div>
      </div>
      ) : entryMode === "study" ? (
      <div className="studio-empty" aria-label="Criar estudo">
        <p className="text-[11px] font-extrabold uppercase tracking-widest text-tinta/55">Estúdio do Bloco Santo Pecado</p>
        <h3 className="font-display">Criar estudo</h3>
        <p className="max-w-md text-sm leading-relaxed text-tinta/65">Batida rápida para mandar para o bloco. Escolha o instrumento e o tamanho, monte a batida na grade e envie quando estiver pronta.</p>
        <button type="button" onClick={() => setEntryMode("choose")} className="inline-flex items-center gap-1.5 text-xs font-bold text-lago underline"><BackArrow /> Trocar de modo</button>
        <div className="w-full max-w-2xl text-left">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Instrumento</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Instrumento do estudo">
            {INSTRUMENTS.map((instrument) => (
              <button key={instrument.id} type="button" aria-pressed={studyVoice === instrument.id} onClick={() => setStudyVoice(instrument.id)} className={`flex min-h-11 items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm font-extrabold ${studyVoice === instrument.id ? "bg-lago text-creme" : "bg-areia text-tinta/70"}`}>
                {instrument.id === "surdo" && <SurdoIcon className="h-5 w-5 shrink-0" />}
                <span className="min-w-0"><span className="block truncate">{instrument.name}</span><span className={`block truncate text-[11px] font-semibold ${studyVoice === instrument.id ? "text-creme/70" : "text-tinta/50"}`}>{instrument.family}</span></span>
              </button>
            ))}
          </div>
          <p className="mt-4 text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Tamanho do estudo</p>
          <div className="mt-2 inline-flex rounded-full bg-areia p-1" role="group" aria-label="Escolher 16, 32 ou 64 passos">
            {BEAT_STEP_OPTIONS.map((steps) => <button key={steps} type="button" aria-pressed={studySteps === steps} onClick={() => setStudySteps(steps)} className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-black ${studySteps === steps ? "bg-lago text-creme" : "text-tinta/70"}`}>{steps} passos</button>)}
          </div>
        </div>
        <button type="button" onClick={() => startStudy(studyVoice, studySteps)} className="studio-empty-new"><PlusIcon className="h-5 w-5" /> Começar estudo</button>
        {studyDraftAvailable && <button type="button" onClick={restoreStudyDraftNow} className="studio-empty-open"><RedoIcon className="h-4 w-4" /> Continuar estudo{studyDraftTitle ? ` · ${studyDraftTitle}` : ""}</button>}
      </div>
      ) : (
      <div className="studio-empty" aria-label="Estúdio vazio">
        <button type="button" onClick={() => setEntryMode("choose")} className="inline-flex items-center gap-1.5 text-xs font-bold text-lago underline"><BackArrow /> Trocar de modo</button>
        <p className="text-[11px] font-extrabold uppercase tracking-widest text-tinta/55">Estúdio do Bloco Santo Pecado</p>
        <h3 className="font-display">Comece uma música do zero</h3>
        <p className="max-w-md text-sm leading-relaxed text-tinta/65">Nada aberto por aqui ainda. Crie uma composição vazia e adicione os instrumentos um a um — ou abra uma composição salva.</p>
        <button type="button" onClick={startFreshComposition} className="studio-empty-new"><PlusIcon className="h-5 w-5" /> Nova composição</button>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => setNewScoreOpen(true)} aria-haspopup="dialog" className="studio-empty-open"><PlusIcon className="h-4 w-4" /> Nova partitura com instrumentos…</button>
          {draftAvailable && <button type="button" onClick={restoreDraftNow} className="studio-empty-open"><RedoIcon className="h-4 w-4" /> Continuar rascunho{draftTitle ? ` · ${draftTitle}` : ""}</button>}
        </div>
        {showSavedSongs && (
          <section className="studio-entry-library" aria-label="Minhas partituras">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h4 className="font-display text-xl">Minhas partituras</h4>
                <p className="text-xs text-tinta/55">Composições salvas na sua conta. Abra uma para continuar compondo.</p>
              </div>
              <button type="button" onClick={() => void refreshSaved()} disabled={loading} className="studio-entry-refresh text-xs font-bold underline disabled:opacity-50">Atualizar</button>
            </div>
            {savedSessionExpired ? (
              <div role="alert" className="mt-3 rounded-2xl bg-sol-100 p-4 text-left text-sm font-semibold text-sol-700">
                <p>Sua sessão expirou. Entre de novo para ver suas composições salvas.</p>
                <a href="/entrar" className="btn btn-sol mt-3 inline-block !py-2 text-sm">Entrar de novo</a>
              </div>
            ) : savedLoadFailed ? (
              <div role="alert" className="mt-3 rounded-2xl bg-sol-100 p-4 text-left text-sm font-semibold text-sol-700">
                <p>Não deu para carregar suas composições salvas agora. Dá para compor normalmente — tente de novo quando quiser.</p>
                <button type="button" onClick={() => void loadSavedSongs(1)} className="btn btn-creme mt-3 !py-2 text-sm">Tentar carregar de novo</button>
              </div>
            ) : (
              <ScoreLibraryList
                songs={mySongs.map((song) => ({
                  id: song.id,
                  title: song.title,
                  bpm: song.bpm,
                  sections: song.arrangement.sections.length,
                  bars: song.arrangement.sections.reduce((sum, section) => sum + section.bars, 0),
                  updatedAt: song.updatedAt,
                }))}
                loading={loading}
                selectedSongId={selectedSongId}
                draftTitle={draftAvailable ? (draftTitle || "Rascunho local") : null}
                duplicatingId={duplicatingSongId}
                onOpen={(songId) => {
                  const song = mySongs.find((item) => item.id === songId);
                  if (song) loadSong(song);
                }}
                onDuplicate={(songId) => {
                  const song = mySongs.find((item) => item.id === songId);
                  if (song) void duplicateSong(song);
                }}
                onDelete={(songId) => {
                  const song = mySongs.find((item) => item.id === songId);
                  if (song) void deleteSong(song);
                }}
                onShare={(songId) => {
                  const song = mySongs.find((item) => item.id === songId);
                  if (song) void openShareStudy({ title: song.title, bpm: song.bpm, arrangement: song.arrangement });
                }}
                onRefresh={() => void refreshSaved()}
                onDraftOpen={restoreDraftNow}
              />
            )}
          </section>
        )}
      </div>
      )
    ) : (
      <div className="studio-layout">
        <div className={`studio-bar-collapse${panels.topVisible ? "" : " studio-bar-collapse-closed"}`}><div className="studio-bar-collapse-inner"><header className="studio-topbar" aria-hidden={!panels.topVisible} aria-label="Transporte e nome da composição">
          <h3 id="full-song-title" className="sr-only">{destinationMeta.label}{title.trim() ? ` · ${title.trim()}` : ""}</h3>
          <button type="button" data-studio-home-button="true" onClick={goToEntryOrHome} aria-haspopup="dialog" className="studio-top-btn studio-top-btn-primary" title={studyMode ? "Voltar para a escolha de modo do estúdio" : "Voltar para a tela inicial do estúdio: Base pronta, nova partitura, instrumentos e suas partituras"}>
                    <span className="studio-hamburger" aria-hidden="true"><span /><span /><span /></span><span className="studio-top-btn-label">Início</span>
                  </button>
          {!studyMode && <StudioDestinationSelect
                    value={destination}
                    canUseAdminDestinations={canUseAdminDestinations}
                    onChange={(next) => { stopPreview(); onDestinationChange?.(next); }}
                  />}
          <button type="button" data-studio-name-button="true" onClick={() => setNameOpen(true)} aria-haspopup="dialog" className="studio-top-btn studio-top-name" title={`${destinationMeta.titleLabel}: ${title.trim() || "sem nome"}. Toque para editar.`}>
                    <span className="studio-top-name-caption">{destinationMeta.titleLabel}</span>
                    <span className="studio-top-name-title"><PencilIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px] opacity-70" />{title.trim() || "Sem nome"}</span>
                  </button>
          <span className="studio-top-btn studio-top-bpm" title="Andamento em BPM">
                    <MetronomeIcon className="h-5 w-5" />
                    <input type="number" min="40" max="220" value={bpm} onChange={(event) => setBpm(Math.min(220, Math.max(40, Number(event.target.value) || 92)))} aria-label="BPM da música toda" />
                    <span className="studio-top-btn-label">BPM</span>
                  </span>
          <span className="studio-topbar-divider" aria-hidden="true" />
          <button type="button" onClick={() => { stopPreview(); setActiveSectionId(arrangement.sections[0]?.id ?? activeSectionId); }} className="studio-top-btn" title="Voltar para a primeira parte (tecla Home)"><BackArrow className="h-5 w-auto" /><span className="studio-top-btn-label">Primeira</span></button>
          <button type="button" onClick={() => void playPreview("arrangement")} disabled={preparingPreview} className="studio-top-btn studio-top-btn-primary studio-top-btn-play" aria-label={previewing && previewMode === "arrangement" ? "Parar o arranjo" : "Ouvir o arranjo completo com todos os instrumentos"} title="Ouvir o arranjo completo com todos os instrumentos">
                    {previewing && previewMode === "arrangement" ? <StopIcon className="h-5 w-5" /> : <PlayIcon className="h-5 w-5" />}
                    <span className="studio-top-btn-label">{preparingPreview ? "Carregando…" : previewing && previewMode === "arrangement" ? "Parar" : "Arranjo"}</span>
                  </button>
          <StudioMenu label="Ouvir" icon={<PlayIcon className="h-5 w-5" />}>
                    {listenMenuContent}
                  </StudioMenu>
          <span className="studio-topbar-divider" aria-hidden="true" />
          <button type="button" onClick={undo} disabled={historyCounts.past < 2} className="studio-top-btn" title="Desfazer (Ctrl+Z)"><UndoIcon className="h-5 w-5" /><span className="studio-top-btn-label">Desfazer</span></button>
          <button type="button" onClick={redo} disabled={!historyCounts.future} className="studio-top-btn" title="Refazer (Ctrl+Shift+Z)"><RedoIcon className="h-5 w-5" /><span className="studio-top-btn-label">Refazer</span></button>
          <span className="studio-topbar-divider" aria-hidden="true" />
          {isPhone && fs.fullscreenSupported
            ? <button type="button" onClick={() => void fs.toggleFullscreen(sectionRef.current)} aria-pressed={fs.isFullscreen} aria-label={fs.isFullscreen ? "Sair da tela cheia" : "Entrar em tela cheia"} title={fs.isFullscreen ? "Sair da tela cheia" : "Tela cheia: esconde as barras do navegador e a pauta cresce"} className="studio-top-btn"><ExpandIcon className="h-5 w-5" /><span className="studio-top-btn-label">{fs.isFullscreen ? "Sair" : "Tela cheia"}</span></button>
            : <button type="button" data-studio-maximize-button="true" onClick={toggleMaximized} aria-pressed={maximized} aria-label={maximized ? "Restaurar o estúdio ao tamanho normal" : "Maximizar o estúdio em tela cheia"} title={maximized ? "Restaurar (sair da tela cheia)" : "Maximizar em tela cheia"} className="studio-top-btn studio-top-btn-maximize ml-auto">
                      {maximized ? <CloseIcon className="h-5 w-5" /> : <ExpandIcon className="h-5 w-5" />}
                      <span className="studio-top-btn-label">{maximized ? "Restaurar" : "Maximizar"}</span>
                    </button>}
          <button type="button" onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog" aria-expanded={mobileMenuOpen} className="studio-top-btn studio-topbar-menu-btn"><ListIcon className="h-5 w-5" /><span className="studio-top-btn-label">Menu</span></button>
          <button type="button" onClick={() => panels.setTopVisible(false)} className="studio-top-btn" title="Ocultar a barra superior — volta pela aba na borda superior"><ChevronUpIcon className="h-5 w-5" /><span className="studio-top-btn-label">Ocultar</span></button>
        </header></div></div>
        <button type="button" onClick={() => panels.setTopVisible(true)} className={`studio-bar-edge-tab studio-bar-edge-tab-top${panels.topVisible ? " studio-bar-edge-tab-hidden" : ""}`} aria-hidden={!panels.topVisible} aria-label="Mostrar a barra superior (transporte, nome, Ouvir, desfazer)" title="Mostrar a barra superior"><ChevronDownIcon className="h-4 w-4" /> Barra superior</button>
        <div className="studio-body">
          <aside className={`studio-rail studio-rail-left${panels.leftMode === "hidden" ? " studio-rail-hidden" : ""}${panels.leftOpen ? " studio-rail-panel-open" : ""}`} aria-hidden={panels.leftMode === "hidden"} aria-label="Ferramentas de escrita, instrumentos e áudio">
            <div className={`studio-rail-strip${panels.leftMode === "hidden" ? " studio-rail-strip-hidden" : ""}`} role="tablist" aria-label="Painéis do estúdio">
              <button type="button" role="tab" aria-selected={panels.leftPanel === "notas" && panels.leftOpen} onClick={() => toggleLeftPanel("notas")} className="studio-rail-strip-btn" title="Notas: valores, pausas, ponto, ligadura e tercina"><span className="studio-rail-glyph" aria-hidden="true">𝅘𝅥𝅮</span><span className="studio-rail-label">Notas</span></button>
              <button type="button" role="tab" aria-selected={panels.leftPanel === "simbolos" && panels.leftOpen} onClick={() => toggleLeftPanel("simbolos")} className="studio-rail-strip-btn" title="Símbolos: dinâmicas, articulações e acidentes da pauta"><span className="studio-rail-glyph" aria-hidden="true">𝄞</span><span className="studio-rail-label">Símbolos</span></button>
              <button type="button" role="tab" aria-selected={panels.leftPanel === "instrumentos" && panels.leftOpen} onClick={() => toggleLeftPanel("instrumentos")} className="studio-rail-strip-btn" title="Instrumentos: estrutura da música e naipes desta parte"><SurdoIcon className="h-5 w-5" /><span className="studio-rail-label">Instrumentos</span></button>
              <button type="button" role="tab" aria-selected={panels.leftPanel === "audio" && panels.leftOpen} onClick={() => toggleLeftPanel("audio")} className="studio-rail-strip-btn" title="Áudio: fonte da prévia, andamento e mixer"><SlidersIcon className="h-5 w-5" /><span className="studio-rail-label">Áudio</span></button>
              <button type="button" onClick={undo} disabled={historyCounts.past < 2} className="studio-rail-strip-btn" title="Desfazer (Ctrl+Z)"><UndoIcon className="h-5 w-5" /><span className="studio-rail-label">Desfazer</span></button>
              <button type="button" onClick={redo} disabled={!historyCounts.future} className="studio-rail-strip-btn" title="Refazer (Ctrl+Shift+Z)"><RedoIcon className="h-5 w-5" /><span className="studio-rail-label">Refazer</span></button>
              <button type="button" onClick={() => panels.cycleLeft()} aria-label={panels.leftOpen ? "Recolher o painel esquerdo para a tira de ícones" : "Ocultar o trilho esquerdo por completo (volta pela aba na borda da tela)"} title={panels.leftOpen ? "Recolher para a tira de ícones" : "Ocultar o trilho por completo"} className="studio-rail-strip-btn" aria-pressed={panels.leftOpen}>{panels.leftOpen ? <ChevronLeftIcon className="h-5 w-5" /> : <ChevronLeftIcon className="h-5 w-5" />}</button>
            </div>
            <div className={`studio-rail-panel${panels.leftPanel === "simbolos" && studyMode ? " studio-rail-panel-wide" : ""}${panels.leftOpen ? "" : " studio-rail-panel-closed"}`} aria-hidden={!panels.leftOpen}>
              <div className="studio-rail-panel-inner">
                <div className="studio-rail-panel-head">
                  <div className="min-w-0">
                    <h4 className="font-display text-lago">{leftPanelMeta.title}</h4>
                    <p className="text-xs text-tinta/60">{leftPanelMeta.subtitle}</p>
                  </div>
                  <button type="button" onClick={() => panels.setLeftOpen(false)} aria-label="Voltar ao menu principal" title="Voltar ao menu principal" className="btn btn-creme !px-3 !py-1.5 text-sm"><BackArrow /> Voltar ao menu</button>
                </div>
                {panels.leftPanel === "notas" && (currentTrack ? <div className="studio-write-rail" aria-label="Ferramentas de escrita da pauta">
                  <NotationToolbar
                                tool={writingTool}
                                onTool={applyWritingTool}
                                onOpenPalettes={openNotationPalettes}
                                positionLabel={notationPositionLabel}
                                subdivision={subdivision}
                                timbauStaff={currentTrack?.voice === "timbau"}
                            />
                </div> : <div className="rounded-3xl border border-tinta/10 bg-white p-4 text-sm text-tinta/65">
                  Adicione {selectedLabel} a esta parte para escrever notas na pauta dele.
                  <button type="button" onClick={() => openLeftPanel("instrumentos")} className="btn btn-sol mt-3 !px-3 !py-2 text-xs font-extrabold">＋ Adicionar instrumento</button>
                </div>)}
                {panels.leftPanel === "simbolos" && <>
                  {currentTrack
                    ? <div className="rounded-3xl border border-tinta/10 bg-white p-4">
                        {studyMode && <div className="inspector-tabs studio-symbol-tabs" role="tablist" aria-label="Seções de símbolos">
                          <button type="button" role="tab" aria-selected={studySymbolTab === "som"} onClick={() => setStudySymbolTab("som")} className={studySymbolTab === "som" ? "inspector-tab-active" : ""}>Som</button>
                          <button type="button" role="tab" aria-selected={studySymbolTab === "forma"} onClick={() => setStudySymbolTab("forma")} className={studySymbolTab === "forma" ? "inspector-tab-active" : ""}>Forma</button>
                          <button type="button" role="tab" aria-selected={studySymbolTab === "notacao"} onClick={() => setStudySymbolTab("notacao")} className={studySymbolTab === "notacao" ? "inspector-tab-active" : ""}>Notação</button>
                          <button type="button" role="tab" aria-selected={studySymbolTab === "aplicados"} onClick={() => setStudySymbolTab("aplicados")} className={studySymbolTab === "aplicados" ? "inspector-tab-active" : ""}>Aplicados ({currentTrack.composition.notationMarks?.length ?? 0})</button>
                        </div>}
                        <NotationPalettes
                          composition={currentTrack.composition}
                          currentTick={notationTick}
                          rangeTicks={notationRangeTicks}
                          positionLabel={notationPositionLabel}
                          onToggleMark={toggleNotationMark}
                          onRemoveMark={removeNotationMark}
                          onMeta={(patch) => replaceComposition(normalizeComposition({ ...currentTrack.composition, ...patch }))}
                          sections={studyMode ? studySymbolTab : "all"}
                          exclusive={studyMode}
                        />
                      </div>
                    : <div className="rounded-3xl border border-tinta/10 bg-white p-4 text-sm text-tinta/65">
                        Adicione {selectedLabel} a esta parte para aplicar símbolos na pauta dele.
                      </div>}
                </>}
                {panels.leftPanel === "instrumentos" && <>
                  <div className="grid gap-4">
                  {/* Estudo = 1 parte por desenho: sem cartão Estrutura. */}
                  {!studyMode && <div className="studio-rail-card studio-rail-structure rounded-3xl border border-tinta/10 bg-white p-3">
                    <div className="studio-rail-card-header flex items-center justify-between gap-2">
                      <h4 className="font-display text-lg text-lago">Estrutura</h4>
                      <button type="button" onClick={addSection} disabled={totalBars >= 256 || arrangement.sections.length >= 32} className="btn btn-sol !px-3 !py-1.5 text-xs disabled:opacity-40"><PlusIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Parte</button>
                    </div>
                    <div className="mt-2 grid gap-2">
                      {arrangement.sections.map((section, index) => <div key={section.id} className={`flex shrink-0 items-center gap-1 rounded-2xl border p-1.5 lg:shrink ${section.id === activeSectionId ? "border-lago bg-lago/5 ring-1 ring-lago/15" : "border-tinta/10 bg-areia/50"} ${previewing && previewSection === index ? "ring-2 ring-sol" : ""}`}>
                        <span className="flex flex-col">
                          <button type="button" onClick={() => moveSection(section.id, -1)} disabled={index === 0} aria-label={`Mover ${section.name} para cima`} title="Mover para cima" className="rounded px-1 text-xs font-bold text-lago disabled:opacity-25"><ChevronUpIcon className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => moveSection(section.id, 1)} disabled={index === arrangement.sections.length - 1} aria-label={`Mover ${section.name} para baixo`} title="Mover para baixo" className="rounded px-1 text-xs font-bold text-lago disabled:opacity-25"><ChevronDownIcon className="h-3.5 w-3.5" /></button>
                        </span>
                        <button type="button" onClick={() => { stopPreview(); setActiveSectionId(section.id); }} aria-pressed={section.id === activeSectionId} className="studio-rail-item flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1 text-left">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-sol text-xs font-black text-creme">{String(index + 1).padStart(2, "0")}</span>
                          <span className="min-w-0"><span className="block truncate text-sm font-bold text-tinta">{section.name}</span><span className="block text-[11px] text-tinta/55">{section.bars} compassos · {Object.keys(section.tracks).length} naipes</span></span>
                        </button>
                      </div>)}
                    </div>
                  </div>}

                  <div className="studio-rail-card studio-rail-instruments rounded-3xl border border-tinta/10 bg-white p-3">
                    <div className="studio-rail-card-header">
                      <h4 className="font-display text-lg text-lago">Instrumentos{activeSection ? ` · ${activeSection.name}` : ""}</h4>
                      <p className="text-[11px] text-tinta/55">Toque num instrumento para editar a pauta dele. O ＋ inclui o naipe nesta parte; tocar de novo cria outra instância (ex.: Timbau 2).</p>
                    </div>
                    <div className="mt-2 grid gap-2">
                      {/* No estudo, a lista mostra só os naipes do estudo;
                          os demais entram pelo ＋ Adicionar instrumento abaixo. */}
                      {(studyMode ? instruments.filter((instrument) => activeEntries.some((entry) => entry.voice === instrument.id)) : instruments).map((instrument) => {
                        const instances = activeEntries.filter((entry) => entry.voice === instrument.id);
                        const inSection = instances.length > 0;
                        const selectedHere = selectedVoice === instrument.id;
                        return <div key={instrument.id} className={`flex shrink-0 items-start gap-1 rounded-2xl border p-1.5 lg:shrink ${selectedHere ? "border-lago bg-lago/5" : "border-tinta/10"} ${inSection ? "" : "opacity-60"}`}>
                          <div className="min-w-0 flex-1">
                            <button type="button" aria-pressed={selectedHere} onClick={() => selectTrack(instances[0]?.id ?? instrument.id)} className="studio-rail-item w-full min-w-0 rounded-xl px-2 py-1 text-left">
                              <span className="block truncate text-sm font-bold text-tinta">{instrument.name}</span>
                              <span className="block text-[11px] text-tinta/55">{inSection ? instances.length > 1 ? `${instances.length} instâncias nesta parte` : "nesta parte" : instrument.family}</span>
                            </button>
                            {instances.length > 0 && <div className="instrument-instance-list px-2 pb-2" aria-label={`Instâncias de ${instrument.name} nesta parte`}>
                              {instances.map((entry) => {
                                const own = mixer.tracks[entry.id] ?? DEFAULT_TRACK_MIXER;
                                const selected = selectedTrackId === entry.id;
                                return <div key={entry.id} data-track-instance={entry.id}
                                  className={`instrument-instance ${selected ? "instrument-instance-selected" : ""} ${entry.track.hidden ? "instrument-instance-hidden" : ""}`}>
                                  <div className="flex min-w-0 items-center gap-1">
                                    <button
                                      type="button"
                                      data-track-chip={entry.id}
                                      aria-pressed={selected}
                                      onClick={() => selectTrack(entry.id)}
                                      className="min-w-0 flex-1 truncate rounded-full px-2 py-1 text-left text-[11px] font-black"
                                    >{entry.label}{selected ? " · editando" : ""}{entry.track.hidden ? " · pauta oculta" : ""}</button>
                                    <button type="button" aria-pressed={own.solo} aria-label={`Solo de ${entry.label}`} title="Solo"
                                      onClick={() => updateMixer(entry.id, { solo: !own.solo })}
                                      className={`instrument-mini-button ${own.solo ? "instrument-mini-active" : ""}`}>S</button>
                                    <button type="button" aria-pressed={own.mute} aria-label={own.mute ? `Ouvir ${entry.label}` : `Silenciar ${entry.label}`}
                                      title={own.mute ? "Ouvir" : "Silenciar (mute)"}
                                      onClick={() => updateMixer(entry.id, { mute: !own.mute })}
                                      className={`instrument-mini-button ${own.mute ? "instrument-mini-muted" : ""}`}>{own.mute ? "Ouvir" : "M"}</button>
                                    <button type="button" aria-pressed={Boolean(entry.track.hidden)}
                                      aria-label={entry.track.hidden ? `Mostrar pauta de ${entry.label}` : `Ocultar pauta de ${entry.label}`}
                                      title={entry.track.hidden ? "Mostrar pauta" : "Ocultar pauta (continua tocando)"}
                                      onClick={() => toggleTrackHidden(entry.id)}
                                      className="instrument-mini-button">{entry.track.hidden ? "Mostrar" : "Ocultar"}</button>
                                  </div>
                                  <div className="instrument-instance-sliders">
                                    <label>Volume {Math.round(own.volume * 100)}%
                                      <input type="range" min="0" max="1.5" step="0.01" value={own.volume}
                                        aria-label={`Volume de ${entry.label}`}
                                        onChange={(event) => updateMixer(entry.id, { volume: Number(event.target.value) })} />
                                    </label>
                                    <label>Reverb {Math.round((own.reverb ?? 0) * 100)}%
                                      <input type="range" min="0" max="1" step="0.01" value={own.reverb ?? 0}
                                        aria-label={`Reverb de ${entry.label}`}
                                        onChange={(event) => updateMixer(entry.id, { reverb: Number(event.target.value) })} />
                                    </label>
                                  </div>
                                  <details className="instrument-instance-menu">
                                    <summary aria-label={`Menu de ${entry.label}`}>Menu da instância</summary>
                                    <div className="mt-2 grid gap-2">
                                      <label className="text-[11px] font-extrabold text-tinta/60">Nome da instância
                                        <input className="input mt-1 !w-full !py-1.5 text-xs" defaultValue={entry.track.label ?? ""}
                                          placeholder={entry.label} maxLength={48}
                                          aria-label={`Renomear ${entry.label}`}
                                          onBlur={(event) => renameTrackInstance(entry.id, event.target.value)}
                                          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
                                      </label>
                                      <div className="flex flex-wrap gap-1.5">
                                        <button type="button" className="btn btn-creme !px-2.5 !py-1.5 text-[11px] font-extrabold"
                                          onClick={() => duplicateTrackInstance(entry.id)}>Duplicar</button>
                                        <button type="button" className="btn btn-creme !px-2.5 !py-1.5 text-[11px] font-extrabold text-sol-700"
                                          onClick={() => removeTrack(entry.id)}>Remover desta parte</button>
                                      </div>
                                    </div>
                                  </details>
                                </div>;
                              })}
                            </div>}
                          </div>
                          <button type="button" aria-label={inSection ? `Adicionar outra instância de ${instrument.name} a esta parte` : `Adicionar ${instrument.name} a esta parte`} title={inSection ? "Adicionar outro igual (nova instância)" : "Adicionar naipe a esta parte"} onClick={() => addTrack(instrument.id)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sol font-black text-creme">＋</button>
                        </div>;
                      })}
                    </div>
                    {studyMode && <details className="studio-study-add-instrument">
                      <summary>＋ Adicionar instrumento</summary>
                      <div className="studio-study-add-grid">
                        {instruments.map((instrument) => <button key={instrument.id} type="button" onClick={() => addTrack(instrument.id)} aria-label={`Adicionar ${instrument.name} ao estudo`} title={activeEntries.some((entry) => entry.voice === instrument.id) ? "Adicionar outra instância" : `Adicionar ${instrument.name} ao estudo`}>
                          <span>{instrument.name}</span><span aria-hidden="true">＋</span>
                        </button>)}
                      </div>
                    </details>}
                    {activeVoices.length === 0 && <p className="mt-2 rounded-xl bg-areia p-3 text-xs text-tinta/60">Nenhum instrumento nesta parte ainda. Use o ＋ ao lado de um instrumento.</p>}
                  </div>
                  </div>
                </>}
                {panels.leftPanel === "audio" && <>
                  <div className="studio-menu-section">
                              <label className="studio-menu-label">Fonte da prévia
                                <select aria-label="Fonte de áudio da composição" className="input mt-1 !py-2 text-sm" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as "synth" | "real" | "experimental")}><option value="synth">Sintético</option><option value="real">Instrumentos reais</option><option value="experimental">Experimentais</option></select>
                              </label>
                              {sourceMode === "experimental" && <p className="text-[11px] font-bold text-sol-700">Som experimental — provisório. Teclado: Rhodes (GeneralUser GS) · Madeiras, Cordas e Metais: VSCO-2 CE (CC0) — o piano é a gravação do Felipe em todos os modos.</p>}
                              {sourceMode === "real" && <p className="text-[11px] leading-relaxed text-tinta/60">Gravações reais nota a nota onde existem; fora da tessitura gravada a nota fica em silêncio e é avisada, sem síntese disfarçada.</p>}
                              <div>
                                <p className="studio-menu-title">Andamentos rápidos</p>
                                <div className="flex gap-1.5">{[72, 92, 112].map((preset) => <button key={preset} type="button" onClick={() => setBpm(preset)} className={`min-h-9 rounded-full px-3 py-1 text-xs font-black ${bpm === preset ? "bg-sol text-creme" : "bg-areia text-tinta"}`}>{preset} BPM</button>)}</div>
                              </div>
                              <label className="studio-menu-label">Andamento · {bpm} BPM
                                <input className="mt-1 w-full accent-[#F9834E]" type="range" min="40" max="220" value={bpm} onChange={(event) => setBpm(Number(event.target.value))} aria-label="Andamento em BPM" />
                              </label>
                              <button type="button" data-studio-menu-close onClick={() => setMixerOpen(true)} aria-haspopup="dialog" aria-expanded={mixerOpen} className="studio-menu-action" title="Abrir o mixer: volume, reverb, pan L/R, mute e solo de cada naipe"><SlidersIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Mixer</button>
                            </div>
                            {/* Ouvir mora aqui também: sem a topbar, é no
                                painel Áudio que se escolhe o que ouvir. */}
                            <div className="studio-menu-section">
                              <p className="studio-menu-title">Ouvir</p>
                              {listenMenuContent}
                            </div>
                </>}
              </div>
              </div>
          </aside>
          <button type="button" onClick={() => panels.setLeftMode("strip")} className={`studio-rail-edge-tab studio-rail-edge-tab-left${panels.leftMode === "hidden" ? "" : " studio-rail-edge-tab-hidden"}`} aria-hidden={panels.leftMode !== "hidden"} aria-label="Mostrar o trilho esquerdo (ferramentas, instrumentos e áudio)" title="Mostrar o trilho esquerdo"><ChevronRightIcon className="h-5 w-5" />Ferramentas</button>
          <div className="studio-canvas-wrap">
                {message && <div className="mt-3">
                  <p role={isError ? "alert" : "status"} className={`break-words rounded-2xl p-3 text-sm font-semibold ${isError ? "bg-sol-100 text-sol-700" : "bg-lago-100 text-lago-700"}`}>{message}</p>
                </div>}




    {mixerOpen && <div className="studio-mixer-backdrop" onClick={() => setMixerOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Mixer" className="studio-mixer-modal" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">Mixer</h4>
            <p className="text-xs text-tinta/55">Ajuste fino de cada naipe, salvo com a composição e sincronizado com o painel de instrumentos. Solo isola; mudo silencia; reverb é a sala gerada no aparelho. Tudo regulável durante a reprodução, sem parar.</p>
          </div>
          <button ref={mixerCloseRef} type="button" onClick={() => setMixerOpen(false)} aria-label="Fechar o mixer" title="Fechar (Esc)" className="btn btn-sol !px-3 !py-1.5 text-sm"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <div className="studio-mixer-channels mt-4">
          {[
            ...arrangementEntries.map((entry) => ({ id: entry.id, name: entry.label })),
            ...instruments.filter((instrument) => !arrangementEntries.some((entry) => entry.id === instrument.id)).map((instrument) => ({ id: instrument.id as string, name: instrument.name })),
          ].map((instrument) => {
            const own = mixer.tracks[instrument.id] ?? DEFAULT_TRACK_MIXER;
            return <div key={instrument.id} data-track-id={instrument.id} className={`studio-mixer-channel ${selectedTrackId === instrument.id ? "studio-mixer-channel-selected" : ""}`}>
              <button type="button" onClick={() => selectTrack(instrument.id)} className="w-full truncate text-center text-sm font-black text-tinta" title={`Editar ${instrument.name}`}>{instrument.name}</button>
              <div className="mt-2 flex justify-center gap-1">
                <button type="button" aria-pressed={own.mute} aria-label={`Mudo: ${instrument.name}`} onClick={() => updateMixer(instrument.id, { mute: !own.mute })} className={`rounded-full px-2 py-1 text-[11px] font-black ${own.mute ? "bg-sol text-creme" : "bg-areia text-tinta/60"}`}>Mudo</button>
                <button type="button" aria-pressed={own.solo} aria-label={`Solo: ${instrument.name}`} onClick={() => updateMixer(instrument.id, { solo: !own.solo })} className={`rounded-full px-2 py-1 text-[11px] font-black ${own.solo ? "bg-lago text-creme" : "bg-areia text-tinta/60"}`}>Solo</button>
              </div>
              <label className="studio-mixer-fader-label">Volume · {Math.round(own.volume * 100)}%
                <input className="studio-mixer-fader accent-[#28799F]" type="range" min="0" max="1.5" step="0.01" value={own.volume} onChange={(event) => updateMixer(instrument.id, { volume: Number(event.target.value) })} aria-label={`Volume de ${instrument.name}`} />
              </label>
              <label className="block text-[11px] font-bold text-tinta/60">Reverb · {Math.round((own.reverb ?? 0) * 100)}%
                <input className="w-full accent-[#28799F]" type="range" min="0" max="1" step="0.01" value={own.reverb ?? 0} onChange={(event) => updateMixer(instrument.id, { reverb: Number(event.target.value) })} aria-label={`Reverb de ${instrument.name}`} />
                <span className="flex justify-between text-[10px] font-black text-tinta/45" aria-hidden="true"><span>seco</span><span>sala</span></span>
              </label>
              <label className="block text-[11px] font-bold text-tinta/60">Pan · {panLabel(own.pan)}
                <input className="w-full accent-[#F9834E]" type="range" min="-1" max="1" step="0.05" value={own.pan} onChange={(event) => updateMixer(instrument.id, { pan: Number(event.target.value) })} aria-label={`Pan de ${instrument.name} (L esquerda, R direita)`} />
                <span className="flex justify-between text-[10px] font-black text-tinta/45" aria-hidden="true"><span>L</span><span>centro</span><span>R</span></span>
              </label>
            </div>;
          })}
          <div className="studio-mixer-channel studio-mixer-master">
            <p className="truncate text-center text-sm font-black">Master</p>
            <p className="mt-2 text-center text-[11px] font-bold text-creme/75">Volume geral</p>
            <label className="studio-mixer-fader-label !text-creme/85">Master · {Math.round(mixer.masterVolume * 100)}%
              <input className="studio-mixer-fader accent-[#F9834E]" type="range" min="0" max="1.5" step="0.01" value={mixer.masterVolume} onChange={(event) => updateMasterVolume(Number(event.target.value))} aria-label="Volume geral (master)" />
            </label>
            <p className="text-center text-[10px] font-bold text-creme/65">vale para a música toda</p>
          </div>
        </div>
      </div>
    </div>}

    {/* Canvas só pauta: barrinha fina de escrita à esquerda e a
        folha em largura toda. Nada de barras laterais fixas. */}
    <div className="studio-canvas mt-3">


      <main className="min-w-0 rounded-2xl border border-tinta/10 bg-white p-2.5 sm:p-4" aria-label="Partitura e editor do instrumento selecionado">
        {activeSection ? <>
          {panels.partHeaderVisible ? (<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="chip bg-lago text-creme">{activeSection.name}</span>
            <h4 className="font-display text-xl leading-none text-lago">{selectedLabel}</h4>
            {!currentTrack && <button type="button" onClick={() => addTrack(selectedVoice)} className="btn btn-sol !px-3 !py-1.5 text-xs">＋ Adicionar {selectedInstrument?.name ?? selectedVoice} a esta parte</button>}
            <span className="bar-controls-stepper" role="group" aria-label="Compassos da parte na folha">
              <button type="button" data-bars-minus="true" aria-label="Remover um compasso da parte" title="Remover compasso (avisa se houver conteúdo; Ctrl+Z desfaz)"
                disabled={activeSection.bars <= 1} onClick={() => setSectionBars(activeSection.bars - 1)}>−</button>
              <strong aria-live="polite" title="Compassos desta parte">{activeSection.bars} {activeSection.bars === 1 ? "compasso" : "compassos"}</strong>
              <button type="button" data-bars-plus="true" aria-label="Adicionar um compasso à parte" title="Adicionar compasso à folha"
                disabled={activeSection.bars >= Math.min(64, Math.max(1, 256 - (totalBars - activeSection.bars)))}
                onClick={() => setSectionBars(activeSection.bars + 1)}>+</button>
            </span>
            {(currentTrack?.composition.pickupSteps ?? 0) > 0 && <span className="chip bg-sol-100 text-sol-700" data-pickup-chip="true">
              Anacruse de {currentTrack!.composition.pickupSteps} {currentTrack!.composition.pickupSteps === 1 ? "passo" : "passos"} · {currentTrack!.composition.timeSignature}
            </span>}
            {hiddenEntries.length > 0 && <span className="text-[11px] font-bold text-sol-700">
              {hiddenEntries.length} pauta(s) oculta(s), tocando: {hiddenEntries.map((entry) => entry.label).join(", ")}
            </span>}
            <button type="button" onClick={() => panels.setPartHeaderVisible(false)} className="studio-collapse-btn" aria-label="Ocultar o cabeçalho da parte — volta pela faixa com o nome da parte" title="Ocultar o cabeçalho da parte"><ChevronUpIcon className="h-5 w-5" /></button>
          </div>) : (
            /* Cabeçalho recolhido: vira uma faixa fina com só o nome da
               parte e do naipe — ela mesma é o puxador de volta. O botão
               de adicionar continua no painel Instrumentos (trilho
               esquerdo); o stepper de compassos continua na barra
               inferior e no painel Detalhes. */
            <button type="button" onClick={() => panels.setPartHeaderVisible(true)} className="studio-canvas-strip" aria-label={`Mostrar o cabeçalho da parte ${activeSection.name} (${selectedLabel})`} title="Mostrar o cabeçalho da parte">
              <span className="chip bg-lago text-creme">{activeSection.name}</span>
              <span className="truncate">{selectedLabel}</span>
              <ChevronDownIcon className="ml-auto h-4 w-4 shrink-0" />
            </button>
          )}
          {/* Cabeçalho do estudo: alternância rápida (só admin) entre
              a batida e o exemplo público + chips dos naipes para
              trocar rápido, com ＋ instrumento e × para remover.
              Fica sempre visível no estudo, mesmo sem naipe nenhum,
              para re-adicionar. */}
          {studyMode && activeSection && <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Estudo de batida">
            {canUseAdminDestinations && <span className="inline-flex rounded-full bg-areia p-1" role="group" aria-label="Editar a batida ou o exemplo público">
              <button type="button" aria-pressed="true" className="min-h-9 rounded-full bg-lago px-3 py-1.5 text-xs font-black text-creme">Batida</button>
              <button type="button" onClick={() => { stopPreview(); onDestinationChange?.("public"); }} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-black text-tinta/70">Exemplo público</button>
            </span>}
            <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Naipes do estudo">
              {activeEntries.map((entry) => {
                const selected = selectedTrackId === entry.id;
                return <span key={entry.id} className={`inline-flex items-center rounded-full py-1 pl-3 pr-1 text-xs font-black ${selected ? "bg-sol text-creme" : "bg-areia text-tinta/70"}`}>
                  <button type="button" aria-pressed={selected} onClick={() => selectTrack(entry.id)} className="inline-flex min-h-7 items-center">{entry.label}</button>
                  <button type="button" onClick={() => removeTrack(entry.id)} aria-label={`Remover ${entry.label} do estudo`} title={`Remover ${entry.label} do estudo (dá para desfazer)`} className="ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-black/10"><CloseIcon className="h-3.5 w-3.5" /></button>
                </span>;
              })}
              <button type="button" onClick={() => openLeftPanel("instrumentos")} className="inline-flex min-h-9 items-center rounded-full bg-areia px-3 py-1.5 text-xs font-black text-tinta/70">＋ instrumento</button>
            </span>
          </div>}
          {studyMode && activeSection && activeEntries.length === 0 && <p className="mt-2 text-xs font-bold text-tinta/60">Nenhum instrumento no estudo ainda — toque em ＋ instrumento para adicionar um naipe.</p>}
          {!studyMode && currentTrack && (selectedVoice === "baixo" || selectedVoice === "guitarra") && visibleTab === "grade" && (
            <div className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-tinta/50">Acordes da parte</p>
              <div className="studio-chord-track mt-1" role="group" aria-label="Acordes alinhados aos 16 passos">
                {currentTrack.composition.chords.map((chord, index) => <button key={index} type="button" onClick={() => { setSelectedStep(index * cellsPerStep); setEditorTab("acordes"); }} aria-label={`Passo ${index + 1}${chord ? `: acorde ${chord}` : ": sem acorde"}. Abrir o montador de acordes`} className={`studio-chord-cell ${Math.floor(selectedStep / cellsPerStep) === index ? "studio-chord-cell-selected" : ""} ${previewing && previewStep === index && previewSection === arrangement.sections.findIndex((section) => section.id === activeSectionId) ? "studio-chord-cell-playing" : ""} ${beatStartsFor(currentTrack.composition.timeSignature ?? "4/4").includes(index) ? "studio-chord-cell-beat" : ""}`}><span className="studio-chord-step">{STEP_NAMES[index]}</span><span className="studio-chord-symbol">{chord || "—"}</span></button>)}
              </div>
            </div>
          )}

          {visibleTab === "grade" && currentTrack && <div className="mt-3">
            {editorTabs.some((item) => item.key === "pauta") && <button type="button" data-back-to-sheet="true" onClick={() => setEditorTab("pauta")} className="btn btn-creme !px-3 !py-1.5 text-xs font-extrabold" title="Fechar o editor de batidas e voltar à folha da partitura"><BackArrow /> Voltar à pauta</button>}
            {currentTrack.soundSlots.length > 0 ? <>
              {selectedVoice === "guira"
                ? <p className="field-label">Tipo de som<span className="mt-1 block rounded-xl bg-areia px-3 py-2 text-sm font-bold text-tinta">{selectedLabel} · seco (1 tempo) + arrastado (2 tempos) + tercina (3 secos em 2 tempos)</span></p>
                : selectedVoice === "timbau"
                ? <p className="field-label">Tipo de som<span className="mt-1 block rounded-xl bg-areia px-3 py-2 text-sm font-bold text-tinta">{selectedLabel} · open + slap + grave · 27 tipos: simples, duplo e tercinas (cheia, com pausa e só uma nota)</span></p>
                : <label className="field-label">Tipo de som<select className="input mt-1" value={currentSlot?.id ?? ""} onChange={(event) => setSelectedSlotId(event.target.value)}>{currentTrack.soundSlots.map((slot) => <option key={slot.id} value={slot.id}>{slot.name}</option>)}</select></label>}
              {gridSlot && <>
                {selectedVoice === "timbau" && <div className="mt-3"><TimbauPatternPanel gridId="composition-timbau" subdivision={subdivision} selectedEvent={timbauBrush} onSelectEvent={setTimbauBrush} onPlaceEvent={(event, index) => placeTimbauEvent(index, event)} onDragHover={setTimbauDragHover} /></div>}
                {(isPercussion || melodicExcerptActive) && <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={importGridToStaff} className="btn btn-sol !px-5 !py-2.5 text-sm font-extrabold" title={melodicExcerptActive ? "Converte o ritmo da grade em notação na pauta e abre a pauta — só o ritmo vai; as alturas ficam na pauta e os ataques novos herdam a altura da nota escrita mais próxima" : "Converte a grade em notação na pauta e abre a pauta"}>Transpor pra pauta</button>
                  {selectedVoice === "timbau"
                    ? <TimbauSourceIndicator composition={currentTrack.composition} />
                    : <StaffSourceIndicator composition={currentTrack.composition} />}
                </div>}
                <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Tamanho do editor de batidas">
                  <span className="text-xs font-extrabold text-tinta/60">Tamanho do trecho</span>
                  <span className="inline-flex rounded-full bg-areia p-1" role="group" aria-label="Escolher o tamanho do trecho em passos">
                    {sizeOptions.map((steps) => <button key={steps} type="button" data-beat-steps={steps} aria-pressed={currentTrack.beatSteps === steps} onClick={() => changeBeatSteps(steps)} className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-black ${currentTrack.beatSteps === steps ? "bg-lago text-creme" : "text-tinta/70"}`}>{steps} passos</button>)}
                  </span>
                  <span className="inline-flex rounded-full bg-areia p-1" role="group" aria-label="Subdivisão do trecho: semicolcheia ou fusa">
                    {([16, 32] as const).map((sub) => <button key={sub} type="button" data-subdivision={sub} aria-pressed={subdivision === sub} onClick={() => changeSubdivision(sub)} className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-black ${subdivision === sub ? "bg-lago text-creme" : "text-tinta/70"}`} title={sub === 32 ? "Fusa: cada célula vale 3 ticks (metade da semicolcheia). A tercina não cabe aqui e fica preservada na pauta." : "Semicolcheia: cada célula vale 6 ticks."}>{sub === 16 ? "Semicolcheia" : "Fusa"}</button>)}
                  </span>
                  <span className="text-[11px] text-tinta/55">vale só para {selectedLabel}; a pauta segue inteira</span>
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <button type="button" data-library-save-pattern="true" onClick={() => openLibrarySave("padrao")} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold" title={`Salvar o padrão atual de ${selectedLabel} (${trackSizeLabel(currentTrack.beatSteps, subdivision)}) com nome, na biblioteca deste aparelho`}>Salvar padrão</button>
                    <button type="button" onClick={() => setLibraryOpen(true)} aria-haspopup="dialog" className="btn btn-creme !px-3 !py-2 text-xs font-extrabold" title="Abrir a biblioteca de trechos e padrões deste aparelho">Biblioteca{libraryItems.length ? ` (${libraryItems.length})` : ""}</button>
                  </span>
                </div>
                {subdivision === 32 && <p className="mt-2 text-[11px] font-semibold text-tinta/60">Em fusa cada célula vale 3 ticks: a tercina não cabe na grade (os ataques de 4 ticks não alinham com as células de 3 ticks) — ela fica preservada na pauta e continua soando. Para escrever fusa na pauta, escolha o valor de fusa na barra de escrita.</p>}
                {beatExcerpt && beatExcerpt.sectionId === activeSection.id && beatExcerpt.trackId === selectedTrackId && <div className="mt-3 rounded-2xl border border-sol/40 bg-sol-100 p-3" role="status" data-beat-excerpt="true">
                  <p className="text-sm font-extrabold text-sol-700">Trecho da {beatExcerpt.staff === "bass" ? "pauta de baixo" : beatExcerpt.staff === "treble" ? "pauta de cima" : "pauta"} no editor: {beatExcerpt.steps} {subdivision === 32 ? "células" : "passos"} a partir do compasso {Math.floor(beatExcerpt.startTick / 96) + 1}, {subdivision === 32 ? "célula" : "passo"} {Math.floor((beatExcerpt.startTick % 96) / ticksPerCell) + 1}.</p>
                  {beatExcerpt.warnings.map((warning) => <p key={warning} className="mt-1 text-xs font-semibold text-tinta/70">{warning}</p>)}
                  {beatExcerpt.preserved.length > 0
                    ? <><p className="mt-1 text-xs font-semibold text-tinta/70">A grade não representa {beatExcerpt.preserved.length} nota(s) deste trecho. Elas <strong>não foram apagadas</strong>: continuam na pauta, continuam soando e voltam com o trecho ao transpor pra pauta. Se um toque novo da grade cair em cima delas, a nota preservada vence e o site avisa.</p>
                      <ul className="mt-1 list-disc pl-5 text-xs font-semibold text-tinta/70">{beatExcerpt.preserved.map((note, index) => <li key={`${note.kind}-${preservedNoteTick(note)}-${index}`}>{describePreservedNote(note)}</li>)}</ul></>
                    : <p className="mt-1 text-xs font-semibold text-tinta/70">Tudo do trecho coube na grade. “Transpor pra pauta” devolve só este trecho, sem mexer no resto da pauta.</p>}
                  {beatExcerpt.staff && <p className="mt-1 text-xs font-semibold text-tinta/70">A grade edita só o ritmo: as alturas ficam na pauta. Ataques novos criados na grade ganham, ao transpor, a altura da nota escrita mais próxima na mesma pauta (ou a altura de referência do naipe, se não houver nota escrita).</p>}
                  <button type="button" onClick={() => setBeatExcerpt(null)} className="mt-2 text-xs font-bold text-lago underline" title={beatExcerpt.staff ? "Desliga o trecho; para transpor de novo, envie a pauta à grade outra vez" : undefined}>{beatExcerpt.staff ? "Desligar do trecho" : "Desligar do trecho (transpor passa a substituir a pauta inteira)"}</button>
                </div>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><h5 className="font-bold text-tinta">Ritmo · {trackSizeLabel(currentTrack.beatSteps, subdivision)} · {currentTrack.composition.timeSignature ?? "4/4"}</h5><span className="text-xs text-lago">{gridSlot.source === "sample" ? "Gravação real configurada" : "Timbre sintético"}</span></div>
                {Array.from({ length: currentTrack.beatSteps / cellsPerBar }, (_, barIndex) => <div key={barIndex} className="mt-2" data-beat-bar={barIndex + 1}>
                  {currentTrack.beatSteps > cellsPerBar && <p className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-tinta/50">Compasso {barIndex + 1} do trecho · {subdivision === 32 ? "células" : "passos"} {barIndex * cellsPerBar + 1}–{barIndex * cellsPerBar + cellsPerBar}</p>}
                <div className="music-step-grid w-full min-w-0" role="group" aria-label={`Grade de ${trackSizeLabel(currentTrack.beatSteps, subdivision)}, compasso ${barIndex + 1}`} data-timbau-grid={selectedVoice === "timbau" ? "composition-timbau" : undefined}>{gridSlot.pattern.slice(barIndex * cellsPerBar, barIndex * cellsPerBar + cellsPerBar).map((value, offset) => { const index = barIndex * cellsPerBar + offset;
                  const kind = selectedVoice === "guira" ? guiraCellKind(gridSlot, index, subdivision) : null;
                  const timbauEvent = selectedVoice === "timbau" ? timbauCellEvent(gridSlot, index) : 0;
                  const timbauKind = selectedVoice === "timbau" && timbauEvent > 0 ? timbauEventPatternKind(timbauEvent) : null;
                  const isDrag = kind === "drag";
                  // Percussão genérica: tercina de estudo antigo
                  // (scrapeSteps 3) e continuação de nota de 2 passos.
                  const genericContinuation = selectedVoice !== "guira" && selectedVoice !== "timbau" ? isGenericPercussionContinuation(gridSlot, index) : false;
                  const genericTriplet = selectedVoice !== "guira" && selectedVoice !== "timbau" && value > 0 && (gridSlot.scrapeSteps?.[index] ?? 0) === 3;
                  const genericContinuationTriplet = genericContinuation && (gridSlot.scrapeSteps?.[index - 1] ?? 0) === 3;
                  const isTriplet = kind === "triplet" || (timbauKind?.startsWith("triplet") ?? false) || genericTriplet;
                  const timbauContinuation = selectedVoice === "timbau" ? timbauContinuationEvent(gridSlot, index) : 0;
                  const isContinuation = kind === "continuation" || timbauContinuation > 0 || genericContinuation;
                  const prevKind = selectedVoice === "guira" && index > 0 ? guiraCellKind(gridSlot, index - 1) : null;
                  const gesture = selectedVoice === "guira"
                    ? isDrag ? `arrastado · 2 tempos (ocupa ${subdivision === 32 ? "esta célula e as 3 seguintes" : "este passo e o próximo"})`
                    : isTriplet ? "tercina · 3 secos em 2 tempos (ocupa este passo e o próximo)"
                    : isContinuation ? (prevKind === "triplet" ? "continuação da tercina — sem som próprio" : "continuação do arrasto — sem som próprio")
                    : kind === "dry" ? "seco · 1 tempo"
                    : "silêncio"
                    : selectedVoice === "timbau"
                    ? isContinuation ? (isTimbauDoubleEvent(timbauContinuation) ? "continuação do duplo — sem som próprio" : "continuação da tercina — sem som próprio")
                    : timbauEvent === 0 ? "silêncio"
                    : timbauKind?.startsWith("triplet") ? `${timbauEventLabel(timbauEvent)} · figura de tercina em 2 passos (ocupa este passo e o próximo)`
                    : timbauKind === "double" ? `${timbauEventLabel(timbauEvent)} · 2 toques espaçados em um tempo inteiro (ocupa ${subdivision === 32 ? "esta célula e as 7 seguintes" : "este passo e os 3 seguintes"})`
                    : `${timbauEventLabel(timbauEvent)} · ${timbauKind === "fusa" ? "1 célula" : subdivision === 32 ? "2 células" : "1 passo"}`
                    : isTriplet ? "tercina · 3 toques em 2 tempos (ocupa este passo e o próximo)"
                    : isContinuation ? (genericContinuationTriplet ? "continuação da tercina — sem som próprio" : "continuação da nota de 2 passos — sem som próprio")
                    : value === 0 ? "silêncio" : (value === 2 ? "acento" : "toque normal");
                  const cellClass = selectedVoice === "guira"
                    ? isDrag ? `step-pad-accent ring-2 ring-sol ${index % beatCells === beatCells - 1 ? "step-pad-drag-wrap" : ""}`
                    : isTriplet ? `step-pad-on ring-2 ring-sol ${index % beatCells === beatCells - 1 ? "step-pad-drag-wrap" : ""}`
                    : isContinuation ? `step-pad-accent opacity-60 ${index % beatCells === 0 ? "step-pad-continuation-wrap" : ""}`
                    : kind === "dry" ? "step-pad-on"
                    : "step-pad-off"
                    : selectedVoice === "timbau"
                    ? isContinuation ? `step-pad-accent opacity-60 ${index % beatCells === 0 ? "step-pad-continuation-wrap" : ""}`
                    : timbauCellClass(timbauEvent, index)
                    : isTriplet ? `step-pad-on ring-2 ring-sol ${index % beatCells === beatCells - 1 ? "step-pad-drag-wrap" : ""}`
                    : isContinuation ? `step-pad-accent opacity-60 ${index % beatCells === 0 ? "step-pad-continuation-wrap" : ""}`
                    : value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off";
                  const absolutePreviewStep = previewBar >= 0 && previewStep >= 0 ? previewBar * cellsPerBar + previewCell : -1;
                  const playing = previewing && absolutePreviewStep >= 0 && absolutePreviewStep % currentTrack.beatSteps === index && previewSection === arrangement.sections.findIndex((section) => section.id === activeSectionId);
                  const isBeatStart = cellIsBeatStart(index, currentTrack.composition.timeSignature ?? "4/4", subdivision);
                  return <button
                    key={index}
                    type="button"
                    data-timbau-step={selectedVoice === "timbau" ? index : undefined}
                    onClick={() => { setSelectedStep(index); updateCell(index); }}
                    onDragOver={selectedVoice === "timbau" ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setTimbauDragHover(index); } : undefined}
                    onDragLeave={selectedVoice === "timbau" ? () => setTimbauDragHover((hover) => hover === index ? null : hover) : undefined}
                    onDrop={selectedVoice === "timbau" ? (event) => { event.preventDefault(); setTimbauDragHover(null); const dropped = Number(event.dataTransfer.getData("application/x-bsp-timbau-event") || event.dataTransfer.getData("text/plain")); if (Number.isInteger(dropped)) placeTimbauEvent(index, dropped); } : undefined}
                    disabled={isContinuation && selectedVoice !== "timbau"}
                    aria-disabled={isContinuation || undefined}
                    aria-label={`${subdivision === 32 ? "Célula" : "Passo"} ${index + 1}: ${gesture}`}
                    aria-pressed={value > 0 && !isContinuation}
                    className={`step-pad ${cellClass} ${playing ? "step-pad-playing" : ""} ${isBeatStart ? "step-pad-beat" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""} ${selectedVoice === "timbau" && timbauDragHover === index ? "step-pad-drop" : ""}`}
                  >
                    <span className="step-pad-count">{index + 1}</span>
                    <span className="step-pad-subdivision">{cellStepLabel(index, subdivision)}</span>
                    {selectedVoice === "timbau" && timbauEvent > 0
                      ? <TimbauPatternIcon event={timbauEvent} className="timbau-cell-icon" />
                      : <span className="step-pad-state" aria-hidden="true" />}
                  </button>;
                })}</div>
                </div>)}
                {selectedVoice === "guira" ? <div className="mt-4 rounded-xl bg-areia p-3">
                  <p className="text-xs font-extrabold text-lago">Guira · {subdivision === 32 ? "2 toques" : "3 toques"}</p>
                  <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">{subdivision === 32
                    ? <>Clique numa célula para alternar: silêncio → <strong>seco</strong> (1 célula) → <strong>arrastado</strong> (4 células) → silêncio. O arrastado ocupa a célula clicada e as 3 seguintes, que ficam como continuação, sem som próprio. Nas últimas 3 células do trecho só cabe o seco. A tercina não cabe em fusa e fica preservada na pauta.</>
                    : <>Clique numa célula para alternar: silêncio → <strong>seco</strong> (1 passo) → <strong>arrastado</strong> (2 passos) → <strong>tercina</strong> (3 secos em 2 passos) → silêncio. O arrastado e a tercina ocupam o passo clicado e o próximo, que fica como continuação, sem som próprio. No último passo do trecho só cabe o seco.</>}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Seco · 1 tempo</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Arrastado · 2 tempos</span>{subdivision === 16 && <span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · 3 secos em 2 tempos</span>}</div>
                </div> : selectedVoice === "timbau" ? <div className="mt-4 rounded-xl bg-areia p-3">
                  <p className="text-xs font-extrabold text-lago">Timbau · {subdivision === 32 ? "30 tipos de som" : "27 tipos de som"}</p>
                  <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">{subdivision === 32
                    ? <>Escolha a figura no painel <strong>Tipos de som</strong> acima da grade: <strong>arraste</strong> para uma célula ou <strong>toque na figura e depois nas células</strong> para pintar; a <strong>borracha</strong> apaga a figura inteira. Cada figura mostra o desenho da nota — fusa (1 célula), simples (2 células) e duplo (2 toques espaçados em um tempo inteiro, 8 células). Sem tercina: ela não alinha com as células de fusa e fica preservada na pauta. As células seguintes de uma figura ficam como continuação, sem som próprio: o duplo precisa de 8 células livres até o fim do trecho. Sem pincel selecionado, clicar numa célula continua alternando pelos 12 toques (simples, fusa e duplo de cada som).</>
                    : <>Escolha a figura no painel <strong>Tipos de som</strong> acima da grade: <strong>arraste</strong> para um passo ou <strong>toque na figura e depois nos passos</strong> para pintar; a <strong>borracha</strong> apaga a figura inteira. Cada figura mostra o desenho da nota — simples (1 passo), duplo (2 toques espaçados em um tempo inteiro, 4 passos) e tercinas em 2 passos: cheia, com pausa na 1ª, 2ª ou 3ª nota, ou soando só a 1ª, só a 2ª ou só a 3ª nota. Os passos seguintes de uma figura ficam como continuação, sem som próprio: a tercina não cabe no último passo e o duplo precisa de 4 passos livres até o fim do trecho. Sem pincel selecionado, clicar numa célula continua alternando pelos 9 toques originais.</>}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Open</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Slap</span><span className="text-[#123F57]"><span className="step-pad-grave mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]" />Grave</span>{subdivision === 16 && <span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · figura em 2 passos</span>}<span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Duplo · um tempo inteiro ({subdivision === 32 ? "8 células" : "4 passos"})</span></div>
                </div> : <p className="mt-2 text-[11px] text-tinta/50">Clique para alternar entre silêncio, toque normal e acento. O contorno marca o início de cada tempo da fórmula.</p>}
              </>}
            </> : <p className="rounded-xl bg-areia p-4 text-sm text-tinta/60">Este naipe não tem grade de percussão.</p>}
            {selectedVoice === "guitarra" && <div className="mt-5 border-t border-tinta/10 pt-4"><h5 className="font-bold text-lago">Batida base da guitarra</h5><p className="text-xs text-tinta/55">Onde a guitarra ataca o acorde ativo: silêncio → batida → acento.</p><div className="studio-guitar-base mt-3 grid grid-cols-8 gap-1.5">{currentTrack.composition.guitarBase.map((value, index) => <button key={index} type="button" aria-label={`Batida base no passo ${index + 1}: ${value === 2 ? "acento" : value === 1 ? "batida" : "silêncio"}`} aria-pressed={value !== 0} onClick={() => { setSelectedStep(index * cellsPerStep); updateComposition("guitarBase", index, ((value + 1) % 3) as 0 | 1 | 2); }} className={`rounded-lg py-2 text-xs font-bold ${value === 2 ? "bg-sol text-creme" : value === 1 ? "bg-lago text-creme" : "bg-areia text-tinta/50"} ${beatStartsFor(currentTrack.composition.timeSignature ?? "4/4").includes(index) ? "ring-1 ring-lago/60" : ""}`}>{index + 1}</button>)}</div></div>}
          </div>}

          {visibleTab === "pauta" && <>

            {panels.selectionVisible ? (<div className="score-selection-toolbar mt-3" data-score-selection-toolbar="true" aria-label="Seleção de trecho da pauta">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-pressed={Boolean(activeScoreSelection)} onClick={toggleScoreSelection} className={`btn !px-3 !py-2 text-xs font-extrabold ${activeScoreSelection ? "btn-sol" : "btn-creme"}`}>
                  {activeScoreSelection ? "Limpar seleção" : "Selecionar trecho"}
                </button>
                {activeScoreSelection ? <>
                  <span className="text-xs font-extrabold text-lago" aria-live="polite">
                    Trecho: {scoreSelectionLabel(activeScoreSelection)} · {scoreSelectionEntries.length ? scoreSelectionEntries.map((entry) => entry.label).join(", ") : "escolha um instrumento"}
                  </span>
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <button type="button" onClick={copyScoreExcerpt} disabled={!activeScoreSelection.trackIds.length} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold disabled:opacity-40" title="Copiar o trecho (Ctrl+C)">Copiar</button>
                    <button type="button" data-library-save-excerpt="true" onClick={() => openLibrarySave("trecho")} disabled={!activeScoreSelection.trackIds.length} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold disabled:opacity-40" title="Salvar este trecho com nome na biblioteca deste aparelho, para reutilizar e mandar como exemplo">Salvar trecho</button>
                    <button type="button" onClick={pasteScoreExcerpt} disabled={!scoreClipboard || !activeScoreSelection.trackIds.length} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold disabled:opacity-40" title={scoreClipboard ? "Colar na seleção, substituindo o destino (Ctrl+V). Se a seleção ainda é a origem, cola logo depois, duplicando." : "Copie um trecho primeiro"}>Colar</button>
                    <button type="button" onClick={deleteScoreExcerpt} disabled={!activeScoreSelection.trackIds.length} className="btn btn-creme !px-3 !py-2 text-xs font-extrabold text-sol-700 disabled:opacity-40" title="Apagar o trecho nos instrumentos selecionados (Del). Dá para desfazer.">Apagar</button>
                    <button type="button" onClick={() => void playScoreExcerpt()} disabled={preparingPreview || !activeScoreSelection.trackIds.length} aria-pressed={previewing && previewMode === "excerpt"} className={`btn !px-3 !py-2 text-xs font-extrabold disabled:opacity-40 ${previewing && previewMode === "excerpt" ? "btn-sol" : "btn-creme"}`} title="Tocar só este trecho, em loop, nos instrumentos selecionados">
                      {previewing && previewMode === "excerpt" ? <><StopIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Parar loop</> : <><PlayIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Tocar trecho em loop</>}
                    </button>
                  </span>
                </> : <span className="text-[11px] font-semibold text-tinta/60">Copiar, colar, apagar, loop e biblioteca, em um ou vários instrumentos.</span>}
                <button type="button" onClick={() => panels.setSelectionVisible(false)} className="studio-collapse-btn" aria-label="Ocultar a linha de seleção de trecho — volta pela faixa Seleção de trecho" title="Ocultar a linha de seleção"><ChevronUpIcon className="h-5 w-5" /></button>
              </div>
              {activeScoreSelection && <>
                <div className="score-selection-ruler-scroll mt-2">
                  <div
                    className="score-selection-ruler"
                    data-score-ruler="true"
                    role="slider"
                    aria-label={`Régua do trecho da parte ${activeSection.name}. Arraste para selecionar o intervalo de tempo.`}
                    aria-valuemin={1}
                    aria-valuemax={activeSection.bars * 16}
                    aria-valuenow={activeScoreSelection.startTick / 6 + 1}
                    aria-valuetext={scoreSelectionLabel(activeScoreSelection)}
                    tabIndex={0}
                    style={{ minWidth: `${Math.max(320, activeSection.bars * 176)}px`, backgroundImage: `repeating-linear-gradient(to right, rgba(40,121,159,0.14) 0 1px, transparent 1px calc(100% / ${activeSection.bars * 16}))` }}
                    onPointerDown={handleScoreRulerPointerDown}
                    onPointerMove={handleScoreRulerPointerMove}
                    onPointerUp={handleScoreRulerPointerUp}
                    onPointerCancel={handleScoreRulerPointerUp}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                        event.preventDefault();
                        const delta = event.key === "ArrowRight" ? 1 : -1;
                        if (event.shiftKey) adjustScoreSelection("end", delta);
                        else {
                          const length = activeScoreSelection.endTick - activeScoreSelection.startTick;
                          const startTick = Math.max(0, Math.min(activeSection.bars * 96 - length, activeScoreSelection.startTick + delta * 6));
                          updateScoreSelection({ ...activeScoreSelection, startTick, endTick: startTick + length });
                        }
                      }
                    }}
                  >
                    {Array.from({ length: activeSection.bars }, (_, bar) => (
                      <span key={bar} className="score-selection-ruler-bar" style={{ left: `${(bar / activeSection.bars) * 100}%`, width: `${100 / activeSection.bars}%` }}>
                        <span className="score-selection-ruler-bar-label">Compasso {bar + 1}</span>
                      </span>
                    ))}
                    <span
                      className="score-selection-ruler-range"
                      data-score-selection-range="true"
                      style={{
                        left: `${(activeScoreSelection.startTick / (activeSection.bars * 96)) * 100}%`,
                        width: `${((activeScoreSelection.endTick - activeScoreSelection.startTick) / (activeSection.bars * 96)) * 100}%`,
                      }}
                    >
                      <span className="score-selection-ruler-handle score-selection-ruler-handle-start" aria-hidden="true" />
                      <span className="score-selection-ruler-handle score-selection-ruler-handle-end" aria-hidden="true" />
                    </span>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="flex items-center gap-1 text-[11px] font-extrabold text-tinta/60">
                    Início
                    <button type="button" aria-label="Mover início do trecho um passo para trás" onClick={() => adjustScoreSelection("start", -1)} className="score-selection-step-button">−</button>
                    <button type="button" aria-label="Mover início do trecho um passo para frente" onClick={() => adjustScoreSelection("start", 1)} className="score-selection-step-button">+</button>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] font-extrabold text-tinta/60">
                    Fim
                    <button type="button" aria-label="Mover fim do trecho um passo para trás" onClick={() => adjustScoreSelection("end", -1)} className="score-selection-step-button">−</button>
                    <button type="button" aria-label="Mover fim do trecho um passo para frente" onClick={() => adjustScoreSelection("end", 1)} className="score-selection-step-button">+</button>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Instrumentos incluídos no trecho">
                    {activeEntries.map((entry) => {
                      const included = activeScoreSelection.trackIds.includes(entry.id);
                      const order = activeScoreSelection.trackIds.indexOf(entry.id);
                      return <button
                        key={entry.id}
                        type="button"
                        data-score-track-chip={entry.id}
                        aria-pressed={included}
                        aria-label={`${entry.label}${included ? ", incluído no trecho" : ", fora do trecho"}`}
                        onClick={() => toggleScoreTrack(entry.id)}
                        className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-black ${included ? "bg-lago text-creme" : "bg-areia text-tinta/70"}`}
                      >{included ? `✓ ${order + 1}. ` : ""}{entry.label}</button>;
                    })}
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-tinta/55">
                  Arraste na régua para escolher o tempo; os chips dizem quais instrumentos entram, todos no mesmo intervalo. Colar substitui o destino e Ctrl+Z desfaz. {scoreClipboard ? `Cópia pronta: ${scoreClipboard.durationTicks / 6} passos de ${scoreClipboard.tracks.map((track) => track.label).join(", ")} — arraste a seleção para o destino e aperte Colar.` : "Ctrl+C copia · Ctrl+V cola · Del apaga."} Pauta melódica/genérica ainda guarda 1 compasso repetindo: copiar e loop valem no trecho inteiro, mas apagar/colar nesses instrumentos só entra no compasso 1, com até 16 passos — o site avisa e não altera nada fora disso.
                </p>
              </>}
            </div>) : (
              /* Linha de seleção recolhida: vira uma faixa fina — ela
                 mesma é o puxador de volta. Copiar/colar/apagar
                 continuam por Ctrl+C/Ctrl+V/Del; o loop do trecho e o
                 salvar trecho voltam junto com a linha. */
              <button type="button" onClick={() => panels.setSelectionVisible(true)} className="studio-canvas-strip mt-3" aria-label="Mostrar a linha de seleção de trecho (copiar, colar, apagar, loop e biblioteca)" title="Mostrar a linha de seleção de trecho">
                <ChevronDownIcon className="h-4 w-4 shrink-0" />
                <span>Seleção de trecho</span>
                <span className="truncate text-[11px] font-semibold opacity-60">Copiar, colar, apagar, loop e biblioteca</span>
              </button>
            )}
            {carouselActive && <div className="mt-3 flex items-center justify-between gap-2" aria-label="Navegar entre as pautas">
              <button type="button" onClick={() => scrollCarouselTo(carouselIndex - 1)} disabled={carouselIndex <= 0} aria-label="Pauta anterior" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-areia text-lg font-black text-tinta disabled:opacity-40">‹</button>
              <span className="flex min-w-0 flex-1 items-center justify-center gap-2">
                <span className="truncate text-xs font-extrabold text-tinta" aria-live="polite">{scoreEntries[carouselIndex]?.label ?? ""} · {carouselIndex + 1} de {scoreEntries.length}</span>
                <span className="flex shrink-0 gap-1" role="group" aria-label="Escolher pauta">
                  {scoreEntries.map((entry, index) => <button key={entry.id} type="button" onClick={() => scrollCarouselTo(index)} aria-label={`Ir para a pauta de ${entry.label}`} aria-current={index === carouselIndex} className={`h-2.5 w-2.5 rounded-full ${index === carouselIndex ? "bg-sol" : "bg-tinta/25"}`} />)}
                </span>
              </span>
              <button type="button" onClick={() => scrollCarouselTo(carouselIndex + 1)} disabled={carouselIndex >= scoreEntries.length - 1} aria-label="Próxima pauta" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-areia text-lg font-black text-tinta disabled:opacity-40">›</button>
            </div>}
            <div ref={stackRef} onScroll={handleStackScroll} className="studio-score-stack mt-3" aria-label={`Partitura da parte ${activeSection.name}`}>
            {scoreEntries.length === 0 ? <div className="rounded-3xl bg-areia p-6 text-center">
              <h5 className="font-display text-xl text-lago">{hiddenEntries.length ? "Todas as pautas estão ocultas" : "A pauta está vazia nesta parte"}</h5>
              <p className="mx-auto mt-2 max-w-md text-sm text-tinta/65">{hiddenEntries.length ? "Elas continuam tocando. Mostre uma pauta no painel de instrumentos para voltar a editar." : "Nenhum instrumento nesta parte ainda. Adicione os naipes um a um, ou monte a base do bloco de uma vez com a Base pronta."}</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => openLeftPanel("instrumentos")} aria-haspopup="dialog" className="btn btn-sol"><PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Adicionar instrumento</button>
                <button type="button" onClick={quickStart} className="btn btn-creme"><SparkleIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Base pronta</button>
                <button type="button" onClick={() => setNewScoreOpen(true)} aria-haspopup="dialog" className="btn btn-creme">Nova partitura…</button>
              </div>
            </div> : scoreEntries.map((entry) => {
              const track = entry.track;
              const isSelected = entry.id === selectedTrackId && Boolean(currentTrack);
              const playingStep = previewing && previewSection === arrangement.sections.findIndex((section) => section.id === activeSectionId) ? previewStep : -1;
              const editorStep = entry.voice === "timbau" && playingStep >= 0 && previewBar >= 0
                ? previewBar * 16 + playingStep
                : playingStep;
              const entryScoreSelection = activeScoreSelection?.trackIds.includes(entry.id)
                ? { startTick: activeScoreSelection.startTick, endTick: activeScoreSelection.endTick }
                : null;
              return <section key={entry.id} data-track-id={entry.id} className={`studio-score-staff ${isSelected ? "studio-score-staff-selected" : ""}`} aria-label={`Pauta de ${entry.label}${isSelected ? " (editando)" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button type="button" onClick={() => selectTrack(entry.id)} aria-pressed={isSelected} className="min-w-0 rounded-full px-2 py-1 text-left" title={isSelected ? `Editando ${entry.label}` : `Editar ${entry.label}`}>
                    <span className="font-display text-lg leading-none text-lago">{entry.label}</span>
                    <span className="ml-2 text-[11px] font-bold text-tinta/55">{isSelected ? "editando agora" : "toque para editar"} · editor de batidas {trackSizeLabel(track.beatSteps, trackSubdivision(track))}</span>
                  </button>
                  {entry.voice === "timbau"
                    ? <TimbauSourceIndicator composition={track.composition} />
                    : <StaffSourceIndicator composition={track.composition} />}
                </div>
                {isSelected ? <MusicStaveEditor
                    instrument={selectedVoice}
                    subdivision={subdivision}
                    composition={currentTrack!.composition}
                    onChange={updateComposition}
                    currentStep={editorStep}
                    selectedStep={selectedStep}
                    onSelectStep={setSelectedStep}
                    onMeta={(patch) => replaceComposition(normalizeComposition({ ...currentTrack!.composition, ...patch }))}
                    gridPattern={currentSlot?.pattern ?? null}
                    gridScrapeSteps={currentSlot?.scrapeSteps ?? null}
                    onImportGrid={importGridToStaff}
                    onReplaceComposition={replaceCompositionWithFirstNoteWarning}
                    timbauSelection={staffSelection}
                    onTimbauSelectionChange={setStaffSelection}
                    onSendTimbauSelectionToBeatEditor={sendStaffExcerptToBeatEditor}
                    onSendStaffToGrid={(staff) => sendStaffExcerptToBeatEditor({ startTick: 0, steps: currentTrack!.beatSteps, staff })}
                    scoreSelection={entryScoreSelection}
                    writingTool={writingTool}
                    onAccidentalChange={(accidental) => applyWritingTool({ ...writingTool, accidental })}
                    onAuditionNote={auditionWrittenNote}
                    onWriteRest={writeRest}
                    onApplyWriting={applyWritingToStep}
                    barCount={activeSection.bars}
                    timbauBrushDuration={writingDurationTicks(writingTool)}
                    onTimbauBrushDurationChange={(durationTicks) => {
                      const byTicks: Record<number, WritingTool> = {
                        96: { ...writingTool, durationSteps: 16, dotted: false, triplet: false },
                        72: { ...writingTool, durationSteps: 8, dotted: true, triplet: false },
                        48: { ...writingTool, durationSteps: 8, dotted: false, triplet: false },
                        36: { ...writingTool, durationSteps: 4, dotted: true, triplet: false },
                        32: { ...writingTool, durationSteps: 8, dotted: false, triplet: true },
                        24: { ...writingTool, durationSteps: 4, dotted: false, triplet: false },
                        18: { ...writingTool, durationSteps: 2, dotted: true, triplet: false },
                        16: { ...writingTool, durationSteps: 4, dotted: false, triplet: true },
                        12: { ...writingTool, durationSteps: 2, dotted: false, triplet: false },
                        9: { ...writingTool, durationSteps: 1, dotted: true, triplet: false },
                        8: { ...writingTool, durationSteps: 2, dotted: false, triplet: true },
                        6: { ...writingTool, durationSteps: 1, dotted: false, triplet: false },
                        4: { ...writingTool, durationSteps: 1, dotted: false, triplet: true },
                        3: { ...writingTool, durationSteps: 0.5, dotted: false, triplet: false },
                      };
                      if (byTicks[durationTicks]) setWritingTool(byTicks[durationTicks]);
                    }}
                    timbauBrushSound={writingTool.rest ? "rest" : timbauBrushSound}
                    onTimbauBrushSoundChange={(sound) => {
                      setTimbauBrushSound(sound);
                      setWritingTool((tool) => ({ ...tool, rest: sound === "rest" }));
                    }}
                  />
                : <MusicStaveEditor instrument={entry.voice} composition={track.composition} onChange={() => undefined} currentStep={editorStep} compact scoreSelection={entryScoreSelection} barCount={activeSection.bars} />}
              </section>;
            })}
            </div>
            {isMelodic && currentTrack && <MelodicKeyboard
              key={selectedTrackId}
              voice={selectedVoice}
              label={selectedLabel}
              positionLabel={`${subdivision === 32 ? "célula" : "passo"} ${(selectedStep % cellsPerBar) + 1} de ${cellsPerBar} · valor da barra de escrita`}
              currentNote={currentTrack.composition.notes[selectedStep % cellsPerBar] || currentTrack.composition.bassNotes[selectedStep % cellsPerBar] || ""}
              preferFlat={writingTool.accidental === "flat" || writingTool.accidental === "doubleFlat"}
              onWriteNote={writeKeyboardNote}
            />}
          </>}

          {visibleTab === "acordes" && currentTrack && (selectedVoice === "baixo" || selectedVoice === "guitarra") && <div className="mt-3">
            <button type="button" data-back-to-sheet="true" onClick={() => setEditorTab("pauta")} className="btn btn-creme mb-3 !px-3 !py-1.5 text-xs font-extrabold" title="Fechar os acordes e voltar à folha da partitura"><BackArrow /> Voltar à pauta</button>
            <ChordBuilder
              composition={currentTrack.composition}
              selectedStep={selectedStep}
              onSelectStep={setSelectedStep}
              onApplyChord={applyChord}
              onApplyToSection={applyChordToSection}
              sectionApplyLabel={`Aplicar à parte “${activeSection.name}” inteira`}
              currentStep={previewing && previewSection === arrangement.sections.findIndex((section) => section.id === activeSectionId) ? previewStep : -1}
              voice={selectedVoice}
            />
          </div>}
        </> : <div className="rounded-3xl bg-areia p-6"><h4 className="font-display text-xl text-lago">Escolha uma parte</h4><p className="mt-2 text-sm text-tinta/65">Toque em Instrumentos, no trilho da esquerda, para escolher a parte e os naipes da partitura.</p></div>}
      </main>
    </div>
        </div>
          <aside className={`studio-rail studio-rail-right${panels.rightMode === "hidden" ? " studio-rail-hidden" : ""}${panels.rightOpen && panels.rightPanel ? " studio-rail-panel-open" : ""}`} aria-hidden={panels.rightMode === "hidden"} aria-label="Arquivo e detalhes">
            <div className={`studio-rail-strip${panels.rightMode === "hidden" ? " studio-rail-strip-hidden" : ""}`} role="tablist" aria-label="Ações do estúdio">
              <button type="button" onClick={startFreshComposition} className="studio-rail-strip-btn" title="Criar uma nova composição vazia"><PlusIcon className="h-5 w-5" /><span className="studio-rail-label">Nova</span></button>
              <button type="button" onClick={() => void runDestinationAction()} disabled={destinationAction ? destinationAction.busy || destinationAction.disabled : saving || !title.trim()} className="studio-rail-strip-btn" title={destinationAction ? destinationAction.label : destinationMeta.actionLabel}><SaveIcon className="h-5 w-5" /><span className="studio-rail-label">{destinationAction ? (destinationAction.busy ? destinationAction.busyLabel : destinationAction.label) : saving ? "Salvando…" : selectedSongId ? "Salvar" : destinationMeta.actionLabel}</span></button>
              {studyMode && <button type="button" onClick={() => void openShareStudy({ title: title.trim() || "Estudo sem título", bpm, arrangement })} aria-haspopup="dialog" className="studio-rail-strip-btn" title="Enviar este estudo em privado para uma pessoa"><MusicNoteIcon className="h-5 w-5" /><span className="studio-rail-label">Enviar estudo</span></button>}
              <button type="button" onClick={() => setLibraryOpen(true)} aria-haspopup="dialog" className="studio-rail-strip-btn" title="Biblioteca de trechos e padrões"><FolderIcon className="h-5 w-5" /><span className="studio-rail-label">Biblioteca</span></button>
              {showSavedSongs && <button type="button" onClick={() => setMyLibraryOpen(true)} aria-haspopup="dialog" className="studio-rail-strip-btn" title="Minha biblioteca: suas partituras salvas e seus trechos neste aparelho — só o que você criou"><BookIcon className="h-5 w-5" /><span className="studio-rail-label">Minha biblioteca</span></button>}
              <button type="button" onClick={() => setReceivedOpen(true)} aria-haspopup="dialog" className="studio-rail-strip-btn" title="Estudos recebidos: quem mandou, quando e do que se trata"><MailIcon className="h-5 w-5" /><span className="studio-rail-label">Recebidos</span></button>
              {!studyMode && <button type="button" role="tab" aria-selected={panels.rightPanel === "exportar" && panels.rightOpen} onClick={() => toggleRightPanel("exportar")} className="studio-rail-strip-btn" title="Exportar: MusicXML, MIDI, partes em PDF e envio"><DownloadIcon className="h-5 w-5" /><span className="studio-rail-label">Exportar</span></button>}
              {!studyMode && <button type="button" role="tab" aria-selected={panels.rightPanel === "detalhes" && panels.rightOpen} onClick={() => toggleRightPanel("detalhes")} className="studio-rail-strip-btn" title="Detalhes da parte, destino, mapa da música e partituras salvas"><ListIcon className="h-5 w-5" /><span className="studio-rail-label">Detalhes</span></button>}
              <button type="button" onClick={goToEntryOrHome} aria-haspopup="dialog" className="studio-rail-strip-btn" title={studyMode ? "Voltar para a escolha de modo do estúdio" : "Início do estúdio: Base pronta, nova partitura e suas partituras"}><HomeIcon className="h-5 w-5" /><span className="studio-rail-label">Início</span></button>
              <button type="button" onClick={() => panels.cycleRight()} aria-label={panels.rightOpen ? "Recolher o painel direito para a tira de ícones" : "Ocultar o trilho direito por completo (volta pela aba na borda da tela)"} title={panels.rightOpen ? "Recolher para a tira de ícones" : "Ocultar o trilho por completo"} className="studio-rail-strip-btn" aria-pressed={panels.rightOpen}>{panels.rightOpen ? <ChevronRightIcon className="h-5 w-5" /> : <ChevronRightIcon className="h-5 w-5" />}</button>
            </div>
            {!studyMode && panels.rightPanel === "exportar" && (
              <div className={`studio-rail-panel${panels.rightOpen ? "" : " studio-rail-panel-closed"}`} aria-hidden={!panels.rightOpen}>
              <div className="studio-rail-panel-inner">
                <div className="studio-rail-panel-head">
                  <div className="min-w-0">
                    <h4 className="font-display text-lago">Exportar</h4>
                    <p className="text-xs text-tinta/60">MusicXML, MIDI, partes em PDF e envio.</p>
                  </div>
                  <button type="button" onClick={() => panels.setRightOpen(false)} aria-label="Voltar ao menu principal" title="Voltar ao menu principal" className="btn btn-creme !px-3 !py-1.5 text-sm"><BackArrow /> Voltar ao menu</button>
                </div>
                <div className="grid gap-2">
                  <button type="button" onClick={exportMusicXml} className="studio-menu-action">Exportar MusicXML da parte</button>
                  <button type="button" onClick={exportMidi} className="studio-menu-action">Exportar MIDI da parte</button>
                  <button type="button" onClick={() => importFileRef.current?.click()} className="studio-menu-action">Importar MusicXML</button>
                  {destination === "composition" && <a href={selectedSongId ? `/estudio/partes/${selectedSongId}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!selectedSongId} title={selectedSongId ? "Abrir as partes por naipe para imprimir ou salvar em PDF" : "Salve a composição primeiro para gerar as partes"} className={`studio-menu-action ${!selectedSongId ? "pointer-events-none opacity-50" : ""}`}>Partes em PDF</a>}
                  {destination === "composition" && canSendStudy && <button type="button" onClick={() => void openShareStudy({ title: title.trim() || "Estudo sem título", bpm, arrangement })} aria-haspopup="dialog" className="studio-menu-action" title="Enviar este estudo em privado para uma pessoa"><MusicNoteIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Enviar estudo para uma pessoa</button>}
                  <p className="text-[11px] leading-relaxed text-tinta/60">MusicXML leva notas, cifras, claves, armadura, fórmula, dinâmicas, articulações, repetições e casas; MIDI leva notas, acordes, dinâmica, swing e repetições expandidas. A importação traz a primeira parte e os símbolos principais para o naipe selecionado.</p>
                </div>
              </div>
              </div>
            )}
            {!studyMode && panels.rightPanel === "detalhes" && (
              <div className={`studio-rail-panel studio-rail-panel-wide${panels.rightOpen ? "" : " studio-rail-panel-closed"}`} aria-hidden={!panels.rightOpen}>
              <div className="studio-rail-panel-inner">
                <div className="studio-rail-panel-head">
                  <div className="min-w-0">
                    <h4 className="font-display text-lago">Detalhes</h4>
                    <p className="text-xs text-tinta/60">{destinationMeta.label} · {arrangement.sections.length} partes · {totalBars} compassos · ≈ {durationLabel(totalBars, bpm)}</p>
                  </div>
                  <button type="button" onClick={() => panels.setRightOpen(false)} aria-label="Voltar ao menu principal" title="Voltar ao menu principal" className="btn btn-creme !px-3 !py-1.5 text-sm"><BackArrow /> Voltar ao menu</button>
                </div>
                <div className="grid gap-4">
                    {/* Sem a topbar, o nome da composição se edita aqui. */}
                    <div className="rounded-3xl border border-tinta/10 bg-white p-4">
                      <span className="chip bg-sol-100 text-sol-700">Composição</span>
                      <p className="mt-2 truncate text-sm font-bold text-tinta">{title.trim() || "Sem nome"}</p>
                      <p className="text-xs text-tinta/60">{destinationMeta.label} · {bpm} BPM</p>
                      <button type="button" onClick={() => setNameOpen(true)} aria-haspopup="dialog" className="btn btn-creme mt-2 !px-3 !py-1.5 text-xs font-extrabold">Renomear composição</button>
                    </div>
                    {laneEntries.length > 0 && <details className="studio-lanes-details rounded-3xl border border-tinta/10 bg-white">
                      <summary className="cursor-pointer rounded-3xl px-4 py-3 font-display text-lg text-lago">Mapa da música · trilhas × partes <span className="ml-1 align-middle text-xs font-sans font-bold text-tinta/55">abrir para mute, solo, volume e pan por trilha</span></summary>
                      <div className="studio-lanes overflow-x-auto p-3 pt-0" aria-label="Linha do tempo da música por naipe">
                      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-display text-lg text-lago">Música inteira · trilhas × partes</h4><span className="flex flex-wrap items-center gap-2"><span className="text-[11px] text-tinta/55">Clique numa célula para editar. M = mudo, S = solo. Gire as rodinhas de volume e pan L/R de cada trilha, mesmo durante o play.</span><button type="button" onClick={() => setMixerOpen(true)} aria-haspopup="dialog" aria-expanded={mixerOpen} className="btn btn-sol !px-3 !py-1.5 text-xs" title="Abrir o mixer em janela separada"><SlidersIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Mixer</button></span></div>
                      <div className="mt-2 space-y-2 sm:min-w-[640px] sm:space-y-1">
                <div className="studio-lane-sections">{arrangement.sections.map((section, index) => <button key={section.id} type="button" onClick={() => { stopPreview(); setActiveSectionId(section.id); }} className={`truncate rounded-full px-2 py-1 text-[11px] font-black ${section.id === activeSectionId ? "bg-lago text-creme" : "bg-areia text-tinta"} ${previewing && previewSection === index ? "ring-2 ring-sol" : ""}`} style={{ flex: section.bars }}>{section.name} · {section.bars}c</button>)}</div>
                {laneEntries.map((entry) => {
                  const own = mixer.tracks[entry.id] ?? DEFAULT_TRACK_MIXER;
                  return <div key={entry.id} className="studio-lane-row" data-track-id={entry.id}>
                    <div className="studio-lane-name flex items-center gap-1">
                      <span className="min-w-0 flex-1 truncate text-xs font-bold text-tinta">{entry.label}</span>
                      <button type="button" aria-pressed={own.mute} aria-label={`Mudo: ${entry.label}`} title="Mudo (mute)" onClick={() => updateMixer(entry.id, { mute: !own.mute })} className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${own.mute ? "bg-sol text-creme" : "bg-areia text-tinta/60"}`}>M</button>
                      <button type="button" aria-pressed={own.solo} aria-label={`Solo: ${entry.label}`} title="Solo" onClick={() => updateMixer(entry.id, { solo: !own.solo })} className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${own.solo ? "bg-lago text-creme" : "bg-areia text-tinta/60"}`}>S</button>
                      <TrackKnob label={`Volume de ${entry.label}`} shortLabel="Vol" value={own.volume} min={0} max={1.5} step={0.01} defaultValue={DEFAULT_TRACK_MIXER.volume} format={(value) => `${Math.round(value * 100)}%`} onChange={(volume) => updateMixer(entry.id, { volume })} accent="lago" />
                      <TrackKnob label={`Pan de ${entry.label} (L esquerda, R direita)`} shortLabel="Pan" value={own.pan} min={-1} max={1} step={0.01} defaultValue={0} format={panLabel} onChange={(pan) => updateMixer(entry.id, { pan })} accent="sol" bipolar />
                    </div>
                    <div className="studio-lane-cells">
                    {arrangement.sections.map((section, index) => {
                      const present = Boolean(section.tracks[entry.id]);
                      const label = sectionTrackEntries(section).find((item) => item.id === entry.id)?.label ?? entry.label;
                      return <button key={section.id} type="button" disabled={!present} onClick={() => { stopPreview(); setActiveSectionId(section.id); setSelectedTrackId(entry.id); setSelectedSlotId(section.tracks[entry.id]?.soundSlots[0]?.id ?? "sound-1"); }}
                        aria-label={`${label} em ${section.name}${present ? "" : " (não toca)"}`}
                        className={`h-7 rounded-full text-[10px] font-bold ${present ? selectedTrackId === entry.id && section.id === activeSectionId ? "bg-sol text-creme" : "bg-lago/85 text-creme" : "bg-areia/60 text-tinta/30"} ${previewing && previewSection === index ? "ring-2 ring-sol" : ""}`}
                        style={{ flex: section.bars }}>{present ? <span className="inline-block h-2 w-2 rounded-full bg-current" /> : "—"}</button>;
                    })}
                    </div>
                  </div>;
                })}
                      </div>
                      </div>
                    </details>}
                {destinationPanel?.(destinationContext)}
                {activeSection && <div className="rounded-3xl border border-tinta/10 bg-white p-4">
                  <span className="chip bg-sol-100 text-sol-700">Parte selecionada</span>
                  <div className="mt-3 grid gap-3">
                    <label className="field-label">Nome da parte<input className="input mt-1" value={activeSection.name} maxLength={48} onChange={(event) => updateSection((section) => ({ ...section, name: event.target.value }))} /></label>
                    <label className="field-label">Compassos<input className="input mt-1" type="number" min={1} max={Math.min(64, Math.max(1, 256 - (totalBars - activeSection.bars)))} value={activeSection.bars} onChange={(event) => setSectionBars(Number(event.target.value) || 1)} /></label>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={duplicateSection} className="btn btn-creme">Duplicar parte</button>
                    <button type="button" onClick={removeSection} disabled={arrangement.sections.length <= 1} className="btn btn-creme disabled:opacity-40">Excluir parte</button>
                  </div>
                  <div className="mt-3 border-t border-tinta/10 pt-3">
                    <p className="field-label">Exportar / importar a parte</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={exportMusicXml} className="btn btn-creme">MusicXML</button>
                      <button type="button" onClick={exportMidi} className="btn btn-creme">MIDI</button>
                      <button type="button" onClick={() => importFileRef.current?.click()} className="btn btn-creme">Importar MusicXML</button>
                    </div>
                    <input ref={importFileRef} type="file" accept=".musicxml,.xml" className="hidden" aria-label="Importar arquivo MusicXML" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importMusicXmlFile(file); event.target.value = ""; }} />
                    <p className="mt-2 text-xs text-tinta/65">MusicXML leva notas, cifras, claves, armadura, fórmula, dinâmicas, articulações, repetições e casas; MIDI leva notas, acordes, dinâmica, swing e repetições expandidas. A importação traz a primeira parte e os símbolos principais para o naipe selecionado.</p>
                  </div>
                  {currentTrack && <div className="mt-4 border-t border-tinta/10 pt-3">
                    <p className="text-sm font-bold text-lago">{selectedLabel} · passo {selectedStep + 1}</p>
                    <button type="button" onClick={() => removeTrack(selectedTrackId)} className="mt-1 text-xs font-bold text-sol-700 underline">Remover {selectedLabel} desta parte</button>
                    {isMelodic && <div className="mt-3">
                      <KeyTransposeControls
                        keySignature={compositionKeySignature(currentTrack.composition)}
                        onKeySignatureChange={(value) => replaceComposition({ ...currentTrack.composition, keySignature: value })}
                        onTranspose={(semitones) => replaceComposition(transposeComposition(currentTrack.composition, semitones))}
                        transposeLabel={`Transpor ${selectedLabel}`}
                        extraTranspose={{ label: `Transpor a parte “${activeSection.name}” inteira`, onTranspose: transposeSection }}
                      />
                    </div>}
                  </div>}
                </div>}

                {showSavedSongs && <div className="rounded-3xl border border-tinta/10 bg-white p-4">
                  <h4 className="font-display text-xl text-lago">Minhas partituras</h4>
                  <p className="text-xs text-tinta/55">Composições salvas na sua conta, separadas dos instrumentos públicos.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setMyLibraryOpen(true)} aria-haspopup="dialog" className="btn btn-sol !px-3 !py-2 text-xs font-extrabold">Abrir lista{mySongs.length ? ` (${mySongs.length})` : ""}</button>
                    <button type="button" onClick={() => setNewScoreOpen(true)} aria-haspopup="dialog" className="btn btn-creme !px-3 !py-2 text-xs font-extrabold"><PlusIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Nova partitura…</button>
                  </div>
                  {loading ? <p className="mt-3 text-sm text-tinta/55">Carregando…</p>
                    : mySongs.length ? <div className="mt-3 space-y-2">
                        <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/50">Recentes</p>
                        {mySongs.slice(0, 3).map((song) => <div key={song.id} className={`flex items-center gap-2 rounded-xl p-3 ${selectedSongId === song.id ? "bg-lago/10" : "bg-areia/60"}`}>
                          <button type="button" onClick={() => loadSong(song)} className="min-w-0 flex-1 text-left">
                            <span className="block truncate text-sm font-bold text-tinta">{song.title}</span>
                            <span className="text-xs text-tinta/55">{song.bpm} BPM · {song.arrangement.sections.length} partes{selectedSongId === song.id ? " · aberta agora" : ""}</span>
                          </button>
                          <button type="button" onClick={() => void duplicateSong(song)} disabled={duplicatingSongId !== null} aria-label={`Duplicar ${song.title}`} className="shrink-0 rounded-full bg-areia px-3 py-1.5 text-xs font-extrabold text-tinta disabled:opacity-50">{duplicatingSongId === song.id ? "Duplicando…" : "Duplicar"}</button>
                        </div>)}
                      </div>
                    : <p className="mt-3 rounded-xl bg-areia p-4 text-sm text-tinta/55">Nenhuma partitura salva ainda.</p>}
                </div>}
                {showSavedSongs && <div className="rounded-3xl border border-tinta/10 bg-white p-4">
                  <div className="flex items-center justify-between gap-2"><div><h4 className="font-display text-xl text-lago">Composições salvas</h4><p className="text-xs text-tinta/55">Rascunhos privados do estúdio, separados dos arranjos públicos.</p></div><button type="button" onClick={() => void refreshSaved()} disabled={loading} className="text-xs font-bold text-lago underline">Atualizar</button></div>
                  {loading ? <p className="mt-4 text-sm text-tinta/55">Carregando…</p> : savedSongs.length ? <div className="mt-3 space-y-2">{savedSongs.map((song) => <div key={song.id} className={`flex items-center gap-2 rounded-xl p-3 ${selectedSongId === song.id ? "bg-lago/10" : "bg-areia/60"}`}><button type="button" onClick={() => loadSong(song)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-bold text-tinta">{song.title}</span><span className="text-xs text-tinta/55">{song.bpm} BPM · {song.arrangement.sections.length} partes</span></button><button type="button" onClick={() => void openShareStudy({ title: song.title, bpm: song.bpm, arrangement: song.arrangement })} aria-label={`Enviar ${song.title} para uma pessoa`} title="Enviar estudo em privado" className="shrink-0 rounded-full bg-lago px-3 py-1.5 text-xs font-extrabold text-creme">Enviar</button><button type="button" onClick={() => void deleteSong(song)} aria-label={`Excluir ${song.title}`} title="Excluir composição" className="px-2 text-sm font-bold text-sol-700"><CloseIcon className="h-4 w-4" /></button></div>)}</div> : <p className="mt-3 rounded-xl bg-areia p-4 text-sm text-tinta/55">Nenhuma composição salva ainda.</p>}
                </div>}
                </div>
              </div>
              </div>
            )}
          </aside>
          <button type="button" onClick={() => panels.setRightMode("strip")} className={`studio-rail-edge-tab studio-rail-edge-tab-right${panels.rightMode === "hidden" ? "" : " studio-rail-edge-tab-hidden"}`} aria-hidden={panels.rightMode !== "hidden"} aria-label="Mostrar o trilho direito (arquivo, exportar e detalhes)" title="Mostrar o trilho direito"><ChevronLeftIcon className="h-5 w-5" />Arquivo</button>
      </div>
        <div className={`studio-bar-collapse${panels.bottomVisible ? "" : " studio-bar-collapse-closed"}`}><div className="studio-bar-collapse-inner"><footer className="studio-statusbar" aria-hidden={!panels.bottomVisible} aria-label="Modo de edição e andamento">
          <div className="studio-status-tabs" role="tablist" aria-label="Modo de edição">
            <span className="ml-auto flex flex-wrap gap-1" role="tablist" aria-label="Modo de edição">
                          {editorTabs.map((item) => <button key={item.key} type="button" role="tab" aria-selected={visibleTab === item.key} onClick={() => setEditorTab(item.key)} className={`studio-sheet-tab ${visibleTab === item.key ? "studio-sheet-tab-active" : ""}`}>{item.label}</button>)}
                        </span>
          </div>
          {activeSection && <span className="studio-status-section">
              <span className="chip bg-lago text-creme">{activeSection.name}</span>
              <span className="bar-controls-stepper" role="group" aria-label="Compassos da parte na folha">
                            <button type="button" data-bars-minus="true" aria-label="Remover um compasso da parte" title="Remover compasso (avisa se houver conteúdo; Ctrl+Z desfaz)"
                              disabled={activeSection.bars <= 1} onClick={() => setSectionBars(activeSection.bars - 1)}>−</button>
                            <strong aria-live="polite" title="Compassos desta parte">{activeSection.bars} {activeSection.bars === 1 ? "compasso" : "compassos"}</strong>
                            <button type="button" data-bars-plus="true" aria-label="Adicionar um compasso à parte" title="Adicionar compasso à folha"
                              disabled={activeSection.bars >= Math.min(64, Math.max(1, 256 - (totalBars - activeSection.bars)))}
                              onClick={() => setSectionBars(activeSection.bars + 1)}>+</button>
                          </span>
          </span>}
          <span className="studio-status-progress">
            {previewing ? <>
              <span className="whitespace-nowrap font-bold">{previewSectionName}{previewBar >= 0 ? ` · compasso ${previewBar + 1}` : ""} · {previewStep >= 0 ? `${subdivision === 32 ? "célula" : "passo"} ${previewCell + 1}/${cellsPerBar} do compasso` : "preparando…"}</span>
              <span className="studio-status-bars" aria-hidden="true">{Array.from({ length: cellsPerBar }, (_, index) => <span key={index} className={`${previewCell === index ? "on" : cellIsBeatStart(index, currentTrack?.composition.timeSignature ?? "4/4", subdivision) ? "beat" : ""}`} />)}</span>
            </> : <span className="studio-status-idle">Parado · {totalBars} compassos · ≈ {durationLabel(totalBars, bpm)}</span>}
          </span>
          <label className="studio-status-loop">Repetir
            <select aria-label="Modo de repetição" value={loopMode} onChange={(event) => setLoopMode(event.target.value as typeof loopMode)}>
              <option value="none">Não repetir</option><option value="section">Repetir esta parte</option><option value="song">Repetir a música</option>
            </select>
          </label>
          <button type="button" onClick={() => panels.setBottomVisible(false)} className="studio-status-hide" aria-label="Ocultar a barra inferior — volta pela aba na borda inferior" title="Ocultar a barra inferior"><ChevronDownIcon className="h-5 w-5" /></button>
        </footer></div></div>
        <button type="button" onClick={() => panels.setBottomVisible(true)} className={`studio-bar-edge-tab studio-bar-edge-tab-bottom${panels.bottomVisible ? " studio-bar-edge-tab-hidden" : ""}`} aria-hidden={!panels.bottomVisible} aria-label="Mostrar a barra inferior (abas, compassos, repetição)" title="Mostrar a barra inferior"><ChevronUpIcon className="h-4 w-4" /> Barra inferior</button>
    </div>
  )}

    {nameOpen && <div className="studio-mixer-backdrop" onClick={() => setNameOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label={destinationMeta.titleLabel} data-studio-name-dialog="true" className="studio-mixer-modal" style={{ width: "min(30rem, 100%)" }} onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">{destinationMeta.titleLabel}</h4>
            <p className="text-xs text-tinta/60">{destinationMeta.description} {arrangement.sections.length} partes · {totalBars} compassos · ≈ {durationLabel(totalBars, bpm)} · {bpm} BPM.</p>
          </div>
          <button type="button" onClick={() => setNameOpen(false)} aria-label="Fechar e voltar à folha" className="btn btn-sol !px-3 !py-1.5 text-sm"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <label className="mt-4 block text-xs font-extrabold uppercase tracking-wide text-tinta/60">
          {destinationMeta.titleLabel}
          <input
            id="studio-document-title"
            value={title}
            maxLength={100}
            autoFocus
            data-studio-name-input="true"
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") setNameOpen(false); }}
            placeholder="Ex.: Santo Pecado — abertura"
            className="input mt-1 !py-2.5 normal-case tracking-normal"
          />
        </label>
        <button type="button" onClick={() => setNameOpen(false)} className="btn btn-sol mt-4 w-full">Pronto, voltar à folha</button>
      </div>
    </div>}

    {homeOpen && <div className="studio-mixer-backdrop" onClick={() => setHomeOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Tela inicial do estúdio" data-studio-home-dialog="true" className="studio-mixer-modal" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">Início do estúdio</h4>
            <p className="text-xs leading-relaxed text-tinta/60">Você está em <strong>{destinationMeta.label}</strong>{title.trim() ? <> · “{title.trim()}”</> : null}. Escolha por onde começar, ou continue editando de onde parou, sem perder nada.</p>
          </div>
          <button type="button" onClick={() => setHomeOpen(false)} aria-label="Fechar a tela inicial e continuar editando" className="btn btn-sol !px-3 !py-1.5 text-sm"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <div className="mt-4 space-y-2">
          <button type="button" data-studio-home-action="base-pronta" onClick={() => { if (quickStart()) setHomeOpen(false); }} className="flex w-full min-w-0 items-center gap-3 rounded-3xl border border-tinta/10 bg-creme/70 p-3 text-left">
            <SparkleIcon className="h-6 w-6 shrink-0 text-sol-700" />
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-tinta">Base pronta</span>
              <span className="block text-xs font-semibold text-tinta/60">Surdo 1, caixa, Guira, baixo, guitarra e metais nesta parte, prontos para apertar o play e compor.</span>
            </span>
          </button>
          <button type="button" data-studio-home-action="nova-partitura" onClick={() => { setHomeOpen(false); setNewScoreOpen(true); }} aria-haspopup="dialog" className="flex w-full min-w-0 items-center gap-3 rounded-3xl border border-tinta/10 bg-creme/70 p-3 text-left">
            <PlusIcon className="h-6 w-6 shrink-0 text-lago" />
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-tinta">Nova partitura…</span>
              <span className="block text-xs font-semibold text-tinta/60">Título, instrumentos por categoria e configuração, começando do zero.</span>
            </span>
          </button>
          <button type="button" data-studio-home-action="instrumentos" onClick={() => { setHomeOpen(false); openLeftPanel("instrumentos"); }} className="flex w-full min-w-0 items-center gap-3 rounded-3xl border border-tinta/10 bg-creme/70 p-3 text-left">
            <SurdoIcon className="h-6 w-6 shrink-0 text-lago" />
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-tinta">Escolher instrumentos</span>
              <span className="block text-xs font-semibold text-tinta/60">Abre o painel de instrumentos para incluir os naipes um a um, com o ＋.</span>
            </span>
          </button>
          {showSavedSongs && <button type="button" data-studio-home-action="minha-biblioteca" onClick={() => { setHomeOpen(false); setMyLibraryOpen(true); }} aria-haspopup="dialog" className="flex w-full min-w-0 items-center gap-3 rounded-3xl border border-tinta/10 bg-creme/70 p-3 text-left">
            <BookIcon className="h-6 w-6 shrink-0 text-lago" />
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-tinta">Minha biblioteca…</span>
              <span className="block text-xs font-semibold text-tinta/60">Suas partituras salvas e seus trechos neste aparelho — só o que você criou.</span>
            </span>
          </button>}
        </div>
        <button type="button" data-studio-home-action="continuar" autoFocus onClick={() => setHomeOpen(false)} className="btn btn-sol mt-4 w-full">Continuar editando</button>
        <p className="mt-2 text-center text-[11px] leading-relaxed text-tinta/55">Continuar editando volta exatamente onde você estava, sem perder nada.</p>
      </div>
    </div>}

    {newScoreOpen && <NewScoreWizard
      destinationLabel={destinationMeta.label}
      destinationActionLabel={destinationMeta.actionLabel}
      onClose={() => setNewScoreOpen(false)}
      onCreate={createScoreFromWizard}
    />}
    {myLibraryOpen && showSavedSongs && <MyLibrary
      songs={mySongs.map((song) => ({
        id: song.id,
        title: song.title,
        bpm: song.bpm,
        sections: song.arrangement.sections.length,
        bars: song.arrangement.sections.reduce((sum, section) => sum + section.bars, 0),
        updatedAt: song.updatedAt,
      }))}
      loading={loading}
      selectedSongId={selectedSongId}
      draftTitle={selectedSongId === null ? (title.trim() || "Partitura sem título") : null}
      duplicatingId={duplicatingSongId}
      libraryCount={libraryItems.length}
      onClose={() => setMyLibraryOpen(false)}
      onNew={() => { setMyLibraryOpen(false); setNewScoreOpen(true); }}
      onOpen={(songId) => {
        const song = mySongs.find((item) => item.id === songId);
        if (song) { loadSong(song); setMyLibraryOpen(false); }
      }}
      onDuplicate={(songId) => {
        const song = mySongs.find((item) => item.id === songId);
        if (song) void duplicateSong(song);
      }}
      onDelete={(songId) => {
        const song = mySongs.find((item) => item.id === songId);
        if (song) void deleteSong(song);
      }}
      onShare={(songId) => {
        const song = mySongs.find((item) => item.id === songId);
        if (song) { setMyLibraryOpen(false); void openShareStudy({ title: song.title, bpm: song.bpm, arrangement: song.arrangement }); }
      }}
      onRefresh={() => void refreshSaved().then((ok) => {
        if (!ok) {
          setMessage("Não foi possível atualizar a lista de partituras.");
          setIsError(true);
        }
      })}
      onDraftOpen={() => setMyLibraryOpen(false)}
      onOpenDeviceLibrary={() => { setMyLibraryOpen(false); setLibraryOpen(true); }}
    />}

    {confirmDialog && <div className="studio-mixer-backdrop" onClick={closeConfirm}>
      <div role="dialog" aria-modal="true" aria-label={confirmDialog.title} data-studio-confirm-dialog="true" className="studio-mixer-modal" style={{ width: "min(30rem, 100%)" }} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") closeConfirm(); }}>
        <h4 className="font-display text-2xl text-lago">{confirmDialog.title}</h4>
        <p className="mt-2 text-sm leading-relaxed text-tinta/70">{confirmDialog.message}</p>
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-tinta/10 pt-4">
          <span className="flex-1" />
          <button type="button" className="btn btn-creme" autoFocus onClick={closeConfirm}>Cancelar</button>
          <button type="button" className="btn btn-sol" onClick={runConfirm}>{confirmDialog.confirmLabel}</button>
        </div>
      </div>
    </div>}

    {librarySave && <div className="studio-mixer-backdrop" onClick={() => setLibrarySave(null)}>
      <div role="dialog" aria-modal="true" aria-label={librarySave.kind === "trecho" ? "Salvar trecho na biblioteca" : "Salvar padrão na biblioteca"} data-library-save-dialog="true" className="studio-mixer-modal" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">{librarySave.kind === "trecho" ? "Salvar trecho" : "Salvar padrão"}</h4>
            <p className="text-xs leading-relaxed text-tinta/60">
              {librarySave.kind === "trecho"
                ? <>Trecho de {scoreSelectionEntries.map((entry) => entry.label).join(", ")} · {activeScoreSelection ? scoreSelectionLabel(activeScoreSelection) : ""} · {bpm} BPM.</>
                : <>Padrão atual de {selectedLabel} · {currentTrack?.beatSteps ?? 16} passos · {bpm} BPM.</>}
              {" "}Fica salvo <strong>neste aparelho</strong>, sem banda nem armazenamento do servidor, para reutilizar e mandar como exemplo.
            </p>
          </div>
          <button type="button" onClick={() => setLibrarySave(null)} aria-label="Cancelar salvar na biblioteca" className="btn btn-sol !px-3 !py-1.5 text-sm"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <label className="mt-4 block text-xs font-extrabold uppercase tracking-wide text-tinta/60">
          Nome na biblioteca
          <input
            value={librarySaveName}
            maxLength={80}
            autoFocus
            data-library-save-name="true"
            onChange={(event) => setLibrarySaveName(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") confirmLibrarySave(); if (event.key === "Escape") setLibrarySave(null); }}
            placeholder={librarySave.kind === "trecho" ? "Ex.: Virada do refrão — surdo e timbau" : "Ex.: Levada base do timbau"}
            className="input mt-1 !py-2.5"
          />
        </label>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" data-library-save-confirm="true" disabled={!librarySaveName.trim()} onClick={confirmLibrarySave} className="btn btn-sol disabled:opacity-40">Salvar neste aparelho</button>
          <button type="button" onClick={() => setLibrarySave(null)} className="btn btn-creme">Cancelar</button>
        </div>
      </div>
    </div>}

    {receivedOpen && <ReceivedStudies onClose={() => setReceivedOpen(false)} />}

    {libraryOpen && <StudioLibrary
      items={libraryItems}
      previewingId={previewing && previewMode === "library" ? libraryPreviewId : null}
      preparingPreview={preparingPreview}
      canSendPrivateDestination={canUseAdminDestinations}
      insertHint={activeScoreSelection?.trackIds.length
        ? `Inserir trecho entra na seleção atual (${scoreSelectionLabel(activeScoreSelection)} · ${scoreSelectionEntries.map((entry) => entry.label).join(", ")}), substituindo o destino. Padrão carrega no editor de ${selectedLabel}.`
        : `Inserir trecho entra no início da parte, nos instrumentos de origem. Padrão carrega no editor de ${selectedLabel}. Selecione um trecho na pauta para escolher posição e instrumentos.`}
      onClose={() => setLibraryOpen(false)}
      onPreview={(item) => void previewLibraryItem(item)}
      onInsert={insertLibraryItem}
      onSendToPerson={sendLibraryItemToPerson}
      onSendPrivateDestination={sendLibraryItemPrivate}
      onRename={renameLibraryItem}
      onDelete={deleteLibraryItem}
    />}

    {sharePayload && <div className="studio-mixer-backdrop" onClick={() => shareSendingId === null && setSharePayload(null)}>
      <div role="dialog" aria-modal="true" aria-label="Enviar estudo para uma pessoa" className="studio-mixer-modal" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">Enviar estudo</h4>
            <p className="text-xs text-tinta/55">“{sharePayload.title}” · {sharePayload.bpm} BPM · {sharePayload.arrangement.sections.length} partes. Vai uma cópia do momento do envio, em conversa privada, com notificação para a pessoa.</p>
            <p className="mt-2 text-xs font-semibold leading-relaxed text-tinta/65">{canUseAdminDestinations
              ? "Como administrador, você pode enviar para qualquer pessoa do bloco."
              : "Você só pode enviar estudos para os administradores. Eles repassam para o bloco se fizer sentido."}</p>
          </div>
          <button type="button" onClick={() => setSharePayload(null)} disabled={shareSendingId !== null} aria-label="Fechar envio de estudo" className="btn btn-sol !px-3 !py-1.5 text-sm disabled:opacity-40"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <label className="mt-4 block text-xs font-extrabold uppercase tracking-wide text-tinta/60">Buscar pessoa
          <input type="search" value={shareSearch} onChange={(event) => setShareSearch(event.target.value)} placeholder="Digite um nome ou instrumento…" className="input mt-1 !py-2.5" />
        </label>
        <label className="mt-3 block text-xs font-extrabold uppercase tracking-wide text-tinta/60">Recado opcional
          <input value={shareNote} maxLength={500} onChange={(event) => setShareNote(event.target.value)} placeholder="Ex.: dá uma olhada nesta virada" className="input mt-1 !py-2.5" />
        </label>
        {shareError && <p role="alert" className="mt-3 rounded-2xl bg-sol-100 p-3 text-sm font-bold text-sol-700">{shareError}</p>}
        {shareLoading ? <p className="mt-4 text-sm font-semibold text-tinta/65">Carregando pessoas…</p> : (
          <ul className="mt-4 max-h-80 space-y-2 overflow-y-auto">
            {sharePeople
              .filter((person) => {
                const term = shareSearch.trim().toLocaleLowerCase("pt-BR");
                if (!term) return true;
                return `${person.displayName} ${person.instrument ?? ""}`.toLocaleLowerCase("pt-BR").includes(term);
              })
              .map((person) => (
                <li key={person.id} className="flex min-w-0 items-center gap-3 rounded-3xl border border-tinta/10 bg-creme/70 p-3">
                  {person.hasPortrait ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/photo/${person.memberId}/portrait?v=${person.photoVersion}`} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lago font-extrabold text-creme" aria-hidden="true">{person.displayName.trim().charAt(0).toLocaleUpperCase("pt-BR")}</span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-extrabold text-tinta">{person.displayName}</span>
                    <span className="block truncate text-xs font-semibold text-tinta/60">{person.instrument ?? "Sem instrumento informado"}</span>
                  </span>
                  <button type="button" disabled={shareSendingId !== null} onClick={() => void sendShareStudy(person)} className="btn btn-sol shrink-0 !px-4 !py-2 text-sm disabled:opacity-40">{shareSendingId === person.id ? "Enviando…" : "Enviar"}</button>
                </li>
              ))}
            {sharePeople.length === 0 && !shareError && <li className="rounded-3xl bg-creme p-4 text-sm font-semibold text-tinta/70">Nenhuma outra pessoa cadastrada para receber o estudo.</li>}
          </ul>
        )}
      </div>
    </div>}

    {/* Barra mínima do celular: só play + nome + um Menu. Todo o resto
        mora no Menu (um só), que leva aos outros menus e gavetas. */}
    {started && <div className="studio-mobile-minimal mt-4 items-center gap-2 rounded-3xl p-2 shadow-lg" aria-label="Transporte mínimo">
      <button type="button" onClick={() => void playPreview("arrangement")} disabled={preparingPreview} className="btn btn-sol shrink-0 disabled:opacity-60" aria-label={previewing && previewMode === "arrangement" ? "Parar o arranjo" : "Ouvir o arranjo completo"}>
        {previewing && previewMode === "arrangement"
          ? <><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>
          : <><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />{preparingPreview ? "Carregando…" : "Ouvir"}</>}
      </button>
      <button type="button" onClick={() => setNameOpen(true)} aria-haspopup="dialog" className="min-w-0 flex-1 truncate rounded-full px-2 py-2 text-left text-sm font-extrabold text-creme" title={`${destinationMeta.titleLabel}: ${title.trim() || "sem nome"}. Toque para editar.`}>
        {title.trim() || "Sem nome"} · {bpm} BPM
      </button>
      {/* Tela cheia de verdade (celular): some as barras do navegador
          e a pauta cresce. Dentro da tela cheia vira o botão de sair. */}
      {fs.fullscreenSupported && <button type="button" onClick={() => void fs.toggleFullscreen(sectionRef.current)} aria-label={fs.isFullscreen ? "Sair da tela cheia" : "Entrar em tela cheia"} aria-pressed={fs.isFullscreen} title={fs.isFullscreen ? "Sair da tela cheia" : "Tela cheia: esconde as barras do navegador e a pauta cresce"} className="btn btn-creme shrink-0 !px-3">
        {fs.isFullscreen ? <CloseIcon className="h-4 w-4" /> : <ExpandIcon className="h-4 w-4" />}
      </button>}
      <button type="button" onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog" aria-expanded={mobileMenuOpen} className="btn btn-creme shrink-0">Menu</button>
    </div>}

    {/* Convite de tela cheia: o celular deitado sem gesto não entra
        em fullscreen sozinho — o convite mostra o caminho, em vez de
        fingir que já está em tela cheia. Some ao entrar ou dispensar. */}
    {started && isPhone && !isPortrait && !fs.isFullscreen && fs.fullscreenSupported && !fs.inviteDismissed && <div role="status" className="studio-fullscreen-invite">
      <span className="min-w-0 flex-1 text-xs font-bold leading-snug">Toque em <strong>Tela cheia</strong> para esconder as barras do navegador e a pauta crescer.</span>
      <button type="button" onClick={() => void fs.enterFullscreen(sectionRef.current)} className="btn btn-sol shrink-0 !px-3 !py-1.5 text-xs">Tela cheia</button>
      <button type="button" onClick={fs.dismissInvite} aria-label="Dispensar o convite de tela cheia" className="shrink-0 rounded-full px-2 py-1 text-creme/70"><CloseIcon className="h-4 w-4" /></button>
    </div>}

    {started && mobileMenuOpen && <div className="studio-mobile-menu-sheet">
      <div className="fixed inset-0 z-[71] bg-tinta/45" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label="Menu do estúdio" className="fixed inset-x-0 bottom-0 z-[72] max-h-[82dvh] overflow-y-auto rounded-t-3xl bg-creme p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-tinta shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h4 className="font-display text-xl text-lago">Menu do estúdio</h4>
          <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Fechar o menu do estúdio" className="btn btn-sol !px-3 !py-1.5 text-sm"><CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar</button>
        </div>
        <div className="mt-4 space-y-4">
          <button type="button" onClick={() => { setMobileMenuOpen(false); void runDestinationAction(); }} disabled={destinationAction ? destinationAction.busy || destinationAction.disabled : saving || !title.trim()} className="btn btn-sol w-full disabled:opacity-60">
            <SaveIcon className="mr-1 inline h-4 w-4 align-[-2px]" />{destinationAction ? (destinationAction.busy ? destinationAction.busyLabel : destinationAction.label) : saving ? "Salvando…" : selectedSongId ? "Salvar" : destinationMeta.actionLabel}
          </button>
          {studyMode && <button type="button" onClick={() => { setMobileMenuOpen(false); void openShareStudy({ title: title.trim() || "Estudo sem título", bpm, arrangement }); }} className="btn btn-sol w-full">
            <MusicNoteIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Enviar estudo
          </button>}

          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Nome e andamento</p>
            <div className="mt-1.5 space-y-1.5">
              <button type="button" onClick={() => { setMobileMenuOpen(false); setNameOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><PencilIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /><span className="min-w-0 truncate">Nome: {title.trim() || "Sem nome"}</span></button>
              <div className="flex items-center gap-1.5 rounded-2xl bg-areia px-3 py-2" role="group" aria-label="Andamento em BPM">
                <button type="button" aria-label="Diminuir o andamento" onClick={() => setBpm(Math.max(40, bpm - 1))} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-lago text-lg font-black text-creme">−</button>
                <span className="min-w-0 flex-1 text-center text-sm font-black text-tinta">{bpm} BPM</span>
                <button type="button" aria-label="Aumentar o andamento" onClick={() => setBpm(Math.min(220, bpm + 1))} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-lago text-lg font-black text-creme">+</button>
                <span className="flex shrink-0 gap-1">{[72, 92, 112].map((preset) => <button key={preset} type="button" onClick={() => setBpm(preset)} className={`min-h-9 rounded-full px-2.5 py-1 text-xs font-black ${bpm === preset ? "bg-sol text-creme" : "bg-creme text-tinta"}`}>{preset}</button>)}</span>
              </div>
              {canUseAdminDestinations && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Destino do compositor">
                {STUDIO_DESTINATIONS.map((option) => <button key={option.value} type="button" aria-pressed={destination === option.value} onClick={() => { setMobileMenuOpen(false); stopPreview(); onDestinationChange?.(option.value); }} className={`min-h-9 flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-black ${destination === option.value ? "bg-lago text-creme" : "bg-areia text-tinta/70"}`}>{option.shortLabel}</button>)}
              </div>}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Ouvir</p>
            <div className="mt-1.5 space-y-1.5">
              <button type="button" onClick={() => { setMobileMenuOpen(false); void playPreview("arrangement"); }} disabled={preparingPreview} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta disabled:opacity-40"><PlayIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" />{previewing && previewMode === "arrangement" ? "Parar o arranjo" : "Ouvir o arranjo completo"}</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); void playPreview("individual"); }} disabled={preparingPreview} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta disabled:opacity-40"><PlayIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" />{previewing && previewMode === "individual" ? "Parar" : `Ouvir só ${selectedLabel}`}</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); void playPreview("selected"); }} disabled={preparingPreview || (selectedListenVoices.length === 0 && !(previewing && previewMode === "selected"))} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta disabled:opacity-40"><PlayIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" />{previewing && previewMode === "selected" ? "Parar a seleção" : `Ouvir só os selecionados (${selectedListenVoices.length})`}</button>
              <label className="block text-xs font-extrabold text-tinta/60">Repetir
                <select aria-label="Modo de repetição" className="input mt-1 !py-2 text-sm" value={loopMode} onChange={(event) => setLoopMode(event.target.value as typeof loopMode)}>
                  <option value="none">Não repetir</option><option value="section">Repetir esta parte</option><option value="song">Repetir a música</option>
                </select>
              </label>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Arquivo</p>
            <div className="mt-1.5 space-y-1.5">
              <button type="button" onClick={() => { setMobileMenuOpen(false); setNewScoreOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><PlusIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Nova partitura…</button>
              {showSavedSongs && <button type="button" onClick={() => { setMobileMenuOpen(false); setMyLibraryOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><BookIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Minha biblioteca…</button>}
              <button type="button" onClick={() => { setMobileMenuOpen(false); setLibraryOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><FolderIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Biblioteca de trechos e padrões{libraryItems.length ? ` (${libraryItems.length})` : ""}…</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); setReceivedOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><MailIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Estudos recebidos…</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); exportMusicXml(); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">Exportar MusicXML da parte</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); exportMidi(); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">Exportar MIDI da parte</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); importFileRef.current?.click(); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">Importar MusicXML</button>
              {destination === "composition" && selectedSongId && <a href={`/estudio/partes/${selectedSongId}`} target="_blank" rel="noreferrer" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">Partes em PDF</a>}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Editar</p>
            <div className="mt-1.5 space-y-1.5">
              <button type="button" onClick={undo} disabled={historyCounts.past < 2} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta disabled:opacity-40"><UndoIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Desfazer</button>
              <button type="button" onClick={redo} disabled={!historyCounts.future} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta disabled:opacity-40"><RedoIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Refazer</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); quickStart(); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><SparkleIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Base pronta nesta parte</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); setEditorTab("pauta"); if (!activeScoreSelection) toggleScoreSelection(); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">Selecionar trecho da pauta</button>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-tinta/55">Instrumentos e tela</p>
            <div className="mt-1.5 space-y-1.5">
              <button type="button" onClick={() => { setMobileMenuOpen(false); openLeftPanel("instrumentos"); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><SurdoIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Adicionar instrumento</button>
              <button type="button" aria-pressed={panels.leftOpen && panels.leftPanel === "notas"} onClick={() => { setMobileMenuOpen(false); toggleLeftPanel("notas"); }} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">{panels.leftOpen && panels.leftPanel === "notas" ? "Esconder ferramentas de escrita" : "Mostrar ferramentas de escrita"}</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); openRightPanel("detalhes"); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><ListIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Detalhes da parte</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); setMixerOpen(true); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><SlidersIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Mixer</button>
              <label className="block text-xs font-extrabold text-tinta/60">Fonte da prévia
                <select aria-label="Fonte de áudio da composição" className="input mt-1 !py-2 text-sm" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as "synth" | "real" | "experimental")}><option value="synth">Sintético</option><option value="real">Instrumentos reais</option><option value="experimental">Experimentais</option></select>
              </label>
              <button type="button" onClick={() => { setMobileMenuOpen(false); if (fs.fullscreenSupported) void fs.toggleFullscreen(sectionRef.current); else toggleMaximized(); }} aria-pressed={fs.fullscreenSupported ? fs.isFullscreen : maximized} className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta">{fs.fullscreenSupported
                ? (fs.isFullscreen ? <><CloseIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Sair da tela cheia</> : <><ExpandIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Tela cheia</>)
                : (maximized ? <><CloseIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Restaurar (sair da tela cheia)</> : <><ExpandIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Maximizar em tela cheia</>)}</button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); goToEntryOrHome(); }} aria-haspopup="dialog" className="flex min-h-11 w-full items-center rounded-2xl bg-areia px-3 py-2.5 text-left text-sm font-extrabold text-tinta"><HomeIcon className="mr-2 inline h-4 w-4 shrink-0 align-[-2px]" /> Início do estúdio</button>
            </div>
          </div>
        </div>
      </div>
    </div>}
  </section>;
}
