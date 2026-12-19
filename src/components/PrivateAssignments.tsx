"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MusicNoteIcon, PlayIcon, StopIcon } from "@/components/BspIcons";
import {
  beatStepsForLength,
  cellsPerBarFor,
  cellStepLabel,
  createDefaultSoundSlot,
  instrumentForVoice,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  hasTimbauStaff,
  PERCUSSION_VOICES,
  normalizeComposition,
  normalizeSoundSlots,
  timbauCellEvent,
  timbauContinuationEvent,
  timbauEventLabel,
  timbauEventSoundIndex,
  timbauEventSpanCells,
  ticksPerCellFor,
  trackSizeLabel,
  trackSubdivision,
  type InstrumentComposition,
  type SoundSlot,
  type Subdivision,
  type Voice,
} from "@/lib/music";
import { startMusicPreview } from "@/lib/music-preview";
import { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import TimbauStaffEditor, { TimbauSourceIndicator } from "@/components/TimbauStaffEditor";

type PrivateAssignment = {
  id: number;
  title: string;
  instrument: Voice;
  bpm: number;
  pattern: number[];
  soundSlots?: unknown;
  composition?: InstrumentComposition | null;
  description: string | null;
  assignedBy: string;
  audience: "oficina" | "profissional";
  createdAt: string;
  subdivision?: Subdivision;
};

/** Padrão de 16, 32 ou 64 passos, sem cortar o trecho. */
function normalizePattern(value: unknown, fallback: number[] = Array(16).fill(0), maxValue = 2) {
  return Array.isArray(value) && value.length
    ? Array.from({ length: beatStepsForLength(value.length) }, (_, index) => Number.isInteger(value[index]) && value[index] >= 0 && value[index] <= maxValue ? value[index] as number : 0)
    : [...fallback];
}

/** Rótulo da instância que o envio traz no título ("… · Timbau 2"). */
function instanceLabelFromTitle(title: string, instrumentName: string): string | null {
  const escaped = instrumentName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`·\\s*(${escaped}\\s+\\d+)\\s*$`).exec(title)
    ?? /·\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ]*?\s+\d+)\s*$/.exec(title);
  return match ? match[1].trim() : null;
}

/** Agrupa as células em compassos (16 passos ou 32 fusas) para a leitura no celular. */
function barsOf<T>(items: T[], perBar = 16): T[][] {
  const bars: T[][] = [];
  for (let start = 0; start < items.length; start += perBar) bars.push(items.slice(start, start + perBar));
  return bars.length ? bars : [[]];
}

/** Subdivisão do estudo: o campo da rota, o marcador nos slots ou a composição. */
function assignmentSubdivision(assignment: PrivateAssignment): Subdivision {
  return assignment.subdivision ?? trackSubdivision({ soundSlots: assignment.soundSlots, composition: assignment.composition });
}

function getAssignmentSlots(assignment: PrivateAssignment): SoundSlot[] {
  const instrument = instrumentForVoice(assignment.instrument);
  if (!instrument || instrument.id === "voz") return [];
  const sub = assignmentSubdivision(assignment);
  if (Array.isArray(assignment.soundSlots) && assignment.soundSlots.length) {
    const normalized = normalizeSoundSlots(assignment.soundSlots, instrument, undefined, undefined, sub);
    if (normalized.length) return normalized;
  }
  const fallback = createDefaultSoundSlot(instrument);
  const maxValue = instrument.id === "timbau" ? 30 : instrument.id === "guira" ? 3 : 2;
  const pattern = normalizePattern(assignment.pattern, instrument.pattern, maxValue);
  if (instrument.id === "guira" || instrument.id === "timbau") {
    // Pattern guarda o toque/código: vira evento direto para a
    // tercina da Guira e as figuras do Timbau não se perderem.
    const ticksPerCell = ticksPerCellFor(sub);
    const events = Array(pattern.length * ticksPerCell).fill(0);
    pattern.forEach((value, index) => { events[index * ticksPerCell] = value; });
    const slot = instrument.id === "guira"
      ? { ...fallback, pattern, guiraEvents: events }
      : { ...fallback, pattern, timbauEvents: events };
    return normalizeSoundSlots([slot], instrument, beatStepsForLength(pattern.length), undefined, sub);
  }
  fallback.pattern = pattern;
  return [fallback];
}

