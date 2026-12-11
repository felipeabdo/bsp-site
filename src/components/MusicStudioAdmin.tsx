"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  BPM_DEFAULT,
  beatStartsFor,
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  createDefaultSoundSlot,
  isBundledBaseSlot,
  normalizeComposition,
  normalizeSoundSlots,
  isTimbauContinuation,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  normalizeTimbauCells,
  timbauCellClass,
  timbauCellEvent,
  timbauContinuationEvent,
  timbauContinuationStart,
  timbauEventDurationBeats,
  timbauEventFitsAt,
  timbauEventLabel,
  timbauEventSpanSteps,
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
  type InstrumentComposition,
  type SoundSlot,
  type StaffClef,
  type SynthWaveform,
  type Voice,
} from "@/lib/music";
import MusicStaveEditor from "@/components/MusicStaveEditor";
import { ChevronUpIcon, PlayIcon, RefreshIcon, StopIcon } from "@/components/BspIcons";
import MusicCompositionStudio from "@/components/MusicCompositionStudio";
import ChordBuilder, { KeyTransposeControls, compositionKeySignature, compositionVoicings, transposeComposition } from "@/components/ChordBuilder";
import TimbauPatternPanel, { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import { TimbauSourceIndicator } from "@/components/TimbauStaffEditor";
import { startMusicPreview } from "@/lib/music-preview";
import { loadStudioDraft, saveStudioDraft } from "@/lib/studio-draft";

type StudioItem = { id: Voice; name: string; family: string; soundSlots: SoundSlot[]; composition: InstrumentComposition };
type ApiResponse = {
  instruments?: Partial<Record<Voice, { soundSlots: SoundSlot[]; composition: InstrumentComposition }>>;
  samples?: { voice: Voice; slotId: string; name: string }[];
  legacySamples?: { voice: Voice; name: string }[];
};
type Assignment = { id: number; title: string; instrument: string; recipientMemberId: string; createdAt: string; description: string | null; audience: "oficina" | "profissional" };

const STEP_NAMES = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];
const STEP_GRID_STYLE: CSSProperties = {
  display: "grid",
  width: "100%",
  maxWidth: "720px",
  minWidth: 0,
  gap: "clamp(4px, 1vw, 9px)",
  alignSelf: "stretch",
  justifySelf: "center",
  marginInline: "auto",
  gridAutoFlow: "row",
};

function emptyItem(instrument: (typeof INSTRUMENTS)[number]): StudioItem {
  return {
    id: instrument.id,
    name: instrument.name,
    family: instrument.family,
    soundSlots: instrument.id === "voz" ? [] : normalizeSoundSlots([createDefaultSoundSlot(instrument)], instrument),
    composition: normalizeComposition(EMPTY_COMPOSITION),
  };
}

function normalizePattern(value: unknown, maxValue = 2) {
  return Array.isArray(value)
    ? Array.from({ length: 16 }, (_, index) => Number.isInteger(value[index]) && value[index] >= 0 && value[index] <= maxValue ? value[index] as number : 0)
    : Array(16).fill(0);
}

