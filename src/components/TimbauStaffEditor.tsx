"use client";

import { useMemo, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  TIMBAU_STAFF_DURATIONS,
  hasTimbauStaff,
  normalizeComposition,
  normalizeTimbauStaff,
  timbauStaffDurationLabel,
  timbauStaffFromLegacyComposition,
  type InstrumentComposition,
  type TimbauStaffNote,
  type TimbauStaffSound,
} from "@/lib/music";
import { CloseIcon } from "@/components/BspIcons";
import { auditionTimbauStaffNote } from "@/lib/music-preview";
import { timbauStaffSoundingDurationTicks } from "@/lib/music";

const SOUND_META: Record<TimbauStaffSound, { label: string; position: string; color: string; y: number }> = {
  slap: { label: "Slap", position: "linha de cima", color: "#F9834E", y: 58 },
  open: { label: "Open", position: "linha do meio", color: "#28799F", y: 78 },
  grave: { label: "Grave", position: "linha de baixo", color: "#123F57", y: 98 },
  rest: { label: "Pausa", position: "silêncio escrito", color: "#5B6B73", y: 78 },
};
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

function snapTick(tick: number, durationTicks: number) {
  const triplet = [2, 4, 8, 16].includes(durationTicks);
  const grid = triplet ? durationTicks : 3;
  return Math.max(0, Math.min(48 - durationTicks, Math.floor(tick / grid) * grid));
}

function replaceOverlaps(notes: readonly TimbauStaffNote[], next: TimbauStaffNote, exceptKey?: string) {
  const kept = notes.filter((note) => noteKey(note) === exceptKey
    ? false
    : note.tick + note.durationTicks <= next.tick || note.tick >= next.tick + next.durationTicks);
  return normalizeTimbauStaff([...kept, next]);
}

function flagsFor(note: TimbauStaffNote) {
  if (note.sound === "rest") return 0;
  if (note.durationTicks === 2 || note.durationTicks === 3) return 2;
  if (note.durationTicks === 4 || note.durationTicks === 6) return 1;
  return 0;
}

function RestGlyph({ x, durationTicks, color }: { x: number; durationTicks: number; color: string }) {
  if (durationTicks >= 48) return <rect x={x - 8} y={68} width={16} height={6} fill={color} />;
  if (durationTicks >= 24) return <rect x={x - 8} y={82} width={16} height={6} fill={color} />;
  if (durationTicks >= 12) {
    return <path d={`M ${x - 6} 64 L ${x + 7} 76 L ${x - 5} 82 Q ${x + 8} 88 ${x - 2} 96`} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" />;
  }
  return <g stroke={color} strokeWidth={2.6} strokeLinecap="round">
    <line x1={x + 5} y1={62} x2={x - 5} y2={94} />
    <circle cx={x - 2} cy={70} r={4} fill={color} stroke="none" />
    {durationTicks <= 3 && <circle cx={x - 5} cy={84} r={4} fill={color} stroke="none" />}
  </g>;
}

