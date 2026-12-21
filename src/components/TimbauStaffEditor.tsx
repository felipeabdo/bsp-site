"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  TIMBAU_STAFF_DURATIONS,
  hasTimbauStaff,
  normalizeComposition,
  normalizeTimbauStaff,
  timbauStaffBars,
  timbauStaffDurationLabel,
  timbauStaffFromLegacyComposition,
  timbauStaffTicks,
  notationArticulationsAtTick,
  notationDynamicAtTick,
  type BeatSteps,
  type InstrumentComposition,
  type NotationMark,
  type StaffClef,
  type TimbauStaffNote,
  type TimbauStaffSound,
} from "@/lib/music";
import { ArrowRightIcon, CloseIcon } from "@/components/BspIcons";
import { BackArrow } from "@/components/BackArrow";
import { auditionTimbauStaffNote } from "@/lib/music-preview";
import { timbauStaffSoundingDurationTicks } from "@/lib/music";
import type { WritingTool } from "@/components/NotationTools";

const SOUND_META: Record<TimbauStaffSound, { label: string; position: string; color: string; y: number }> = {
  slap: { label: "Slap", position: "linha de cima", color: "#F9834E", y: 58 },
  open: { label: "Open", position: "linha do meio", color: "#28799F", y: 78 },
  grave: { label: "Grave", position: "linha de baixo", color: "#123F57", y: 98 },
  rest: { label: "Pausa", position: "silêncio escrito", color: "#5B6B73", y: 78 },
};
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

const SOUND_ORDER: TimbauStaffSound[] = ["slap", "open", "grave", "rest"];
const STEP_LABELS = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];

function useIsMobileStudio() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(max-width: 639.98px)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 639.98px)").matches,
    () => false,
  );
}

