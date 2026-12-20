"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackArrow } from "@/components/BackArrow";
import {
  MetronomeIcon,
  MinusIcon,
  MusicNoteIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  StopIcon,
} from "@/components/BspIcons";
import MusicStaveEditor from "@/components/MusicStaveEditor";
import { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import {
  DEFAULT_SONG_MIXER,
  beatStepsForLength,
  cellsPerBarFor,
  cellStepLabel,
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
  staffCompositionFromBeatGrid,
  timbauCellEvent,
  timbauContinuationEvent,
  timbauEventLabel,
  timbauEventSoundIndex,
  timbauEventSpanCells,
  ticksPerCellFor,
  trackSizeLabel,
  trackSubdivision,
  type InstrumentComposition,
  type SongArrangement,
  type SongTrack,
  type SoundSlot,
  type Subdivision,
  type Voice,
} from "@/lib/music";
import { startMusicPreview, startSongArrangementPreview } from "@/lib/music-preview";
import { saveStudioDraft } from "@/lib/studio-draft";
import type { StudioDocumentSnapshot } from "@/components/MusicCompositionStudio";

/**
 * Visualização somente leitura de um estudo recebido, dentro do
 * estúdio. O estudo nunca entra no editor editável: não há botões de
 * editar/salvar sobre ele, nenhum autosave, nenhuma escrita no
 * servidor — só leitura (GET) e reprodução. O botão "Usar este
 * trecho" copia/transpõe o trecho para uma área editável nova
 * (estudo próprio ou composição completa) sem tocar no original:
 * a cópia abre no editor e só lá a pessoa edita.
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
  subdivision?: Subdivision;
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
  subdivision?: Subdivision;
};

type ShareView = {
  shareId: number;
  title: string;
  bpm: number;
  arrangement: unknown;
  sender: { displayName: string } | null;
  createdAt: string;
};

/** Piso de BPM do projeto: o mesmo do campo do editor e das duas
 *  validações de envio (40–220 BPM). */
const BPM_MIN = 40;

/**
 * Teto do BPM de treino: nunca passa do BPM de envio, nunca abaixo do
 * piso. Um estudo legado com bpm < 40 deixaria o controle fixo no BPM
 * de envio. Único ponto de imposição do teto — todos os caminhos de
 * BPM (botões, campo digitado, valor inicial) passam por aqui.
 */
function clampPracticeBpm(value: number, sentBpm: number): number {
  const floor = Math.min(BPM_MIN, sentBpm);
  const raw = Number.isFinite(value) ? Math.round(value) : sentBpm;
  return Math.min(sentBpm, Math.max(floor, raw));
}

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
  const sub = row.subdivision ?? trackSubdivision({ soundSlots: row.soundSlots, composition: row.composition });
  if (Array.isArray(row.soundSlots) && row.soundSlots.length) {
    const normalized = normalizeSoundSlots(row.soundSlots, instrument, undefined, undefined, sub);
    if (normalized.length) return normalized;
  }
  const fallback = createDefaultSoundSlot(instrument);
  const maxValue = instrument.id === "timbau" ? 30 : instrument.id === "guira" ? 3 : 2;
  const pattern = normalizePattern(row.pattern, instrument.pattern, maxValue);
  if (instrument.id === "guira" || instrument.id === "timbau") {
    // Pattern guarda o toque/código: vira evento direto para a
    // tercina da Guira e as figuras do Timbau não se perderem.
    const ticksPerCell = ticksPerCellFor(sub);
    const events = Array(pattern.length * ticksPerCell).fill(0);
    pattern.forEach((value, index) => {
      events[index * ticksPerCell] = value;
    });
    const slot =
      instrument.id === "guira"
        ? { ...fallback, pattern, guiraEvents: events }
        : { ...fallback, pattern, timbauEvents: events };
    return normalizeSoundSlots([slot], instrument, beatStepsForLength(pattern.length), undefined, sub);
  }
  fallback.pattern = pattern;
  return [fallback];
}

