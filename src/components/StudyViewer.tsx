"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BackArrow } from "@/components/BackArrow";
import { MusicNoteIcon, PlayIcon, StopIcon } from "@/components/BspIcons";
import MusicStaveEditor from "@/components/MusicStaveEditor";
import { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import {
  beatStepsForLength,
  createDefaultSoundSlot,
  hasTimbauStaff,
  hasWrittenStaff,
  instrumentForVoice,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  normalizeComposition,
  normalizeSongArrangement,
  normalizeSoundSlots,
  sectionTrackEntries,
  timbauCellEvent,
  timbauContinuationEvent,
  timbauEventLabel,
  timbauEventSoundIndex,
  type InstrumentComposition,
  type SongArrangement,
  type SoundSlot,
  type Voice,
} from "@/lib/music";
import { startMusicPreview, startSongArrangementPreview } from "@/lib/music-preview";

/**
 * Visualização somente leitura de um estudo recebido, dentro do
 * estúdio. O estudo nunca entra no editor editável: não há botões de
 * editar/salvar sobre ele, nenhum autosave, nenhuma escrita no
 * servidor — só leitura (GET) e reprodução. O botão "Usar este
 * trecho", que transpõe o trecho para uma área editável, chega na
 * próxima etapa (Parte 3): aqui ele só marca o lugar, desativado.
 */

export type StudyLink =
  | { kind: "assignment"; id: number }
  | { kind: "share"; shareId: number }
  | { kind: "notification"; notificationId: number };

type ViewerTrack = {
  voice: Voice;
  label: string;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
  beatSteps: number;
};

type ViewerSection = {
  name: string;
  bars: number;
  tracks: ViewerTrack[];
};

type ViewerStudy = {
  title: string;
  bpm: number;
  senderName: string | null;
  createdAt: string;
  description: string | null;
  /** "Estudo privado" (painel do admin) ou "Estudo enviado na conversa". */
  sourceLabel: string;
  sections: ViewerSection[];
  /** Arranjo completo (só no compartilhamento da conversa), para o play. */
  arrangement: SongArrangement | null;
};

type AssignmentRow = {
  id: number;
  title: string;
  instrument: Voice;
  bpm: number;
  pattern: number[];
  soundSlots?: unknown;
  composition?: unknown;
  description: string | null;
  assignedBy: string;
  assignedByName?: string | null;
  createdAt: string;
};

type ShareView = {
  shareId: number;
  title: string;
  bpm: number;
  arrangement: unknown;
  sender: { displayName: string } | null;
  createdAt: string;
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const data = (await response.json().catch(() => null)) as
    | { error?: unknown }
    | T
    | null;
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string" && data.error
        ? data.error
        : "Não foi possível carregar o estudo.";
    throw new Error(message);
  }
  return data as T;
}

/** Padrão de 16, 32 ou 64 passos, sem cortar o trecho (igual ao de "Meus estudos"). */
function normalizePattern(value: unknown, fallback: number[] = Array(16).fill(0), maxValue = 2) {
  return Array.isArray(value) && value.length
    ? Array.from({ length: beatStepsForLength(value.length) }, (_, index) =>
        Number.isInteger(value[index]) && value[index] >= 0 && value[index] <= maxValue ? (value[index] as number) : 0,
      )
    : [...fallback];
}

/** Slots de um estudo do painel do admin (mesma derivação de "Meus estudos"). */
function slotsForAssignment(row: AssignmentRow): SoundSlot[] {
  const instrument = instrumentForVoice(row.instrument);
  if (!instrument || instrument.id === "voz") return [];
  if (Array.isArray(row.soundSlots) && row.soundSlots.length) {
    const normalized = normalizeSoundSlots(row.soundSlots, instrument);
    if (normalized.length) return normalized;
  }
  const fallback = createDefaultSoundSlot(instrument);
  const maxValue = instrument.id === "timbau" ? 27 : instrument.id === "guira" ? 3 : 2;
  const pattern = normalizePattern(row.pattern, instrument.pattern, maxValue);
  if (instrument.id === "guira" || instrument.id === "timbau") {
    // Pattern guarda o toque/código: vira evento direto para a
    // tercina da Guira e as figuras do Timbau não se perderem.
    const events = Array(pattern.length * 3).fill(0);
    pattern.forEach((value, index) => {
      events[index * 3] = value;
    });
    const slot =
      instrument.id === "guira"
        ? { ...fallback, pattern, guiraEvents: events }
        : { ...fallback, pattern, timbauEvents: events };
    return normalizeSoundSlots([slot], instrument, beatStepsForLength(pattern.length));
  }
  fallback.pattern = pattern;
  return [fallback];
}