export function TimbauSourceIndicator({ composition, className = "" }: {
  composition: InstrumentComposition;
  className?: string;
}) {
  const staffActive = hasTimbauStaff(composition);
  return <span
    data-timbau-source={staffActive ? "pauta" : "grade"}
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold ${staffActive ? "bg-sol text-tinta" : "bg-lago text-creme"} ${className}`}
    title={staffActive
      ? "A pauta do Timbau tem notas escritas: ela soa e a grade fica muda para não dobrar."
      : "A pauta do Timbau está vazia: quem soa é a grade colorida."}
  >
    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
    Soando: {staffActive ? "pauta do Timbau" : "grade do Timbau"}
  </span>;
}

function noteKey(note: TimbauStaffNote) {
  return `${note.tick}:${note.sound}:${note.durationTicks}`;
}

export type TimbauStaffSelection = { startTick: number; steps: BeatSteps };

function snapTick(tick: number, durationTicks: number, totalTicks = 96) {
  const triplet = [4, 8, 16, 32].includes(durationTicks);
  // Grade 6, exceto fusa (3): sem ela, a 2ª fusa do par (tick 3)
  // não seria alcançável pelo cursor.
  const grid = triplet ? durationTicks : Math.min(6, durationTicks);
  return Math.max(0, Math.min(Math.max(0, totalTicks - durationTicks), Math.floor(tick / grid) * grid));
}

function replaceOverlaps(notes: readonly TimbauStaffNote[], next: TimbauStaffNote, totalTicks = 96, exceptKey?: string) {
  const kept = notes.filter((note) => noteKey(note) === exceptKey
    ? false
    : note.tick + note.durationTicks <= next.tick || note.tick >= next.tick + next.durationTicks);
  return normalizeTimbauStaff([...kept, next], totalTicks);
}

function clampSelection(selection: TimbauStaffSelection, totalTicks: number): TimbauStaffSelection {
  const steps = selection.steps === 32 || selection.steps === 64 || selection.steps === 128 ? selection.steps : 16;
  const maxStart = Math.max(0, totalTicks - steps * 6);
  const aligned = Math.floor((Number.isFinite(selection.startTick) ? selection.startTick : 0) / 6) * 6;
  return { startTick: Math.max(0, Math.min(maxStart, aligned)), steps };
}

function flagsFor(note: TimbauStaffNote) {
  if (note.sound === "rest") return 0;
  if (note.durationTicks === 3) return 3;
  if (note.durationTicks === 4 || note.durationTicks === 6 || note.durationTicks === 9) return 2;
  if (note.durationTicks === 8 || note.durationTicks === 12 || note.durationTicks === 18) return 1;
  return 0;
}

function RestGlyph({ x, durationTicks, color }: { x: number; durationTicks: number; color: string }) {
  if (durationTicks >= 96) return <rect x={x - 8} y={68} width={16} height={6} fill={color} />;
  if (durationTicks >= 48) return <rect x={x - 8} y={82} width={16} height={6} fill={color} />;
  if (durationTicks >= 24) {
    return <path d={`M ${x - 6} 64 L ${x + 7} 76 L ${x - 5} 82 Q ${x + 8} 88 ${x - 2} 96`} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" />;
  }
  return <g stroke={color} strokeWidth={2.6} strokeLinecap="round">
    <line x1={x + 5} y1={62} x2={x - 5} y2={94} />
    <circle cx={x - 2} cy={70} r={4} fill={color} stroke="none" />
    {durationTicks <= 6 && <circle cx={x - 5} cy={84} r={4} fill={color} stroke="none" />}
  </g>;
}

export default function TimbauStaffEditor({ composition, onReplaceComposition, currentStep = -1, selectedStep = -1, onSelectStep, readOnly = false, compact = false, selection, onSelectionChange, onSendSelectionToBeatEditor, scoreSelection = null, barCount, brushDuration: controlledBrushDuration, onBrushDurationChange, brushSound: controlledBrushSound, onBrushSoundChange, writingTool }: {
  composition: InstrumentComposition;
  onReplaceComposition?: (next: InstrumentComposition) => void;
  currentStep?: number;
  selectedStep?: number;
  onSelectStep?: (step: number) => void;
  readOnly?: boolean;
  compact?: boolean;
  selection?: { startTick: number; steps: BeatSteps } | null;
  onSelectionChange?: (selection: { startTick: number; steps: BeatSteps } | null) => void;
  onSendSelectionToBeatEditor?: (selection: { startTick: number; steps: BeatSteps }) => void;
  /** Seleção do trecho da partitura (copiar/colar/apagar/loop), em
   *  ticks absolutos da parte; azul-petróleo para não confundir com
   *  a seleção laranja do editor de batidas. */
  scoreSelection?: { startTick: number; endTick: number } | null;
  barCount?: number;
  brushDuration?: number;
  onBrushDurationChange?: (durationTicks: number) => void;
  brushSound?: string;
  onBrushSoundChange?: (sound: string) => void;
  writingTool?: WritingTool;
}) {
  const mobile = useIsMobileStudio();
  const staffBars = timbauStaffBars(composition);
  const totalTicks = timbauStaffTicks(composition);
  const explicitNotes = useMemo(
    () => normalizeTimbauStaff(composition.timbauStaff, totalTicks),
    [composition.timbauStaff, totalTicks],
  );
  const legacyNotes = useMemo(
    () => explicitNotes.length ? [] : timbauStaffFromLegacyComposition(composition),
    [composition, explicitNotes.length],
  );
  const notes = explicitNotes.length ? explicitNotes : legacyNotes;
  const staffActive = explicitNotes.length > 0;
  const [internalBrushSound, setInternalBrushSound] = useState<TimbauStaffSound>("open");
  const [internalBrushDuration, setInternalBrushDuration] = useState(12);
  const brushSound = (controlledBrushSound as TimbauStaffSound | undefined) ?? internalBrushSound;
  const brushDuration = controlledBrushDuration ?? internalBrushDuration;
  const setBrushSound = (sound: TimbauStaffSound) => {
    setInternalBrushSound(sound);
    onBrushSoundChange?.(sound);
  };
  const setBrushDuration = (durationTicks: number) => {
    setInternalBrushDuration(durationTicks);
    onBrushDurationChange?.(durationTicks);
  };
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [cursorTick, setCursorTick] = useState(0);
  const [message, setMessage] = useState("");
  const [drag, setDrag] = useState<{ key: string; startX: number; startY: number; tick: number; sound: TimbauStaffSound; moved: boolean } | null>(null);
  const [internalSelection, setInternalSelection] = useState<TimbauStaffSelection | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectionSteps, setSelectionSteps] = useState<BeatSteps>(16);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const selectDragRef = useRef<{ anchorTick: number; startX: number; startY: number; moved: boolean; hitKey: string | null; tick: number } | null>(null);
  const pendingTouchRef = useRef<{ tick: number; startX: number; startY: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  const controlledSelection = selection !== undefined;
  const rawSelection = controlledSelection ? selection : internalSelection;
  const activeSelection = rawSelection ? clampSelection(rawSelection, totalTicks) : null;
  const selectionActive = selectionMode || Boolean(activeSelection);
  const showSelectionUi = !compact && (!readOnly || controlledSelection || Boolean(onSelectionChange) || Boolean(onSendSelectionToBeatEditor));

  function setSelection(next: TimbauStaffSelection | null) {
    const value = next ? clampSelection(next, totalTicks) : null;
    if (!controlledSelection) setInternalSelection(value);
    if (value) setSelectionSteps(value.steps);
    onSelectionChange?.(value);
  }

  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setContextMenu(null); };
    const onPointer = () => setContextMenu(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [contextMenu]);

  useEffect(() => () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  }, []);

  const selectedNote = notes.find((note) => noteKey(note) === selectedKey) ?? null;
  const [rootRef, containerWidth] = useContainerWidth();
  // Folha de partitura: compassos agrupados por sistema conforme a
  // largura da tela e distribuídos por ela toda, sem rolagem lateral.
  // Celular: janelas de um tempo (24 ticks), também em largura toda.
  const left = mobile || compact ? 82 : 112;
  const mobileWindows = !compact && mobile;
  const barsPerSystem = (() => {
    if (mobileWindows) return 1;
    const available = containerWidth > 0 ? containerWidth - left - 16 : 864;
    const fit = Math.max(1, Math.min(4, Math.round(available / 440)));
    const systems = Math.max(1, Math.ceil(staffBars / fit));
    return Math.max(1, Math.ceil(staffBars / systems));
  })();
  const windows = mobileWindows
    ? Array.from({ length: staffBars }, (_, bar) => bar * 96)
      .flatMap((barStart) => [0, 24, 48, 72].map((offset) => ({ startTick: barStart + offset, ticks: 24 })))
    : Array.from({ length: Math.ceil(staffBars / barsPerSystem) }, (_, system) => {
        const startBar = system * barsPerSystem;
        const bars = Math.min(barsPerSystem, staffBars - startBar);
        return { startTick: startBar * 96, ticks: bars * 96 };
      });
  function windowGeometry(ticks: number) {
    const available = containerWidth > 0 ? containerWidth - left - 16 : ticks * 18;
    const tickWidth = Math.min(34, Math.max(8, available / ticks));
    return { tickWidth, svgWidth: left + ticks * tickWidth + 16 };
  }
  const svgHeight = 154;

  function audition(note: TimbauStaffNote) {
    if (note.sound === "rest") return;
    const marks = composition.notationMarks ?? [];
    const dynamic = notationDynamicAtTick(marks, note.tick, totalTicks);
    const articulations = notationArticulationsAtTick(marks, note.tick, totalTicks);
    let gainScale = 1;
    let durationScale = 1;
    if (articulations.includes("accent")) gainScale *= 1.28;
    if (articulations.includes("marcato")) gainScale *= 1.42;
    if (articulations.includes("staccato")) durationScale *= 0.45;
    if (articulations.includes("tenuto")) durationScale *= 1.15;
    if (articulations.includes("fermata")) durationScale *= 1.8;
    if (articulations.includes("cesura") || articulations.includes("breath")) durationScale *= 0.55;
    void auditionTimbauStaffNote(
      note,
      timbauStaffSoundingDurationTicks(notes, note),
      { gainScale, durationScale, dynamic: dynamic ?? undefined },
    ).catch(() => {});
  }

  function commit(nextNotes: TimbauStaffNote[], nextMessage = "") {
    if (readOnly || !onReplaceComposition) return;
    const normalized = normalizeTimbauStaff(nextNotes, totalTicks);
    onReplaceComposition(normalizeComposition({
      ...composition,
      timbauStaff: normalized,
      timbauStaffBars: staffBars,
      trebleClef: "percussion",
    }));
    setMessage(nextMessage);
  }

  function place(tick: number, sound: TimbauStaffSound, durationTicks = brushDuration) {
    const safeTick = snapTick(Math.round(tick), durationTicks, totalTicks);
    const duration = TIMBAU_STAFF_DURATIONS.find((item) => item.ticks === durationTicks);
    const next: TimbauStaffNote = {
      tick: safeTick,
      durationTicks,
      sound,
      triplet: duration?.triplet,
      dynamic: 3,
    };
    let placed = replaceOverlaps(notes, next, totalTicks);
    if (writingTool?.tie && sound !== "rest") {
      const following = placed.find((note) => note.tick === safeTick + durationTicks && note.sound === sound);
      if (following) {
        placed = placed.map((note) => noteKey(note) === noteKey(next)
          ? { ...note, tieStart: true }
          : noteKey(note) === noteKey(following)
            ? { ...note, tieStop: true }
            : note);
      }
    }
    commit(
      placed,
      `${SOUND_META[sound].label} · ${timbauStaffDurationLabel(durationTicks)} no passo ${Math.floor(safeTick / 6) + 1}. A pauta assumiu o som.`,
    );
    setSelectedKey(noteKey(next));
    setCursorTick(safeTick);
    onSelectStep?.(Math.floor(safeTick / 6));
  }

  function updateSelected(patch: Partial<TimbauStaffNote>) {
    if (!selectedNote) return;
    const durationTicks = patch.durationTicks ?? selectedNote.durationTicks;
    const tick = snapTick(patch.tick ?? selectedNote.tick, durationTicks, totalTicks);
    const next: TimbauStaffNote = {
      ...selectedNote,
      ...patch,
      tick,
      durationTicks,
      triplet: TIMBAU_STAFF_DURATIONS.find((item) => item.ticks === durationTicks)?.triplet,
    };
    commit(replaceOverlaps(notes, next, totalTicks, noteKey(selectedNote)), "Nota da pauta ajustada.");
    setSelectedKey(noteKey(next));
    setCursorTick(tick);
    onSelectStep?.(Math.floor(tick / 6));
  }

  function toggleTie() {
    if (!selectedNote || selectedNote.sound === "rest") return;
    const end = selectedNote.tick + selectedNote.durationTicks;
    const next = notes.find((note) => note.tick === end && note.sound === selectedNote.sound);
    if (selectedNote.tieStart) {
      commit(notes.map((note) => noteKey(note) === noteKey(selectedNote)
        ? { ...note, tieStart: false }
        : next && noteKey(note) === noteKey(next) ? { ...note, tieStop: false } : note), "Ligadura removida.");
    } else if (next) {
      commit(notes.map((note) => noteKey(note) === noteKey(selectedNote)
        ? { ...note, tieStart: true }
        : noteKey(note) === noteKey(next) ? { ...note, tieStop: true } : note), "Notas ligadas: a segunda não ataca, a duração soma.");
    }
  }

  function deleteSelected() {
    if (!selectedNote) return;
    commit(notes.filter((note) => noteKey(note) !== noteKey(selectedNote)), "Nota apagada da pauta.");
    setSelectedKey(null);
  }

  function pointerPosition(event: ReactPointerEvent<SVGSVGElement>, startTick: number) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const geoWidth = Number(event.currentTarget.dataset.svgWidth) || bounds.width;
    const geoTickWidth = Number(event.currentTarget.dataset.tickWidth) || 18;
    const x = ((event.clientX - bounds.left) / bounds.width) * geoWidth;
    const y = ((event.clientY - bounds.top) / bounds.height) * svgHeight;
    const tick = startTick + Math.floor((x - left) / geoTickWidth);
    const sound: TimbauStaffSound = y < 68 ? "slap" : y > 88 ? "grave" : "open";
    return { x, y, tick, sound };
  }

  function selectionFromDrag(anchorTick: number, currentTick: number): TimbauStaffSelection {
    const anchorStep = Math.floor(anchorTick / 6);
    const currentStepTick = Math.max(0, Math.min(totalTicks - 6, Math.floor(currentTick / 6) * 6));
    const currentStep = Math.floor(currentStepTick / 6);
    const rawSteps = Math.abs(currentStep - anchorStep) + 1;
    const rounded: BeatSteps = rawSteps <= 16 ? 16 : rawSteps <= 32 ? 32 : rawSteps <= 64 ? 64 : 128;
    const steps = Math.max(activeSelection?.steps ?? selectionSteps, rounded) as BeatSteps;
    const startTick = Math.min(anchorStep, currentStep) * 6;
    return clampSelection({ startTick, steps }, totalTicks);
  }

  function openContextMenu(clientX: number, clientY: number, tick: number) {
    let target = activeSelection;
    if (!target) {
      target = clampSelection({ startTick: Math.floor(Math.max(0, tick) / 96) * 96, steps: 16 }, totalTicks);
      setSelectionMode(true);
      setSelection(target);
    } else {
      setSelectionMode(true);
    }
    const maxX = typeof window !== "undefined" ? Math.max(8, window.innerWidth - 272) : clientX;
    const maxY = typeof window !== "undefined" ? Math.max(8, window.innerHeight - 240) : clientY;
    setContextMenu({ x: Math.max(8, Math.min(clientX, maxX)), y: Math.max(8, Math.min(clientY, maxY)) });
    return target;
  }

  function clearLongPress() {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
  }

  function armLongPress(event: ReactPointerEvent<SVGSVGElement>, tick: number) {
    if (event.pointerType === "mouse" || compact || !showSelectionUi) return;
    clearLongPress();
    longPressFiredRef.current = false;
    const { clientX, clientY } = event;
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      selectDragRef.current = null;
      pendingTouchRef.current = null;
      setDrag(null);
      openContextMenu(clientX, clientY, tick);
    }, 550);
  }

  function handleContextMenu(event: ReactMouseEvent<SVGSVGElement>, startTick: number) {
    if (compact || (readOnly && !showSelectionUi)) return;
    event.preventDefault();
    const pos = pointerPosition(event as unknown as ReactPointerEvent<SVGSVGElement>, startTick);
    openContextMenu(event.clientX, event.clientY, Math.max(startTick, Math.min(startTick + (Number(event.currentTarget.dataset.windowTicks) || 96) - 1, pos.tick)));
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>, startTick: number) {
    if (event.button !== undefined && event.button !== 0) return;
    const pos = pointerPosition(event, startTick);
    if (pos.tick < startTick || pos.tick >= startTick + (Number(event.currentTarget.dataset.windowTicks) || 96) || pos.y < 38 || pos.y > 122) return;
    armLongPress(event, pos.tick);
    if (!compact && selectionActive && showSelectionUi) {
      const hit = notes.find((note) => pos.tick >= note.tick && pos.tick < note.tick + note.durationTicks);
      selectDragRef.current = {
        anchorTick: Math.floor(pos.tick / 6) * 6,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        hitKey: hit ? noteKey(hit) : null,
        tick: pos.tick,
      };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ponteiro já liberado */ }
      return;
    }
    if (readOnly) return;
    const hit = notes.find((note) => pos.tick >= note.tick && pos.tick < note.tick + note.durationTicks);
    if (hit) {
      audition(hit);
      setSelectedKey(noteKey(hit));
      setCursorTick(hit.tick);
      onSelectStep?.(Math.floor(hit.tick / 6));
      setDrag({ key: noteKey(hit), startX: event.clientX, startY: event.clientY, tick: hit.tick, sound: hit.sound, moved: false });
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ponteiro já liberado */ }
      return;
    }
    // No toque, escrever espera o soltar: assim pressionar e segurar
    // abre o menu sem escrever uma nota acidental antes.
    if (event.pointerType !== "mouse") {
      pendingTouchRef.current = { tick: pos.tick, startX: event.clientX, startY: event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ponteiro já liberado */ }
      return;
    }
    place(pos.tick, brushSound);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>, startTick: number) {
    const selectDrag = selectDragRef.current;
    if (selectDrag) {
      if (Math.hypot(event.clientX - selectDrag.startX, event.clientY - selectDrag.startY) > 7) {
        clearLongPress();
        selectDrag.moved = true;
        const pos = pointerPosition(event, startTick);
        setSelection(selectionFromDrag(selectDrag.anchorTick, pos.tick));
      }
      return;
    }
    if (pendingTouchRef.current && Math.hypot(event.clientX - pendingTouchRef.current.startX, event.clientY - pendingTouchRef.current.startY) > 10) {
      clearLongPress();
      pendingTouchRef.current = null;
    }
    if (!drag || readOnly) return;
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 10) clearLongPress();
    const pos = pointerPosition(event, startTick);
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 7;
    setDrag({ ...drag, tick: Math.max(0, Math.min(totalTicks - 1, pos.tick)), sound: drag.sound === "rest" ? "rest" : pos.sound, moved: drag.moved || moved });
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    clearLongPress();
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      selectDragRef.current = null;
      pendingTouchRef.current = null;
      setDrag(null);
      return;
    }
    const selectDrag = selectDragRef.current;
    if (selectDrag) {
      selectDragRef.current = null;
      if (!selectDrag.moved && !readOnly) {
        // Clique sem arrastar continua clicando: nota toca/seleciona,
        // posição vazia escreve.
        const hit = selectDrag.hitKey ? notes.find((note) => noteKey(note) === selectDrag.hitKey) : null;
        if (hit) {
          audition(hit);
          setSelectedKey(noteKey(hit));
          setCursorTick(hit.tick);
          onSelectStep?.(Math.floor(hit.tick / 6));
        } else {
          place(selectDrag.tick, brushSound);
        }
      }
      return;
    }
    const pending = pendingTouchRef.current;
    pendingTouchRef.current = null;
    if (pending && !readOnly && Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) <= 10) {
      place(pending.tick, brushSound);
      return;
    }
    if (!drag || readOnly) return;
    const note = notes.find((item) => noteKey(item) === drag.key);
    if (note && drag.moved) {
      const tick = snapTick(drag.tick, note.durationTicks, totalTicks);
      const next = { ...note, tick, sound: drag.sound };
      commit(replaceOverlaps(notes, next, totalTicks, drag.key), "Nota movida na pauta.");
      setSelectedKey(noteKey(next));
      setCursorTick(tick);
      onSelectStep?.(Math.floor(tick / 6));
    }
    setDrag(null);
  }

  function handlePointerCancel() {
    clearLongPress();
    longPressFiredRef.current = false;
    selectDragRef.current = null;
    pendingTouchRef.current = null;
    setDrag(null);
  }

  // Parte A: só uma nota selecionada também manda — cria o trecho
  // padrão no compasso da nota (o mesmo que "Selecionar trecho" faz)
  // e reaproveita o envio existente; se a nota não tem representação
  // na grade (ex.: fusa isolada em 16), a grade volta vazia e o aviso
  // de preservadas explica — nada some.
  const noteBarSelection = selectedNote
    ? clampSelection({ startTick: Math.floor(selectedNote.tick / 96) * 96, steps: selectionSteps }, totalTicks)
    : null;
  function sendSelectionToBeatEditor() {
    const target = activeSelection ?? noteBarSelection;
    if (!target) return;
    if (!activeSelection) setSelection(target);
    onSendSelectionToBeatEditor?.(target);
    setContextMenu(null);
    setMessage(`Trecho de ${target.steps} passos mandado ao editor de batidas.`);
  }

  function changeSelectionSteps(steps: 16 | 32 | 64) {
    setSelectionSteps(steps);
    if (activeSelection) setSelection({ startTick: activeSelection.startTick, steps });
  }

  function handleKeyDown(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (event.key === "Escape" && contextMenu) { setContextMenu(null); return; }
    if (readOnly) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      if (selectedNote) updateSelected({ tick: selectedNote.tick + delta * (selectedNote.triplet ? selectedNote.durationTicks : Math.min(6, selectedNote.durationTicks)) });
      else {
        const next = Math.max(0, Math.min(totalTicks - 1, cursorTick + delta));
        setCursorTick(next);
        onSelectStep?.(Math.floor(next / 6));
      }
    } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && selectedNote && selectedNote.sound !== "rest") {
      event.preventDefault();
      const order: TimbauStaffSound[] = ["slap", "open", "grave"];
      const index = order.indexOf(selectedNote.sound);
      const next = order[Math.max(0, Math.min(2, index + (event.key === "ArrowDown" ? 1 : -1)))];
      updateSelected({ sound: next });
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      place(cursorTick, brushSound);
    } else if ((event.key === "Delete" || event.key === "Backspace") && selectedNote) {
      event.preventDefault();
      deleteSelected();
    }
  }

  function tripletGroups(windowNotes: TimbauStaffNote[]) {
    const groups: TimbauStaffNote[][] = [];
    let current: TimbauStaffNote[] = [];
    for (const note of windowNotes) {
      const previous = current[current.length - 1];
      if (note.triplet && (!previous || (previous.durationTicks === note.durationTicks
        && previous.tick + previous.durationTicks === note.tick && current.length < 3))) {
        current.push(note);
      } else {
        if (current.length) groups.push(current);
        current = note.triplet ? [note] : [];
      }
      if (current.length === 3) {
        groups.push(current);
        current = [];
      }
    }
    if (current.length) groups.push(current);
    return groups;
  }

  return <div ref={rootRef} data-timbau-staff-editor="true" data-timbau-staff="true" data-timbau-bars={staffBars}>
    {!compact && <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs text-tinta/65" title="Clique na pauta para escrever com o som e o valor escolhidos; arraste uma nota para mover.">
          <strong className="text-sol-700">slap em cima</strong> · <strong className="text-lago">open no meio</strong> · <strong className="text-[#123F57]">grave embaixo</strong>
          {readOnly ? " · é a notação que está soando" : ""}
        </p>
        {legacyNotes.length > 0 && <p className="mt-1 text-xs font-semibold text-sol-700">
          Pauta antiga em C4 exibida como open. A grade ainda soa; ao editar esta pauta ou transpor a grade, a pauta assume.
        </p>}
      </div>
      <TimbauSourceIndicator composition={composition} />
    </div>}

    {!readOnly && <div className="mt-3 rounded-2xl bg-areia/70 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-tinta/55">Som</p>
          <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Som para escrever na pauta">
            {SOUND_ORDER.map((sound) => <button
              key={sound}
              type="button"
              aria-pressed={brushSound === sound}
              onClick={() => setBrushSound(sound)}
              className={`rounded-full px-3 py-2 text-xs font-extrabold ring-2 ${brushSound === sound ? "ring-tinta" : "ring-transparent"}`}
              style={{ backgroundColor: SOUND_META[sound].color, color: sound === "slap" ? "#173D4E" : "#F9F9EA" }}
            >{SOUND_META[sound].label}</button>)}
          </div>
        </div>
        <label className="w-full text-[11px] font-extrabold uppercase tracking-wide text-tinta/55 sm:w-44 sm:flex-none">
          Valor da nota
          <select
            aria-label="Valor da nota para escrever na pauta"
            className="input mt-1 !w-full !py-2 text-sm normal-case tracking-normal"
            value={brushDuration}
            onChange={(event) => setBrushDuration(Number(event.target.value))}
          >
            {TIMBAU_STAFF_DURATIONS.map((item) => <option key={item.ticks} value={item.ticks}>{item.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-creme !px-3 !py-2 text-xs"
          disabled={!staffActive}
          onClick={() => { commit([], "Pauta limpa. A grade do Timbau voltou a soar."); setSelectedKey(null); }}
        >Limpar pauta · voltar à grade</button>
      </div>
      <p className="mt-2 text-[11px] text-tinta/55">
        Valores: semibreve, mínimas, semínimas, colcheias, semicolcheias, fusas, pontuadas, tercinas, pausas e ligaduras (selecione a nota e use “Ligar à próxima”).
        A semifusa não entra: precisaria de 192 ticks por compasso.
      </p>
      {message && <p className="mt-2 text-xs font-bold text-lago" role="status">{message}</p>}
    </div>}

    {showSelectionUi && <div
      data-timbau-selection-controls="true"
      className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-lago/20 bg-white/80 p-2.5"
      aria-label="Seleção de trecho da pauta do Timbau"
    >
      <button
        type="button"
        aria-pressed={selectionActive}
        className={`btn !px-3 !py-1.5 text-xs ${selectionActive ? "btn-sol" : "btn-creme"}`}
        onClick={() => {
          if (selectionActive) {
            setSelectionMode(false);
            setSelection(null);
            setContextMenu(null);
          } else {
            setSelectionMode(true);
            if (!activeSelection) {
              setSelection({ startTick: Math.floor(cursorTick / 96) * 96, steps: selectionSteps });
            }
          }
        }}
      >{selectionActive ? "Desativar seleção" : "Selecionar trecho"}</button>
      <div className="flex items-center gap-1" role="group" aria-label="Tamanho do trecho em passos">
        {([16, 32, 64] as const).map((steps) => <button
          key={steps}
          type="button"
          aria-pressed={(activeSelection?.steps ?? selectionSteps) === steps}
          className={`rounded-full px-2.5 py-1.5 text-xs font-extrabold ring-1 ${(activeSelection?.steps ?? selectionSteps) === steps ? "bg-lago text-creme ring-lago" : "bg-white text-tinta ring-tinta/20"}`}
          onClick={() => changeSelectionSteps(steps)}
        >{steps} passos</button>)}
      </div>
      <button
        type="button"
        className="btn btn-sol !px-3 !py-1.5 text-xs font-extrabold disabled:opacity-50"
        disabled={!activeSelection && !selectedNote}
        onClick={sendSelectionToBeatEditor}
      >Mandar trecho ao editor de batidas</button>
      <span className="text-[11px] font-semibold text-tinta/60" aria-live="polite">
        {activeSelection
          ? `Trecho: compasso ${Math.floor(activeSelection.startTick / 96) + 1}, passo ${Math.floor((activeSelection.startTick % 96) / 6) + 1} · ${activeSelection.steps} passos. Arraste na pauta para ajustar.`
          : selectedNote
            ? `Nota selecionada: ${SOUND_META[selectedNote.sound].label} · ${timbauStaffDurationLabel(selectedNote.durationTicks)} — vai mandar o compasso ${Math.floor(selectedNote.tick / 96) + 1} inteiro. O que a grade não representa fica preservado na pauta.`
            : "Ative e arraste na pauta, ou use o botão direito / pressione e segure."}
      </span>
    </div>}

    {contextMenu && activeSelection && <div
      data-timbau-context-menu="true"
      role="menu"
      aria-label="Menu do trecho selecionado"
      className="fixed z-50 w-64 rounded-2xl border border-tinta/15 bg-white p-2 shadow-xl"
      style={{ left: contextMenu.x, top: contextMenu.y }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <p className="px-2 pb-1 text-[11px] font-extrabold uppercase tracking-wide text-tinta/55">
        Trecho · compasso {Math.floor(activeSelection.startTick / 96) + 1} · {activeSelection.steps} passos
      </p>
      <button type="button" role="menuitem" className="btn btn-sol w-full !px-3 !py-2 text-xs font-extrabold" onClick={sendSelectionToBeatEditor}>
        Mandar trecho ao editor de batidas
      </button>
      <div className="mt-2 flex items-center gap-1 px-1" role="group" aria-label="Tamanho do trecho em passos">
        {([16, 32, 64] as const).map((steps) => <button
          key={steps}
          type="button"
          aria-pressed={activeSelection.steps === steps}
          className={`flex-1 rounded-full px-2 py-1.5 text-xs font-extrabold ring-1 ${activeSelection.steps === steps ? "bg-lago text-creme ring-lago" : "bg-white text-tinta ring-tinta/20"}`}
          onClick={() => changeSelectionSteps(steps)}
        >{steps} passos</button>)}
      </div>
      <button type="button" role="menuitem" className="btn btn-creme mt-2 w-full !px-3 !py-1.5 text-xs" onClick={() => setContextMenu(null)}>
        Cancelar
      </button>
    </div>}

    {windows.map(({ startTick, ticks: windowTicks }) => {
      const { tickWidth, svgWidth } = windowGeometry(windowTicks);
      const windowNotes = notes.filter((note) => {
        const effectiveTick = drag?.moved && noteKey(note) === drag.key ? drag.tick : note.tick;
        return effectiveTick < startTick + windowTicks && effectiveTick + note.durationTicks > startTick;
      });
      const groups = tripletGroups(windowNotes.filter((note) => note.tick >= startTick));
      const barNumber = Math.floor(startTick / 96) + 1;
      const selectionOverlap = activeSelection
        ? {
            from: Math.max(startTick, activeSelection.startTick),
            to: Math.min(startTick + windowTicks, activeSelection.startTick + activeSelection.steps * 6),
          }
        : null;
      const scoreSegments = scoreSelection
        ? Array.from(
            { length: Math.ceil(scoreSelection.endTick / totalTicks) + 1 },
            (_, cycle) => {
              const cycleStart = cycle * totalTicks;
              return {
                from: Math.max(startTick, scoreSelection.startTick - cycleStart),
                to: Math.min(startTick + windowTicks, scoreSelection.endTick - cycleStart),
              };
            },
          ).filter((segment) => segment.to > segment.from)
        : [];
      return <div key={startTick} className={compact ? "studio-stave-scroll overflow-hidden" : "studio-stave-scroll mt-2 overflow-hidden"}>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          width={svgWidth}
          height={svgHeight}
          role="group"
          tabIndex={readOnly ? -1 : 0}
          data-timbau-staff="true"
          data-timbau-bar={barNumber}
          data-timbau-start-tick={startTick}
          data-svg-width={svgWidth}
          data-tick-width={tickWidth}
          data-window-ticks={windowTicks}
          aria-label={`Pauta do Timbau, compasso ${barNumber}, passos ${startTick / 6 + 1} a ${(startTick + windowTicks) / 6}. Slap na linha de cima, open no meio e grave embaixo.`}
          onPointerDown={(event) => handlePointerDown(event, startTick)}
          onPointerMove={(event) => handlePointerMove(event, startTick)}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onContextMenu={(event) => handleContextMenu(event, startTick)}
          onKeyDown={handleKeyDown}
          className={`studio-stave-svg block max-w-full select-none touch-pan-y rounded-2xl bg-white ${compact ? "studio-stave-compact-svg" : ""}`}
        >
          <rect x={left} y={42} width={windowTicks * tickWidth} height={78} rx={8} fill="#F9F9EA" />
          {scoreSegments.map((segment, index) => (
            <rect
              key={`score-selection-${index}`}
              data-score-selection="true"
              x={left + (segment.from - startTick) * tickWidth}
              y={34}
              width={(segment.to - segment.from) * tickWidth}
              height={94}
              rx={6}
              fill="#28799F"
              fillOpacity={0.18}
              stroke="#173D4E"
              strokeWidth={2.2}
              strokeDasharray="7 4"
              pointerEvents="none"
            />
          ))}
          {selectionOverlap && selectionOverlap.to > selectionOverlap.from && (
            <rect
              data-timbau-selection="true"
              data-timbau-selection-start={activeSelection?.startTick}
              data-timbau-selection-steps={activeSelection?.steps}
              x={left + (selectionOverlap.from - startTick) * tickWidth}
              y={38}
              width={(selectionOverlap.to - selectionOverlap.from) * tickWidth}
              height={86}
              rx={6}
              fill="#F9834E"
              fillOpacity={0.22}
              stroke="#B34A12"
              strokeWidth={2}
              pointerEvents="none"
            />
          )}
          {Array.from({ length: Math.ceil(windowTicks / 96) }, (_, barOffset) => (
            <text key={`bar-number-${barOffset}`} x={left + barOffset * 96 * tickWidth + 4} y={24} fontSize={11} fontWeight={800} fill="#28799F">
              {barNumber + barOffset}{barOffset === 0 && windowTicks > 96 ? ` de ${Math.max(staffBars, barCount ?? staffBars)}` : ""}
            </text>
          ))}
          {currentStep >= 0 && currentStep * 6 >= startTick && currentStep * 6 < startTick + windowTicks && (
            <rect x={left + (currentStep * 6 - startTick) * tickWidth + 1} y={36} width={tickWidth * 6 - 2} height={90} rx={6} fill="#F9834E" fillOpacity={0.16} pointerEvents="none" />
          )}
          {selectedStep >= 0 && selectedStep * 6 >= startTick && selectedStep * 6 < startTick + windowTicks && (
            <rect x={left + (selectedStep * 6 - startTick) * tickWidth + 1} y={42} width={tickWidth * 6 - 2} height={78} fill="none" stroke="#28799F" strokeOpacity={0.55} strokeWidth={1.6} strokeDasharray="4 3" pointerEvents="none" />
          )}
          {Array.from({ length: windowTicks + 1 }).map((_, local) => {
            const tick = startTick + local;
            const isBar = tick % 96 === 0 && local > 0;
            const isBeat = tick % 24 === 0;
            const isStep = tick % 6 === 0;
            return <line key={tick} x1={left + local * tickWidth} x2={left + local * tickWidth} y1={43} y2={120}
              stroke="#28799F" strokeOpacity={isBar ? 0.65 : isBeat ? 0.34 : isStep ? 0.14 : 0.045} strokeWidth={isBar ? 2.4 : isBeat ? 1.8 : 1} />;
          })}
          {[58, 68, 78, 88, 98].map((y) => <line key={y} x1={left - 34} x2={svgWidth - 10} y1={y} y2={y} stroke="#28799F" strokeWidth={1.4} />)}
          <g stroke="#28799F" strokeWidth={2.4}>
            <line x1={mobile ? 8 : 26} x2={mobile ? 8 : 26} y1={58} y2={98} />
            <line x1={mobile ? 16 : 34} x2={mobile ? 16 : 34} y1={58} y2={98} />
          </g>
          <text x={mobile ? 2 : 18} y={24} fontSize={11} fontWeight={800} fill="#28799F">PERCUSSÃO</text>
          <text x={left - 28} y={72} fontSize={17} fontWeight={800} fill="#28799F" fontFamily="serif">{(composition.timeSignature ?? "4/4").split("/")[0]}</text>
          <text x={left - 28} y={96} fontSize={17} fontWeight={800} fill="#28799F" fontFamily="serif">{(composition.timeSignature ?? "4/4").split("/")[1]}</text>
          {(["slap", "open", "grave"] as const).map((sound) => (
            <text key={sound} x={left - 42} y={SOUND_META[sound].y + 4} textAnchor="end" fontSize={mobile ? 9 : 11} fontWeight={900} fill={SOUND_META[sound].color}>
              {SOUND_META[sound].label}
            </text>
          ))}
          {groups.map((group, groupIndex) => {
            const first = group[0];
            const last = group[group.length - 1];
            const x1 = left + (first.tick - startTick) * tickWidth + 12;
            const x2 = left + (last.tick - startTick) * tickWidth + 12;
            return <g key={`triplet-${groupIndex}`} pointerEvents="none">
              <path d={`M ${x1} 34 L ${x1} 28 L ${x2} 28 L ${x2} 34`} fill="none" stroke="#B34A12" strokeWidth={1.6} />
              <text x={(x1 + x2) / 2} y={24} textAnchor="middle" fontSize={13} fontWeight={900} fill="#B34A12">3</text>
            </g>;
          })}

          {(composition.notationMarks ?? []).map((mark: NotationMark) => {
            if (mark.staff && mark.staff !== "percussion") return null;
            const endLike = mark.value === "repeat-end" || mark.value === "repeat-both" || mark.value === "barline-final";
            const inWindow = mark.tick >= startTick && mark.tick < startTick + windowTicks;
            const endInWindow = endLike && mark.tick === startTick + windowTicks;
            if (!inWindow && !endInWindow) return null;
            const x = left + (mark.tick - startTick) * tickWidth + 12;
            const duration = mark.durationTicks ?? 96;
            const endX = Math.min(left + windowTicks * tickWidth, x + duration * tickWidth);
            const glyphs: Record<string, string> = {
              accent: ">", staccato: "·", tenuto: "—", marcato: "^",
              fermata: "𝄐", cesura: "//", breath: "ʼ",
            };
            if (mark.kind === "articulation") {
              const note = notes.find((item) => item.tick === mark.tick);
              const y = note ? SOUND_META[note.sound].y : 78;
              return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={Math.max(24, y - 42)}
                textAnchor="middle" fontSize={mark.value === "fermata" ? 22 : 16} fontWeight={900} fill="#B34A12">{glyphs[mark.value] ?? ""}</text>;
            }
            if (mark.kind === "dynamic") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={132}
              textAnchor="middle" fontSize={13} fontStyle="italic" fontWeight={900} fill="#28799F">{mark.value}</text>;
            if (mark.kind === "hairpin") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#28799F" strokeWidth={1.5}>
              {mark.value === "crescendo"
                ? <><line x1={x} x2={endX} y1={128} y2={121} /><line x1={x} x2={endX} y1={128} y2={135} /></>
                : <><line x1={x} x2={endX} y1={121} y2={128} /><line x1={x} x2={endX} y1={135} y2={128} /></>}
            </g>;
            if (mark.kind === "swing") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={24}
              fontSize={11} fontWeight={900} fill="#B34A12">Swing {mark.value.split(":")[1]}%</text>;
            if (mark.kind === "rehearsal") return <g key={mark.id} data-notation-mark={mark.kind}>
              <rect x={x - 13} y={8} width={26} height={20} fill="#F9F9EA" stroke="#28799F" strokeWidth={1.6} />
              <text x={x} y={23} textAnchor="middle" fontSize={12} fontWeight={900} fill="#173D4E">{mark.text || mark.value}</text>
            </g>;
            if (mark.kind === "navigation") {
              const label = mark.value === "segno" ? "𝄋" : mark.value === "coda" ? "𝄌"
                : mark.value === "to-coda" ? "To Coda" : mark.value === "fine" ? "Fine"
                : mark.value.replace("dc", "D.C.").replace("ds", "D.S.").replace("-al-", " al ");
              return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={24} textAnchor="middle"
                fontSize={label.length > 2 ? 11 : 20} fontWeight={900} fill="#173D4E">{label}</text>;
            }
            if (mark.kind === "ending") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#28799F" strokeWidth={1.6}>
              <path d={`M ${x - 12} 42 V 30 H ${endX} ${mark.value === "ending-1" ? "" : "V 42"}`} fill="none" />
              <text x={x - 4} y={25} fontSize={12} fontWeight={900} fill="#173D4E" stroke="none">{mark.value.slice(-1)}ª</text>
            </g>;
            if (mark.kind === "repeat") return <g key={mark.id} data-notation-mark={mark.kind} stroke="#173D4E">
              {(mark.value === "repeat-start" || mark.value === "repeat-both") && <>
                <line x1={x - 12} x2={x - 12} y1={58} y2={98} strokeWidth={3.4} />
                <line x1={x - 6} x2={x - 6} y1={58} y2={98} strokeWidth={1.4} />
                <circle cx={x + 1} cy={73} r={2.4} fill="#173D4E" stroke="none" />
                <circle cx={x + 1} cy={83} r={2.4} fill="#173D4E" stroke="none" />
              </>}
              {(mark.value === "repeat-end" || mark.value === "repeat-both") && <>
                <circle cx={x - 25} cy={73} r={2.4} fill="#173D4E" stroke="none" />
                <circle cx={x - 25} cy={83} r={2.4} fill="#173D4E" stroke="none" />
                <line x1={x - 18} x2={x - 18} y1={58} y2={98} strokeWidth={1.4} />
                <line x1={x - 12} x2={x - 12} y1={58} y2={98} strokeWidth={3.4} />
              </>}
              {mark.value === "barline-double" && <>
                <line x1={x - 15} x2={x - 15} y1={58} y2={98} strokeWidth={1.4} />
                <line x1={x - 9} x2={x - 9} y1={58} y2={98} strokeWidth={1.4} />
              </>}
              {mark.value === "barline-final" && <>
                <line x1={x - 18} x2={x - 18} y1={58} y2={98} strokeWidth={1.4} />
                <line x1={x - 12} x2={x - 12} y1={58} y2={98} strokeWidth={3.4} />
              </>}
            </g>;
            if (mark.kind === "clef-change") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={104}
              textAnchor="middle" fontSize={38} fill="#B34A12" fontFamily="serif">
              {({ treble: "𝄞", bass: "𝄢", alto: "𝄡", tenor: "𝄡", percussion: "𝄥" } as Record<StaffClef, string>)[mark.value.slice(5) as StaffClef] ?? ""}
            </text>;
            if (mark.kind === "key-change") return <text key={mark.id} data-notation-mark={mark.kind} x={x} y={24}
              textAnchor="middle" fontSize={11} fontWeight={900} fill="#B34A12">♯♭ {mark.value.slice(4)}</text>;
            if (mark.kind === "time-change") return <g key={mark.id} data-notation-mark={mark.kind} fill="#B34A12" fontFamily="serif" fontWeight={900}>
              <text x={x} y={72} textAnchor="middle" fontSize={17}>{mark.value.slice(5).split("/")[0]}</text>
              <text x={x} y={96} textAnchor="middle" fontSize={17}>{mark.value.slice(5).split("/")[1]}</text>
            </g>;
            return null;
          })}
          {windowNotes.map((note) => {
            const meta = SOUND_META[note.sound];
            const isDragged = drag?.key === noteKey(note) && drag.moved;
            const displayTick = isDragged ? drag.tick : note.tick;
            const displaySound = isDragged ? drag.sound : note.sound;
            const displayMeta = SOUND_META[displaySound];
            const rawSpanX = left + (displayTick - startTick) * tickWidth;
            const spanX = Math.max(left, rawSpanX);
            const spanEndX = Math.min(left + windowTicks * tickWidth, rawSpanX + note.durationTicks * tickWidth);
            const x = Math.max(left + 8, Math.min(left + windowTicks * tickWidth - 8, rawSpanX + Math.min(14, Math.max(8, note.durationTicks * tickWidth / 2))));
            const y = displayMeta.y;
            const selected = selectedKey === noteKey(note);
            const hollow = note.durationTicks >= 48;
            const dotted = [72, 36, 18, 9].includes(note.durationTicks);
            return <g key={noteKey(note)} data-timbau-staff-note={`${note.sound}:${note.tick}:${note.durationTicks}`}>
              <rect x={spanX + 1} y={y - 10} width={Math.max(4, spanEndX - spanX - 2)} height={20} rx={6}
                fill={meta.color} fillOpacity={selected ? 0.24 : 0.1} stroke={selected ? "#173D4E" : "none"} strokeWidth={selected ? 1.6 : 0} />
              {note.sound === "rest" ? <RestGlyph x={x} durationTicks={note.durationTicks} color={meta.color} /> : <>
                <ellipse cx={x} cy={y} rx={7.5} ry={5.4} transform={`rotate(-18 ${x} ${y})`}
                  fill={hollow ? "#FFFFFF" : meta.color} stroke={meta.color} strokeWidth={2} />
                {note.durationTicks < 96 && <line x1={x + 7} x2={x + 7} y1={y - 1} y2={y - 30} stroke={meta.color} strokeWidth={1.8} />}
                {Array.from({ length: flagsFor(note) }).map((_, flag) => (
                  <path key={flag} d={`M ${x + 7} ${y - 30 + flag * 9} Q ${x + 19} ${y - 25 + flag * 9} ${x + 15} ${y - 14 + flag * 9}`}
                    fill="none" stroke={meta.color} strokeWidth={2} strokeLinecap="round" />
                ))}
                {dotted && <circle cx={x + 14} cy={y - 4} r={2.4} fill={meta.color} />}
              </>}
              {note.tieStart && (() => {
                const next = notes.find((item) => item.tick === note.tick + note.durationTicks && item.sound === note.sound && item.tieStop);
                const nextX = next && next.tick < startTick + windowTicks
                  ? left + (next.tick - startTick) * tickWidth + Math.min(14, Math.max(8, next.durationTicks * tickWidth / 2))
                  : Math.min(left + windowTicks * tickWidth, rawSpanX + note.durationTicks * tickWidth + 10);
                return <path d={`M ${x + 8} ${y - 7} Q ${(x + nextX) / 2} ${y - 18} ${nextX - 8} ${y - 7}`} fill="none" stroke={meta.color} strokeWidth={2} strokeLinecap="round" />;
              })()}
              <text x={x} y={116} textAnchor="middle" fontSize={9} fontWeight={800} fill={meta.color}>{meta.label}</text>
            </g>;
          })}

          {(() => {
            const beamMark = [...(composition.notationMarks ?? [])].reverse().find((mark) => mark.kind === "beam");
            const mode = beamMark?.value.slice(5) ?? "auto";
            if (mode === "none") return null;
            const groups: TimbauStaffNote[][] = [];
            let group: TimbauStaffNote[] = [];
            const flush = () => { if (group.length > 1) groups.push(group); group = []; };
            for (const note of windowNotes.filter((item) => item.tick >= startTick).sort((a, b) => a.tick - b.tick)) {
              const eligible = note.sound !== "rest" && note.durationTicks <= 12 && !note.triplet;
              if (!eligible) { flush(); continue; }
              const previous = group[group.length - 1];
              const sameBeat = mode === "measure" || (previous && Math.floor(previous.tick / 24) === Math.floor(note.tick / 24));
              if (group.length && (!sameBeat || note.tick !== previous.tick + previous.durationTicks)) flush();
              group.push(note);
            }
            flush();
            return groups.map((indices, groupIndex) => {
              const points = indices.map((note) => {
                const x = left + (note.tick - startTick) * tickWidth
                  + Math.min(14, Math.max(8, note.durationTicks * tickWidth / 2)) + 7;
                return { note, x, y: SOUND_META[note.sound].y - 30 };
              });
              const second = points.filter((point) => point.note.durationTicks <= 6);
              const third = points.filter((point) => point.note.durationTicks <= 3);
              return <g key={`timbau-beam-${groupIndex}`} data-notation-beam={mode} stroke="#173D4E" strokeWidth={4}>
                <line x1={points[0].x} x2={points[points.length - 1].x} y1={points[0].y} y2={points[points.length - 1].y} />
                {second.length > 1 && <line x1={second[0].x} x2={second[second.length - 1].x}
                  y1={second[0].y + 6} y2={second[second.length - 1].y + 6} strokeWidth={3} />}
                {third.length > 1 && <line x1={third[0].x} x2={third[third.length - 1].x}
                  y1={third[0].y + 12} y2={third[third.length - 1].y + 12} strokeWidth={3} />}
              </g>;
            });
          })()}
          {Array.from({ length: windowTicks / 6 }).map((_, local) => {
            const step = startTick / 6 + local;
            return <g key={step}>
              <text x={left + local * tickWidth * 6 + tickWidth * 1.5} y={139} textAnchor="middle" fontSize={11} fill={currentStep === step ? "#F9834E" : "#28799F"} fontWeight={800}>{STEP_LABELS[step % 16]}</text>
              <text x={left + local * tickWidth * 6 + tickWidth * 1.5} y={150} textAnchor="middle" fontSize={9} fill="#28799F" fillOpacity={0.6}>{step + 1}</text>
            </g>;
          })}
        </svg>
      </div>;
    })}

    {!readOnly && selectedNote && <div className="mt-3 rounded-2xl border border-lago/15 bg-white p-3" aria-label="Nota selecionada da pauta do Timbau">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-36">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-tinta/55">Nota selecionada</p>
          <p className="mt-1 text-sm font-extrabold" style={{ color: SOUND_META[selectedNote.sound].color }}>
            {SOUND_META[selectedNote.sound].label} · {timbauStaffDurationLabel(selectedNote.durationTicks)} · compasso {Math.floor(selectedNote.tick / 96) + 1}, passo {Math.floor((selectedNote.tick % 96) / 6) + 1}
          </p>
        </div>
        <label className="text-[11px] font-bold text-tinta/65">Som
          <select aria-label="Som da nota selecionada" className="input mt-1 !w-auto !py-1.5 text-xs" value={selectedNote.sound}
            onChange={(event) => updateSelected({ sound: event.target.value as TimbauStaffSound })}>
            {SOUND_ORDER.map((sound) => <option key={sound} value={sound}>{SOUND_META[sound].label}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-bold text-tinta/65">Valor
          <select aria-label="Valor da nota selecionada" className="input mt-1 !w-auto !py-1.5 text-xs" value={selectedNote.durationTicks}
            onChange={(event) => updateSelected({ durationTicks: Number(event.target.value) })}>
            {TIMBAU_STAFF_DURATIONS.map((item) => <option key={item.ticks} value={item.ticks}>{item.label}</option>)}
          </select>
        </label>
        <div className="flex gap-1.5">
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs" onClick={() => updateSelected({ tick: selectedNote.tick - (selectedNote.triplet ? selectedNote.durationTicks : Math.min(6, selectedNote.durationTicks)) })}><BackArrow /> Mover</button>
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs" onClick={() => updateSelected({ tick: selectedNote.tick + (selectedNote.triplet ? selectedNote.durationTicks : Math.min(6, selectedNote.durationTicks)) })}>Mover <ArrowRightIcon className="h-4 w-4" /></button>
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs" disabled={selectedNote.sound === "rest" || (!selectedNote.tieStart && !notes.some((note) => note.tick === selectedNote.tick + selectedNote.durationTicks && note.sound === selectedNote.sound))} onClick={toggleTie}>{selectedNote.tieStart ? "Desligar" : "Ligar à próxima"}</button>
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs text-sol-700" onClick={deleteSelected}>
            <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Apagar
          </button>
        </div>
      </div>
    </div>}

    {!compact && notes.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Notas escritas na pauta do Timbau">
      {notes.map((note) => <button
        key={noteKey(note)}
        type="button"
        aria-pressed={selectedKey === noteKey(note)}
        title={note.sound === "rest" ? "Pausa escrita" : `Ouvir ${SOUND_META[note.sound].label}`}
        onClick={() => { audition(note); if (!readOnly) { setSelectedKey(noteKey(note)); setCursorTick(note.tick); onSelectStep?.(Math.floor(note.tick / 6)); } }}
        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${selectedKey === noteKey(note) ? "bg-tinta text-creme ring-tinta" : "bg-white text-tinta ring-tinta/15"}`}
      >
        <span className="mr-1 inline-block h-2 w-2 rounded-full align-[-1px]" style={{ backgroundColor: SOUND_META[note.sound].color }} />
        {Math.floor(note.tick / 6) + 1} · {SOUND_META[note.sound].label} · {timbauStaffDurationLabel(note.durationTicks)}
      </button>)}
    </div>}
    {!readOnly && <p className="mt-3 text-xs text-tinta/60">
      Clique numa nota para ouvir o som dela. Clique numa posição vazia para escrever com o som e o valor escolhidos. Arraste uma nota para mover de tempo ou de som;
      com a pauta focada, setas movem a nota selecionada, Enter escreve no cursor e Delete apaga.
      Para mandar um trecho ao editor de batidas, ative “Selecionar trecho” e arraste, ou use o botão direito (no celular, pressione e segure).
      Com notas na pauta, a grade fica muda para não dobrar; limpe a pauta para a grade voltar a soar.
    </p>}
  </div>;
}