export default function MusicStudioAdmin() {
  const [items, setItems] = useState<StudioItem[]>(() => INSTRUMENTS.map(emptyItem));
  const [selected, setSelected] = useState<Voice>("surdo");
  const selectedRef = useRef(selected);
  const [selectedSlotId, setSelectedSlotId] = useState("sound-1");
  const [sampleNames, setSampleNames] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"public" | "private" | "composition">("public");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importingKit, setImportingKit] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [privateTitle, setPrivateTitle] = useState("Estudo de instrumento");
  const [privateAudience, setPrivateAudience] = useState<"oficina" | "profissional">("oficina");
  const [previewMode, setPreviewMode] = useState<"synth" | "real" | "experimental">("real");
  const [privateVoice, setPrivateVoice] = useState<Voice>("surdo");
  const [recipientIds, setRecipientIds] = useState("");
  const [privateDescription, setPrivateDescription] = useState("");
  const [privateBpm, setPrivateBpm] = useState(BPM_DEFAULT);
  const [privateSoundSlots, setPrivateSoundSlots] = useState<SoundSlot[]>(() => [createDefaultSoundSlot(INSTRUMENTS.find((item) => item.id === "surdo")!)]);
  const [privateSelectedSlotId, setPrivateSelectedSlotId] = useState("sound-1");
  const [privateComposition, setPrivateComposition] = useState<InstrumentComposition>(() => normalizeComposition(EMPTY_COMPOSITION));
  const [editorTab, setEditorTab] = useState<"grade" | "staff" | "chords" | "guitarBase">("grade");
  // No celular o inspetor nasce fechado para o editor aparecer primeiro.
  const isMobileStudio = useSyncExternalStore(
    (onChange) => { const query = window.matchMedia("(max-width: 639.98px)"); query.addEventListener("change", onChange); return () => query.removeEventListener("change", onChange); },
    () => window.matchMedia("(max-width: 639.98px)").matches,
    () => false,
  );
  const [inspectorOverride, setInspectorOverride] = useState<boolean | null>(null);
  const inspectorOpen = inspectorOverride ?? !isMobileStudio;
  const toggleInspector = () => setInspectorOverride(!inspectorOpen);
  const [selectedStep, setSelectedStep] = useState(0);
  // Pincéis do painel do Timbau (público e privado): evento para
  // pintar os tempos, 0 = borracha, null = clique cicla como antes.
  const [publicTimbauBrush, setPublicTimbauBrush] = useState<number | null>(null);
  const [privateTimbauBrush, setPrivateTimbauBrush] = useState<number | null>(null);
  const [timbauDragHover, setTimbauDragHover] = useState<{ scope: "public" | "private"; index: number } | null>(null);
  const [previewStep, setPreviewStep] = useState(-1);
  const [privatePreviewStep, setPrivatePreviewStep] = useState(-1);
  const previewStopRef = useRef<(() => void) | null>(null);
  const publicRevisionRef = useRef(0);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [sending, setSending] = useState(false);
  const samplePreviewCacheRef = useRef<Map<string, Promise<AudioBuffer | null>>>(new Map());
  // Rascunho local persistente (público + privado): editar não chama
  // o servidor. O público só é restaurado por cima da configuração
  // do servidor se havia edição não publicada (publicDirty).
  type AdminDraft = {
    tab: "public" | "private" | "composition";
    selected: Voice;
    editorTab: "grade" | "staff" | "chords" | "guitarBase";
    publicDirty: boolean;
    items: StudioItem[];
    privateTitle: string;
    privateAudience: "oficina" | "profissional";
    privateVoice: Voice;
    recipientIds: string;
    privateDescription: string;
    privateBpm: number;
    privateSoundSlots: SoundSlot[];
    privateComposition: InstrumentComposition;
  };
  const adminDraftRef = useRef<AdminDraft | null>(null);
  const adminDraftLoadedRef = useRef(false);
  const publicBaselineRef = useRef<Map<Voice, string>>(new Map());
  const publicDirtyRef = useRef(false);
  const [draftNotice, setDraftNotice] = useState(false);

  const current = useMemo(() => items.find((item) => item.id === selected) ?? items[0], [items, selected]);
  const currentSlot = current?.soundSlots.find((slot) => slot.id === selectedSlotId) ?? current?.soundSlots[0] ?? null;
  const privateCurrentSlot = privateSoundSlots.find((slot) => slot.id === privateSelectedSlotId) ?? privateSoundSlots[0] ?? null;
  const isString = selected === "baixo" || selected === "guitarra";
  const isWind = selected === "metais";

  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => {
    const draft = loadStudioDraft<AdminDraft>("admin");
    adminDraftRef.current = draft;
    if (draft) {
      setTab(draft.tab ?? "public");
      if (draft.selected) setSelected(draft.selected);
      if (draft.editorTab) setEditorTab(draft.editorTab);
      setPrivateTitle(draft.privateTitle || "Estudo de instrumento");
      setPrivateAudience(draft.privateAudience ?? "oficina");
      if (draft.privateVoice) setPrivateVoice(draft.privateVoice);
      setRecipientIds(draft.recipientIds ?? "");
      setPrivateDescription(draft.privateDescription ?? "");
      setPrivateBpm(draft.privateBpm || BPM_DEFAULT);
      if (Array.isArray(draft.privateSoundSlots) && draft.privateSoundSlots.length) {
        setPrivateSoundSlots(draft.privateSoundSlots);
        setPrivateSelectedSlotId(draft.privateSoundSlots[0]?.id ?? "sound-1");
      }
      if (draft.privateComposition) setPrivateComposition(normalizeComposition(draft.privateComposition));
      setDraftNotice(true);
    }
    adminDraftLoadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { previewStopRef.current?.(); }, []);

  const applyApiData = useCallback((data: ApiResponse) => {
    const nextItems = INSTRUMENTS.map((instrument) => {
      const config = data.instruments?.[instrument.id];
      const fallback = emptyItem(instrument);
      return {
        ...fallback,
        soundSlots: Array.isArray(config?.soundSlots) ? config!.soundSlots.map((slot) => ({
          ...slot,
          pattern: normalizePattern(slot.pattern, instrument.id === "timbau" ? 27 : 2),
          scrapeSteps: Array.from({ length: 16 }, (_, index) => {
            const steps = slot.scrapeSteps?.[index] ?? 0;
            if (instrument.id === "guira") return steps > 0 && index < 15 ? 2 : 0;
            return Number.isFinite(steps) ? Math.min(64, Math.max(0, Math.round(steps))) : 0;
          }),
          synth: { ...slot.synth },
          samplePlayback: { ...slot.samplePlayback },
        })) : fallback.soundSlots,
        composition: config?.composition ? normalizeComposition(config.composition) : fallback.composition,
      };
    });
    const names: Record<string, string> = {};
    for (const sample of data.samples ?? []) names[`${sample.voice}:${sample.slotId}`] = sample.name;
    for (const sample of data.legacySamples ?? []) names[`${sample.voice}:sound-1`] ??= sample.name;
    publicBaselineRef.current = new Map(nextItems.map((item) => [item.id, JSON.stringify(item)]));
    const draft = adminDraftRef.current;
    if (draft?.publicDirty && Array.isArray(draft.items) && draft.items.length) {
      publicDirtyRef.current = true;
      setItems(draft.items.map((item) => ({
        ...item,
        composition: normalizeComposition(item.composition),
      })));
      adminDraftRef.current = { ...draft, publicDirty: false };
    } else {
      publicDirtyRef.current = false;
      setItems(nextItems);
    }
    setSampleNames(names);
    const first = nextItems.find((item) => item.id === selectedRef.current) ?? nextItems[0];
    setSelectedSlotId((previous) => first.soundSlots.some((slot) => slot.id === previous) ? previous : (first.soundSlots[0]?.id ?? ""));
    setError(false);
  }, []);

  async function refresh() {
    setLoading(true);
    try {
      const response = await fetch("/api/music", { cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível carregar os sons salvos.");
      applyApiData(await response.json() as ApiResponse);
      await refreshAssignments();
    } catch (err) {
      setError(true);
      setMessage(err instanceof Error ? err.message : "Erro ao carregar o estúdio.");
    } finally {
      setLoading(false);
    }
  }

  async function refreshAssignments() {
    try {
      const response = await fetch("/api/music/assignments", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json() as { assignments?: Assignment[] };
      setAssignments(data.assignments ?? []);
    } catch { /* mantém a lista atual se a rede oscilar */ }
  }

  async function importCc0Kit() {
    setImportingKit(true);
    setMessage("");
    try {
      const response = await fetch("/api/music/import-cc0-kit", { method: "POST" });
      const data = await response.json() as {
        error?: string;
        importedCount?: number;
        importedVoices?: { voice: Voice; count: number }[];
        missingVoices?: Voice[];
        failures?: { sample: string; error: string }[];
      };
      if (!response.ok) throw new Error(data.error || "Não foi possível importar a biblioteca de percussão.");
      await refresh();
      samplePreviewCacheRef.current.clear();
      window.dispatchEvent(new Event("bsp:music-public-updated"));
      const missing = data.missingVoices?.length
        ? ` O timbau baiano toca as 3 gravações reais do Felipe (open, slap e grave), com simples, duplos e tercinas (cheia, com pausa e só uma nota) na grade única.`
        : "";
      const failed = data.failures?.length
        ? ` ${data.failures.length} arquivo(s) não puderam ser baixados e foram ignorados.`
        : "";
      setMessage(`${data.importedCount ?? 0} gravação(ões) CC0 importada(s) no banco de dados e associada(s) aos instrumentos.${missing}${failed}`);
      setError(false);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Erro ao importar a biblioteca.");
      setError(true);
    } finally {
      setImportingKit(false);
    }
  }

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/api/music", { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error("Não foi possível carregar os sons salvos.");
        return await response.json() as ApiResponse;
      }),
      fetch("/api/music/assignments", { cache: "no-store" }).then(async (response) => response.ok ? await response.json() as { assignments?: Assignment[] } : { assignments: [] }),
    ]).then(([data, privateData]) => {
      if (!alive) return;
      applyApiData(data);
      setAssignments(privateData.assignments ?? []);
    }).catch((err: unknown) => {
      if (!alive) return;
      setError(true);
      setMessage(err instanceof Error ? err.message : "Erro ao carregar o estúdio.");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applyApiData]);

  useEffect(() => {
    if (!adminDraftLoadedRef.current || loading) return;
    const dirty = items.some((item) => publicBaselineRef.current.get(item.id) !== JSON.stringify(item));
    publicDirtyRef.current = dirty;
    const timer = window.setTimeout(() => {
      saveStudioDraft("admin", {
        tab, selected, editorTab, publicDirty: dirty, items,
        privateTitle, privateAudience, privateVoice, recipientIds,
        privateDescription, privateBpm, privateSoundSlots, privateComposition,
      } satisfies AdminDraft);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, tab, selected, editorTab, privateTitle, privateAudience, privateVoice, recipientIds, privateDescription, privateBpm, privateSoundSlots, privateComposition, loading]);

  function stopArrangementPreview() {
    previewStopRef.current?.();
    previewStopRef.current = null;
    setPreviewStep(-1);
    setPrivatePreviewStep(-1);
  }

  async function previewPublicArrangement() {
    if (!current) return;
    if (previewStopRef.current) { stopArrangementPreview(); return; }
    try {
      const stop = await startMusicPreview({
        voice: selected,
        soundSlots: current.soundSlots,
        composition: current.composition,
        bpm: BPM_DEFAULT,
        sourceMode: selected === "guira" ? "real" : previewMode,
        onStep: (step) => { setPreviewStep(step); if (step < 0) previewStopRef.current = null; },
      });
      previewStopRef.current = stop;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível pré-ouvir o arranjo.");
      setError(true);
    }
  }

  async function previewPrivateArrangement() {
    if (previewStopRef.current) { stopArrangementPreview(); return; }
    try {
      const stop = await startMusicPreview({
        voice: privateVoice,
        soundSlots: privateSoundSlots,
        composition: privateComposition,
        bpm: privateBpm,
        sourceMode: privateVoice === "guira" ? "real" : previewMode,
        onStep: (step) => { setPrivatePreviewStep(step); if (step < 0) previewStopRef.current = null; },
      });
      previewStopRef.current = stop;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível pré-ouvir o estudo.");
      setError(true);
    }
  }

  function updatePrivateSlot(update: (slot: SoundSlot) => SoundSlot) {
    if (!privateCurrentSlot) return;
    if (previewStopRef.current) stopArrangementPreview();
    setPrivateSoundSlots((previous) => previous.map((slot) => slot.id === privateCurrentSlot.id ? update(slot) : slot));
  }

  function updateGuiraCell(scope: "public" | "private", index: number) {
    if (previewStopRef.current) stopArrangementPreview();
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master || index < 0 || index > 15) return;
    const events = Array.from({ length: 48 }, (_, i) => i % 3 === 0 ? master.guiraEvents?.[i] ?? 0 : 0);
    const durations = Array(48).fill(0);
    // Continuação de um arrasto ou de uma tercina não começa outro toque.
    if (index > 0 && (events[(index - 1) * 3] === 2 || events[(index - 1) * 3] === 3)) return;
    const old = events[index * 3] ?? 0;
    // 3 toques, duração fixa: seco = 1 dos 16 passos, arrasto e
    // tercina = 2 dos 16 passos (a tercina toca 3 secos no trecho).
    // Sem controle de duração.
    const next = old === 0 ? 1 : old === 1 && index < 15 ? 2 : old === 2 && index < 15 ? 3 : 0;
    events[index * 3] = next;
    if ((next === 2 || next === 3) && index < 15) events[(index + 1) * 3] = 0;
    for (let cell = 0; cell < 16; cell++) {
      const event = events[cell * 3];
      durations[cell * 3] = event === 2 || event === 3 ? 0.5 : event === 1 ? 0.25 : 0;
    }
    const pattern = Array.from({ length: 16 }, (_, cell) => events[cell * 3]);
    const scrapeSteps = pattern.map((event) => event === 2 ? 2 : event === 3 ? 3 : 0);
    const update = (slot: SoundSlot) => slot.id !== master.id ? slot : {
      ...slot,
      guiraEvents: events,
      guiraDurations: durations,
      guiraSubdivision: "straight" as const,
      pattern,
      scrapeSteps,
    };
    if (scope === "private") setPrivateSoundSlots((previous) => previous.map(update));
    else setItems((previous) => previous.map((item) => item.id !== selected ? item : { ...item, soundSlots: item.soundSlots.map(update) }));

    if (next > 0) {
      const durationBeats = next === 2 || next === 3 ? 0.5 : 0.25;
      const previewEvents = Array(48).fill(0);
      const previewDurations = Array(48).fill(0);
      previewEvents[0] = next;
      previewDurations[0] = durationBeats;
      const previewSlots = slots.map((slot) => slot.id === master.id
        ? { ...slot, guiraEvents: previewEvents, guiraDurations: previewDurations }
        : slot);
      void startMusicPreview({
        voice: "guira",
        soundSlots: previewSlots,
        composition: normalizeComposition(EMPTY_COMPOSITION),
        bpm: scope === "private" ? privateBpm : BPM_DEFAULT,
        loop: false,
        playbackLengthSteps: next === 2 ? 6 : 3,
        sourceMode: "real",
        onStep: (previewIndex) => {
          if (scope === "private") setPrivatePreviewStep(previewIndex);
          else setPreviewStep(previewIndex);
          if (previewIndex < 0) previewStopRef.current = null;
        },
      }).then((stop) => { previewStopRef.current = stop; }).catch((error) => {
        setMessage(error instanceof Error ? error.message : "Não foi possível pré-ouvir o sample da Guira.");
        setError(true);
      });
    }
  }

  function clearGuiraEvents(scope: "public" | "private") {
    if (previewStopRef.current) stopArrangementPreview();
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master) return;
    const update = (slot: SoundSlot) => slot.id === master.id
      ? { ...slot, guiraEvents: Array(48).fill(0), guiraDurations: Array(48).fill(0), pattern: Array(16).fill(0), scrapeSteps: Array(16).fill(0) }
      : slot;
    if (scope === "private") setPrivateSoundSlots((previous) => previous.map(update));
    else setItems((previous) => previous.map((item) => item.id !== selected ? item : { ...item, soundSlots: item.soundSlots.map(update) }));
  }

  // Timbau — grade única: 27 tipos de som (open/slap/grave × simples,
  // duplo e 7 figuras de tercina), escolhidos no painel de figuras.
  // Cores: open = lago, slap = sol, grave = azul-petróleo bem escuro;
  // tercina = cor do som + anel laranja + desenho da figura na célula.
  function timbauCellGesture(event: number): string {
    if (event <= 0) return "silêncio";
    if (isTimbauTripletEvent(event)) return `${timbauEventLabel(event)} · figura de tercina em 2 passos (ocupa este passo e o próximo)`;
    if (isTimbauDoubleEvent(event)) return `${timbauEventLabel(event)} · 2 toques espaçados em um tempo inteiro (ocupa este passo e os 3 seguintes)`;
    return `${timbauEventLabel(event)} · 1 passo`;
  }

  /** Coloca um evento do Timbau num passo e pré-escuta o som. Soltar
   *  sobre uma continuação vale para o passo em que a figura começa
   *  (tercina: 1 continuação; duplo: 3). A tercina não cabe no passo
   *  16 e o duplo, que ocupa um tempo inteiro (4 passos), só cabe
   *  começando nos passos 1–13. */
  function placeTimbauEvent(scope: "public" | "private", index: number, next: number) {
    if (!Number.isInteger(next) || next < 0 || next > 27 || index < 0 || index > 15) return;
    if (previewStopRef.current) stopArrangementPreview();
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master) return;
    const target = timbauContinuationStart(master, index) ?? index;
    if (next > 0 && !timbauEventFitsAt(next, target)) {
      setMessage(isTimbauDoubleEvent(next)
        ? `O duplo do Timbau ocupa um tempo inteiro (4 passos) e não cabe começando no passo ${target + 1}. Comece o duplo até o passo 13 ou escolha outra figura.`
        : "A tercina do Timbau ocupa 2 passos e não cabe no passo 16. Comece a tercina no passo 15 ou escolha um toque simples para o passo 16.");
      setError(false);
      return;
    }
    setSelectedStep(target);
    const rawCells = Array.from({ length: 16 }, (_, cell) => timbauCellEvent(master, cell));
    rawCells[target] = next;
    const cells = normalizeTimbauCells(rawCells);
    const { timbauEvents, timbauDurations } = timbauEventsFromCells(cells);
    const scrapeSteps = cells.map((event) => isTimbauTripletEvent(event) ? 3 : 0);
    const update = (slot: SoundSlot) => slot.id !== master.id ? slot : {
      ...slot,
      timbauEvents,
      timbauDurations,
      pattern: cells,
      scrapeSteps,
    };
    if (scope === "private") setPrivateSoundSlots((previous) => previous.map(update));
    else setItems((previous) => previous.map((item) => item.id !== selected ? item : { ...item, soundSlots: item.soundSlots.map(update) }));

    if (next > 0) {
      const previewEvents = Array(48).fill(0);
      const previewDurations = Array(48).fill(0);
      previewEvents[0] = next;
      previewDurations[0] = timbauEventDurationBeats(next);
      const previewSlots = slots.map((slot) => slot.id === master.id
        ? { ...slot, timbauEvents: previewEvents, timbauDurations: previewDurations }
        : slot);
      void startMusicPreview({
        voice: "timbau",
        soundSlots: previewSlots,
        composition: normalizeComposition(EMPTY_COMPOSITION),
        bpm: scope === "private" ? privateBpm : BPM_DEFAULT,
        loop: false,
        // Um tempo inteiro de prévia: o duplo toca os 2 ataques e
        // cada toque sustenta até o próximo / até o fim do tempo.
        playbackLengthSteps: Math.max(12, timbauEventSpanSteps(next) * 3),
        sourceMode: "real",
        onStep: (previewIndex) => {
          if (scope === "private") setPrivatePreviewStep(previewIndex);
          else setPreviewStep(previewIndex);
          if (previewIndex < 0) previewStopRef.current = null;
        },
      }).then((stop) => { previewStopRef.current = stop; }).catch((error) => {
        setMessage(error instanceof Error ? error.message : "Não foi possível pré-ouvir o som do Timbau.");
        setError(true);
      });
    }
  }

  function updateTimbauCell(scope: "public" | "private", index: number) {
    const brush = scope === "private" ? privateTimbauBrush : publicTimbauBrush;
    if (brush !== null) {
      placeTimbauEvent(scope, index, brush);
      return;
    }
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master || index < 0 || index > 15) return;
    // Continuação de uma figura não começa outro toque.
    if (isTimbauContinuation(master, index)) return;
    const order = [0, TIMBAU_EVENT_OPEN, TIMBAU_EVENT_SLAP, TIMBAU_EVENT_GRAVE, TIMBAU_EVENT_TRIPLET_OPEN, TIMBAU_EVENT_TRIPLET_SLAP, TIMBAU_EVENT_TRIPLET_GRAVE, TIMBAU_EVENT_DOUBLE_OPEN, TIMBAU_EVENT_DOUBLE_SLAP, TIMBAU_EVENT_DOUBLE_GRAVE];
    const old = timbauCellEvent(master, index);
    let next = 0;
    if (order.includes(old)) {
      let nextPos = (order.indexOf(old) + 1) % order.length;
      // Pula figuras que não cabem neste passo (tercina no 16;
      // duplo nos passos 14–16).
      while (!timbauEventFitsAt(order[nextPos], index)) nextPos = (nextPos + 1) % order.length;
      next = order[nextPos];
    }
    placeTimbauEvent(scope, index, next);
  }

  /** Transpõe o painel colorido do Timbau para a pauta, fiel às
   *  figuras e aos sons, e já abre a aba da pauta. A pauta passa a
   *  soar no lugar da grade para não dobrar. */
  function transposeTimbauToStaff(scope: "public" | "private") {
    if (previewStopRef.current) stopArrangementPreview();
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master) return;
    const cells = Array.from({ length: 16 }, (_, index) => timbauCellEvent(master, index));
    const base = scope === "private" ? privateComposition : current?.composition;
    if (!base) return;
    const next = normalizeComposition({
      ...base,
      notes: Array(16).fill(""),
      durations: Array(16).fill(1),
      timbauStaff: timbauStaffFromGridCells(cells),
      trebleClef: "percussion",
    });
    if (scope === "private") replacePrivateComposition(next);
    else replacePublicComposition(next);
    setEditorTab("staff");
    setMessage("Grade do Timbau transposta pra pauta. Agora quem soa é a pauta; limpe a pauta para a grade voltar.");
    setError(false);
  }

  /** Painel de figuras + grade do Timbau (público ou privado). */
  function renderTimbauGrid(scope: "public" | "private") {
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master) return null;
    const brush = scope === "private" ? privateTimbauBrush : publicTimbauBrush;
    const setBrush = scope === "private" ? setPrivateTimbauBrush : setPublicTimbauBrush;
    const playingStep = scope === "private" ? privatePreviewStep : previewStep;
    return <>
      <TimbauPatternPanel
        gridId={`admin-${scope}-timbau`}
        selectedEvent={brush}
        onSelectEvent={setBrush}
        onPlaceEvent={(event, index) => placeTimbauEvent(scope, index, event)}
        onDragHover={(index) => setTimbauDragHover(index === null ? null : { scope, index })}
      />
      <div className="my-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => transposeTimbauToStaff(scope)} className="btn btn-sol !px-5 !py-2.5 text-sm font-extrabold" title="Converte o painel colorido em notação na pauta e abre a pauta">Transpor pra pauta</button>
        <TimbauSourceIndicator composition={scope === "private" ? privateComposition : current?.composition ?? normalizeComposition(EMPTY_COMPOSITION)} />
      </div>
      <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE} role="group" aria-label="Sequenciador de Timbau com 16 passos" data-timbau-grid={`admin-${scope}-timbau`}>
        {Array.from({ length: 16 }, (_, index) => {
          const event = timbauCellEvent(master, index);
          const continuationEvent = timbauContinuationEvent(master, index);
          const isContinuation = continuationEvent > 0;
          return <button
            key={index}
            type="button"
            data-timbau-step={index}
            onClick={() => { setSelectedStep(index); updateTimbauCell(scope, index); }}
            onDragOver={(dragEvent) => { dragEvent.preventDefault(); dragEvent.dataTransfer.dropEffect = "copy"; setTimbauDragHover({ scope, index }); }}
            onDragLeave={() => setTimbauDragHover((hover) => hover?.scope === scope && hover.index === index ? null : hover)}
            onDrop={(dragEvent) => { dragEvent.preventDefault(); setTimbauDragHover(null); const dropped = Number(dragEvent.dataTransfer.getData("application/x-bsp-timbau-event") || dragEvent.dataTransfer.getData("text/plain")); if (Number.isInteger(dropped)) placeTimbauEvent(scope, index, dropped); }}
            aria-disabled={isContinuation || undefined}
            aria-label={`Passo ${index + 1}: ${isContinuation ? (isTimbauDoubleEvent(continuationEvent) ? "continuação do duplo — sem som próprio" : "continuação da tercina — sem som próprio") : timbauCellGesture(event)}`}
            aria-pressed={event !== 0 && !isContinuation}
            className={`step-pad ${isContinuation ? `step-pad-accent opacity-60 ${index % 4 === 0 ? "step-pad-continuation-wrap" : ""}` : timbauCellClass(event, index)} ${playingStep === index ? "step-pad-playing" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""} ${timbauDragHover?.scope === scope && timbauDragHover.index === index ? "step-pad-drop" : ""}`}
          >
            <span className="step-pad-count">{index + 1}</span>
            <span className="step-pad-subdivision">{STEP_NAMES[index]}</span>
            {event > 0
              ? <TimbauPatternIcon event={event} className="timbau-cell-icon" />
              : <span className="step-pad-state" aria-hidden="true" />}
          </button>;
        })}
      </div>
    </>;
  }

  function clearTimbauEvents(scope: "public" | "private") {
    if (previewStopRef.current) stopArrangementPreview();
    const slots = scope === "private" ? privateSoundSlots : current?.soundSlots ?? [];
    const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
    if (!master) return;
    const update = (slot: SoundSlot) => slot.id === master.id
      ? { ...slot, timbauEvents: Array(48).fill(0), timbauDurations: Array(48).fill(0), pattern: Array(16).fill(0), scrapeSteps: Array(16).fill(0) }
      : slot;
    if (scope === "private") setPrivateSoundSlots((previous) => previous.map(update));
    else setItems((previous) => previous.map((item) => item.id !== selected ? item : { ...item, soundSlots: item.soundSlots.map(update) }));
  }

  function updatePrivateCell(index: number) {
    if (!privateCurrentSlot) return;
    if (previewStopRef.current) stopArrangementPreview();
    const value = privateCurrentSlot.pattern[index] ?? 0;
    const scrape = privateCurrentSlot.scrapeSteps?.[index] ?? 0;
    let next = 0;
    let nextScrape = 0;

    if (privateVoice === "guira") {
      if (index > 0 && (privateCurrentSlot.scrapeSteps?.[index - 1] ?? 0) > 0 && (privateCurrentSlot.pattern[index - 1] ?? 0) > 0) return;
      if (value === 0) next = 1;
      else if (value === 1 && scrape === 0 && index < 15) { next = 1; nextScrape = 2; }
      else next = 0;
    } else if (privateVoice === "timbau") {
      // Grade única do Timbau: painel de figuras ou ciclo, com pré-escuta.
      updateTimbauCell("private", index);
      return;
    } else {
      next = (value + 1) % 3;
    }

    const slotId = privateCurrentSlot.id;
    setPrivateSoundSlots((previous) => previous.map((slot) => slot.id !== slotId ? slot : {
      ...slot,
      pattern: slot.pattern.map((old, cell) => cell === index ? next : nextScrape > 0 && cell === index + 1 ? 0 : old),
      scrapeSteps: Array.from({ length: 16 }, (_, cell) => cell === index ? nextScrape : nextScrape > 0 && cell === index + 1 ? 0 : (slot.scrapeSteps?.[cell] ?? 0) > 0 && cell < 15 ? 2 : 0),
    }));

    if (next > 0) {
      const previewSlot: SoundSlot = {
        ...privateCurrentSlot,
        pattern: Array(16).fill(0),
        scrapeSteps: Array(16).fill(0),
      };
      previewSlot.pattern[0] = next;
      previewSlot.scrapeSteps[0] = nextScrape;
      void startMusicPreview({
        voice: privateVoice,
        soundSlots: [previewSlot],
        composition: normalizeComposition(EMPTY_COMPOSITION),
        bpm: 220,
        loop: false,
        playbackLengthSteps: 16,
        sourceMode: previewMode,
        onStep: (step) => { setPrivatePreviewStep(step); if (step < 0) previewStopRef.current = null; },
      }).then((stop) => { previewStopRef.current = stop; }).catch(() => undefined);
    }
  }

  function addPrivateSlot() {
    if (privateVoice === "voz" || privateVoice === "guira" || privateVoice === "timbau" || privateSoundSlots.length >= 10) return;
    const instrument = INSTRUMENTS.find((item) => item.id === privateVoice);
    if (!instrument) return;
    const used = new Set(privateSoundSlots.map((slot) => slot.id));
    let index = 1;
    while (used.has(`sound-${index}`)) index++;
    const fresh = createDefaultSoundSlot(instrument, index - 1);
    fresh.pattern = Array(16).fill(0);
    fresh.scrapeSteps = Array(16).fill(0);
    fresh.name = `Som ${index}`;
    setPrivateSoundSlots((previous) => [...previous, fresh]);
    setPrivateSelectedSlotId(fresh.id);
  }

  function removePrivateSlot() {
    if (!privateCurrentSlot || privateSoundSlots.length <= 1) return;
    if (privateVoice === "guira" && (privateCurrentSlot.id === "sound-1" || privateCurrentSlot.id === "sound-2")) return;
    if (privateVoice === "timbau" && (privateCurrentSlot.id === "sound-1" || privateCurrentSlot.id === "sound-2" || privateCurrentSlot.id === "sound-3")) return;
    const remaining = privateSoundSlots.filter((slot) => slot.id !== privateCurrentSlot.id);
    setPrivateSoundSlots(remaining);
    setPrivateSelectedSlotId(remaining[0]?.id ?? "");
  }

  function updatePrivateComposition<K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) {
    if (previewStopRef.current) stopArrangementPreview();
    setPrivateComposition((previous) => ({
      ...previous,
      [key]: previous[key].map((old, cell) => cell === index ? value : old),
    }));
  }

  function updateSlot(update: (slot: SoundSlot) => SoundSlot) {
    if (!currentSlot) return;
    if (previewStopRef.current) stopArrangementPreview();
    setItems((previous) => previous.map((item) => item.id !== selected ? item : {
      ...item,
      soundSlots: item.soundSlots.map((slot) => slot.id === currentSlot.id ? update(slot) : slot),
    }));
    setMessage("");
  }

  function updateSlotCell(index: number) {
    if (!currentSlot) return;
    const value = currentSlot.pattern[index] ?? 0;
    const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
    let next = 0;
    let nextScrape = 0;

    if (selected === "guira") {
      if (index > 0 && (currentSlot.scrapeSteps?.[index - 1] ?? 0) > 0 && (currentSlot.pattern[index - 1] ?? 0) > 0) return;
      if (value === 0) next = 1; // seco · 1 dos 16 passos
      else if (value === 1 && scrape === 0 && index < 15) { next = 1; nextScrape = 2; } // arrasto · 2 dos 16 passos
      else next = 0;
      updateSlot((slot) => ({
        ...slot,
        pattern: slot.pattern.map((old, cell) => cell === index ? next : nextScrape > 0 && cell === index + 1 ? 0 : old),
        scrapeSteps: Array.from({ length: 16 }, (_, cell) => cell === index ? nextScrape : nextScrape > 0 && cell === index + 1 ? 0 : (slot.scrapeSteps?.[cell] ?? 0) > 0 && cell < 15 ? 2 : 0),
      }));
    } else if (selected === "timbau") {
      // Grade única do Timbau: painel de figuras ou ciclo, com pré-escuta.
      updateTimbauCell("public", index);
      return;
    } else {
      next = (value + 1) % 3;
      updateSlot((slot) => ({ ...slot, pattern: slot.pattern.map((old, cell) => cell === index ? next : old) }));
    }

    if (next > 0) void previewCurrentSound(next as 1 | 2, nextScrape);
  }

  function updateComposition<K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) {
    if (previewStopRef.current) stopArrangementPreview();
    setItems((previous) => previous.map((item) => item.id !== selected ? item : {
      ...item,
      composition: { ...item.composition, [key]: item.composition[key].map((old, cell) => cell === index ? value : old) },
    }));
  }

  function addSlot() {
    if (!current || current.soundSlots.length >= 10 || selected === "guira" || selected === "timbau") return;
    const used = new Set(current.soundSlots.map((slot) => slot.id));
    let index = 1;
    while (used.has(`sound-${index}`)) index++;
    const instrument = INSTRUMENTS.find((item) => item.id === selected)!;
    const fresh = createDefaultSoundSlot(instrument, index - 1);
    fresh.pattern = Array(16).fill(0);
    fresh.name = `Som ${index}`;
    setItems((previous) => previous.map((item) => item.id === selected ? { ...item, soundSlots: [...item.soundSlots, fresh] } : item));
    setSelectedSlotId(fresh.id);
    setMessage("Novo tipo de som criado. Nomeie, escolha o timbre e salve.");
  }

  async function removeSlot() {
    if (!current || !currentSlot) return;
    if (selected === "guira" && (currentSlot.id === "sound-1" || currentSlot.id === "sound-2")) { setMessage("Os slots Seco e Arrastado são as fontes-base da Guira e não podem ser removidos."); return; }
    if (selected === "timbau" && (currentSlot.id === "sound-1" || currentSlot.id === "sound-2" || currentSlot.id === "sound-3")) { setMessage("Os 3 sons do Timbau (open, slap e grave) são as fontes-base da grade única e não podem ser removidos."); return; }
    const key = `${selected}:${currentSlot.id}`;
    samplePreviewCacheRef.current.delete(key);
    if (sampleNames[key]) {
      await fetch(`/api/music/${selected}/sounds/${currentSlot.id}/sample`, { method: "DELETE" });
      samplePreviewCacheRef.current.delete(key);
      setSampleNames((previous) => { const next = { ...previous }; delete next[key]; return next; });
    }
    const remaining = current.soundSlots.filter((slot) => slot.id !== currentSlot.id);
    setItems((previous) => previous.map((item) => item.id === selected ? { ...item, soundSlots: remaining } : item));
    setSelectedSlotId(remaining[0]?.id ?? "");
    setMessage("Tipo de som removido do editor. Salve para aplicar no simulador público.");
  }

  function resetSlot() {
    if (!current || !currentSlot) return;
    const instrument = INSTRUMENTS.find((item) => item.id === selected)!;
    const original = createDefaultSoundSlot(instrument, 0);
    updateSlot((slot) => ({ ...original, id: slot.id, name: slot.name }));
    setMessage("Timbre e células originais restaurados neste tipo de som. Salve para publicar.");
  }

  async function savePublic() {
    if (!current) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch("/api/music", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: current.id, soundSlots: current.soundSlots, composition: current.composition }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar o arranjo.");
      // Confirma a leitura pública após o PATCH; assim evitamos sinalizar sucesso com dados só no estado local.
      const verify = await fetch("/api/music", { cache: "no-store" });
      if (!verify.ok) throw new Error("O arranjo foi enviado, mas não consegui confirmar a leitura pública.");
      const verified = await verify.json() as ApiResponse;
      const published = verified.instruments?.[current.id];
      const instrumentDefinition = INSTRUMENTS.find((item) => item.id === current.id)!;
      const storedSlots = normalizeSoundSlots(published?.soundSlots, instrumentDefinition);
      const expectedSlots = normalizeSoundSlots(current.soundSlots, instrumentDefinition);
      const storedComposition = normalizeComposition(published?.composition);
      const expectedComposition = normalizeComposition(current.composition);
      if (!published || JSON.stringify(storedSlots) !== JSON.stringify(expectedSlots) || JSON.stringify(storedComposition) !== JSON.stringify(expectedComposition)) {
        throw new Error("O banco recebeu o envio, mas a leitura de conferência não corresponde ao arranjo. Atualize o estúdio e tente novamente.");
      }
      publicBaselineRef.current.set(current.id, JSON.stringify(current));
      publicRevisionRef.current += 1;
      const revision = `${current.id}:${publicRevisionRef.current}`;
      window.dispatchEvent(new CustomEvent("bsp:music-public-updated", { detail: { voice: current.id, revision } }));
      try { window.localStorage.setItem("bsp:music-public-updated", revision); } catch { /* armazenamento local pode estar bloqueado */ }
      try { const channel = new BroadcastChannel("bsp-music-public"); channel.postMessage({ voice: current.id, revision }); channel.close(); } catch { /* navegadores sem BroadcastChannel */ }
      setMessage(`Publicado e confirmado: ${current.name} agora está disponível em Sons & Inspirações (${data.soundCount} tipo(s) de som).`);
      setError(false);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao salvar."); setError(true); }
    finally { setSaving(false); }
  }

  async function previewCurrentSound(velocity: 1 | 2 = 1, scrapeSteps = 0) {
    if (!currentSlot) return;
    if (selected === "guira") {
      if (previewStopRef.current) stopArrangementPreview();
      const master = current.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot;
      const eventType = currentSlot.id === "sound-2" ? 2 : 1;
      const durationBeats = eventType === 2 ? 0.5 : 0.25; // fixo: 2 ou 1 dos 16 passos
      const events = Array(48).fill(0);
      const durations = Array(48).fill(0);
      events[0] = eventType;
      durations[0] = durationBeats;
      const previewSlots = current.soundSlots.map((slot) => slot.id === "sound-1"
        ? { ...slot, guiraEvents: events, guiraDurations: durations }
        : slot);
      try {
        const stop = await startMusicPreview({
          voice: "guira",
          soundSlots: previewSlots,
          composition: normalizeComposition(EMPTY_COMPOSITION),
          bpm: BPM_DEFAULT,
          loop: false,
          playbackLengthSteps: eventType === 2 ? 6 : 3,
          sourceMode: "real",
          onStep: (step) => { setPreviewStep(step); if (step < 0) previewStopRef.current = null; },
        });
        previewStopRef.current = stop;
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Não foi possível pré-escutar este som.");
        setError(true);
      }
      return;
    }
    if (selected === "timbau") {
      // "Ouvir prévia deste timbre": toca o evento do passo selecionado
      // na grade única (o botão fica ao lado da grade, não de um slot).
      if (previewStopRef.current) stopArrangementPreview();
      const master = current.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot;
      const event = timbauCellEvent(master, selectedStep);
      if (event <= 0) return;
      const events = Array(48).fill(0);
      const durations = Array(48).fill(0);
      events[0] = event;
      durations[0] = timbauEventDurationBeats(event);
      const previewSlots = current.soundSlots.map((slot) => slot.id === master.id
        ? { ...slot, timbauEvents: events, timbauDurations: durations }
        : slot);
      try {
        const stop = await startMusicPreview({
          voice: "timbau",
          soundSlots: previewSlots,
          composition: normalizeComposition(EMPTY_COMPOSITION),
          bpm: BPM_DEFAULT,
          loop: false,
          playbackLengthSteps: Math.max(12, timbauEventSpanSteps(event) * 3),
          sourceMode: "real",
          onStep: (step) => { setPreviewStep(step); if (step < 0) previewStopRef.current = null; },
        });
        previewStopRef.current = stop;
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Não foi possível pré-escutar este som.");
        setError(true);
      }
      return;
    }
    if (previewStopRef.current) stopArrangementPreview();
    const pattern = Array(16).fill(0);
    const scrapePattern = Array(16).fill(0);
    pattern[0] = velocity;
    scrapePattern[0] = scrapeSteps;
    const previewSlot: SoundSlot = {
      ...currentSlot,
      pattern,
      scrapeSteps: scrapePattern,
    };
    try {
      const stop = await startMusicPreview({
        voice: selected,
        soundSlots: [previewSlot],
        composition: normalizeComposition(EMPTY_COMPOSITION),
        bpm: BPM_DEFAULT,
        loop: false,
        playbackLengthSteps: Math.max(16, scrapeSteps + 2),
        sourceMode: previewMode,
        onStep: (step) => {
          setPreviewStep(step);
          if (step < 0) previewStopRef.current = null;
        },
      });
      previewStopRef.current = stop;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível pré-escutar este som.");
      setError(true);
    }
  }

  async function uploadSample(file?: File) {
    if (!file || !currentSlot) return;
    if (file.size > 5 * 1024 * 1024) { setMessage("O arquivo ultrapassa 5 MB. Use uma gravação curta e isolada."); setError(true); return; }
    const form = new FormData(); form.set("file", file);
    setUploading(true); setMessage("");
    try {
      const response = await fetch(`/api/music/${selected}/sounds/${currentSlot.id}/sample`, { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o áudio.");
      setSampleNames((previous) => ({ ...previous, [`${selected}:${currentSlot.id}`]: file.name }));
      samplePreviewCacheRef.current.delete(`${selected}:${currentSlot.id}`);
      updateSlot((slot) => ({ ...slot, source: "sample" }));
      setMessage(`Gravação “${file.name}” associada a ${currentSlot.name}. Salve a configuração para publicar.`);
      setError(false);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao enviar áudio."); setError(true); }
    finally { setUploading(false); }
  }

  async function removeSample() {
    if (!currentSlot) return;
    if (selected === "guira") {
      setMessage("As gravações seca e arrastada são as fontes-base da Guira e não podem ser removidas pelo editor.");
      setError(false);
      return;
    }
    if (isBundledBaseSlot(selected, currentSlot.id)) {
      setMessage("A gravação deste surdo é o som-base embarcado no site e não pode ser removida pelo editor.");
      setError(false);
      return;
    }
    setUploading(true); setMessage("");
    try {
      const response = await fetch(`/api/music/${selected}/sounds/${currentSlot.id}/sample`, { method: "DELETE" });
      if (!response.ok) throw new Error("Não foi possível remover a gravação.");
      setSampleNames((previous) => { const next = { ...previous }; delete next[`${selected}:${currentSlot.id}`]; return next; });
      samplePreviewCacheRef.current.delete(`${selected}:${currentSlot.id}`);
      updateSlot((slot) => ({ ...slot, source: "synth" }));
      setMessage("Gravação removida. Este tipo de som voltou à síntese eletrônica.");
      setError(false);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao remover áudio."); setError(true); }
    finally { setUploading(false); }
  }

  function copyPublicToPrivate() {
    const source = items.find((item) => item.id === privateVoice);
    const instrument = INSTRUMENTS.find((item) => item.id === privateVoice);
    const slots = source?.soundSlots.length
      ? source.soundSlots.map((slot) => ({
          ...slot,
          pattern: [...slot.pattern],
          scrapeSteps: [...slot.scrapeSteps],
          guiraEvents: slot.guiraEvents ? [...slot.guiraEvents] : undefined,
          guiraDurations: slot.guiraDurations ? [...slot.guiraDurations] : undefined,
          timbauEvents: slot.timbauEvents ? [...slot.timbauEvents] : undefined,
          timbauDurations: slot.timbauDurations ? [...slot.timbauDurations] : undefined,
          synth: { ...slot.synth },
          samplePlayback: { ...slot.samplePlayback },
        }))
      : privateVoice === "voz" || !instrument ? [] : [createDefaultSoundSlot(instrument)];
    setPrivateSoundSlots(slots);
    setPrivateSelectedSlotId(slots[0]?.id ?? "");
    setPrivateComposition(normalizeComposition(source?.composition ?? EMPTY_COMPOSITION));
    setMessage(`Configuração completa de ${source?.name ?? privateVoice} copiada para o rascunho privado: ${slots.length} tipo(s) de som e composição. Você pode alterá-la sem afetar o site público.`);
  }

  async function sendPrivate() {
    const recipients = recipientIds.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
    setSending(true); setMessage("");
    try {
      const response = await fetch("/api/music/assignments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: privateTitle, instrument: privateVoice, recipientMemberIds: recipients, audience: privateAudience,
          description: privateDescription,
          bpm: privateBpm,
          pattern: privateSoundSlots[0]?.pattern ?? INSTRUMENTS.find((item) => item.id === privateVoice)?.pattern ?? Array(16).fill(0),
          soundSlots: privateSoundSlots,
          composition: privateComposition,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o estudo.");
      setMessage(`Estudo enviado para ${data.created} destinatário(s) do grupo ${privateAudience === "oficina" ? "Oficina BSP" : "Profissional"}. Ele não aparece no simulador público.`);
      setRecipientIds(""); setError(false); await refreshAssignments();
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao enviar o estudo."); setError(true); }
    finally { setSending(false); }
  }

  async function deleteAssignment(id: number) {
    const response = await fetch(`/api/music/assignments/${id}`, { method: "DELETE" });
    if (response.ok) setAssignments((previous) => previous.filter((assignment) => assignment.id !== id));
    else { setMessage("Não foi possível excluir este envio."); setError(true); }
  }


  function replacePublicComposition(next: InstrumentComposition) {
    if (previewStopRef.current) stopArrangementPreview();
    setItems((previous) => previous.map((item) => item.id === selected ? { ...item, composition: next } : item));
  }

  function replacePrivateComposition(next: InstrumentComposition) {
    if (previewStopRef.current) stopArrangementPreview();
    setPrivateComposition(next);
  }

  function applyChordTo(composition: InstrumentComposition, replace: (next: InstrumentComposition) => void) {
    return (step: number, symbol: string, voicing: string[]) => {
      const voicings = compositionVoicings(composition);
      replace({
        ...composition,
        chords: composition.chords.map((old, cell) => cell === step ? symbol : old),
        chordVoicings: voicings.map((old, cell) => cell === step ? voicing : old),
      });
    };
  }

  function selectPrivateVoice(voice: Voice) {
    setPrivateVoice(voice);
    const chosen = items.find((item) => item.id === voice);
    const definition = INSTRUMENTS.find((item) => item.id === voice);
    const sourceSlots = chosen?.soundSlots?.length
      ? chosen.soundSlots
      : !definition || voice === "voz" ? [] : normalizeSoundSlots(undefined, definition);
    const copiedSlots = sourceSlots.map((slot) => ({
      ...slot,
      pattern: [...slot.pattern],
      scrapeSteps: [...slot.scrapeSteps],
      synth: { ...slot.synth },
      samplePlayback: { ...slot.samplePlayback },
      guiraEvents: slot.guiraEvents ? [...slot.guiraEvents] : undefined,
      guiraDurations: slot.guiraDurations ? [...slot.guiraDurations] : undefined,
      timbauEvents: slot.timbauEvents ? [...slot.timbauEvents] : undefined,
      timbauDurations: slot.timbauDurations ? [...slot.timbauDurations] : undefined,
    }));
    setPrivateSoundSlots(copiedSlots);
    setPrivateSelectedSlotId(copiedSlots[0]?.id ?? "");
    setPrivateComposition(normalizeComposition(chosen?.composition ?? EMPTY_COMPOSITION));
  }

  if (!current) return null;
  const hasSample = Boolean(currentSlot && sampleNames[`${selected}:${currentSlot.id}`]);

  const publicMelodic = isString || isWind;
  const privateMelodic = privateVoice === "baixo" || privateVoice === "guitarra" || privateVoice === "metais";
  const centerMelodic = tab === "private" ? privateMelodic : publicMelodic;
  const centerVoice = tab === "private" ? privateVoice : selected;
  const editorTabs = [
    { key: "grade" as const, label: "Grade · 16 passos" },
    ...(centerMelodic || centerVoice === "timbau" ? [{ key: "staff" as const, label: "Pauta" }] : []),
    ...(centerVoice === "baixo" || centerVoice === "guitarra" ? [{ key: "chords" as const, label: "Acordes" }] : []),
    ...(centerVoice === "guitarra" ? [{ key: "guitarBase" as const, label: "Batida base" }] : []),
  ];
  const visibleTab = editorTabs.some((item) => item.key === editorTab) ? editorTab : "grade";
  const tabBar = (
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Modo de edição">
      {editorTabs.map((item) => <button key={item.key} type="button" role="tab" aria-selected={visibleTab === item.key} onClick={() => setEditorTab(item.key)} className={`studio-tab rounded-full px-4 py-2 text-sm font-bold ${visibleTab === item.key ? "bg-lago text-creme" : "bg-areia text-tinta"}`}>{item.label}</button>)}
    </div>
  );

  return (
    <section className="studio-scope min-w-0 rounded-[2rem] bg-white p-3 shadow-sm ring-1 ring-tinta/10 sm:p-6" aria-labelledby="music-admin-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="chip bg-sol-100 text-sol-700">Área restrita · administrador</span>
          <h2 id="music-admin-title" className="font-display mt-1 text-3xl text-lago">Estúdio musical BSP</h2>
          <p className="text-xs text-tinta/65">Timbres, batidas, melodias e exercícios. Publicado vai ao simulador; estudo privado só para os integrantes escolhidos.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Áreas do estúdio">
          <button type="button" role="tab" aria-selected={tab === "public"} onClick={() => setTab("public")} className={`studio-tab rounded-full px-4 py-2.5 text-sm font-bold ${tab === "public" ? "bg-lago text-creme" : "bg-areia text-tinta"}`}>Instrumentos públicos</button>
          <button type="button" role="tab" aria-selected={tab === "private"} onClick={() => setTab("private")} className={`studio-tab rounded-full px-4 py-2.5 text-sm font-bold ${tab === "private" ? "bg-lago text-creme" : "bg-areia text-tinta"}`}>Enviar estudo privado</button>
          <button type="button" role="tab" aria-selected={tab === "composition"} onClick={() => setTab("composition")} className={`studio-tab rounded-full px-4 py-2.5 text-sm font-bold ${tab === "composition" ? "bg-lago text-creme" : "bg-areia text-tinta"}`}>Compor música inteira</button>
          <button type="button" onClick={() => void refresh()} className="btn btn-creme" disabled={loading} title="Recarregar sons e entregas salvos"><RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Atualizar</button>
        </div>
      </div>

      {tab !== "composition" && (
        <div id="studio-admin-transport" className="studio-transport mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl bg-tinta p-3 text-creme shadow-lg" aria-label="Transporte">
          {tab === "public" ? <>
            <button type="button" onClick={() => void previewPublicArrangement()} className="btn btn-sol" aria-label={previewStep >= 0 ? "Parar a prévia" : `Pré-ouvir o arranjo de ${current.name}`}>{previewStep >= 0 ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Pré-ouvir arranjo</>)}</button>
            <span className="text-xs font-bold text-creme/80">{current.name} · {BPM_DEFAULT} BPM{previewStep >= 0 ? ` · passo ${previewStep + 1}/16` : ""}</span>
            <label className="text-[11px] font-bold text-creme/75">Áudio da prévia
              <select aria-label="Fonte do áudio da prévia" className="ml-2 max-w-full rounded-full bg-creme px-3 py-1.5 text-xs font-bold text-tinta" disabled={selected === "guira"} value={selected === "guira" ? "real" : previewMode} onChange={(event) => setPreviewMode(event.target.value as "synth" | "real" | "experimental")}><option value="synth">Sintético</option><option value="real">Instrumento real</option><option value="experimental">Experimentais</option></select>{previewMode === "experimental" && <span className="ml-2 text-[11px] font-bold text-sol-700">Som experimental — provisório</span>}
            </label>
            <span className="flex-1" />
            <button type="button" onClick={toggleInspector} aria-pressed={inspectorOpen} className="btn btn-creme" title="Mostrar ou esconder o inspetor lateral">{inspectorOpen ? "Esconder inspetor" : "Mostrar inspetor"}</button>
            <button type="button" onClick={() => void savePublic()} disabled={saving || loading} className="btn btn-sol">{saving ? "Salvando…" : "Salvar e publicar"}</button>
          </> : <>
            <button type="button" onClick={() => void previewPrivateArrangement()} className="btn btn-sol" aria-label={privatePreviewStep >= 0 ? "Parar a prévia do estudo" : "Pré-ouvir o estudo privado"}>{privatePreviewStep >= 0 ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Pré-ouvir estudo</>)}</button>
            <label className="w-full text-[11px] font-bold text-creme/75 sm:w-40">Andamento · {privateBpm} BPM
              <input className="mt-1 w-full accent-[#F9834E]" type="range" min="40" max="220" value={privateBpm} onChange={(event) => setPrivateBpm(Number(event.target.value))} aria-label="Andamento do estudo em BPM" />
            </label>
            <label className="text-[11px] font-bold text-creme/75">Áudio
              <select aria-label="Fonte de áudio do estudo privado" className="ml-2 max-w-full rounded-full bg-creme px-3 py-1.5 text-xs font-bold text-tinta" disabled={privateVoice === "guira"} value={privateVoice === "guira" ? "real" : previewMode} onChange={(event) => setPreviewMode(event.target.value as "synth" | "real" | "experimental")}><option value="synth">Sintético</option><option value="real">Real</option><option value="experimental">Experimentais</option></select>{previewMode === "experimental" && <span className="ml-2 text-[11px] font-bold text-sol-700">Som experimental — provisório</span>}
            </label>
            <span className="flex-1" />
            <button type="button" onClick={toggleInspector} aria-pressed={inspectorOpen} className="btn btn-creme" title="Mostrar ou esconder o inspetor lateral">{inspectorOpen ? "Esconder inspetor" : "Mostrar inspetor"}</button>
            <button type="button" onClick={() => void sendPrivate()} disabled={sending} className="btn btn-sol">{sending ? "Enviando…" : "Enviar estudo privado"}</button>
          </>}
        </div>
      )}

      {draftNotice && <p className="mt-3 rounded-2xl bg-lago-100 p-3 text-sm font-semibold text-lago-700" role="status">Rascunho local restaurado deste aparelho. Editar não envia nada ao servidor; publicar/enviar continua nos botões próprios.</p>}
        {message && <p role={error ? "alert" : "status"} className={`mt-3 break-words rounded-2xl p-3 text-sm font-semibold ${error ? "bg-sol-100 text-sol-700" : "bg-lago-100 text-lago-700"}`}>{message}</p>}

      {tab === "composition" ? (
        <MusicCompositionStudio instruments={items} />
      ) : tab === "public" ? (
        <>
        <div className="mt-4 rounded-3xl border border-tinta/10 bg-white p-3 sm:hidden">
          <label className="min-w-0 text-[11px] font-bold text-tinta/65">Instrumento
            <select className="input mt-1" value={selected} onChange={(event) => { const id = event.target.value as Voice; setSelected(id); const next = items.find((item) => item.id === id); setSelectedSlotId(next?.soundSlots[0]?.id ?? ""); setMessage(""); }} aria-label="Instrumento público">
              {items.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.name}</option>)}
            </select>
          </label>
        </div>
        <div className={`studio-grid mt-4 ${inspectorOpen ? "" : "studio-grid-no-inspector"}`}>
          <aside className="studio-rail min-w-0" aria-label="Instrumentos">
            <div className="rounded-3xl border border-tinta/10 bg-areia/50 p-3">
              <h3 className="font-display text-lg text-lago">Instrumentos</h3>
              <div className="studio-rail-list mt-2">
                {items.map((instrument) => <button key={instrument.id} type="button" aria-pressed={selected === instrument.id} onClick={() => { setSelected(instrument.id); setSelectedSlotId(instrument.soundSlots[0]?.id ?? ""); setMessage(""); }} className={`studio-rail-item shrink-0 rounded-2xl border p-2.5 text-left lg:shrink ${selected === instrument.id ? "border-lago bg-lago text-creme" : "border-tinta/10 bg-white text-tinta"}`}>
                  <span className="block truncate text-sm font-bold">{instrument.name}</span>
                  <span className={`block text-[11px] ${selected === instrument.id ? "text-creme/75" : "text-tinta/55"}`}>{instrument.family} · {instrument.soundSlots.length} som(ns)</span>
                </button>)}
              </div>
              <label htmlFor="music-instrument" className="field-label mt-3">Ou escolha na lista</label>
              <select id="music-instrument" className="input" value={selected} onChange={(event) => {
                const id = event.target.value as Voice; setSelected(id);
                const next = items.find((item) => item.id === id); setSelectedSlotId(next?.soundSlots[0]?.id ?? ""); setMessage("");
              }}>
                {items.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.name}</option>)}
              </select>
            </div>
          </aside>

          <main className="min-w-0 rounded-3xl border border-tinta/10 bg-white p-3 sm:p-4" aria-label={`Editor de ${current.name}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="font-display text-2xl text-lago">{current.name}</h3><p className="text-xs text-tinta/60">{currentSlot ? `Som: ${currentSlot.name}` : "Sem tipo de som"} · passo selecionado: {selectedStep + 1}</p></div>
              {tabBar}
            </div>

            {visibleTab === "grade" && <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-tinta">Batida · 16 passos</h4>
                {currentSlot && <button type="button" onClick={() => {
                  if (selected === "guira") { clearGuiraEvents("public"); return; }
                  if (selected === "timbau") { clearTimbauEvents("public"); return; }
                  const instrument = INSTRUMENTS.find((item) => item.id === selected)!;
                  updateSlot((slot) => ({ ...slot, pattern: slot.id === "sound-1" ? [...instrument.pattern] : Array(16).fill(0) }));
                }} className="text-sm font-semibold text-lago underline">Restaurar batida inicial</button>}
              </div>
              {currentSlot ? <>
                <div className="mt-3 w-full min-w-0 rounded-2xl border border-lago/10 bg-areia/55 p-3 sm:p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-lago">Sequenciador · 4 tempos</span>
                    <span className="rounded-full bg-white/80 px-3 py-1 text-[10px] font-bold text-tinta/60">16 semicolcheias · toque para alternar e ouvir</span>
                  </div>
                  {selected === "guira" ? (() => { const master = current.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot; return <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE} role="group" aria-label="Sequenciador de Guira com 16 passos">{Array.from({ length: 16 }, (_, index) => { const value = master.guiraEvents?.[index * 3] ?? 0; const prevValue = index > 0 ? master.guiraEvents?.[(index - 1) * 3] ?? 0 : 0; const isContinuation = prevValue === 2 || prevValue === 3; return <button key={index} type="button" onClick={() => { setSelectedStep(index); updateGuiraCell("public", index); }} disabled={isContinuation} aria-label={`Passo ${index + 1}: ${value === 2 ? "arrasto de 2 dos 16 tempos" : value === 3 ? "tercina de 3 secos em 2 dos 16 tempos" : value === 1 ? "seco de 1 dos 16 tempos" : isContinuation ? (prevValue === 3 ? "continuação da tercina, sem som próprio" : "continuação do arrasto, sem som próprio") : "silêncio"}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? `step-pad-accent ring-2 ring-sol ${index % 4 === 3 ? "step-pad-drag-wrap" : ""}` : value === 3 ? `step-pad-on ring-2 ring-sol ${index % 4 === 3 ? "step-pad-drag-wrap" : ""}` : isContinuation ? `step-pad-accent opacity-60 ${index % 4 === 0 ? "step-pad-continuation-wrap" : ""}` : value === 1 ? "step-pad-on" : "step-pad-off"} ${previewStep === index ? "step-pad-playing" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>; })}</div>; })() : selected === "timbau" ? renderTimbauGrid("public") : <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE} role="group" aria-label="Sequenciador em duas fileiras horizontais de oito passos">{currentSlot.pattern.map((value, index) => { const gesture = value === 0 ? "silêncio" : value === 2 ? "acento" : "toque normal"; return <button key={index} type="button" onClick={() => { setSelectedStep(index); updateSlotCell(index); }} aria-label={`Passo ${index + 1}: ${gesture}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${previewStep === index ? "step-pad-playing" : ""} ${beatStartsFor(current.composition.timeSignature ?? "4/4").includes(index) ? "step-pad-beat" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>; })}</div>}
                  {selected === "guira" ? <div className="mt-4 rounded-xl bg-white/80 p-3"><p className="text-xs font-extrabold text-lago">Guira · 3 toques</p><p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Clique para alternar: silêncio, seco, arrasto e tercina. O seco ocupa 1 dos 16 tempos; o arrasto ocupa 2 dos 16 tempos e a tercina toca 3 secos em 2 tempos, e o tempo seguinte fica como continuação, sem som próprio. No passo 16 só cabe o seco.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Seco · 1 tempo</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Arrasto · 2 tempos</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · 3 secos em 2 tempos</span></div></div> : selected === "timbau" ? <div className="mt-4 rounded-xl bg-white/80 p-3"><p className="text-xs font-extrabold text-lago">Timbau · 27 tipos de som</p><p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Escolha a figura no painel Tipos de som: arraste para um passo ou toque na figura e depois nos passos para pintar; a borracha apaga a figura inteira. O simples ocupa 1 passo, as tercinas (cheia, com pausa na 1ª, 2ª ou 3ª nota, ou soando só uma nota) ocupam 2 passos e o duplo ocupa um tempo inteiro (4 passos, 2 toques espaçados); os passos seguintes da figura ficam como continuação, sem som próprio. A tercina não cabe no passo 16 e o duplo só cabe começando até o passo 13. Sem pincel, clicar alterna pelos 9 toques originais.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Open</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Slap</span><span className="text-[#123F57]"><span className="step-pad-grave mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]" />Grave</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · figura em 2 passos</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Duplo · um tempo inteiro (4 passos)</span></div></div> : <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Toque normal</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Acento</span><span className="text-tinta/45">Toque em uma célula para ouvir o timbre.</span></div>}
                </div>
              </> : <p className="mt-4 rounded-2xl bg-areia p-5 text-sm text-tinta/70">Adicione um tipo de som no inspetor para começar a montar a batida.</p>}
              {(isString) && <div className="mt-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-tinta/50">Acordes</p>
                <div className="studio-chord-track mt-1" role="group" aria-label="Acordes alinhados aos 16 passos">
                  {current.composition.chords.map((chord, index) => <button key={index} type="button" onClick={() => { setSelectedStep(index); setEditorTab("chords"); }} aria-label={`Passo ${index + 1}${chord ? `: acorde ${chord}` : ": sem acorde"}. Abrir o montador de acordes`} className={`studio-chord-cell ${selectedStep === index ? "studio-chord-cell-selected" : ""} ${previewStep === index ? "studio-chord-cell-playing" : ""} ${beatStartsFor(current.composition.timeSignature ?? "4/4").includes(index) ? "studio-chord-cell-beat" : ""}`}><span className="studio-chord-step">{STEP_NAMES[index]}</span><span className="studio-chord-symbol">{chord || "—"}</span></button>)}
                </div>
              </div>}
            </div>}

            {visibleTab !== "grade" && (publicMelodic || selected === "timbau") && (
              <CompositionEditor key={selected} instrument={selected} composition={current.composition} onChange={updateComposition} onReplaceComposition={replacePublicComposition} onApplyChord={(step, symbol, voicing) => applyChordTo(current.composition, replacePublicComposition)(step, symbol, voicing)} onPreview={() => void previewPublicArrangement()} previewing={previewStep >= 0} currentStep={previewStep} selectedStep={selectedStep} onSelectStep={setSelectedStep} section={visibleTab as "staff" | "chords" | "guitarBase"} gridPattern={currentSlot?.pattern ?? null} gridScrapeSteps={currentSlot?.scrapeSteps ?? null} onImportGridOverride={selected === "timbau" ? () => transposeTimbauToStaff("public") : undefined} onMeta={(patch) => replacePublicComposition(normalizeComposition({ ...current.composition, ...patch }))} />
            )}
          </main>

          {inspectorOpen && <aside className="studio-inspector min-w-0 space-y-4" aria-label="Inspetor do instrumento">
            <div className="rounded-3xl border border-lago/20 bg-white p-4">
              <p className="text-sm font-bold text-lago">Biblioteca de percussão real · CC0</p>
              <p className="mt-1 text-xs leading-relaxed text-tinta/65">Importa gravações livres de surdo, dobra e martelo (com afinação), repinique, caixa, ganzá/chocalho e agogô para o banco do estúdio. Sons e padrões personalizados são preservados. O timbau baiano toca as 3 gravações reais do Felipe (open, slap e grave).</p>
              <button type="button" onClick={() => void importCc0Kit()} disabled={importingKit || loading} className="btn btn-sol mt-3 disabled:cursor-wait disabled:opacity-60">{importingKit ? "Importando gravações…" : "Importar bateria real"}</button>
            </div>

            <div className="rounded-3xl bg-areia p-4">
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-wider text-lago">Tipos de som</p><p className="mt-1 text-sm text-tinta/70">{current.soundSlots.length} de 10 atribuídos</p></div>
                <button type="button" onClick={addSlot} disabled={current.soundSlots.length >= 10 || selected === "guira" || selected === "timbau"} className="btn btn-sol">＋ Novo som</button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {current.soundSlots.map((slot) => <button key={slot.id} type="button" aria-pressed={currentSlot?.id === slot.id} onClick={() => setSelectedSlotId(slot.id)} className={`rounded-full px-4 py-2 text-sm font-bold ${currentSlot?.id === slot.id ? "bg-lago text-creme" : "bg-white text-tinta ring-1 ring-tinta/10"}`}>{slot.name}</button>)}
                {!current.soundSlots.length && <p className="text-sm text-tinta/60">Nenhum som criado. Use “Novo som” para começar.</p>}
              </div>
            </div>

            {currentSlot && <div className="space-y-3 rounded-3xl border border-tinta/10 p-4">
              <label className="field-label" htmlFor="sound-name">Nome deste som</label>
              <input id="sound-name" className="input" value={currentSlot.name} maxLength={36} onChange={(event) => updateSlot((slot) => ({ ...slot, name: event.target.value }))} placeholder="Ex.: Slap, Open, Tapa" />
              <label className="field-label" htmlFor="sound-source">Fonte do som</label>
              <select id="sound-source" className="input" disabled={isBundledBaseSlot(selected, currentSlot.id)} value={currentSlot.source} onChange={(event) => updateSlot((slot) => ({ ...slot, source: event.target.value as "synth" | "sample" }))}>
                <option value="synth">Sintético · timbre configurável</option><option value="sample">Gravação real · arquivo enviado</option>
              </select>
              {currentSlot.source === "sample" ? <div className="rounded-xl bg-areia p-3">
                <p className="break-words text-sm font-semibold text-tinta">{hasSample ? sampleNames[`${selected}:${currentSlot.id}`] : "Ainda não há gravação neste tipo de som."}</p>
                {hasSample && <audio key={`${selected}-${currentSlot.id}-${sampleNames[`${selected}:${currentSlot.id}`]}`} controls preload="none" className="mt-2 w-full max-w-full min-w-0" src={`/api/music/${selected}/sounds/${currentSlot.id}/sample`} />}
                {hasSample && <div className="mt-4 grid gap-4 rounded-xl bg-white p-3">
                  <label className="text-xs font-bold text-tinta/75">Pitch · {currentSlot.samplePlayback.pitchSemitones > 0 ? "+" : ""}{currentSlot.samplePlayback.pitchSemitones} semitons
                    <input className="mt-2 w-full accent-[#28799F]" type="range" min="-24" max="24" step="1" value={currentSlot.samplePlayback.pitchSemitones} onChange={(event) => updateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: Number(event.target.value) } }))} />
                    <span className="mt-1 block font-normal text-tinta/50">−2 oitavas a +2 oitavas, pela velocidade de reprodução.</span>
                  </label>
                  {!isBundledBaseSlot(selected, currentSlot.id) && <label className="text-xs font-bold text-tinta/75">Duração {currentSlot.samplePlayback.durationSeconds === 0 ? "· original" : `· ${currentSlot.samplePlayback.durationSeconds.toFixed(2)} s`}
                    <input className="mt-2 w-full accent-[#28799F]" type="range" min="0" max="4" step="0.05" value={currentSlot.samplePlayback.durationSeconds} onChange={(event) => updateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, durationSeconds: Number(event.target.value) } }))} />
                    <span className="mt-1 block font-normal text-tinta/50">0 = tocar a gravação até o fim</span>
                  </label>}
                </div>}
                <input aria-label="Enviar gravação de áudio" className="mt-3 block w-full max-w-full min-w-0 text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-lago file:px-3 file:py-2 file:font-semibold file:text-creme" type="file" accept="audio/*,.wav,.mp3,.ogg,.webm,.m4a,.aac,.flac,.aiff" disabled={uploading} onChange={(event) => void uploadSample(event.target.files?.[0])} />
                <p className="mt-2 text-xs text-tinta/60">WAV, MP3, OGG, WebM, M4A/AAC, FLAC ou AIFF · até 5 MB por tipo de som.</p>
                {hasSample && <button type="button" onClick={() => void removeSample()} disabled={uploading} className="mt-2 text-sm font-bold text-sol-700 underline">Remover esta gravação</button>}
              </div> : <div className="rounded-xl bg-areia p-3">
                <p className="text-sm font-semibold text-lago">Desenhe o timbre sintético</p>
                <div className="mt-3 grid gap-3">
                  <label className="text-xs font-bold text-tinta/70">Forma de onda
                    <select className="input mt-1" value={currentSlot.synth.waveform} onChange={(event) => updateSlot((slot) => ({ ...slot, synth: { ...slot.synth, waveform: event.target.value as SynthWaveform } }))}>
                      <option value="sine">Senoidal · suave</option><option value="triangle">Triangular · arredondado</option><option value="sawtooth">Dente de serra · brilhante</option><option value="square">Quadrada · agressiva</option>
                    </select>
                  </label>
                  <label className="text-xs font-bold text-tinta/70">Afinação base · {currentSlot.synth.pitch} Hz
                    <input className="mt-3 w-full accent-[#28799F]" type="range" min="35" max="1800" step="5" value={currentSlot.synth.pitch} onChange={(event) => updateSlot((slot) => ({ ...slot, synth: { ...slot.synth, pitch: Number(event.target.value) } }))} />
                  </label>
                  <label className="text-xs font-bold text-tinta/70">Duração · {currentSlot.synth.decay.toFixed(2)} s
                    <input className="mt-3 w-full accent-[#28799F]" type="range" min="0.04" max="2" step="0.02" value={currentSlot.synth.decay} onChange={(event) => updateSlot((slot) => ({ ...slot, synth: { ...slot.synth, decay: Number(event.target.value) } }))} />
                  </label>
                  <label className="text-xs font-bold text-tinta/70">Filtro · {currentSlot.synth.filterHz} Hz
                    <input className="mt-3 w-full accent-[#28799F]" type="range" min="80" max="12000" step="20" value={currentSlot.synth.filterHz} onChange={(event) => updateSlot((slot) => ({ ...slot, synth: { ...slot.synth, filterHz: Number(event.target.value) } }))} />
                  </label>
                  <label className="text-xs font-bold text-tinta/70">Ruído/ataque · {currentSlot.synth.noise}%
                    <input className="mt-3 w-full accent-[#28799F]" type="range" min="0" max="100" step="1" value={currentSlot.synth.noise} onChange={(event) => updateSlot((slot) => ({ ...slot, synth: { ...slot.synth, noise: Number(event.target.value) } }))} />
                  </label>
                </div>
              </div>}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void previewCurrentSound()} className="btn btn-creme"><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir prévia deste timbre</button>
                <button type="button" onClick={resetSlot} className="text-xs font-bold text-lago underline">Restaurar timbre original</button>
                <button type="button" onClick={() => void removeSlot()} className="text-xs font-bold text-sol-700 underline">Excluir este tipo de som</button>
              </div>
            </div>}

            {publicMelodic && <div className="rounded-3xl border border-tinta/10 p-4">
              <h4 className="font-display text-lg text-lago">Tonalidade e transposição</h4>
              <div className="mt-2">
                <KeyTransposeControls
                  keySignature={compositionKeySignature(current.composition)}
                  onKeySignatureChange={(value) => replacePublicComposition({ ...current.composition, keySignature: value })}
                  onTranspose={(semitones) => replacePublicComposition(transposeComposition(current.composition, semitones))}
                  transposeLabel={`Transpor ${current.name}`}
                />
              </div>
            </div>}
            <p className="text-xs text-tinta/55">“Salvar e publicar” no transporte aplica as alterações para todos os visitantes.</p>
          </aside>}
        </div>
        </>
      ) : (
        <>
        <div className="mt-4 rounded-3xl border border-tinta/10 bg-white p-3 sm:hidden">
          <label className="min-w-0 text-[11px] font-bold text-tinta/65">Instrumento do estudo
            <select className="input mt-1" value={privateVoice} onChange={(event) => selectPrivateVoice(event.target.value as Voice)} aria-label="Instrumento do estudo privado">
              {INSTRUMENTS.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.name}</option>)}
            </select>
          </label>
        </div>
        <div className={`studio-grid mt-4 ${inspectorOpen ? "" : "studio-grid-no-inspector"}`}>
          <aside className="studio-rail min-w-0" aria-label="Instrumentos do estudo">
            <div className="rounded-3xl border border-tinta/10 bg-areia/50 p-3">
              <h3 className="font-display text-lg text-lago">Instrumento do estudo</h3>
              <p className="text-[11px] text-tinta/55">Trocar de instrumento copia a configuração pública dele para o rascunho.</p>
              <div className="studio-rail-list mt-2">
                {INSTRUMENTS.map((instrument) => <button key={instrument.id} type="button" aria-pressed={privateVoice === instrument.id} onClick={() => selectPrivateVoice(instrument.id)} className={`studio-rail-item shrink-0 rounded-2xl border p-2.5 text-left lg:shrink ${privateVoice === instrument.id ? "border-lago bg-lago text-creme" : "border-tinta/10 bg-white text-tinta"}`}>
                  <span className="block truncate text-sm font-bold">{instrument.name}</span>
                  <span className={`block text-[11px] ${privateVoice === instrument.id ? "text-creme/75" : "text-tinta/55"}`}>{instrument.family}</span>
                </button>)}
              </div>
              <label className="field-label mt-3" htmlFor="private-instrument">Ou escolha na lista</label>
              <select id="private-instrument" className="input" value={privateVoice} onChange={(event) => selectPrivateVoice(event.target.value as Voice)}>
                {INSTRUMENTS.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.name}</option>)}
              </select>
              <div className="mt-3 grid gap-2">
                <button type="button" onClick={copyPublicToPrivate} className="btn btn-creme">Copiar arranjo público deste instrumento</button>
                <button type="button" onClick={() => privateVoice === "guira" ? clearGuiraEvents("private") : privateVoice === "timbau" ? clearTimbauEvents("private") : updatePrivateSlot((slot) => ({ ...slot, pattern: Array(16).fill(0), scrapeSteps: Array(16).fill(0) }))} disabled={!privateCurrentSlot} className="btn btn-creme">Limpar células deste som</button>
              </div>
            </div>
          </aside>

          <main className="min-w-0 rounded-3xl border border-tinta/10 bg-white p-3 sm:p-4" aria-label="Editor do estudo privado">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="font-display text-2xl text-lago">Montar estudo para integrantes</h3><p className="text-xs text-tinta/60">Versão específica de um instrumento, só para alunos ou músicos escolhidos · passo {selectedStep + 1}</p></div>
              {tabBar}
            </div>

            {visibleTab === "grade" && <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h4 className="font-bold text-lago">{privateCurrentSlot ? `Batida privada · ${privateCurrentSlot.name}` : "Estudo vocal"} · 16 passos</h4>
                <p className="text-xs text-tinta/60">{privateVoice === "guira" ? "Silêncio → seco (1 dos 16 tempos) → arrasto (2 dos 16 tempos) → silêncio." : privateVoice === "timbau" ? "Arraste uma figura do painel para um tempo, ou toque nela e pinte os tempos." : "Duas fileiras de oito passos. Clique para alternar entre silêncio, toque e acento."}</p></div>
                <span className="rounded-full bg-areia px-3 py-1 text-xs font-bold text-lago">{privateBpm} BPM</span>
              </div>
              <div className="mt-3 rounded-2xl border border-lago/10 bg-areia/55 p-3 sm:p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-lago">Prévia do estudo · 4 tempos</span><button type="button" onClick={() => void previewPrivateArrangement()} className="rounded-full bg-lago px-3 py-1.5 text-[11px] font-bold text-white">{privatePreviewStep >= 0 ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir batida + melodia</>)}</button></div>
                {privateCurrentSlot ? (privateVoice === "guira" ? (() => { const master = privateSoundSlots.find((slot) => slot.id === "sound-1") ?? privateCurrentSlot; return <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE} role="group" aria-label="Sequenciador de Guira com 16 passos">{Array.from({ length: 16 }, (_, index) => { const value = master.guiraEvents?.[index * 3] ?? 0; const prevValue = index > 0 ? master.guiraEvents?.[(index - 1) * 3] ?? 0 : 0; const isContinuation = prevValue === 2 || prevValue === 3; return <button key={index} type="button" onClick={() => { setSelectedStep(index); updateGuiraCell("private", index); }} disabled={isContinuation} aria-label={`Passo ${index + 1}: ${value === 2 ? "arrasto de 2 dos 16 tempos" : value === 3 ? "tercina de 3 secos em 2 dos 16 tempos" : value === 1 ? "seco de 1 dos 16 tempos" : isContinuation ? (prevValue === 3 ? "continuação da tercina, sem som próprio" : "continuação do arrasto, sem som próprio") : "silêncio"}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? `step-pad-accent ring-2 ring-sol ${index % 4 === 3 ? "step-pad-drag-wrap" : ""}` : value === 3 ? `step-pad-on ring-2 ring-sol ${index % 4 === 3 ? "step-pad-drag-wrap" : ""}` : isContinuation ? `step-pad-accent opacity-60 ${index % 4 === 0 ? "step-pad-continuation-wrap" : ""}` : value === 1 ? "step-pad-on" : "step-pad-off"} ${privatePreviewStep === index ? "step-pad-playing" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>; })}</div>; })() : privateVoice === "timbau" ? renderTimbauGrid("private") : <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE} role="group" aria-label="Batida privada em duas fileiras de oito passos">{privateCurrentSlot.pattern.map((value, index) => <button key={index} type="button" onClick={() => { setSelectedStep(index); updatePrivateCell(index); }} aria-label={`Passo ${index + 1}: ${value === 2 ? "acento" : value === 1 ? "toque normal" : "silêncio"}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${privatePreviewStep === index ? "step-pad-playing" : ""} ${beatStartsFor(privateComposition.timeSignature ?? "4/4").includes(index) ? "step-pad-beat" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>)}</div>) : <p className="rounded-xl bg-white p-4 text-sm text-tinta/65">O instrumento vocal utiliza a composição musical, sem uma grade de percussão.</p>}
                {privateVoice === "guira" && privateCurrentSlot && <div className="mt-4 rounded-xl bg-white p-3"><p className="text-xs font-extrabold text-lago">Guira · 3 toques</p><p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Clique para alternar: silêncio, seco, arrasto e tercina. O seco ocupa 1 dos 16 tempos; o arrasto ocupa 2 dos 16 tempos e a tercina toca 3 secos em 2 tempos, e o tempo seguinte fica como continuação, sem som próprio. No passo 16 só cabe o seco.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Seco · 1 tempo</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Arrasto · 2 tempos</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · 3 secos em 2 tempos</span></div></div>}
                {privateVoice === "timbau" && privateCurrentSlot && <div className="mt-4 rounded-xl bg-white p-3"><p className="text-xs font-extrabold text-lago">Timbau · 27 tipos de som</p><p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Escolha a figura no painel Tipos de som: arraste para um passo ou toque na figura e depois nos passos para pintar; a borracha apaga a figura inteira. O simples ocupa 1 passo, as tercinas (cheia, com pausa na 1ª, 2ª ou 3ª nota, ou soando só uma nota) ocupam 2 passos e o duplo ocupa um tempo inteiro (4 passos, 2 toques espaçados); os passos seguintes da figura ficam como continuação, sem som próprio. A tercina não cabe no passo 16 e o duplo só cabe começando até o passo 13. Sem pincel, clicar alterna pelos 9 toques originais.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] border border-current align-[-1px]" />Silêncio</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Open</span><span className="text-sol-700"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Slap</span><span className="text-[#123F57]"><span className="step-pad-grave mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]" />Grave</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px] ring-2 ring-sol" />Tercina · figura em 2 passos</span><span className="text-lago"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] bg-current align-[-1px]" />Duplo · um tempo inteiro (4 passos)</span></div></div>}
                <p className="mt-3 text-[11px] text-tinta/55">A prévia completa combina todos os tipos de som selecionados com a melodia, os acordes e a batida base da guitarra, quando existirem.</p>
              </div>
              {(privateVoice === "baixo" || privateVoice === "guitarra") && <div className="mt-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-tinta/50">Acordes</p>
                <div className="studio-chord-track mt-1" role="group" aria-label="Acordes alinhados aos 16 passos">
                  {privateComposition.chords.map((chord, index) => <button key={index} type="button" onClick={() => { setSelectedStep(index); setEditorTab("chords"); }} aria-label={`Passo ${index + 1}${chord ? `: acorde ${chord}` : ": sem acorde"}. Abrir o montador de acordes`} className={`studio-chord-cell ${selectedStep === index ? "studio-chord-cell-selected" : ""} ${privatePreviewStep === index ? "studio-chord-cell-playing" : ""} ${beatStartsFor(privateComposition.timeSignature ?? "4/4").includes(index) ? "studio-chord-cell-beat" : ""}`}><span className="studio-chord-step">{STEP_NAMES[index]}</span><span className="studio-chord-symbol">{chord || "—"}</span></button>)}
                </div>
              </div>}
            </div>}

            {visibleTab !== "grade" && (privateMelodic || privateVoice === "timbau") && (
              <CompositionEditor key={`private-${privateVoice}`} instrument={privateVoice} composition={privateComposition} onChange={updatePrivateComposition} onReplaceComposition={replacePrivateComposition} onApplyChord={(step, symbol, voicing) => applyChordTo(privateComposition, replacePrivateComposition)(step, symbol, voicing)} onPreview={() => void previewPrivateArrangement()} previewing={privatePreviewStep >= 0} currentStep={privatePreviewStep} selectedStep={selectedStep} onSelectStep={setSelectedStep} section={visibleTab as "staff" | "chords" | "guitarBase"} gridPattern={privateCurrentSlot?.pattern ?? null} gridScrapeSteps={privateCurrentSlot?.scrapeSteps ?? null} onImportGridOverride={privateVoice === "timbau" ? () => transposeTimbauToStaff("private") : undefined} onMeta={(patch) => replacePrivateComposition(normalizeComposition({ ...privateComposition, ...patch }))} />
            )}
          </main>

          {inspectorOpen && <aside className="studio-inspector min-w-0 space-y-4" aria-label="Inspetor do estudo privado">
            <div className="space-y-3 rounded-3xl border border-tinta/10 p-4">
              <h4 className="font-display text-lg text-lago">Dados do estudo</h4>
              <div>
                <label className="field-label" htmlFor="private-title">Nome do estudo</label>
                <input id="private-title" className="input mt-1" value={privateTitle} onChange={(event) => setPrivateTitle(event.target.value)} placeholder="Ex.: Surdo — levada 2" />
              </div>
              <div>
                <label className="field-label" htmlFor="private-audience">Enviar para qual grupo?</label>
                <select id="private-audience" className="input mt-1" value={privateAudience} onChange={(event) => setPrivateAudience(event.target.value as "oficina" | "profissional")}>
                  <option value="oficina">Oficina BSP · alunos</option>
                  <option value="profissional">Profissional · músicos do bloco</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="private-recipients">IDs dos destinatários deste grupo</label>
                <textarea id="private-recipients" className="input mt-1 min-h-24" value={recipientIds} onChange={(event) => setRecipientIds(event.target.value)} placeholder="Um ID por linha ou separados por vírgula. Ex.: 2013-015" />
                <p className="mt-1 text-xs text-tinta/55">IDs de contas já cadastradas na Área do Integrante. A etiqueta separa Oficina BSP e Profissional; alunos sem conta precisam de acesso próprio antes de ver estudos privados.</p>
              </div>
              <div>
                <label className="field-label" htmlFor="private-description">Orientações para o aluno / músico</label>
                <textarea id="private-description" className="input mt-1 min-h-24" value={privateDescription} onChange={(event) => setPrivateDescription(event.target.value)} placeholder="Explique a levada, andamento, dinâmica ou o que deve ser praticado." />
              </div>
              <div>
                <label className="field-label" htmlFor="private-bpm">Andamento · {privateBpm} BPM</label>
                <input id="private-bpm" type="range" min="40" max="220" value={privateBpm} onChange={(event) => setPrivateBpm(Number(event.target.value))} className="mt-1 w-full accent-[#28799F]" />
              </div>
            </div>

            {privateVoice !== "voz" && <section className="rounded-3xl border border-tinta/10 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="font-bold text-lago">Tipos de som do estudo</h4><p className="mt-1 text-xs text-tinta/60">Cada slot mantém seu padrão, timbre e referência à gravação real.</p></div><button type="button" onClick={addPrivateSlot} disabled={privateSoundSlots.length >= 10 || privateVoice === "guira" || privateVoice === "timbau"} className="btn btn-creme">＋ Novo som</button></div>
              <div className="mt-3 flex flex-wrap gap-2">{privateSoundSlots.map((slot) => <button key={slot.id} type="button" aria-pressed={privateCurrentSlot?.id === slot.id} onClick={() => setPrivateSelectedSlotId(slot.id)} className={`rounded-full px-4 py-2 text-sm font-bold ${privateCurrentSlot?.id === slot.id ? "bg-lago text-creme" : "bg-areia text-tinta ring-1 ring-tinta/10"}`}>{slot.name}</button>)}</div>
              {privateCurrentSlot && <div className="mt-4 grid gap-3 rounded-xl bg-areia/65 p-3">
                <label className="text-xs font-bold text-tinta/75" htmlFor="private-slot-name">Nome do som<input id="private-slot-name" className="input mt-1" maxLength={36} value={privateCurrentSlot.name} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, name: event.target.value }))} /></label>
                <label className="text-xs font-bold text-tinta/75" htmlFor="private-slot-source">Fonte configurada<select id="private-slot-source" className="input mt-1" disabled={privateVoice === "guira"} value={privateCurrentSlot.source} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, source: event.target.value as "synth" | "sample" }))}><option value="synth">Timbre sintético</option><option value="sample">Gravação real da biblioteca</option></select></label>
                {privateCurrentSlot.source === "sample" && <div className="rounded-xl bg-white p-3 text-xs text-tinta/70"><p className="font-bold text-lago">{sampleNames[`${privateVoice}:${privateCurrentSlot.id}`] ?? "A gravação será procurada na biblioteca deste instrumento e slot."}</p><div className="mt-3 grid gap-3"><label>Pitch · {privateCurrentSlot.samplePlayback.pitchSemitones > 0 ? "+" : ""}{privateCurrentSlot.samplePlayback.pitchSemitones} semitons<input className="mt-2 w-full accent-[#28799F]" type="range" min="-24" max="24" step="1" value={privateCurrentSlot.samplePlayback.pitchSemitones} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: Number(event.target.value) } }))} /></label>{privateVoice !== "guira" && <label>Duração · {privateCurrentSlot.samplePlayback.durationSeconds === 0 ? "original" : `${privateCurrentSlot.samplePlayback.durationSeconds.toFixed(2)} s`}<input className="mt-2 w-full accent-[#28799F]" type="range" min="0" max="4" step="0.05" value={privateCurrentSlot.samplePlayback.durationSeconds} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, durationSeconds: Number(event.target.value) } }))} /></label>}</div></div>}
                <div className="flex items-center justify-between gap-3"><span className="text-[11px] text-tinta/55">Remover o slot do rascunho não apaga a gravação da biblioteca.</span><button type="button" onClick={removePrivateSlot} disabled={privateSoundSlots.length <= 1} className="text-xs font-bold text-sol-700 underline disabled:opacity-40">Excluir este som</button></div>
              </div>}
            </section>}

            {privateMelodic && <div className="rounded-3xl border border-tinta/10 p-4">
              <h4 className="font-display text-lg text-lago">Tonalidade e transposição</h4>
              <div className="mt-2">
                <KeyTransposeControls
                  keySignature={compositionKeySignature(privateComposition)}
                  onKeySignatureChange={(value) => replacePrivateComposition({ ...privateComposition, keySignature: value })}
                  onTranspose={(semitones) => replacePrivateComposition(transposeComposition(privateComposition, semitones))}
                  transposeLabel="Transpor o estudo"
                />
              </div>
            </div>}

            <div className="rounded-3xl bg-areia p-4">
              <h4 className="font-display text-lg text-lago">Entregas recentes</h4>
              <p className="mt-1 text-xs text-tinta/65">Estudos privados, só para os IDs destinatários.</p>
              <div className="mt-3 space-y-3">
                {assignments.length ? assignments.map((assignment) => <div key={assignment.id} className="rounded-2xl bg-white p-3">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-bold text-tinta">{assignment.title}</p><p className="break-words text-xs text-tinta/60">{assignment.audience === "oficina" ? "Oficina BSP" : "Profissional"} · {assignment.instrument} · {assignment.recipientMemberId}</p><p className="mt-1 text-xs text-tinta/45">{new Date(assignment.createdAt).toLocaleDateString("pt-BR")}</p></div><button type="button" onClick={() => void deleteAssignment(assignment.id)} className="text-xs font-bold text-sol-700 underline">Excluir</button></div>
                </div>) : <p className="rounded-2xl bg-white p-3 text-sm text-tinta/60">Nenhum estudo enviado por enquanto.</p>}
              </div>
            </div>
          </aside>}
        </div>
        </>
      )}
      {tab !== "composition" && <div className="studio-mobile-bar" aria-label="Transporte rápido">
        {tab === "public" ? <>
          <button type="button" onClick={() => void previewPublicArrangement()} className="btn btn-sol" aria-label={previewStep >= 0 ? "Parar a prévia" : `Pré-ouvir o arranjo de ${current.name}`}>{previewStep >= 0 ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir</>)}</button>
          <span className="shrink-0 text-[11px] font-bold text-creme/80">{BPM_DEFAULT} BPM</span>
          <button type="button" onClick={() => void savePublic()} disabled={saving || loading} className="btn btn-creme">{saving ? "Salvando…" : "Salvar"}</button>
        </> : <>
          <button type="button" onClick={() => void previewPrivateArrangement()} className="btn btn-sol" aria-label={privatePreviewStep >= 0 ? "Parar a prévia do estudo" : "Pré-ouvir o estudo privado"}>{privatePreviewStep >= 0 ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir</>)}</button>
          <span className="shrink-0 text-[11px] font-bold text-creme/80">{privateBpm} BPM</span>
          <button type="button" onClick={() => void sendPrivate()} disabled={sending} className="btn btn-creme">{sending ? "Enviando…" : "Enviar"}</button>
        </>}
        <button type="button" onClick={() => document.getElementById("studio-admin-transport")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="btn btn-creme" aria-label="Ir para o transporte completo">Mais <ChevronUpIcon className="ml-0.5 inline h-3.5 w-3.5 align-[-2px]" /></button>
      </div>}
      {loading && <p className="mt-4 text-sm text-tinta/60">Carregando configurações e materiais…</p>}
      {uploading && <p className="mt-3 text-sm font-semibold text-lago">Processando gravação de áudio…</p>}
    </section>
  );
}


function CompositionEditor({ instrument, composition, onChange, onReplaceComposition, onApplyChord, onPreview, previewing, currentStep, selectedStep, onSelectStep, section, gridPattern, gridScrapeSteps, onMeta, onImportGridOverride }: {
  instrument: Voice;
  composition: InstrumentComposition;
  gridPattern?: number[] | null;
  gridScrapeSteps?: number[] | null;
  onMeta?: (patch: { trebleClef?: StaffClef; bassClef?: StaffClef; timeSignature?: string }) => void;
  onImportGridOverride?: () => void;
  onChange: <K extends "notes" | "bassNotes" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "durations" | "bassDurations" | "ties" | "bassTies" | "dynamics" | "bassDynamics" | "chords" | "guitarBase" | "chordVoicings">(key: K, index: number, value: InstrumentComposition[K][number]) => void;
  onReplaceComposition: (next: InstrumentComposition) => void;
  onApplyChord: (step: number, symbol: string, voicing: string[]) => void;
  onPreview: () => void;
  previewing: boolean;
  currentStep: number;
  selectedStep: number;
  onSelectStep: (step: number) => void;
  section: "staff" | "chords" | "guitarBase";
}) {
  const isString = instrument === "guitarra" || instrument === "baixo";
  const title = instrument === "timbau" ? "Pauta do Timbau" : instrument === "metais" ? "Melodia dos sopros" : instrument === "baixo" ? "Melodia e harmonia do baixo" : "Melodia e harmonia da guitarra";
  // Copia os toques da grade para a pauta de percussão: um toque por
  // passo, na linha do meio; arrasto e tercina valem colcheia (2 passos).
  function importGridToStaff() {
    if (!gridPattern) return;
    const notes = Array(16).fill("");
    const durations = Array(16).fill(1);
    gridPattern.forEach((step, index) => {
      if (step <= 0) return;
      notes[index] = "C4";
      durations[index] = (gridScrapeSteps?.[index] ?? 0) > 0 ? 2 : 1;
    });
    onReplaceComposition(normalizeComposition({ ...composition, notes, durations, trebleClef: "percussion" }));
  }
  return <section className="mt-4" aria-label={title}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-2xl text-sm text-tinta/65">{instrument === "timbau" ? "Pauta do Timbau para ajuste fino: open, slap e grave com todos os valores de nota. Com notas escritas, a pauta soa e a grade fica muda." : <>Pauta para posicionar notas com precisão{isString ? ", montador de acordes e batida base" : ""}. A tonalidade e a transposição ficam no inspetor.</>}</p>
      <button type="button" onClick={onPreview} className="btn btn-sol">{previewing ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar prévia</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Pré-ouvir ritmo + melodia</>)}</button>
    </div>
    {section === "staff" && <MusicStaveEditor instrument={instrument} composition={composition} onChange={onChange} currentStep={currentStep} selectedStep={selectedStep} onSelectStep={onSelectStep} onMeta={onMeta} gridPattern={gridPattern} gridScrapeSteps={gridScrapeSteps} onImportGrid={onImportGridOverride ?? importGridToStaff} onReplaceComposition={onReplaceComposition} />}
    {section === "chords" && isString && <div className="mt-2">
      <p className="text-sm text-tinta/65">Monte a cifra ou digite direto. O acorde continua valendo até o próximo; a guitarra usa essa progressão na batida base.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {["Cmaj7", "Am9", "G7(b9,#11)", "F#m7b5", "Bdim7", "Daug", "Bb13", "C/E"].map((example) => <span key={example} className="rounded-full bg-areia px-2.5 py-1 text-xs font-bold text-lago">{example}</span>)}
      </div>
      <div className="mt-4">
        <ChordBuilder
          composition={composition}
          selectedStep={selectedStep}
          onSelectStep={onSelectStep}
          onApplyChord={onApplyChord}
          onApplyToSection={(symbol, voicing) => onReplaceComposition({
            ...composition,
            chords: Array(16).fill(symbol),
            chordVoicings: Array.from({ length: 16 }, () => [...voicing]),
          })}
          sectionApplyLabel="Aplicar aos 16 passos"
          currentStep={currentStep}
          voice={instrument}
        />
      </div>
      <details className="mt-4 rounded-xl bg-areia p-3">
        <summary className="cursor-pointer text-sm font-bold text-lago">Ver guia de cifras aceitas</summary>
        <p className="mt-2 text-xs leading-relaxed text-tinta/70">Tríades maiores e menores; diminutos (dim, °, dim7), meio-diminutos (m7b5, ø), aumentados (aug, +), suspensos (sus2/sus4), power chords, 6, m6, 6/9, 7, maj7, m7, mMaj7, 9, 11, 13, add9/add11/add13, alterações b5, #5, b9, #9, #11, b13, acordes alt, omissões no3/no5 e inversões com baixo indicado por barra, como C/E.
          <br />A notação segue as convenções comuns de lead sheet: extensões 9, 11 e 13 incluem a sétima, e a cifra após a barra indica a nota do baixo.</p>
      </details>
    </div>}
    {section === "guitarBase" && instrument === "guitarra" && <div className="mt-2">
      <h4 className="text-base font-bold text-lago">Ritmo de acompanhamento da guitarra</h4>
      <p className="mt-1 text-sm text-tinta/65">Marque onde a guitarra deve atacar o acorde que estiver ativo. Cada célula alterna entre silêncio, batida e acento.</p>
      <div className="mt-4 rounded-2xl border border-lago/10 bg-areia/55 p-3 sm:p-4">
        <div className="mb-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-lago">Acompanhamento · 4 tempos</div>
        <div className="music-step-grid w-full min-w-0" style={STEP_GRID_STYLE}>{composition.guitarBase.map((value, index) => <button key={index} type="button" onClick={() => { onSelectStep(index); onChange("guitarBase", index, ((value + 1) % 3) as 0 | 1 | 2); }} aria-label={`Ataque de guitarra no passo ${index + 1}: ${value === 2 ? "acento" : value === 1 ? "batida" : "silêncio"}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${currentStep === index ? "step-pad-playing" : ""} ${beatStartsFor(composition.timeSignature ?? "4/4").includes(index) ? "step-pad-beat" : ""} ${selectedStep === index ? "ring-2 ring-lago" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>)}</div>
      </div>
      <p className="mt-3 text-xs text-tinta/55">A batida base usa o acorde da aba “Acordes”; se não houver acorde novo naquele passo, mantém o último.</p>
    </div>}
  </section>;
}