async function loadStudy(link: StudyLink): Promise<ViewerStudy> {
  if (link.kind === "share") {
    const data = await fetchJson<{ share: ShareView }>(`/api/chat/arrangements/${link.shareId}`);
    const share = data.share;
    const arrangement = normalizeSongArrangement(share.arrangement);
    const sections: ViewerSection[] = arrangement.sections.map((section) => ({
      name: section.name,
      bars: Math.max(1, section.bars),
      tracks: sectionTrackEntries(section).flatMap((entry) => {
        const instrument = instrumentForVoice(entry.voice);
        if (!instrument) return [];
        return [
          {
            voice: entry.voice,
            label: entry.label,
            soundSlots: normalizeSoundSlots(entry.track.soundSlots, instrument, entry.track.beatSteps),
            composition: normalizeComposition(entry.track.composition),
            beatSteps: entry.track.beatSteps,
          },
        ];
      }),
    }));
    return {
      title: share.title,
      bpm: share.bpm,
      senderName: share.sender?.displayName ?? null,
      createdAt: share.createdAt,
      description: null,
      sourceLabel: "Estudo enviado na conversa",
      sections,
      arrangement,
    };
  }
  const url =
    link.kind === "notification"
      ? `/api/music/assignments?notificacao=${link.notificationId}`
      : "/api/music/assignments";
  const data = await fetchJson<{ assignments: AssignmentRow[] }>(url);
  const row =
    link.kind === "assignment"
      ? data.assignments.find((item) => item.id === link.id)
      : data.assignments[0];
  if (!row) throw new Error("Não encontrei este estudo. Ele pode ter sido removido.");
  const instrument = instrumentForVoice(row.instrument);
  const slots = slotsForAssignment(row);
  const composition = normalizeComposition(row.composition);
  const beatSteps = beatStepsForLength(slots[0]?.pattern.length ?? row.pattern?.length ?? 16);
  return {
    title: row.title,
    bpm: row.bpm,
    senderName: row.assignedByName ?? row.assignedBy ?? null,
    createdAt: row.createdAt,
    description: row.description,
    sourceLabel: "Estudo privado",
    sections: [
      {
        name: instrument?.name ?? row.instrument,
        bars: Math.max(1, beatSteps / 16),
        tracks: instrument
          ? [{ voice: row.instrument, label: instrument.name, soundSlots: slots, composition, beatSteps }]
          : [],
      },
    ],
    arrangement: null,
  };
}

const STEP_NAMES = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];

/** Agrupa os passos em compassos de 16 para a leitura no celular. */
function barsOf<T>(items: T[]): T[][] {
  const bars: T[][] = [];
  for (let start = 0; start < items.length; start += 16) bars.push(items.slice(start, start + 16));
  return bars.length ? bars : [[]];
}