export default function PrivateAssignments() {
  const [assignments, setAssignments] = useState<PrivateAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState<number | null>(null);
  const [step, setStep] = useState(-1);
  const [sourceMode, setSourceMode] = useState<"synth" | "real" | "experimental">("real");
  const stopPlaybackRef = useRef<(() => void) | null>(null);
  const playRequestRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/music/assignments", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Não foi possível carregar seus estudos.");
      return await response.json() as { assignments?: PrivateAssignment[] };
    }).then((data) => { if (!cancelled) setAssignments(data.assignments ?? []); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Erro ao carregar estudos."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  function stop() {
    playRequestRef.current += 1;
    stopPlaybackRef.current?.();
    stopPlaybackRef.current = null;
    setPlaying(null);
    setStep(-1);
  }

  useEffect(() => () => {
    playRequestRef.current += 1;
    stopPlaybackRef.current?.();
    stopPlaybackRef.current = null;
  }, []);

  async function play(assignment: PrivateAssignment) {
    if (playing === assignment.id) { stop(); return; }
    stop();
    const requestId = playRequestRef.current;
    setError("");
    setPlaying(assignment.id);
    setStep(-1);
    try {
      const stopAudio = await startMusicPreview({
        voice: assignment.instrument,
        soundSlots: getAssignmentSlots(assignment),
        composition: normalizeComposition(assignment.composition),
        bpm: assignment.bpm,
        sourceMode: assignment.instrument === "guira" ? "real" : sourceMode,
        loop: true,
        onStep: (currentStep) => {
          if (playRequestRef.current !== requestId) return;
          setStep(currentStep);
          if (currentStep < 0) {
            stopPlaybackRef.current = null;
            setPlaying(null);
          }
        },
      });
      if (playRequestRef.current !== requestId) {
        stopAudio();
        return;
      }
      stopPlaybackRef.current = stopAudio;
    } catch (err) {
      if (playRequestRef.current === requestId) {
        setPlaying(null);
        setStep(-1);
        setError(err instanceof Error ? err.message : "Não foi possível reproduzir este estudo.");
      }
    }
  }

  function renderBars(totalSteps: number, cell: (index: number) => ReactNode, subdivision: Subdivision = 16) {
    const cellsPerBar = cellsPerBarFor(subdivision);
    const bars = barsOf(Array.from({ length: totalSteps }, (_, index) => index), cellsPerBar);
    return <div className="mt-2 space-y-3">{bars.map((bar, barIndex) => (
      <div key={barIndex}>
        {bars.length > 1 && <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-tinta/45">Compasso {barIndex + 1} de {bars.length}</p>}
        {/* Mesmo tamanho do editor de batidas do estúdio: a grade
            `.music-step-grid` limita a 720px e as linhas a 48px no
            mínimo; sem `aspect-square` a célula deixa de ser um
            quadradão e fica com a altura do estúdio. */}
        <div className="music-step-grid">{bar.map((index) => cell(index))}</div>
      </div>
    ))}</div>;
  }

  function renderPattern(pattern: number[], scrapeSteps: number[] | undefined, isPlaying: boolean, subdivision: Subdivision = 16) {
    const normalized = normalizePattern(pattern);
    const cellsPerBar = cellsPerBarFor(subdivision);
    return <div className="mt-4">{renderBars(normalized.length, (index) => {
      const value = normalized[index];
      const scrape = scrapeSteps?.[index] ?? 0;
      const active = isPlaying && step === index;
      return <div key={index} title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${index % cellsPerBar + 1}: ${scrape === 3 ? "Tercina · 3 secos em 2 passos" : scrape > 0 ? `Arrasto de ${subdivision === 32 ? "2 células" : "2 passos"}` : value === 2 ? "Acento" : value === 1 ? "Toque" : "Silêncio"}`} className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-bold ${active ? "ring-2 ring-tinta ring-offset-2" : ""} ${scrape === 3 ? "bg-lago text-creme ring-2 ring-sol" : scrape > 0 || value === 2 ? "bg-sol text-creme" : value === 1 ? "bg-lago text-creme" : "bg-white/80 text-tinta/25"}`}><span>{cellStepLabel(index, subdivision)}</span></div>;
    }, subdivision)}</div>;
  }

  function renderGuiraPattern(slot: SoundSlot, isPlaying: boolean, subdivision: Subdivision = 16) {
    const totalSteps = beatStepsForLength(slot.pattern.length);
    const cellsPerBar = cellsPerBarFor(subdivision);
    const ticksPerCell = ticksPerCellFor(subdivision);
    return <div className="mt-4"><p className="text-[11px] font-bold text-tinta/55">Guira · {trackSizeLabel(totalSteps, subdivision)} · seco ocupa 1 {subdivision === 32 ? "célula" : "passo"} · arrasto ocupa {subdivision === 32 ? "4 células" : "2 passos"}{subdivision === 32 ? " (a tercina não cabe em fusa e fica preservada na pauta)" : " · tercina ocupa 2 passos (toca 3 secos)"}</p>{renderBars(totalSteps, (index) => {
      const event = slot.guiraEvents?.[index * ticksPerCell] ?? 0;
      // Arrasto/tercina ocupam 4 células em fusa (3 de continuação).
      let continuationEvent = 0;
      for (let back = 1; back <= (subdivision === 32 ? 3 : 1) && index - back >= 0; back++) {
        const prev = slot.guiraEvents?.[(index - back) * ticksPerCell] ?? 0;
        if (prev === 2 || prev === 3) { continuationEvent = prev; break; }
      }
      const isContinuation = continuationEvent > 0;
      const active = isPlaying && step === index;
      return <div key={index} title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${index % cellsPerBar + 1}: ${event === 2 ? `Arrasto de ${subdivision === 32 ? "4 células" : "2 passos"}` : event === 3 ? "Tercina · 3 secos em 2 passos" : event === 1 ? `Seco de 1 ${subdivision === 32 ? "célula" : "passo"}` : isContinuation ? (continuationEvent === 3 ? "Continuação da tercina, sem som próprio" : "Continuação do arrasto, sem som próprio") : "Silêncio"}`} className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-bold ${active ? "ring-2 ring-tinta ring-offset-2" : ""} ${event === 2 ? "bg-sol text-creme" : event === 3 ? "bg-lago text-creme ring-2 ring-sol" : isContinuation ? "bg-sol text-creme opacity-60" : event === 1 ? "bg-lago text-creme" : "bg-white/80 text-tinta/25"}`}><span>{cellStepLabel(index, subdivision)}</span></div>;
    }, subdivision)}</div>;
  }

  function renderTimbauPattern(slot: SoundSlot, isPlaying: boolean, subdivision: Subdivision = 16) {
    const totalSteps = beatStepsForLength(slot.pattern.length);
    const cellsPerBar = cellsPerBarFor(subdivision);
    const ticksPerCell = ticksPerCellFor(subdivision);
    return <div className="mt-4"><p className="text-[11px] font-bold text-tinta/55">Timbau · {trackSizeLabel(totalSteps, subdivision)} · open, slap e grave · {subdivision === 32 ? "fusa ocupa 1 célula · simples ocupa 2 células · duplo ocupa um tempo inteiro (8 células) · sem tercina (não alinha com as células de fusa)" : "simples ocupa 1 passo · tercinas (cheia, com pausa ou só uma nota) ocupam 2 passos · duplo ocupa um tempo inteiro (4 passos)"}</p>{renderBars(totalSteps, (index) => {
      const event = timbauCellEvent(slot, index, ticksPerCell);
      const continuationEvent = timbauContinuationEvent(slot, index, ticksPerCell);
      const isContinuation = continuationEvent > 0;
      const isTriplet = isTimbauTripletEvent(event);
      const isDouble = isTimbauDoubleEvent(event);
      const soundIndex = timbauEventSoundIndex(event);
      const isSlap = soundIndex === 1;
      const isGrave = soundIndex === 2;
      const active = isPlaying && step === index;
      const color = isSlap ? "bg-sol text-creme" : isGrave ? "bg-[#123F57] text-creme" : event > 0 ? "bg-lago text-creme" : "bg-white/80 text-tinta/25";
      const spanCells = event > 0 ? timbauEventSpanCells(event, subdivision) : 0;
      const title = isContinuation ? (isTimbauDoubleEvent(continuationEvent) ? "Continuação do duplo, sem som próprio" : "Continuação da tercina, sem som próprio") : event <= 0 ? "Silêncio" : isTriplet ? `${timbauEventLabel(event)} · figura de tercina em 2 passos` : isDouble ? `${timbauEventLabel(event)} · 2 ataques espaçados em um tempo inteiro (${subdivision === 32 ? "8 células" : "4 passos"})` : `${timbauEventLabel(event)} · ${spanCells === 1 && subdivision === 32 ? "1 célula" : subdivision === 32 ? `${spanCells} células` : "1 passo"}`;
      return <div key={index} title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${index % cellsPerBar + 1}: ${title}`} className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-bold ${active ? "ring-2 ring-tinta ring-offset-2" : ""} ${isTriplet ? "ring-2 ring-sol" : ""} ${isContinuation ? "bg-sol text-creme opacity-60" : color}`}><span>{cellStepLabel(index, subdivision)}</span>{event > 0 ? <TimbauPatternIcon event={event} className="timbau-assignment-icon" /> : null}</div>;
    }, subdivision)}</div>;
  }

  return <section className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8">
    <div><span className="chip bg-sol-100 text-sol-700">Área do integrante</span><h2 className="font-display mt-3 text-3xl text-lago sm:text-4xl">Meus estudos e arranjos</h2><p className="mt-2 max-w-2xl text-sm text-tinta/70">Aqui aparecem somente as batidas e orientações que o administrador enviou para o seu ID. Esse material não é exibido no simulador público.</p></div>
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-areia/70 p-3"><label className="text-xs font-bold text-tinta/70">Fonte de áudio<select aria-label="Fonte de áudio dos estudos" className="ml-2 rounded-full border border-tinta/10 bg-white px-3 py-2 text-xs font-bold text-tinta" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as "synth" | "real" | "experimental")}><option value="real">Gravações reais</option><option value="synth">Síntese eletrônica</option><option value="experimental">Sons experimentais</option></select></label><span className="text-[11px] text-tinta/55">No modo real, slots sem gravação disponível usam o timbre sintético como alternativa.</span>{sourceMode === "experimental" && <span className="text-[11px] font-bold text-sol-700">Som experimental — provisório.</span>}</div>
    {error && <p role="alert" className="mt-5 rounded-xl bg-sol-100 p-3 text-sm text-sol-700">{error}</p>}
    {loading ? <p className="mt-6 text-sm text-tinta/60">Carregando seus materiais…</p> : assignments.length ? <div className="mt-6 space-y-7">{(["oficina", "profissional"] as const).map((audience) => {
      const group = assignments.filter((assignment) => (assignment.audience ?? "profissional") === audience);
      if (!group.length) return null;
      return <section key={audience} className="space-y-4">
        <div className="flex items-center gap-3"><span className={`grid h-10 w-10 place-items-center rounded-xl ${audience === "oficina" ? "bg-lago text-creme" : "bg-sol text-creme"}`}><MusicNoteIcon className={`h-5 w-5 ${audience === "oficina" ? "text-sol" : "text-lago"}`} /></span><div><h3 className="font-display text-2xl text-lago">{audience === "oficina" ? "Oficina BSP" : "Profissional"}</h3><p className="text-xs text-tinta/55">{audience === "oficina" ? "Estudos e exercícios de formação" : "Arranjos e orientações da banda"}</p></div></div>
        {group.map((assignment) => {
          const slots = getAssignmentSlots(assignment);
          const sub = assignmentSubdivision(assignment);
          const composition = normalizeComposition(assignment.composition);
          const instrumentName = instrumentForVoice(assignment.instrument)?.name ?? assignment.instrument;
          const instanceLabel = instanceLabelFromTitle(assignment.title, instrumentName);
          return <article key={assignment.id} className="rounded-3xl bg-areia/70 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-lago">{instanceLabel ?? instrumentName} · {assignment.bpm} BPM{slots[0] ? ` · trecho de ${trackSizeLabel(beatStepsForLength(slots[0].pattern.length), sub)}` : ""}</p><h3 className="font-display mt-1 text-2xl text-tinta">{assignment.title}</h3><p className="mt-1 text-xs text-tinta/50">Enviado em {new Date(assignment.createdAt).toLocaleDateString("pt-BR")}</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" className="btn btn-sol" onClick={() => void play(assignment)}>{playing === assignment.id ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Ouvir estudo</>)}</button><Link href={`/estudio?estudo=${assignment.id}`} className="btn btn-creme">Abrir no estúdio</Link></div></div>
            {assignment.description && <p className="mt-3 max-w-3xl text-sm leading-relaxed text-tinta/75">{assignment.description}</p>}
            {assignment.instrument === "guira" && slots[0] ? renderGuiraPattern(slots[0], playing === assignment.id, sub) : assignment.instrument === "timbau" && slots[0] ? renderTimbauPattern(slots[0], playing === assignment.id, sub) : slots.length ? <div className="mt-4 space-y-4">{slots.map((slot) => <div key={slot.id} className="rounded-2xl border border-lago/10 bg-white/80 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-lago">{slot.name}</p><span className="text-[10px] font-semibold uppercase tracking-wide text-tinta/45">{slot.source === "sample" ? "Gravação real associada" : "Timbre sintético"}</span></div>{renderPattern(slot.pattern, slot.scrapeSteps, playing === assignment.id, sub)}</div>)}</div> : renderPattern(assignment.pattern, undefined, playing === assignment.id, sub)}
            {assignment.instrument === "timbau" && <div className="mt-4 rounded-2xl bg-white/80 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-lago">Pauta do Timbau</p><TimbauSourceIndicator composition={composition} /></div>
              {hasTimbauStaff(composition)
                ? <div className="mt-2"><TimbauStaffEditor composition={composition} readOnly currentStep={playing === assignment.id ? step : -1} /></div>
                : <p className="mt-2 text-xs text-tinta/60">A pauta está vazia neste estudo; quem soa é a grade colorida acima.</p>}
            </div>}
            {assignment.instrument !== "timbau" && composition.notes.some(Boolean) && <p className="mt-3 text-xs text-tinta/65"><strong>{PERCUSSION_VOICES.has(assignment.instrument) ? "Pauta escrita (soa no play; grade muda)" : "Melodia · clave de sol"}:</strong> {composition.notes.map((note, index) => note ? `${index + 1}: ${note}` : null).filter(Boolean).join(" · ")}</p>}
            {composition.bassNotes.some(Boolean) && <p className="mt-1 text-xs text-tinta/65"><strong>Melodia · clave de fá:</strong> {composition.bassNotes.map((note, index) => note ? `${index + 1}: ${note}` : null).filter(Boolean).join(" · ")}</p>}
            {composition.chords.some(Boolean) && <p className="mt-1 text-xs text-tinta/65"><strong>Acordes:</strong> {composition.chords.map((chord, index) => chord ? `${index + 1}: ${chord}` : null).filter(Boolean).join(" · ")}</p>}
          </article>;
        })}
      </section>;
    })}</div> : <div className="mt-6 rounded-3xl bg-areia p-6"><h3 className="font-display text-xl text-lago">Ainda não há estudos enviados</h3><p className="mt-1 text-sm text-tinta/65">Quando o mestre ou administrador enviar uma batida para o seu ID, ela aparecerá aqui.</p></div>}
  </section>;
}