/** Abre um compartilhamento da conversa (o estudo já traz o arranjo completo). */
async function loadShare(shareId: number): Promise<ViewerStudy> {
  const data = await fetchJson<{ share: ShareView }>(`/api/chat/arrangements/${shareId}`);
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
          soundSlots: normalizeSoundSlots(entry.track.soundSlots, instrument, entry.track.beatSteps, undefined, entry.track.subdivision),
          composition: normalizeComposition(entry.track.composition),
          beatSteps: entry.track.beatSteps,
          subdivision: trackSubdivision(entry.track),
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

async function loadStudy(link: StudyLink): Promise<ViewerStudy> {
  if (link.kind === "share") {
    return loadShare(link.shareId);
  }
  const url =
    link.kind === "notification"
      ? `/api/music/assignments?notificacao=${link.notificationId}`
      : "/api/music/assignments";
  const data = await fetchJson<{ assignments: AssignmentRow[]; shareId?: number }>(url);
  // Notificação de estudo enviado pela conversa: o servidor resolveu o
  // compartilhamento pela mensagem — abre pelo caminho de share.
  if (typeof data.shareId === "number") return loadShare(data.shareId);
  const row =
    link.kind === "assignment"
      ? data.assignments.find((item) => item.id === link.id)
      : data.assignments[0];
  if (!row) throw new Error("Não encontrei este estudo. Ele pode ter sido removido.");
  const instrument = instrumentForVoice(row.instrument);
  const slots = slotsForAssignment(row);
  const composition = normalizeComposition(row.composition);
  const beatSteps = beatStepsForLength(slots[0]?.pattern.length ?? row.pattern?.length ?? 16);
  const sub = row.subdivision ?? trackSubdivision({ soundSlots: slots, composition });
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
        bars: Math.max(1, beatSteps / cellsPerBarFor(sub)),
        tracks: instrument
          ? [{ voice: row.instrument, label: instrument.name, soundSlots: slots, composition, beatSteps, subdivision: sub }]
          : [],
      },
    ],
    arrangement: null,
  };
}

/** Para onde vai a cópia do trecho: estudo próprio (modo estudo)
 *  ou composição completa (vira uma parte nova numa composição).
 *  `songId` é a composição criada no servidor (só no segundo caso);
 *  no estudo próprio a cópia vive no rascunho local "estudo", como
 *  todo estudo criado no estúdio, até a pessoa enviar. */
export type TransposedStudy = {
  document: StudioDocumentSnapshot;
  study: boolean;
  songId: number | null;
};

/** Arranjo editável a partir do estudo em visualização: o
 *  compartilhamento da conversa já traz o arranjo completo; o estudo
 *  privado traz um só naipe e vira uma parte com ele. O original não
 *  é tocado — isto aqui é uma cópia nova, normalizada. */
function arrangementFromStudy(study: ViewerStudy): SongArrangement {
  if (study.arrangement) return normalizeSongArrangement(study.arrangement);
  return normalizeSongArrangement({
    sections: study.sections.map((section, sectionIndex) => ({
      id: `section-${sectionIndex + 1}`,
      name: section.name,
      bars: section.bars,
      tracks: Object.fromEntries(
        section.tracks.map((track) => {
          const songTrack: SongTrack = {
            id: track.voice,
            voice: track.voice,
            label: track.label,
            beatSteps: beatStepsForLength(track.beatSteps),
            soundSlots: track.soundSlots,
            composition: track.composition,
            ...(track.subdivision ? { subdivision: track.subdivision } : {}),
          };
          return [track.voice, songTrack];
        }),
      ),
    })),
    mixer: DEFAULT_SONG_MIXER,
  });
}

/** Agrupa as células em compassos (16 passos ou 32 fusas) para a leitura no celular. */
function barsOf<T>(items: T[], perBar = 16): T[][] {
  const bars: T[][] = [];
  for (let start = 0; start < items.length; start += perBar) bars.push(items.slice(start, start + perBar));
  return bars.length ? bars : [[]];
}