function TrackBeatGrid({ track, activeStep }: { track: ViewerTrack; activeStep: number }) {
  const slot = track.soundSlots[0];
  if (!slot) return <p className="mt-3 text-sm font-semibold text-tinta/60">Sem ritmo neste estudo.</p>;
  const totalSteps = beatStepsForLength(slot.pattern.length);
  const renderBars = (cell: (index: number) => ReactNode) => (
    <div className="mt-2 space-y-3">
      {barsOf(Array.from({ length: totalSteps }, (_, index) => index)).map((bar, barIndex, all) => (
        <div key={barIndex}>
          {all.length > 1 && (
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-tinta/45">
              Compasso {barIndex + 1} de {all.length}
            </p>
          )}
          <div className="grid gap-1.5" style={{ gridTemplateColumns: "repeat(8, minmax(0, 1fr))" }}>
            {bar.map((index) => cell(index))}
          </div>
        </div>
      ))}
    </div>
  );
  const cellClass = (active: boolean, filled: string) =>
    `relative flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-bold ${
      active ? "ring-2 ring-tinta ring-offset-2" : ""
    } ${filled}`;

  if (track.voice === "guira") {
    return (
      <div className="mt-4">
        <p className="text-[11px] font-bold text-tinta/55">
          Guira · {totalSteps} passos ({totalSteps / 16} {totalSteps === 16 ? "compasso" : "compassos"}) · seco ocupa 1 passo ·
          arrasto e tercina ocupam 2 passos (a tercina toca 3 secos)
        </p>
        {renderBars((index) => {
          const event = slot.guiraEvents?.[index * 3] ?? 0;
          const prevEvent = index > 0 ? slot.guiraEvents?.[(index - 1) * 3] ?? 0 : 0;
          const isContinuation = prevEvent === 2 || prevEvent === 3;
          const active = activeStep === index;
          const title =
            event === 2
              ? "Arrasto de 2 passos"
              : event === 3
                ? "Tercina · 3 secos em 2 passos"
                : event === 1
                  ? "Seco de 1 passo"
                  : isContinuation
                    ? prevEvent === 3
                      ? "Continuação da tercina, sem som próprio"
                      : "Continuação do arrasto, sem som próprio"
                    : "Silêncio";
          return (
            <div
              key={index}
              title={`Compasso ${Math.floor(index / 16) + 1}, passo ${(index % 16) + 1}: ${title}`}
              className={cellClass(
                active,
                event === 2
                  ? "bg-sol text-creme"
                  : event === 3
                    ? "bg-lago text-creme ring-2 ring-sol"
                    : isContinuation
                      ? "bg-sol text-creme opacity-60"
                      : event === 1
                        ? "bg-lago text-creme"
                        : "bg-white/80 text-tinta/25",
              )}
            >
              <span>{STEP_NAMES[index % 16]}</span>
            </div>
          );
        })}
      </div>
    );
  }
  if (track.voice === "timbau") {
    return (
      <div className="mt-4">
        <p className="text-[11px] font-bold text-tinta/55">
          Timbau · {totalSteps} passos ({totalSteps / 16} {totalSteps === 16 ? "compasso" : "compassos"}) · open, slap e grave ·
          simples ocupa 1 passo · tercinas (cheia, com pausa ou só uma nota) ocupam 2 passos · duplo ocupa um tempo inteiro (4 passos)
        </p>
        {renderBars((index) => {
          const event = timbauCellEvent(slot, index);
          const continuationEvent = timbauContinuationEvent(slot, index);
          const isContinuation = continuationEvent > 0;
          const isTriplet = isTimbauTripletEvent(event);
          const isDouble = isTimbauDoubleEvent(event);
          const soundIndex = timbauEventSoundIndex(event);
          const isSlap = soundIndex === 1;
          const isGrave = soundIndex === 2;
          const active = activeStep === index;
          const color = isSlap
            ? "bg-sol text-creme"
            : isGrave
              ? "bg-[#123F57] text-creme"
              : event > 0
                ? "bg-lago text-creme"
                : "bg-white/80 text-tinta/25";
          const title = isContinuation
            ? isTimbauDoubleEvent(continuationEvent)
              ? "Continuação do duplo, sem som próprio"
              : "Continuação da tercina, sem som próprio"
            : event <= 0
              ? "Silêncio"
              : isTriplet
                ? `${timbauEventLabel(event)} · figura de tercina em 2 passos`
                : isDouble
                  ? `${timbauEventLabel(event)} · 2 ataques espaçados em um tempo inteiro (4 passos)`
                  : `${timbauEventLabel(event)} · 1 passo`;
          return (
            <div
              key={index}
              title={`Compasso ${Math.floor(index / 16) + 1}, passo ${(index % 16) + 1}: ${title}`}
              className={`${cellClass(active, isContinuation ? "bg-sol text-creme opacity-60" : color)} ${isTriplet ? "ring-2 ring-sol" : ""}`}
            >
              <span>{STEP_NAMES[index % 16]}</span>
              {event > 0 ? <TimbauPatternIcon event={event} className="timbau-assignment-icon" /> : null}
            </div>
          );
        })}
      </div>
    );
  }
  const pattern = normalizePattern(slot.pattern);
  return (
    <div className="mt-4">
      {renderBars((index) => {
        const value = pattern[index];
        const scrape = slot.scrapeSteps?.[index] ?? 0;
        const active = activeStep === index;
        return (
          <div
            key={index}
            title={`Compasso ${Math.floor(index / 16) + 1}, passo ${(index % 16) + 1}: ${
              scrape === 3
                ? "Tercina · 3 secos em 2 passos"
                : scrape > 0
                  ? "Arrasto de 2 passos"
                  : value === 2
                    ? "Acento"
                    : value === 1
                      ? "Toque"
                      : "Silêncio"
            }`}
            className={cellClass(
              active,
              scrape === 3
                ? "bg-lago text-creme ring-2 ring-sol"
                : scrape > 0 || value === 2
                  ? "bg-sol text-creme"
                  : value === 1
                    ? "bg-lago text-creme"
                    : "bg-white/80 text-tinta/25",
            )}
          >
            <span>{STEP_NAMES[index % 16]}</span>
          </div>
        );
      })}
    </div>
  );
}