export default function TimbauStaffEditor({ composition, onReplaceComposition, currentStep = -1, selectedStep = -1, onSelectStep, readOnly = false, compact = false }: {
  composition: InstrumentComposition;
  onReplaceComposition?: (next: InstrumentComposition) => void;
  currentStep?: number;
  selectedStep?: number;
  onSelectStep?: (step: number) => void;
  readOnly?: boolean;
  compact?: boolean;
}) {
  const mobile = useIsMobileStudio();
  const explicitNotes = useMemo(() => normalizeTimbauStaff(composition.timbauStaff), [composition.timbauStaff]);
  const legacyNotes = useMemo(
    () => explicitNotes.length ? [] : timbauStaffFromLegacyComposition(composition),
    [composition, explicitNotes.length],
  );
  const notes = explicitNotes.length ? explicitNotes : legacyNotes;
  const staffActive = explicitNotes.length > 0;
  const [brushSound, setBrushSound] = useState<TimbauStaffSound>("open");
  const [brushDuration, setBrushDuration] = useState(6);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [cursorTick, setCursorTick] = useState(0);
  const [message, setMessage] = useState("");
  const [drag, setDrag] = useState<{ key: string; startX: number; startY: number; tick: number; sound: TimbauStaffSound; moved: boolean } | null>(null);

  const selectedNote = notes.find((note) => noteKey(note) === selectedKey) ?? null;
  const windows = compact ? [0] : mobile ? [0, 12, 24, 36] : [0];
  const ticksPerWindow = compact ? 48 : mobile ? 12 : 48;
  const left = mobile || compact ? 82 : 112;
  const tickWidth = compact ? 18 : mobile ? 21 : 18;
  const svgWidth = left + ticksPerWindow * tickWidth + 16;
  const svgHeight = 154;

  function audition(note: TimbauStaffNote) {
    if (note.sound === "rest") return;
    void auditionTimbauStaffNote(note, timbauStaffSoundingDurationTicks(notes, note)).catch(() => {});
  }

  function commit(nextNotes: TimbauStaffNote[], nextMessage = "") {
    if (readOnly || !onReplaceComposition) return;
    const normalized = normalizeTimbauStaff(nextNotes);
    onReplaceComposition(normalizeComposition({
      ...composition,
      timbauStaff: normalized,
      trebleClef: "percussion",
    }));
    setMessage(nextMessage);
  }

  function place(tick: number, sound: TimbauStaffSound, durationTicks = brushDuration) {
    const safeTick = snapTick(Math.round(tick), durationTicks);
    const duration = TIMBAU_STAFF_DURATIONS.find((item) => item.ticks === durationTicks);
    const next: TimbauStaffNote = {
      tick: safeTick,
      durationTicks,
      sound,
      triplet: duration?.triplet,
      dynamic: 3,
    };
    commit(
      replaceOverlaps(notes, next),
      `${SOUND_META[sound].label} · ${timbauStaffDurationLabel(durationTicks)} no passo ${Math.floor(safeTick / 3) + 1}. A pauta assumiu o som.`,
    );
    setSelectedKey(noteKey(next));
    setCursorTick(safeTick);
    onSelectStep?.(Math.floor(safeTick / 3));
  }

  function updateSelected(patch: Partial<TimbauStaffNote>) {
    if (!selectedNote) return;
    const durationTicks = patch.durationTicks ?? selectedNote.durationTicks;
    const tick = snapTick(patch.tick ?? selectedNote.tick, durationTicks);
    const next: TimbauStaffNote = {
      ...selectedNote,
      ...patch,
      tick,
      durationTicks,
      triplet: TIMBAU_STAFF_DURATIONS.find((item) => item.ticks === durationTicks)?.triplet,
    };
    commit(replaceOverlaps(notes, next, noteKey(selectedNote)), "Nota da pauta ajustada.");
    setSelectedKey(noteKey(next));
    setCursorTick(tick);
    onSelectStep?.(Math.floor(tick / 3));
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
    const x = ((event.clientX - bounds.left) / bounds.width) * svgWidth;
    const y = ((event.clientY - bounds.top) / bounds.height) * svgHeight;
    const tick = startTick + Math.floor((x - left) / tickWidth);
    const sound: TimbauStaffSound = y < 68 ? "slap" : y > 88 ? "grave" : "open";
    return { x, y, tick, sound };
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>, startTick: number) {
    if (readOnly) return;
    const pos = pointerPosition(event, startTick);
    if (pos.tick < startTick || pos.tick >= startTick + ticksPerWindow || pos.y < 38 || pos.y > 122) return;
    const hit = notes.find((note) => pos.tick >= note.tick && pos.tick < note.tick + note.durationTicks);
    if (hit) {
      audition(hit);
      setSelectedKey(noteKey(hit));
      setCursorTick(hit.tick);
      onSelectStep?.(Math.floor(hit.tick / 3));
      setDrag({ key: noteKey(hit), startX: event.clientX, startY: event.clientY, tick: hit.tick, sound: hit.sound, moved: false });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    place(pos.tick, brushSound);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>, startTick: number) {
    if (!drag || readOnly) return;
    const pos = pointerPosition(event, startTick);
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 7;
    setDrag({ ...drag, tick: Math.max(0, Math.min(47, pos.tick)), sound: drag.sound === "rest" ? "rest" : pos.sound, moved: drag.moved || moved });
  }

  function handlePointerUp() {
    if (!drag || readOnly) return;
    const note = notes.find((item) => noteKey(item) === drag.key);
    if (note && drag.moved) {
      const tick = snapTick(drag.tick, note.durationTicks);
      const next = { ...note, tick, sound: drag.sound };
      commit(replaceOverlaps(notes, next, drag.key), "Nota movida na pauta.");
      setSelectedKey(noteKey(next));
      setCursorTick(tick);
      onSelectStep?.(Math.floor(tick / 3));
    }
    setDrag(null);
  }

  function handleKeyDown(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (readOnly) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      if (selectedNote) updateSelected({ tick: selectedNote.tick + delta * (selectedNote.triplet ? selectedNote.durationTicks : 3) });
      else {
        const next = Math.max(0, Math.min(47, cursorTick + delta));
        setCursorTick(next);
        onSelectStep?.(Math.floor(next / 3));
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

  return <div data-timbau-staff-editor="true">
    {!compact && <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-tinta/65">
          Pauta do Timbau em clave de percussão: <strong className="text-sol-700">slap na linha de cima</strong>,{" "}
          <strong className="text-lago">open na linha do meio</strong> e <strong className="text-[#123F57]">grave na linha de baixo</strong>.
          {readOnly ? " Esta é a notação que está soando." : " Escolha o som e o valor, clique na pauta para escrever; arraste uma nota para mover."}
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
        Valores: semibreve, mínimas, semínimas, colcheias, semicolcheias, pontuadas, tercinas, pausas e ligaduras (selecione a nota e use “Ligar à próxima”).
        A semicolcheia pontuada não entra porque a pauta é quantizada em ticks inteiros.
      </p>
      {message && <p className="mt-2 text-xs font-bold text-lago" role="status">{message}</p>}
    </div>}

    {windows.map((startTick) => {
      const windowNotes = notes.filter((note) => note.tick >= startTick && note.tick < startTick + ticksPerWindow);
      const groups = tripletGroups(windowNotes);
      return <div key={startTick} className={compact ? "studio-stave-scroll overflow-hidden" : "studio-stave-scroll mt-3 overflow-x-auto pb-2"}>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          width={svgWidth}
          height={svgHeight}
          role="group"
          tabIndex={readOnly ? -1 : 0}
          aria-label={`Pauta do Timbau, passos ${startTick / 3 + 1} a ${(startTick + ticksPerWindow) / 3}. Slap na linha de cima, open no meio e grave embaixo.`}
          onPointerDown={(event) => handlePointerDown(event, startTick)}
          onPointerMove={(event) => handlePointerMove(event, startTick)}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={handleKeyDown}
          className={`studio-stave-svg block select-none touch-pan-y rounded-2xl bg-white ${compact ? "studio-stave-compact-svg max-w-full" : "max-w-none"}`}
        >
          <rect x={left} y={42} width={ticksPerWindow * tickWidth} height={78} rx={8} fill="#F9F9EA" />
          {currentStep >= 0 && currentStep * 3 >= startTick && currentStep * 3 < startTick + ticksPerWindow && (
            <rect x={left + (currentStep * 3 - startTick) * tickWidth + 1} y={36} width={tickWidth * 3 - 2} height={90} rx={6} fill="#F9834E" fillOpacity={0.16} pointerEvents="none" />
          )}
          {selectedStep >= 0 && selectedStep * 3 >= startTick && selectedStep * 3 < startTick + ticksPerWindow && (
            <rect x={left + (selectedStep * 3 - startTick) * tickWidth + 1} y={42} width={tickWidth * 3 - 2} height={78} fill="none" stroke="#28799F" strokeOpacity={0.55} strokeWidth={1.6} strokeDasharray="4 3" pointerEvents="none" />
          )}
          {Array.from({ length: ticksPerWindow + 1 }).map((_, local) => {
            const tick = startTick + local;
            const isBeat = tick % 12 === 0;
            const isStep = tick % 3 === 0;
            return <line key={tick} x1={left + local * tickWidth} x2={left + local * tickWidth} y1={43} y2={120}
              stroke="#28799F" strokeOpacity={isBeat ? 0.34 : isStep ? 0.14 : 0.045} strokeWidth={isBeat ? 1.8 : 1} />;
          })}
          {[58, 68, 78, 88, 98].map((y) => <line key={y} x1={left - 34} x2={svgWidth - 10} y1={y} y2={y} stroke="#28799F" strokeWidth={1.4} />)}
          <g stroke="#28799F" strokeWidth={2.4}>
            <line x1={mobile ? 8 : 26} x2={mobile ? 8 : 26} y1={58} y2={98} />
            <line x1={mobile ? 16 : 34} x2={mobile ? 16 : 34} y1={58} y2={98} />
          </g>
          <text x={mobile ? 2 : 18} y={24} fontSize={11} fontWeight={800} fill="#28799F">PERCUSSÃO</text>
          <text x={left - 28} y={72} fontSize={17} fontWeight={800} fill="#28799F" fontFamily="serif">4</text>
          <text x={left - 28} y={96} fontSize={17} fontWeight={800} fill="#28799F" fontFamily="serif">4</text>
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
          {windowNotes.map((note) => {
            const meta = SOUND_META[note.sound];
            const isDragged = drag?.key === noteKey(note) && drag.moved;
            const displayTick = isDragged ? drag.tick : note.tick;
            const displaySound = isDragged ? drag.sound : note.sound;
            const displayMeta = SOUND_META[displaySound];
            const spanX = left + (displayTick - startTick) * tickWidth;
            const x = spanX + Math.min(14, Math.max(8, note.durationTicks * tickWidth / 2));
            const y = displayMeta.y;
            const selected = selectedKey === noteKey(note);
            const hollow = note.durationTicks >= 24;
            const dotted = [36, 18, 9].includes(note.durationTicks);
            return <g key={noteKey(note)} data-timbau-staff-note={`${note.sound}:${note.tick}:${note.durationTicks}`}>
              <rect x={spanX + 1} y={y - 10} width={Math.max(4, note.durationTicks * tickWidth - 2)} height={20} rx={6}
                fill={meta.color} fillOpacity={selected ? 0.24 : 0.1} stroke={selected ? "#173D4E" : "none"} strokeWidth={selected ? 1.6 : 0} />
              {note.sound === "rest" ? <RestGlyph x={x} durationTicks={note.durationTicks} color={meta.color} /> : <>
                <ellipse cx={x} cy={y} rx={7.5} ry={5.4} transform={`rotate(-18 ${x} ${y})`}
                  fill={hollow ? "#FFFFFF" : meta.color} stroke={meta.color} strokeWidth={2} />
                {note.durationTicks < 48 && <line x1={x + 7} x2={x + 7} y1={y - 1} y2={y - 30} stroke={meta.color} strokeWidth={1.8} />}
                {Array.from({ length: flagsFor(note) }).map((_, flag) => (
                  <path key={flag} d={`M ${x + 7} ${y - 30 + flag * 9} Q ${x + 19} ${y - 25 + flag * 9} ${x + 15} ${y - 14 + flag * 9}`}
                    fill="none" stroke={meta.color} strokeWidth={2} strokeLinecap="round" />
                ))}
                {dotted && <circle cx={x + 14} cy={y - 4} r={2.4} fill={meta.color} />}
              </>}
              {note.tieStart && (() => {
                const next = notes.find((item) => item.tick === note.tick + note.durationTicks && item.sound === note.sound && item.tieStop);
                const nextX = next && next.tick < startTick + ticksPerWindow
                  ? left + (next.tick - startTick) * tickWidth + Math.min(14, Math.max(8, next.durationTicks * tickWidth / 2))
                  : spanX + note.durationTicks * tickWidth + 10;
                return <path d={`M ${x + 8} ${y - 7} Q ${(x + nextX) / 2} ${y - 18} ${nextX - 8} ${y - 7}`} fill="none" stroke={meta.color} strokeWidth={2} strokeLinecap="round" />;
              })()}
              <text x={x} y={116} textAnchor="middle" fontSize={9} fontWeight={800} fill={meta.color}>{meta.label}</text>
            </g>;
          })}
          {Array.from({ length: ticksPerWindow / 3 }).map((_, local) => {
            const step = startTick / 3 + local;
            return <g key={step}>
              <text x={left + local * tickWidth * 3 + tickWidth * 1.5} y={139} textAnchor="middle" fontSize={11} fill={currentStep === step ? "#F9834E" : "#28799F"} fontWeight={800}>{STEP_LABELS[step]}</text>
              <text x={left + local * tickWidth * 3 + tickWidth * 1.5} y={150} textAnchor="middle" fontSize={9} fill="#28799F" fillOpacity={0.6}>{step + 1}</text>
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
            {SOUND_META[selectedNote.sound].label} · {timbauStaffDurationLabel(selectedNote.durationTicks)} · passo {Math.floor(selectedNote.tick / 3) + 1}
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
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs" onClick={() => updateSelected({ tick: selectedNote.tick - (selectedNote.triplet ? selectedNote.durationTicks : 3) })}>← Mover</button>
          <button type="button" className="btn btn-creme !px-3 !py-1.5 text-xs" onClick={() => updateSelected({ tick: selectedNote.tick + (selectedNote.triplet ? selectedNote.durationTicks : 3) })}>Mover →</button>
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
        onClick={() => { audition(note); if (!readOnly) { setSelectedKey(noteKey(note)); setCursorTick(note.tick); onSelectStep?.(Math.floor(note.tick / 3)); } }}
        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${selectedKey === noteKey(note) ? "bg-tinta text-creme ring-tinta" : "bg-white text-tinta ring-tinta/15"}`}
      >
        <span className="mr-1 inline-block h-2 w-2 rounded-full align-[-1px]" style={{ backgroundColor: SOUND_META[note.sound].color }} />
        {Math.floor(note.tick / 3) + 1} · {SOUND_META[note.sound].label} · {timbauStaffDurationLabel(note.durationTicks)}
      </button>)}
    </div>}
    {!readOnly && <p className="mt-3 text-xs text-tinta/60">
      Clique numa nota para ouvir o som dela. Clique numa posição vazia para escrever com o som e o valor escolhidos. Arraste uma nota para mover de tempo ou de som;
      com a pauta focada, setas movem a nota selecionada, Enter escreve no cursor e Delete apaga.
      Com notas na pauta, a grade fica muda para não dobrar; limpe a pauta para a grade voltar a soar.
    </p>}
  </div>;
}