/** Célula ativa de um naipe: o cursor do arranjo vem em semicolcheias
 *  (com o compasso); o do naipe único já vem em células absolutas. */
function activeStepFor(
  active: { sectionIndex: number; step: number; bar: number; absolute: boolean } | null,
  sectionIndex: number,
  subdivision: Subdivision,
): number {
  if (!active || active.sectionIndex !== sectionIndex) return -1;
  const cellsPerBar = cellsPerBarFor(subdivision);
  return active.absolute
    ? active.step
    : active.bar * cellsPerBar + active.step * (cellsPerBar / 16);
}

function TrackBeatGrid({ track, activeStep }: { track: ViewerTrack; activeStep: number }) {
  const slot = track.soundSlots[0];
  if (!slot) return <p className="mt-3 text-sm font-semibold text-tinta/60">Sem ritmo neste estudo.</p>;
  const totalSteps = beatStepsForLength(slot.pattern.length);
  const subdivision = track.subdivision ?? trackSubdivision(track);
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const renderBars = (cell: (index: number) => ReactNode) => (
    <div className="mt-2 space-y-3">
      {barsOf(Array.from({ length: totalSteps }, (_, index) => index), cellsPerBar).map((bar, barIndex, all) => (
        <div key={barIndex}>
          {all.length > 1 && (
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-tinta/45">
              Compasso {barIndex + 1} de {all.length}
            </p>
          )}
          <div className="music-step-grid">
            {bar.map((index) => cell(index))}
          </div>
        </div>
      ))}
    </div>
  );
  // Mesmo tamanho do editor de batidas do estúdio: a grade
  // `.music-step-grid` limita a 720px e as linhas a 48px no mínimo;
  // sem `aspect-square` a célula deixa de ser um quadradão e fica
  // com a altura do estúdio.
  const cellClass = (active: boolean, filled: string) =>
    `relative flex min-h-12 flex-col items-center justify-center rounded-lg text-xs font-bold ${
      active ? "ring-2 ring-tinta ring-offset-2" : ""
    } ${filled}`;

  if (track.voice === "guira") {
    return (
      <div className="mt-4">
        <p className="text-[11px] font-bold text-tinta/55">
          Guira · {trackSizeLabel(totalSteps, subdivision)} · seco ocupa 1 {subdivision === 32 ? "célula" : "passo"} ·
          arrasto ocupa {subdivision === 32 ? "4 células" : "2 passos"}{subdivision === 32 ? " (a tercina não cabe em fusa e fica preservada na pauta)" : " · tercina ocupa 2 passos (toca 3 secos)"}
        </p>
        {renderBars((index) => {
          const event = slot.guiraEvents?.[index * ticksPerCell] ?? 0;
          let continuationEvent = 0;
          for (let back = 1; back <= (subdivision === 32 ? 3 : 1) && index - back >= 0; back++) {
            const prev = slot.guiraEvents?.[(index - back) * ticksPerCell] ?? 0;
            if (prev === 2 || prev === 3) { continuationEvent = prev; break; }
          }
          const isContinuation = continuationEvent > 0;
          const active = activeStep === index;
          const title =
            event === 2
              ? `Arrasto de ${subdivision === 32 ? "4 células" : "2 passos"}`
              : event === 3
                ? "Tercina · 3 secos em 2 passos"
                : event === 1
                  ? `Seco de 1 ${subdivision === 32 ? "célula" : "passo"}`
                  : isContinuation
                    ? continuationEvent === 3
                      ? "Continuação da tercina, sem som próprio"
                      : "Continuação do arrasto, sem som próprio"
                    : "Silêncio";
          return (
            <div
              key={index}
              title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${(index % cellsPerBar) + 1}: ${title}`}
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
              <span>{cellStepLabel(index, subdivision)}</span>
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
          Timbau · {trackSizeLabel(totalSteps, subdivision)} · open, slap e grave ·
          {subdivision === 32 ? "fusa ocupa 1 célula · simples ocupa 2 células · duplo ocupa um tempo inteiro (8 células) · sem tercina (não alinha com as células de fusa)" : "simples ocupa 1 passo · tercinas (cheia, com pausa ou só uma nota) ocupam 2 passos · duplo ocupa um tempo inteiro (4 passos)"}
        </p>
        {renderBars((index) => {
          const event = timbauCellEvent(slot, index, ticksPerCell);
          const continuationEvent = timbauContinuationEvent(slot, index, ticksPerCell);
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
          const spanCells = event > 0 ? timbauEventSpanCells(event, subdivision) : 0;
          const title = isContinuation
            ? isTimbauDoubleEvent(continuationEvent)
              ? "Continuação do duplo, sem som próprio"
              : "Continuação da tercina, sem som próprio"
            : event <= 0
              ? "Silêncio"
              : isTriplet
                ? `${timbauEventLabel(event)} · figura de tercina em 2 passos`
                : isDouble
                  ? `${timbauEventLabel(event)} · 2 ataques espaçados em um tempo inteiro (${subdivision === 32 ? "8 células" : "4 passos"})`
                  : `${timbauEventLabel(event)} · ${spanCells === 1 && subdivision === 32 ? "1 célula" : subdivision === 32 ? `${spanCells} células` : "1 passo"}`;
          return (
            <div
              key={index}
              title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${(index % cellsPerBar) + 1}: ${title}`}
              className={`${cellClass(active, isContinuation ? "bg-sol text-creme opacity-60" : color)} ${isTriplet ? "ring-2 ring-sol" : ""}`}
            >
              <span>{cellStepLabel(index, subdivision)}</span>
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
            title={`Compasso ${Math.floor(index / cellsPerBar) + 1}, ${subdivision === 32 ? "célula" : "passo"} ${(index % cellsPerBar) + 1}: ${
              scrape === 3
                ? "Tercina · 3 secos em 2 passos"
                : scrape > 0
                  ? `Arrasto de ${subdivision === 32 ? "2 células" : "2 passos"}`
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
            <span>{cellStepLabel(index, subdivision)}</span>
          </div>
        );
      })}
    </div>
  );
}

function TrackStaff({ track, bars, activeStep }: { track: ViewerTrack; bars: number; activeStep: number }) {
  // A pauta de um estudo só de ritmo é traduzida da grade (cópia só
  // para mostrar): cada toque vira sua nota na pauta, no instrumento
  // certo. O estudo original não é tocado — a tradução vive só
  // nesta tela e o play continua vindo da grade original.
  // A pauta cobre o maior tempo do estudo (`bars`): o naipe mais
  // longo mostra todos os seus compassos e os mais curtos têm o
  // padrão repetido por escrito — porque sonoramente eles repetem.
  const subdivision = track.subdivision ?? trackSubdivision(track);
  const cellsPerBar = cellsPerBarFor(subdivision);
  const derived = useMemo(() => staffCompositionFromBeatGrid(track, bars), [track, bars]);
  const composition = derived?.composition ?? track.composition;
  const fromGrid = Boolean(derived);
  const empty = track.voice === "timbau" ? !hasTimbauStaff(composition) : !hasWrittenStaff(composition);
  const trackBars = Math.max(1, track.beatSteps / cellsPerBar);
  const repeats = fromGrid && trackBars < bars;
  const barCompositions = derived?.bars ?? [composition];
  const hasAccent = fromGrid && track.voice !== "timbau" && composition.dynamics.some((level) => level === 4);
  return (
    <div className="mt-3">
      {fromGrid ? (
        <p className="mb-2 rounded-2xl bg-white/80 p-3 text-xs font-semibold text-tinta/60">
          Pauta traduzida da grade, só para ver: cada toque virou uma nota na pauta, no som natural do instrumento.
          {track.voice === "guira"
            ? " A tercina aparece com o colchete 3 (3 secos em 2 passos); o arrasto vira uma colcheia de 2 passos."
            : ""}
          {track.voice === "timbau" ? " O som (open, slap ou grave) e a figura de cada toque estão na pauta." : ""}
          {hasAccent ? " O acento aparece mais forte (f)." : ""}
          {repeats ? ` O padrão de ${trackSizeLabel(track.beatSteps, subdivision)} deste naipe se repete por escrito até ${bars * cellsPerBar} ${subdivision === 32 ? "células" : "passos"} do estudo.` : ""}
        </p>
      ) : empty ? (
        <p className="mb-2 rounded-2xl bg-white/80 p-3 text-xs font-semibold text-tinta/60">
          Este estudo é só ritmo: a pauta está vazia e o som vem da grade.
        </p>
      ) : null}
      {/* compact = só a pauta, sem controles de edição; o clique na
          pauta é desativado nesse modo e onChange nunca é chamado. */}
      {fromGrid && track.voice !== "timbau" ? (
        barCompositions.map((barComposition, barIndex) => (
          <MusicStaveEditor
            key={barIndex}
            compact
            instrument={track.voice}
            composition={barComposition}
            onChange={() => undefined}
            currentStep={activeStep < 0 || Math.floor(activeStep / cellsPerBar) !== barIndex ? -1 : activeStep % cellsPerBar}
            barLabel={`Compasso ${barIndex + 1}${bars > 1 ? ` de ${bars}` : ""}`}
          />
        ))
      ) : (
        <MusicStaveEditor
          compact
          instrument={track.voice}
          composition={composition}
          onChange={() => undefined}
          currentStep={track.voice === "timbau" ? activeStep : activeStep < 0 ? -1 : activeStep % cellsPerBar}
          barCount={bars}
        />
      )}
    </div>
  );
}

export default function StudyViewer({
  link,
  onExit,
  onTransposed,
}: {
  link: StudyLink;
  onExit: () => void;
  /** A cópia pronta: quem chama abre o editor editável com ela. */
  onTransposed?: (transposed: TransposedStudy) => void;
}) {
  const [study, setStudy] = useState<ViewerStudy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"ritmo" | "pauta">("ritmo");
  const [playing, setPlaying] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [playBpm, setPlayBpm] = useState<number | null>(null);
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const [active, setActive] = useState<{ sectionIndex: number; step: number; bar: number; absolute: boolean } | null>(null);
  const [transposeOpen, setTransposeOpen] = useState(false);
  const [transposing, setTransposing] = useState(false);
  const [transposeError, setTransposeError] = useState("");
  const stopRef = useRef<(() => void) | null>(null);
  const playRequestRef = useRef(0);

  /** BPM de envio (snapshot do momento do envio) e BPM de treino
   *  (só desta audição: nada é salvo, o original não muda). */
  const sentBpm = study?.bpm ?? 92;
  const bpmFloor = Math.min(BPM_MIN, sentBpm);
  const effectiveBpm = playBpm === null ? sentBpm : clampPracticeBpm(playBpm, sentBpm);

  useEffect(() => {
    let cancelled = false;
    // Trocar de estudo com um já aberto: para o áudio do anterior e
    // volta à aba Ritmo, para o estudo novo abrir do zero.
    stop();
    setView("ritmo");
    setRepeat(false);
    setPlayBpm(null);
    setBpmDraft(null);
    setLoading(true);
    setError("");
    setStudy(null);
    loadStudy(link)
      .then((loaded) => {
        if (cancelled) return;
        setStudy(loaded);
        setPlayBpm(loaded.bpm);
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
    await startPlayback();
  }

  /** Trocar o BPM ou o repeat com o estudo tocando: para e recomeça
   *  com os novos valores. Não há andamento ao vivo (o BPM é fixo no
   *  início de cada prévia), então a troca tem um pequeno corte de
   *  recarga dos samples — o mesmo custo de apertar o play. Parado,
   *  só muda o estado e vale no próximo play. */
  function restartPlayback(next: { bpm?: number; repeat?: boolean }) {
    if (!playing) return;
    void startPlayback(next);
  }

  function stepPracticeBpm(delta: number) {
    const next = clampPracticeBpm(effectiveBpm + delta, sentBpm);
    setPlayBpm(next);
    setBpmDraft(null);
    restartPlayback({ bpm: next });
  }

  function commitPracticeBpm(value: number) {
    const next = clampPracticeBpm(value, sentBpm);
    setPlayBpm(next);
    setBpmDraft(null);
    restartPlayback({ bpm: next });
  }

  function toggleRepeat() {
    const next = !repeat;
    setRepeat(next);
    restartPlayback({ repeat: next });
  }

  /**
   * Começa a prévia com o BPM de treino (clampado ao teto do BPM de
   * envio) e o repeat atual. Ramo do arranjo (conversa): loopMode
   * "song" recomeça o estudo inteiro do início; sem repeat, o
   * setTimeout de durationMs para no fim. Ramo do naipe único
   * (painel do admin): loop segue o toggle — antes era `true` fixo.
   */
  async function startPlayback(opts?: { bpm?: number; repeat?: boolean }) {
    if (!study) return;
    const bpm = clampPracticeBpm(opts?.bpm ?? effectiveBpm, study.bpm);
    const loop = opts?.repeat ?? repeat;
    stop();
    const requestId = playRequestRef.current;
    setPlaying(true);
    try {
      if (study.arrangement) {
        const totalBars = study.arrangement.sections.reduce((sum, section) => sum + Math.max(1, section.bars), 0);
        const durationMs = totalBars * 4 * (60000 / bpm) + 500;
        const handle = await startSongArrangementPreview({
          arrangement: study.arrangement,
          bpm,
          sourceMode: "real",
          loopMode: loop ? "song" : "none",
          onPosition: (sectionIndex, step, bar) => {
            if (playRequestRef.current !== requestId) return;
            if (sectionIndex < 0 || step < 0) {
              setActive(null);
              setPlaying(false);
              return;
            }
            setActive({ sectionIndex, step, bar: bar ?? 0, absolute: false });
          },
        });
        if (playRequestRef.current !== requestId) {
          handle.stop();
          return;
        }
        stopRef.current = () => handle.stop();
        if (!loop) {
          window.setTimeout(() => {
            if (stopRef.current) stop();
          }, durationMs);
        }
      } else {
        const track = study.sections[0]?.tracks[0];
        if (!track) throw new Error("Este estudo não tem som para ouvir.");
        const handle = await startMusicPreview({
          voice: track.voice,
          soundSlots: track.soundSlots,
          composition: track.composition,
          bpm,
          sourceMode: "real",
          loop,
          onStep: (currentStep) => {
            if (playRequestRef.current !== requestId) return;
            if (currentStep < 0) {
              stopRef.current = null;
              setPlaying(false);
            }
            setActive(currentStep < 0 ? null : { sectionIndex: 0, step: currentStep, bar: 0, absolute: true });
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

  /** Documento editável da cópia: título marcado como cópia,
   *  primeira parte/naipe selecionados. */
  function transposedDocument(study: ViewerStudy, arrangement: SongArrangement): StudioDocumentSnapshot {
    const firstSection = arrangement.sections[0];
    const firstTrack = firstSection ? sectionTrackEntries(firstSection)[0] : undefined;
    return {
      title: `Cópia de ${study.title}`.slice(0, 100),
      bpm: study.bpm,
      arrangement,
      activeSectionId: firstSection?.id ?? "section-1",
      selectedVoice: firstTrack?.voice ?? "surdo",
      selectedTrackId: firstTrack?.id ?? "surdo",
      selectedSlotId: firstTrack?.track.soundSlots[0]?.id ?? "sound-1",
    };
  }

  /** Rascunho local da cópia, para ela sobreviver a um recarregar
   *  antes do autosave do editor: mesma forma do rascunho do
   *  estúdio, na chave do destino. */
  function saveTransposedDraft(document: StudioDocumentSnapshot, studyMode: boolean, songId: number | null) {
    saveStudioDraft(studyMode ? "estudo" : "composicao", {
      title: document.title,
      bpm: document.bpm,
      arrangement: document.arrangement,
      selectedSongId: songId,
      activeSectionId: document.activeSectionId,
      selectedVoice: document.selectedVoice,
      selectedTrackId: document.selectedTrackId,
      selectedSlotId: document.selectedSlotId,
      editorTab: studyMode ? "grade" : "pauta",
    });
  }

  /** Estudo próprio: a cópia vira um estudo novo da pessoa, na área
   *  de estudos (modo estudo, grade de batidas). Não chama o servidor. */
  function transposeToStudy() {
    if (!study || transposing) return;
    setTransposing(true);
    setTransposeError("");
    const arrangement = arrangementFromStudy(study);
    const document = transposedDocument(study, arrangement);
    saveTransposedDraft(document, true, null);
    stop();
    setTransposing(false);
    onTransposed?.({ document, study: true, songId: null });
  }

  /** Composição completa: a cópia vira uma parte nova numa
   *  composição nova, salva na conta da pessoa — e só então abre no
   *  editor. O estudo recebido original segue intocado. */
  async function transposeToComposition() {
    if (!study || transposing) return;
    setTransposing(true);
    setTransposeError("");
    try {
      const arrangement = arrangementFromStudy(study);
      const document = transposedDocument(study, arrangement);
      const response = await fetch("/api/music/compositions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: document.title, bpm: document.bpm, arrangement }),
      });
      const data = (await response.json().catch(() => null)) as { error?: unknown; id?: unknown } | null;
      if (!response.ok) {
        const message =
          data && typeof data.error === "string" && data.error
            ? data.error
            : "Não foi possível criar a composição com este trecho.";
        throw new Error(message);
      }
      const songId = typeof data?.id === "number" ? data.id : null;
      if (!songId) throw new Error("Não foi possível criar a composição com este trecho.");
      saveTransposedDraft(document, false, songId);
      stop();
      onTransposed?.({ document, study: false, songId });
    } catch (err) {
      setTransposeError(err instanceof Error ? err.message : "Não foi possível criar a composição com este trecho.");
    } finally {
      setTransposing(false);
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
            {effectiveBpm !== study.bpm ? ` · tocando a ${effectiveBpm} BPM` : ""}
            {study.senderName ? ` · enviado por ${study.senderName}` : ""}
            {` · ${new Date(study.createdAt).toLocaleDateString("pt-BR")}`}
          </p>
          {study.description && (
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-tinta/75">{study.description}</p>
          )}
          <p className="mt-3 rounded-2xl bg-areia/70 p-3 text-sm font-semibold text-tinta/70">
            Este estudo abre só para ver: nada aqui altera o original. O repeat e o BPM de treino valem só
            para esta audição.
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
            <button
              type="button"
              onClick={toggleRepeat}
              aria-pressed={repeat}
              className={`btn ${repeat ? "btn-sol" : "btn-creme"}`}
              title={
                repeat
                  ? "Repetir ligado: o estudo recomeça do início sem parar."
                  : "Repetir desligado: o estudo toca uma vez."
              }
            >
              <RefreshIcon className="mr-1.5 inline h-4 w-4 align-[-2px]" /> Repetir
            </button>
            <span
              className="inline-flex items-center gap-1 rounded-full border border-[#0E2E3E]/20 bg-white px-2 py-1.5"
              role="group"
              aria-label="BPM de treino"
            >
              <MetronomeIcon className="ml-1 h-4 w-4 shrink-0 text-tinta/60" />
              <button
                type="button"
                onClick={() => stepPracticeBpm(-1)}
                disabled={effectiveBpm <= bpmFloor}
                aria-label="Diminuir o BPM"
                className="flex h-8 w-8 items-center justify-center rounded-full text-lago transition hover:bg-lago/10 disabled:opacity-40"
              >
                <MinusIcon className="h-4 w-4" />
              </button>
              <input
                type="number"
                min={bpmFloor}
                max={sentBpm}
                value={bpmDraft ?? String(effectiveBpm)}
                onChange={(event) => setBpmDraft(event.target.value)}
                onBlur={() => {
                  if (bpmDraft !== null) commitPracticeBpm(Number(bpmDraft));
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                }}
                aria-label="BPM de treino"
                className="w-12 bg-transparent text-center text-sm font-extrabold text-lago outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="text-sm font-extrabold text-lago">BPM</span>
              <button
                type="button"
                onClick={() => stepPracticeBpm(1)}
                disabled={effectiveBpm >= sentBpm}
                aria-label="Aumentar o BPM"
                className="flex h-8 w-8 items-center justify-center rounded-full text-lago transition hover:bg-lago/10 disabled:opacity-40"
              >
                <PlusIcon className="h-4 w-4" />
              </button>
            </span>
            <span className="text-xs font-semibold text-tinta/55">máx. {sentBpm} BPM</span>
            {/* "Usar este trecho": copia/transpõe o trecho para uma
                área editável nova, sem tocar no original. A pessoa
                escolhe o destino — estudo próprio ou composição
                completa — e só lá edita. */}
            <button
              type="button"
              onClick={() => {
                setTransposeError("");
                setTransposeOpen((open) => !open);
              }}
              aria-expanded={transposeOpen}
              className="btn btn-creme"
            >
              Usar este trecho
            </button>
            <span className="text-xs font-semibold text-tinta/55">
              Copia o trecho para uma área editável, sem tocar no original.
            </span>
          </div>

          {transposeOpen && (
            <div className="mt-4 rounded-2xl border border-sol/40 bg-sol-100/60 p-4" data-transpose-destination="true">
              <p className="text-sm font-extrabold text-tinta">Onde vai a cópia deste trecho?</p>
              <p className="mt-1 text-xs leading-relaxed text-tinta/70">
                O estudo recebido continua igualzinho — a cópia abre numa área editável nova, e só lá você edita,
                complementa ou altera.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={transposeToStudy} disabled={transposing} className="btn btn-lago disabled:opacity-60">
                  {transposing ? "Copiando…" : "Estudo próprio"}
                </button>
                <button type="button" onClick={() => void transposeToComposition()} disabled={transposing} className="btn btn-lago disabled:opacity-60">
                  {transposing ? "Copiando…" : "Composição completa"}
                </button>
                <button type="button" onClick={() => setTransposeOpen(false)} disabled={transposing} className="btn btn-creme disabled:opacity-60">
                  Voltar
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-tinta/60">
                Estudo próprio: vira um estudo novo seu, na área de estudos (grade de batidas). Composição completa:
                vira uma parte nova numa composição salva na sua conta (pauta).
              </p>
              {transposeError && (
                <p role="alert" className="mt-2 rounded-xl bg-white/80 p-2 text-sm font-semibold text-sol-700">
                  {transposeError}
                </p>
              )}
            </div>
          )}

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
                        {track.label} · {trackSizeLabel(track.beatSteps, track.subdivision ?? trackSubdivision(track))}
                      </p>
                      {view === "ritmo" ? (
                        <TrackBeatGrid
                          track={track}
                          activeStep={activeStepFor(active, sectionIndex, track.subdivision ?? trackSubdivision(track))}
                        />
                      ) : (
                        <TrackStaff
                          track={track}
                          bars={section.bars}
                          activeStep={activeStepFor(active, sectionIndex, track.subdivision ?? trackSubdivision(track))}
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