function TrackStaff({ track, bars, activeStep }: { track: ViewerTrack; bars: number; activeStep: number }) {
  const empty = track.voice === "timbau" ? !hasTimbauStaff(track.composition) : !hasWrittenStaff(track.composition);
  return (
    <div className="mt-3">
      {empty && (
        <p className="mb-2 rounded-2xl bg-white/80 p-3 text-xs font-semibold text-tinta/60">
          Este estudo é só ritmo: a pauta está vazia e o som vem da grade.
        </p>
      )}
      {/* compact = só a pauta, sem controles de edição; o clique na
          pauta é desativado nesse modo e onChange nunca é chamado. */}
      <MusicStaveEditor
        compact
        instrument={track.voice}
        composition={track.composition}
        onChange={() => undefined}
        currentStep={activeStep < 0 ? -1 : activeStep % 16}
        barCount={bars}
      />
    </div>
  );
}

export default function StudyViewer({ link, onExit }: { link: StudyLink; onExit: () => void }) {
  const [study, setStudy] = useState<ViewerStudy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"ritmo" | "pauta">("ritmo");
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState<{ sectionIndex: number; step: number } | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const playRequestRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setStudy(null);
    loadStudy(link)
      .then((loaded) => {
        if (cancelled) return;
        setStudy(loaded);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Não foi possível abrir o estudo.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [link]);

  function stop() {
    playRequestRef.current += 1;
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(false);
    setActive(null);
  }

  // O áudio para junto com a tela.
  useEffect(
    () => () => {
      stopRef.current?.();
      stopRef.current = null;
    },
    [],
  );

  async function play() {
    if (!study) return;
    if (playing) {
      stop();
      return;
    }
    stop();
    const requestId = playRequestRef.current;
    setPlaying(true);
    try {
      if (study.arrangement) {
        const totalBars = study.arrangement.sections.reduce((sum, section) => sum + Math.max(1, section.bars), 0);
        const durationMs = totalBars * 4 * (60000 / study.bpm) + 500;
        const handle = await startSongArrangementPreview({
          arrangement: study.arrangement,
          bpm: study.bpm,
          sourceMode: "real",
          loopMode: "none",
          onPosition: (sectionIndex, step) => {
            if (playRequestRef.current !== requestId) return;
            if (sectionIndex < 0 || step < 0) {
              setActive(null);
              return;
            }
            setActive({ sectionIndex, step });
          },
        });
        if (playRequestRef.current !== requestId) {
          handle.stop();
          return;
        }
        stopRef.current = () => handle.stop();
        window.setTimeout(() => {
          if (stopRef.current) stop();
        }, durationMs);
      } else {
        const track = study.sections[0]?.tracks[0];
        if (!track) throw new Error("Este estudo não tem som para ouvir.");
        const handle = await startMusicPreview({
          voice: track.voice,
          soundSlots: track.soundSlots,
          composition: track.composition,
          bpm: study.bpm,
          sourceMode: "real",
          loop: true,
          onStep: (currentStep) => {
            if (playRequestRef.current !== requestId) return;
            if (currentStep < 0) {
              stopRef.current = null;
              setPlaying(false);
            }
            setActive(currentStep < 0 ? null : { sectionIndex: 0, step: currentStep });
          },
        });
        if (playRequestRef.current !== requestId) {
          handle.stop();
          return;
        }
        stopRef.current = () => handle.stop();
      }
    } catch (err) {
      if (playRequestRef.current === requestId) {
        setPlaying(false);
        setActive(null);
        setError(err instanceof Error ? err.message : "Não foi possível ouvir o estudo.");
      }
    }
  }

  const canPlay = Boolean(
    study?.sections.some((section) =>
      section.tracks.some(
        (track) =>
          track.soundSlots.length > 0 || hasWrittenStaff(track.composition) || hasTimbauStaff(track.composition),
      ),
    ),
  );

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          stop();
          onExit();
        }}
        className="inline-flex items-center rounded-full border border-[#0E2E3E]/20 bg-white px-4 py-2 text-sm font-extrabold text-lago transition hover:-translate-y-0.5"
      >
        <BackArrow className="mr-1.5 inline h-4 w-4" /> Voltar ao estúdio
      </button>

      {loading ? (
        <p className="mt-6 text-sm font-semibold text-tinta/60">Carregando estudo…</p>
      ) : error || !study ? (
        <div className="mt-6 rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8">
          <p role="alert" className="font-bold text-sol-700">
            {error || "Não foi possível abrir o estudo."}
          </p>
          <button
            type="button"
            onClick={() => {
              stop();
              onExit();
            }}
            className="btn btn-lago mt-4"
          >
            Voltar ao estúdio
          </button>
        </div>
      ) : (
        <section className="mt-4 rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8">
          <p className="text-xs font-extrabold uppercase tracking-wide text-sol-700">
            <MusicNoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> {study.sourceLabel} · somente leitura
          </p>
          <h2 className="font-display mt-2 text-3xl leading-tight text-lago sm:text-4xl">{study.title}</h2>
          <p className="mt-1 text-sm font-semibold text-tinta/65">
            {study.bpm} BPM
            {study.senderName ? ` · enviado por ${study.senderName}` : ""}
            {` · ${new Date(study.createdAt).toLocaleDateString("pt-BR")}`}
          </p>
          {study.description && (
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-tinta/75">{study.description}</p>
          )}
          <p className="mt-3 rounded-2xl bg-areia/70 p-3 text-sm font-semibold text-tinta/70">
            Este estudo abre só para ver: nada aqui altera o original.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={play} disabled={!canPlay} className="btn btn-sol disabled:opacity-50">
              {playing ? (
                <>
                  <StopIcon className="mr-1.5 inline h-4 w-4 align-[-2px]" /> Parar
                </>
              ) : (
                <>
                  <PlayIcon className="mr-1.5 inline h-4 w-4 align-[-2px]" /> Ouvir o arranjo
                </>
              )}
            </button>
            {/* Lugar do "Usar este trecho" (Parte 3): transpõe o trecho
                para uma área editável sem tocar no original. Aqui só o
                lugar, desativado, sem inventar o comportamento. */}
            <button
              type="button"
              disabled
              title="Disponível na próxima etapa: copia este trecho para uma área editável, sem tocar no original."
              className="btn btn-creme disabled:opacity-60"
            >
              Usar este trecho
            </button>
            <span className="text-xs font-semibold text-tinta/55">“Usar este trecho” chega na próxima etapa.</span>
          </div>

          <div className="mt-5 flex gap-2" role="tablist" aria-label="Ver o estudo como">
            <button
              type="button"
              role="tab"
              aria-selected={view === "ritmo"}
              onClick={() => setView("ritmo")}
              className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${
                view === "ritmo" ? "bg-lago text-creme" : "border border-[#0E2E3E]/20 bg-white text-lago hover:bg-lago/5"
              }`}
            >
              Ritmo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "pauta"}
              onClick={() => setView("pauta")}
              className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${
                view === "pauta" ? "bg-lago text-creme" : "border border-[#0E2E3E]/20 bg-white text-lago hover:bg-lago/5"
              }`}
            >
              Pauta
            </button>
          </div>

          <div className="mt-6 space-y-6">
            {study.sections.map((section, sectionIndex) => (
              <div key={`${section.name}-${sectionIndex}`}>
                {study.sections.length > 1 && (
                  <h3 className="font-display text-2xl text-lago">
                    {sectionIndex + 1}. {section.name}
                    <span className="ml-2 text-xs font-bold text-tinta/55">
                      {section.bars} {section.bars === 1 ? "compasso" : "compassos"}
                    </span>
                  </h3>
                )}
                <div className="mt-3 space-y-4">
                  {section.tracks.map((track) => (
                    <article key={track.label} className="rounded-3xl bg-areia/70 p-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-lago">
                        {track.label} · {track.beatSteps} passos
                      </p>
                      {view === "ritmo" ? (
                        <TrackBeatGrid
                          track={track}
                          activeStep={active?.sectionIndex === sectionIndex ? active.step : -1}
                        />
                      ) : (
                        <TrackStaff
                          track={track}
                          bars={section.bars}
                          activeStep={active?.sectionIndex === sectionIndex ? active.step : -1}
                        />
                      )}
                    </article>
                  ))}
                  {section.tracks.length === 0 && (
                    <p className="rounded-3xl bg-areia/70 p-5 text-sm font-semibold text-tinta/60">
                      Sem naipes nesta parte.
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
