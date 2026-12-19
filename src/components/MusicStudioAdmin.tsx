"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BPM_DEFAULT,
  DEFAULT_SONG_MIXER,
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  beatStepsForLength,
  canonicalTrackId,
  createDefaultSoundSlot,
  isBundledBaseSlot,
  normalizeComposition,
  normalizeSoundSlots,
  sectionTrackEntries,
  songTrackFromConfig,
  timbauCellEvent,
  timbauEventDurationBeats,
  timbauEventSpanSteps,
  trackInstanceNumber,
  trackSubdivision,
  voiceFromTrackId,
  type BeatSteps,
  type InstrumentComposition,
  type SongTrack,
  type SoundSlot,
  type SynthWaveform,
  type Voice,
} from "@/lib/music";
import { PlayIcon, RefreshIcon } from "@/components/BspIcons";
import MusicCompositionStudio, { type StudioDestinationPanelContext, type StudioDocumentSnapshot } from "@/components/MusicCompositionStudio";
import type { TransposedStudy } from "@/components/StudyViewer";
import type { StudioDestination } from "@/components/StudioChrome";
import { startMusicPreview } from "@/lib/music-preview";
import { loadStudioDraft, saveStudioDraft } from "@/lib/studio-draft";

/** Uma instância pública: id "timbau"/"timbau#2", voz base em `voice`. */
type StudioItem = {
  id: string;
  voice: Voice;
  name: string;
  family: string;
  beatSteps: BeatSteps;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
};
type ApiResponse = {
  instruments?: Record<string, { soundSlots: SoundSlot[]; composition: InstrumentComposition; beatSteps?: BeatSteps }>;
  samples?: { voice: string; slotId: string; name: string }[];
  legacySamples?: { voice: string; name: string }[];
};

/** Snapshot/contexto do compositor com a instância selecionada. */
type SnapshotWithTrack = StudioDocumentSnapshot & { selectedTrackId?: string };
type PanelContext = Omit<StudioDestinationPanelContext, "replaceTrack"> & {
  replaceTrack: (trackId: string, track: SongTrack) => void;
  selectTrack?: (trackId: string) => void;
};

function snapshotTrackId(snapshot: StudioDocumentSnapshot): string {
  const withTrack = snapshot as SnapshotWithTrack;
  return (withTrack.selectedTrackId && canonicalTrackId(withTrack.selectedTrackId))
    || snapshot.selectedVoice;
}

function makeTrack(trackId: string, soundSlots: SoundSlot[], composition: InstrumentComposition, label?: string): SongTrack {
  const voice = voiceFromTrackId(trackId) ?? "surdo";
  return {
    id: canonicalTrackId(trackId) ?? voice,
    voice,
    ...(label?.trim() ? { label: label.trim().slice(0, 48) } : {}),
    beatSteps: beatStepsForLength(soundSlots[0]?.pattern.length ?? 16),
    soundSlots,
    composition,
  };
}
type Assignment = { id: number; title: string; instrument: string; recipientMemberId: string; createdAt: string; description: string | null; audience: "oficina" | "profissional" };


function emptyItem(instrument: (typeof INSTRUMENTS)[number], trackId: string = instrument.id, name = instrument.name): StudioItem {
  return {
    id: trackId,
    voice: instrument.id,
    name,
    family: instrument.family,
    beatSteps: 16,
    soundSlots: instrument.id === "voz" ? [] : normalizeSoundSlots([createDefaultSoundSlot(instrument)], instrument),
    composition: normalizeComposition(EMPTY_COMPOSITION),
  };
}

function itemFromConfig(
  instrument: (typeof INSTRUMENTS)[number],
  trackId: string,
  name: string,
  config: { soundSlots?: SoundSlot[]; composition?: InstrumentComposition } | undefined,
): StudioItem {
  const fallback = emptyItem(instrument, trackId, name);
  if (!config) return fallback;
  // normalizeSoundSlots preserva 16/32/64 e a tercina da Guira;
  // normalizeComposition preserva a pauta de vários compassos.
  const soundSlots = Array.isArray(config.soundSlots)
    ? normalizeSoundSlots(config.soundSlots, instrument)
    : fallback.soundSlots;
  return {
    ...fallback,
    beatSteps: beatStepsForLength(soundSlots[0]?.pattern.length ?? 16),
    soundSlots,
    composition: config.composition ? normalizeComposition(config.composition) : fallback.composition,
  };
}

export default function MusicStudioAdmin({ destination, onDestinationChange, transposed }: {
  destination: StudioDestination;
  onDestinationChange: (destination: StudioDestination) => void;
  destinationFromUrl: boolean;
  /** Cópia de um estudo recebido ("Usar este trecho"): o editor de
   *  composição abre já com ela, no modo pedido. */
  transposed?: TransposedStudy | null;
}) {
  const [items, setItems] = useState<StudioItem[]>(() => INSTRUMENTS.map((instrument) => emptyItem(instrument)));
  // Modo estudo atravessando destinos: o admin alterna entre a
  // batida e o exemplo público sem perder o estudo — ao voltar para
  // "composition", o compositor remonta direto no estudo.
  const [studyMode, setStudyMode] = useState(transposed?.study ?? false);
  const [selected, setSelected] = useState<string>("surdo");
  const selectedRef = useRef(selected);
  const [selectedSlotId, setSelectedSlotId] = useState("sound-1");
  const [sampleNames, setSampleNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importingKit, setImportingKit] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [privateTitle, setPrivateTitle] = useState("Estudo de instrumento");
  const [privateAudience, setPrivateAudience] = useState<"oficina" | "profissional">("oficina");
  const [privateVoice, setPrivateVoice] = useState<Voice>("surdo");
  const [privateTrackId, setPrivateTrackId] = useState<string>("surdo");
  const [recipientIds, setRecipientIds] = useState("");
  const [privateDescription, setPrivateDescription] = useState("");
  const [privateBpm, setPrivateBpm] = useState(BPM_DEFAULT);
  const [privateSoundSlots, setPrivateSoundSlots] = useState<SoundSlot[]>(() => [createDefaultSoundSlot(INSTRUMENTS.find((item) => item.id === "surdo")!)]);
  const [privateSelectedSlotId, setPrivateSelectedSlotId] = useState("sound-1");
  const [privateComposition, setPrivateComposition] = useState<InstrumentComposition>(() => normalizeComposition(EMPTY_COMPOSITION));
  const previewStopRef = useRef<(() => void) | null>(null);
  const publicRevisionRef = useRef(0);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [sending, setSending] = useState(false);
  const [documentVersion, setDocumentVersion] = useState(0);
  const publicContextRef = useRef<PanelContext | null>(null);
  const privateContextRef = useRef<PanelContext | null>(null);
  const samplePreviewCacheRef = useRef<Map<string, Promise<AudioBuffer | null>>>(new Map());
  // Rascunho local persistente (público + privado): editar não chama
  // o servidor. O público só é restaurado por cima da configuração
  // do servidor se havia edição não publicada (publicDirty).
  type AdminDraft = {
    tab: "public" | "private" | "composition";
    selected: string;
    editorTab: "grade" | "staff" | "chords" | "guitarBase";
    publicDirty: boolean;
    items: StudioItem[];
    privateTitle: string;
    privateAudience: "oficina" | "profissional";
    privateVoice: Voice;
    privateTrackId?: string;
    recipientIds: string;
    privateDescription: string;
    privateBpm: number;
    privateSoundSlots: SoundSlot[];
    privateComposition: InstrumentComposition;
  };
  const adminDraftRef = useRef<AdminDraft | null>(null);
  const adminDraftLoadedRef = useRef(false);
  const publicBaselineRef = useRef<Map<string, string>>(new Map());
  const publicDirtyRef = useRef(false);

  const current = useMemo(() => items.find((item) => item.id === selected) ?? items[0], [items, selected]);
  const selectedVoice: Voice = current?.voice ?? voiceFromTrackId(selected) ?? "surdo";
  const currentSlot = current?.soundSlots.find((slot) => slot.id === selectedSlotId) ?? current?.soundSlots[0] ?? null;
  const privateCurrentSlot = privateSoundSlots.find((slot) => slot.id === privateSelectedSlotId) ?? privateSoundSlots[0] ?? null;

  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => {
    const draft = loadStudioDraft<AdminDraft>("admin");
    adminDraftRef.current = draft;
    if (draft) {
      if (draft.selected && canonicalTrackId(draft.selected)) setSelected(canonicalTrackId(draft.selected)!);
      setPrivateTitle(draft.privateTitle || "Estudo de instrumento");
      setPrivateAudience(draft.privateAudience ?? "oficina");
      if (draft.privateVoice) setPrivateVoice(draft.privateVoice);
      const draftPrivateTrack = draft.privateTrackId && canonicalTrackId(draft.privateTrackId);
      if (draftPrivateTrack) {
        setPrivateTrackId(draftPrivateTrack);
        const draftVoice = voiceFromTrackId(draftPrivateTrack);
        if (draftVoice) setPrivateVoice(draftVoice);
      } else if (draft.privateVoice) setPrivateTrackId(draft.privateVoice);
      setRecipientIds(draft.recipientIds ?? "");
      setPrivateDescription(draft.privateDescription ?? "");
      setPrivateBpm(draft.privateBpm || BPM_DEFAULT);
      if (Array.isArray(draft.privateSoundSlots) && draft.privateSoundSlots.length) {
        const draftInstrument = INSTRUMENTS.find((item) => item.id === (voiceFromTrackId(draft.privateTrackId ?? "") ?? draft.privateVoice));
        setPrivateSoundSlots(draftInstrument ? normalizeSoundSlots(draft.privateSoundSlots, draftInstrument) : draft.privateSoundSlots);
        setPrivateSelectedSlotId(draft.privateSoundSlots[0]?.id ?? "sound-1");
      }
      if (draft.privateComposition) setPrivateComposition(normalizeComposition(draft.privateComposition));
    }
    adminDraftLoadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { previewStopRef.current?.(); }, []);

  const applyApiData = useCallback((data: ApiResponse) => {
    const published = data.instruments ?? {};
    // Primárias + duplicatas salvas ("timbau#2"), cada uma com
    // padrão/pauta próprios e tamanho 16/32/64 preservado.
    const trackIds: string[] = INSTRUMENTS.map((instrument) => instrument.id);
    for (const rawId of Object.keys(published)) {
      const trackId = canonicalTrackId(rawId);
      if (!trackId || trackInstanceNumber(trackId) <= 1 || trackIds.includes(trackId)) continue;
      if (voiceFromTrackId(trackId)) trackIds.push(trackId);
    }
    const counts = new Map<Voice, number>();
    for (const trackId of trackIds) {
      const voice = voiceFromTrackId(trackId)!;
      counts.set(voice, (counts.get(voice) ?? 0) + 1);
    }
    const nextItems = trackIds.map((trackId) => {
      const voice = voiceFromTrackId(trackId)!;
      const instrument = INSTRUMENTS.find((item) => item.id === voice)!;
      const instance = trackInstanceNumber(trackId);
      const name = (counts.get(voice) ?? 1) > 1 || instance > 1
        ? `${instrument.name} ${instance}`
        : instrument.name;
      return itemFromConfig(instrument, trackId, name, published[trackId]);
    }).sort((a, b) => {
      const order = INSTRUMENTS.findIndex((item) => item.id === a.voice)
        - INSTRUMENTS.findIndex((item) => item.id === b.voice);
      return order || trackInstanceNumber(a.id) - trackInstanceNumber(b.id);
    });
    const names: Record<string, string> = {};
    for (const sample of data.samples ?? []) names[`${sample.voice}:${sample.slotId}`] = sample.name;
    for (const sample of data.legacySamples ?? []) names[`${sample.voice}:sound-1`] ??= sample.name;
    publicBaselineRef.current = new Map(nextItems.map((item) => [item.id, JSON.stringify(item)]));
    const draft = adminDraftRef.current;
    if (draft?.publicDirty && Array.isArray(draft.items) && draft.items.length) {
      publicDirtyRef.current = true;
      // Rascunho local por cima do servidor, sem perder instâncias
      // que só existem de um lado nem cortar 32/64/tercina.
      const merged = new Map(nextItems.map((item) => [item.id, item]));
      for (const rawItem of draft.items) {
        const trackId = canonicalTrackId(rawItem.id);
        const voice = trackId ? voiceFromTrackId(trackId) : null;
        const instrument = voice ? INSTRUMENTS.find((item) => item.id === voice) : undefined;
        if (!trackId || !instrument) continue;
        const restored = itemFromConfig(instrument, trackId, rawItem.name || instrument.name, rawItem);
        merged.set(trackId, restored);
      }
      setItems([...merged.values()].sort((a, b) => {
        const order = INSTRUMENTS.findIndex((item) => item.id === a.voice)
          - INSTRUMENTS.findIndex((item) => item.id === b.voice);
        return order || trackInstanceNumber(a.id) - trackInstanceNumber(b.id);
      }));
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
      setDocumentVersion((version) => version + 1);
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
        tab: destination, selected, editorTab: "grade", publicDirty: dirty, items,
        privateTitle, privateAudience, privateVoice, privateTrackId, recipientIds,
        privateDescription, privateBpm, privateSoundSlots, privateComposition,
      } satisfies AdminDraft);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, destination, selected, privateTitle, privateAudience, privateVoice, privateTrackId, recipientIds, privateDescription, privateBpm, privateSoundSlots, privateComposition, loading]);

  function stopArrangementPreview() {
    previewStopRef.current?.();
    previewStopRef.current = null;
  }

  function updatePrivateSlot(update: (slot: SoundSlot) => SoundSlot) {
    if (!privateCurrentSlot) return;
    if (previewStopRef.current) stopArrangementPreview();
    const nextSlots = privateSoundSlots.map((slot) => slot.id === privateCurrentSlot.id ? update(slot) : slot);
    setPrivateSoundSlots(nextSlots);
    privateContextRef.current?.replaceTrack(privateTrackId, makeTrack(privateTrackId, nextSlots, privateComposition));
  }

  function addPrivateSlot() {
    if (privateVoice === "voz" || privateVoice === "guira" || privateVoice === "timbau" || privateSoundSlots.length >= 10) return;
    const instrument = INSTRUMENTS.find((item) => item.id === privateVoice);
    if (!instrument) return;
    const used = new Set(privateSoundSlots.map((slot) => slot.id));
    let index = 1;
    while (used.has(`sound-${index}`)) index++;
    const fresh = createDefaultSoundSlot(instrument, index - 1);
    const beatSteps = beatStepsForLength(privateSoundSlots[0]?.pattern.length ?? 16);
    fresh.pattern = Array(beatSteps).fill(0);
    fresh.scrapeSteps = Array(beatSteps).fill(0);
    fresh.name = `Som ${index}`;
    const nextSlots = [...privateSoundSlots, fresh];
    setPrivateSoundSlots(nextSlots);
    setPrivateSelectedSlotId(fresh.id);
    privateContextRef.current?.replaceTrack(privateTrackId, makeTrack(privateTrackId, nextSlots, privateComposition));
  }

  function removePrivateSlot() {
    if (!privateCurrentSlot || privateSoundSlots.length <= 1) return;
    if (privateVoice === "guira" && (privateCurrentSlot.id === "sound-1" || privateCurrentSlot.id === "sound-2")) return;
    if (privateVoice === "timbau" && (privateCurrentSlot.id === "sound-1" || privateCurrentSlot.id === "sound-2" || privateCurrentSlot.id === "sound-3")) return;
    const remaining = privateSoundSlots.filter((slot) => slot.id !== privateCurrentSlot.id);
    setPrivateSoundSlots(remaining);
    setPrivateSelectedSlotId(remaining[0]?.id ?? "");
    privateContextRef.current?.replaceTrack(privateTrackId, makeTrack(privateTrackId, remaining, privateComposition));
  }

  function updateSlot(update: (slot: SoundSlot) => SoundSlot) {
    if (!current || !currentSlot) return;
    if (previewStopRef.current) stopArrangementPreview();
    const nextSlots = current.soundSlots.map((slot) => slot.id === currentSlot.id ? update(slot) : slot);
    setItems((previous) => previous.map((item) => item.id !== selected ? item : { ...item, soundSlots: nextSlots }));
    publicContextRef.current?.replaceTrack(selected, makeTrack(selected, nextSlots, current.composition, trackInstanceNumber(selected) > 1 ? current.name : undefined));
    setMessage("");
  }

  function addSlot() {
    if (!current || current.soundSlots.length >= 10 || selectedVoice === "guira" || selectedVoice === "timbau") return;
    const used = new Set(current.soundSlots.map((slot) => slot.id));
    let index = 1;
    while (used.has(`sound-${index}`)) index++;
    const instrument = INSTRUMENTS.find((item) => item.id === selectedVoice)!;
    const fresh = createDefaultSoundSlot(instrument, index - 1);
    fresh.pattern = Array(current.beatSteps).fill(0);
    fresh.scrapeSteps = Array(current.beatSteps).fill(0);
    fresh.name = `Som ${index}`;
    const nextSlots = [...current.soundSlots, fresh];
    setItems((previous) => previous.map((item) => item.id === selected ? { ...item, soundSlots: nextSlots } : item));
    setSelectedSlotId(fresh.id);
    publicContextRef.current?.replaceTrack(selected, makeTrack(selected, nextSlots, current.composition, trackInstanceNumber(selected) > 1 ? current.name : undefined));
    setMessage("Novo tipo de som criado. Nomeie, escolha o timbre e salve.");
  }

  async function removeSlot() {
    if (!current || !currentSlot) return;
    if (selectedVoice === "guira" && (currentSlot.id === "sound-1" || currentSlot.id === "sound-2")) { setMessage("Os slots Seco e Arrastado são as fontes-base da Guira e não podem ser removidos."); return; }
    if (selectedVoice === "timbau" && (currentSlot.id === "sound-1" || currentSlot.id === "sound-2" || currentSlot.id === "sound-3")) { setMessage("Os 3 sons do Timbau (open, slap e grave) são as fontes-base da grade única e não podem ser removidos."); return; }
    // Gravações são da voz base, compartilhadas entre instâncias.
    const key = `${selectedVoice}:${currentSlot.id}`;
    samplePreviewCacheRef.current.delete(key);
    if (sampleNames[key]) {
      await fetch(`/api/music/${selectedVoice}/sounds/${currentSlot.id}/sample`, { method: "DELETE" });
      samplePreviewCacheRef.current.delete(key);
      setSampleNames((previous) => { const next = { ...previous }; delete next[key]; return next; });
    }
    const remaining = current.soundSlots.filter((slot) => slot.id !== currentSlot.id);
    setItems((previous) => previous.map((item) => item.id === selected ? { ...item, soundSlots: remaining } : item));
    setSelectedSlotId(remaining[0]?.id ?? "");
    publicContextRef.current?.replaceTrack(selected, makeTrack(selected, remaining, current.composition, trackInstanceNumber(selected) > 1 ? current.name : undefined));
    setMessage("Tipo de som removido do editor. Salve para aplicar no simulador público.");
  }

  function resetSlot() {
    if (!current || !currentSlot) return;
    const instrument = INSTRUMENTS.find((item) => item.id === selectedVoice)!;
    const original = createDefaultSoundSlot(instrument, 0);
    updateSlot((slot) => ({ ...original, id: slot.id, name: slot.name, pattern: Array(slot.pattern.length).fill(0), scrapeSteps: Array(slot.pattern.length).fill(0) }));
    setMessage("Timbre e células originais restaurados neste tipo de som. Salve para publicar.");
  }

  async function publishPublic(snapshot: StudioDocumentSnapshot): Promise<boolean> {
    const section = snapshot.arrangement.sections.find((item) => item.id === snapshot.activeSectionId) ?? snapshot.arrangement.sections[0];
    // Entradas da parte ativa por instância: primárias e duplicatas
    // ("Timbau 1", "Timbau 2"), cada uma publicada na sua linha.
    const entries = sectionTrackEntries(section);
    // Só publica o que mudou em relação ao servidor: republicar tudo
    // sem necessidade só criaria risco de normalização em naipe alheio.
    const changed = entries.filter((entry) => {
      const baselineRaw = publicBaselineRef.current.get(entry.id);
      if (!baselineRaw) return true;
      try {
        const baseline = JSON.parse(baselineRaw) as StudioItem;
        return JSON.stringify(baseline.soundSlots) !== JSON.stringify(entry.track.soundSlots)
          || JSON.stringify(baseline.composition) !== JSON.stringify(entry.track.composition);
      } catch { return true; }
    });
    if (!section || entries.length === 0) {
      setMessage("A parte ativa está vazia. Inclua pelo menos um instrumento na partitura antes de publicar o exemplo.");
      setError(true);
      return false;
    }
    if (changed.length === 0) {
      setMessage("O exemplo público já está igual ao que está na partitura. Nada precisou ser publicado.");
      setError(false);
      return true;
    }
    setSaving(true); setMessage("");
    const publishedNames: string[] = [];
    try {
      for (const entry of changed) {
        const { track } = entry;
        const response = await fetch("/api/music", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voice: entry.voice,
            trackId: entry.id,
            beatSteps: track.beatSteps,
            soundSlots: track.soundSlots,
            composition: track.composition,
          }),
        });
        const data = await response.json() as { error?: string; soundCount?: number };
        if (!response.ok) throw new Error(data.error || `Não foi possível publicar ${entry.label}.`);
        // Confirma a leitura pública após cada PATCH, na instância.
        const verify = await fetch("/api/music", { cache: "no-store" });
        if (!verify.ok) throw new Error(`${entry.label} foi enviado, mas não consegui confirmar a leitura pública.`);
        const verified = await verify.json() as ApiResponse;
        const published = verified.instruments?.[entry.id];
        const definition = INSTRUMENTS.find((item) => item.id === entry.voice)!;
        const storedSlots = normalizeSoundSlots(published?.soundSlots, definition, track.beatSteps);
        const expectedSlots = normalizeSoundSlots(track.soundSlots, definition, track.beatSteps);
        const storedComposition = normalizeComposition(published?.composition);
        const expectedComposition = normalizeComposition(track.composition);
        if (!published || JSON.stringify(storedSlots) !== JSON.stringify(expectedSlots) || JSON.stringify(storedComposition) !== JSON.stringify(expectedComposition)) {
          throw new Error(`O banco recebeu ${entry.label}, mas a leitura de conferência não corresponde. Atualize o estúdio e tente novamente.`);
        }
        const item = items.find((candidate) => candidate.id === entry.id);
        const baselineItem: StudioItem = item
          ? { ...item, name: entry.label, beatSteps: track.beatSteps, soundSlots: track.soundSlots, composition: track.composition }
          : {
              id: entry.id,
              voice: entry.voice,
              name: entry.label,
              family: definition.family,
              beatSteps: track.beatSteps,
              soundSlots: track.soundSlots,
              composition: track.composition,
            };
        publicBaselineRef.current.set(entry.id, JSON.stringify(baselineItem));
        setItems((previous) => previous.some((candidate) => candidate.id === entry.id)
          ? previous.map((candidate) => candidate.id === entry.id ? baselineItem : candidate)
          : [...previous, baselineItem]);
        publicRevisionRef.current += 1;
        const revision = `${entry.id}:${publicRevisionRef.current}`;
        window.dispatchEvent(new CustomEvent("bsp:music-public-updated", { detail: { voice: entry.voice, trackId: entry.id, revision } }));
        try { window.localStorage.setItem("bsp:music-public-updated", revision); } catch { /* armazenamento local pode estar bloqueado */ }
        try { const channel = new BroadcastChannel("bsp-music-public"); channel.postMessage({ voice: entry.voice, trackId: entry.id, revision }); channel.close(); } catch { /* navegadores sem BroadcastChannel */ }
        publishedNames.push(entry.label);
      }
      setMessage(`Publicado e confirmado: ${publishedNames.join(", ")} da parte “${section.name}” agora estão em Sons & Inspirações.`);
      setError(false);
      return true;
    } catch (err) {
      setMessage(`${err instanceof Error ? err.message : "Erro ao publicar."}${publishedNames.length ? ` Já publicado antes do erro: ${publishedNames.join(", ")}.` : ""}`);
      setError(true);
      return false;
    } finally { setSaving(false); }
  }

  async function previewCurrentSound(velocity: 1 | 2 = 1, scrapeSteps = 0) {
    if (!currentSlot) return;
    if (selectedVoice === "guira") {
      if (previewStopRef.current) stopArrangementPreview();
      const master = current.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot;
      const beatSteps = beatStepsForLength(master.pattern.length);
      const eventType = currentSlot.id === "sound-2" ? 2 : 1;
      const durationBeats = eventType === 2 ? 0.5 : 0.25; // fixo: 2 ou 1 passos
      const events = Array(beatSteps * 3).fill(0);
      const durations = Array(beatSteps * 3).fill(0);
      events[0] = eventType;
      durations[0] = durationBeats;
      const previewSlots = current.soundSlots.map((slot) => slot.id === "sound-1"
        ? { ...slot, pattern: Array(beatSteps).fill(0).map((_, index) => index === 0 ? eventType : 0), scrapeSteps: Array(beatSteps).fill(0), guiraEvents: events, guiraDurations: durations }
        : { ...slot, pattern: Array(beatSteps).fill(0), scrapeSteps: Array(beatSteps).fill(0), guiraEvents: Array(beatSteps * 3).fill(0), guiraDurations: Array(beatSteps * 3).fill(0) });
      try {
        const stop = await startMusicPreview({
          voice: "guira",
          soundSlots: previewSlots,
          composition: normalizeComposition(EMPTY_COMPOSITION),
          bpm: BPM_DEFAULT,
          loop: false,
          playbackLengthSteps: eventType === 2 ? 6 : 3,
          sourceMode: "real",
          onStep: (step) => { if (step < 0) previewStopRef.current = null; },
        });
        previewStopRef.current = stop;
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Não foi possível pré-escutar este som.");
        setError(true);
      }
      return;
    }
    if (selectedVoice === "timbau") {
      // "Ouvir prévia deste timbre": toca o evento do passo selecionado
      // na grade única (o botão fica ao lado da grade, não de um slot).
      if (previewStopRef.current) stopArrangementPreview();
      const master = current.soundSlots.find((slot) => slot.id === "sound-1") ?? currentSlot;
      const beatSteps = beatStepsForLength(master.pattern.length);
      const event = Array.from({ length: beatSteps }, (_, index) => timbauCellEvent(master, index)).find((value) => value > 0) ?? 0;
      if (event <= 0) { setMessage("Escreva um toque do Timbau no editor de batidas ou na pauta para ouvir a prévia."); setError(false); return; }
      const events = Array(beatSteps * 3).fill(0);
      const durations = Array(beatSteps * 3).fill(0);
      events[0] = event;
      durations[0] = timbauEventDurationBeats(event);
      const previewSlots = current.soundSlots.map((slot) => slot.id === master.id
        ? { ...slot, pattern: Array(beatSteps).fill(0).map((_, index) => index === 0 ? event : 0), timbauEvents: events, timbauDurations: durations }
        : { ...slot, pattern: Array(beatSteps).fill(0), timbauEvents: Array(beatSteps * 3).fill(0), timbauDurations: Array(beatSteps * 3).fill(0) });
      try {
        const stop = await startMusicPreview({
          voice: "timbau",
          soundSlots: previewSlots,
          composition: normalizeComposition(EMPTY_COMPOSITION),
          bpm: BPM_DEFAULT,
          loop: false,
          playbackLengthSteps: Math.max(12, timbauEventSpanSteps(event) * 3),
          sourceMode: "real",
          onStep: (step) => { if (step < 0) previewStopRef.current = null; },
        });
        previewStopRef.current = stop;
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Não foi possível pré-escutar este som.");
        setError(true);
      }
      return;
    }
    if (previewStopRef.current) stopArrangementPreview();
    const beatSteps = beatStepsForLength(currentSlot.pattern.length);
    const pattern = Array(beatSteps).fill(0);
    const scrapePattern = Array(beatSteps).fill(0);
    pattern[0] = velocity;
    scrapePattern[0] = scrapeSteps;
    const previewSlot: SoundSlot = {
      ...currentSlot,
      pattern,
      scrapeSteps: scrapePattern,
    };
    try {
      const stop = await startMusicPreview({
        voice: selectedVoice,
        soundSlots: [previewSlot],
        composition: normalizeComposition(EMPTY_COMPOSITION),
        bpm: BPM_DEFAULT,
        loop: false,
        playbackLengthSteps: Math.max(beatSteps, scrapeSteps + 2),
        sourceMode: "real",
        onStep: (step) => { if (step < 0) previewStopRef.current = null; },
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
      const response = await fetch(`/api/music/${selectedVoice}/sounds/${currentSlot.id}/sample`, { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o áudio.");
      setSampleNames((previous) => ({ ...previous, [`${selectedVoice}:${currentSlot.id}`]: file.name }));
      samplePreviewCacheRef.current.delete(`${selectedVoice}:${currentSlot.id}`);
      updateSlot((slot) => ({ ...slot, source: "sample" }));
      setMessage(`Gravação “${file.name}” associada a ${currentSlot.name}${trackInstanceNumber(selected) > 1 ? ` — as gravações são da voz base e valem também para ${current.name.replace(/ \d+$/, "")} 1 e demais instâncias` : ""}. Salve a configuração para publicar.`);
      setError(false);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao enviar áudio."); setError(true); }
    finally { setUploading(false); }
  }

  async function removeSample() {
    if (!currentSlot) return;
    if (selectedVoice === "guira") {
      setMessage("As gravações seca e arrastada são as fontes-base da Guira e não podem ser removidas pelo editor.");
      setError(false);
      return;
    }
    if (isBundledBaseSlot(selectedVoice, currentSlot.id)) {
      setMessage("A gravação deste surdo é o som-base embarcado no site e não pode ser removida pelo editor.");
      setError(false);
      return;
    }
    setUploading(true); setMessage("");
    try {
      const response = await fetch(`/api/music/${selectedVoice}/sounds/${currentSlot.id}/sample`, { method: "DELETE" });
      if (!response.ok) throw new Error("Não foi possível remover a gravação.");
      setSampleNames((previous) => { const next = { ...previous }; delete next[`${selectedVoice}:${currentSlot.id}`]; return next; });
      samplePreviewCacheRef.current.delete(`${selectedVoice}:${currentSlot.id}`);
      updateSlot((slot) => ({ ...slot, source: "synth" }));
      setMessage("Gravação removida. Este tipo de som voltou à síntese eletrônica.");
      setError(false);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao remover áudio."); setError(true); }
    finally { setUploading(false); }
  }

  function copyPublicToPrivate() {
    const source = items.find((item) => item.id === privateTrackId) ?? items.find((item) => item.id === privateVoice);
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
    const composition = normalizeComposition(source?.composition ?? EMPTY_COMPOSITION);
    setPrivateSoundSlots(slots);
    setPrivateSelectedSlotId(slots[0]?.id ?? "");
    setPrivateComposition(composition);
    privateContextRef.current?.replaceTrack(privateTrackId, makeTrack(privateTrackId, slots, composition));
    setMessage(`Configuração completa de ${source?.name ?? privateVoice} copiada para o rascunho privado: ${slots.length} tipo(s) de som e composição. Você pode alterá-la sem afetar o site público.`);
  }

  async function sendPrivate(snapshot: StudioDocumentSnapshot): Promise<boolean> {
    const recipients = recipientIds.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
    if (recipients.length === 0) {
      setMessage("Informe pelo menos um ID de destinatário em Detalhes para enviar o estudo privado.");
      setError(true);
      return false;
    }
    const section = snapshot.arrangement.sections.find((item) => item.id === snapshot.activeSectionId) ?? snapshot.arrangement.sections[0];
    // A trilha enviada é a da instância selecionada ("timbau#2"),
    // com instrumento = voz base no envio.
    const trackId = snapshotTrackId(snapshot);
    const entry = sectionTrackEntries(section).find((item) => item.id === trackId)
      ?? sectionTrackEntries(section).find((item) => item.voice === snapshot.selectedVoice);
    const track = entry?.track;
    if (!section || !entry || !track) {
      const name = INSTRUMENTS.find((item) => item.id === snapshot.selectedVoice)?.name ?? snapshot.selectedVoice;
      setMessage(`${name} ainda não está na parte ativa. Inclua o naipe na partitura ou selecione um instrumento que já esteja nela.`);
      setError(true);
      return false;
    }
    const isDuplicate = entry.instance > 1;
    const baseTitle = snapshot.title.trim() || privateTitle;
    const title = isDuplicate && !baseTitle.includes(entry.label)
      ? `${baseTitle} · ${entry.label}`
      : baseTitle;
    const description = isDuplicate
      ? [`Estudo da instância ${entry.label} (segundo naipe de ${INSTRUMENTS.find((item) => item.id === entry.voice)?.name ?? entry.voice}).`, privateDescription.trim()].filter(Boolean).join("\n\n")
      : privateDescription;
    setSending(true); setMessage("");
    try {
      const response = await fetch("/api/music/assignments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, instrument: entry.voice, recipientMemberIds: recipients, audience: privateAudience,
          description,
          bpm: snapshot.bpm,
          pattern: track.soundSlots[0]?.pattern ?? Array(track.beatSteps).fill(0),
          subdivision: trackSubdivision(track),
          soundSlots: track.soundSlots,
          composition: track.composition,
        }),
      });
      const data = await response.json() as { error?: string; created?: number };
      if (!response.ok) throw new Error(data.error || "Não foi possível enviar o estudo.");
      setMessage(`Estudo${isDuplicate ? ` de ${entry.label}` : ""} enviado para ${data.created} destinatário(s) do grupo ${privateAudience === "oficina" ? "Oficina BSP" : "Profissional"}. Ele não aparece no simulador público.`);
      setRecipientIds(""); setError(false); await refreshAssignments();
      return true;
    } catch (err) { setMessage(err instanceof Error ? err.message : "Erro ao enviar o estudo."); setError(true); return false; }
    finally { setSending(false); }
  }

  async function deleteAssignment(id: number) {
    const response = await fetch(`/api/music/assignments/${id}`, { method: "DELETE" });
    if (response.ok) setAssignments((previous) => previous.filter((assignment) => assignment.id !== id));
    else { setMessage("Não foi possível excluir este envio."); setError(true); }
  }


  const handlePublicSnapshot = useCallback((snapshot: StudioDocumentSnapshot) => {
    setSelected(snapshotTrackId(snapshot));
    setSelectedSlotId(snapshot.selectedSlotId);
    const section = snapshot.arrangement.sections.find((item) => item.id === snapshot.activeSectionId) ?? snapshot.arrangement.sections[0];
    if (!section) return;
    const entries = sectionTrackEntries(section);
    setItems((previous) => {
      let changed = false;
      const next = previous.map((item) => {
        const entry = entries.find((candidate) => candidate.id === item.id);
        if (!entry) return item;
        const { track } = entry;
        if (item.name === entry.label && item.beatSteps === track.beatSteps
          && JSON.stringify(item.soundSlots) === JSON.stringify(track.soundSlots)
          && JSON.stringify(item.composition) === JSON.stringify(track.composition)) return item;
        changed = true;
        return { ...item, name: entry.label, beatSteps: track.beatSteps, soundSlots: track.soundSlots, composition: track.composition };
      });
      // Instância nova criada na partitura (ex.: segundo timbau)
      // entra no painel sem esperar recarregar.
      for (const entry of entries) {
        if (next.some((item) => item.id === entry.id)) continue;
        const instrument = INSTRUMENTS.find((item) => item.id === entry.voice);
        if (!instrument) continue;
        changed = true;
        next.push({
          id: entry.id,
          voice: entry.voice,
          name: entry.label,
          family: instrument.family,
          beatSteps: entry.track.beatSteps,
          soundSlots: entry.track.soundSlots,
          composition: entry.track.composition,
        });
      }
      return changed ? next : previous;
    });
  }, []);

  const handlePrivateSnapshot = useCallback((snapshot: StudioDocumentSnapshot) => {
    setPrivateTitle(snapshot.title);
    setPrivateBpm(snapshot.bpm);
    setPrivateVoice(snapshot.selectedVoice);
    const trackId = snapshotTrackId(snapshot);
    setPrivateTrackId(trackId);
    setPrivateSelectedSlotId(snapshot.selectedSlotId);
    const section = snapshot.arrangement.sections.find((item) => item.id === snapshot.activeSectionId) ?? snapshot.arrangement.sections[0];
    const track = section?.tracks[trackId] ?? section?.tracks[snapshot.selectedVoice];
    if (!track) return;
    setPrivateSoundSlots((previous) => JSON.stringify(previous) === JSON.stringify(track.soundSlots) ? previous : track.soundSlots);
    setPrivateComposition((previous) => JSON.stringify(previous) === JSON.stringify(track.composition) ? previous : track.composition);
  }, []);

  // Documento inicial de cada destino: capturado na carga/recarga.
  // Depois disso quem manda é o compositor (e o rascunho local dele).
  // O público reconstrói primárias + duplicatas vindas da API.
  const publicDocument = useMemo<Partial<SnapshotWithTrack> | undefined>(() => loading ? undefined : ({
    title: "Exemplo público do bloco",
    bpm: BPM_DEFAULT,
    arrangement: {
      sections: [{
        id: "parte-exemplo",
        name: "Exemplo",
        bars: 2,
        tracks: Object.fromEntries(items.map((item) => [
          item.id,
          songTrackFromConfig(item.id, item.soundSlots, item.composition, trackInstanceNumber(item.id) > 1 ? item.name : undefined),
        ])) as Record<string, SongTrack>,
      }],
      mixer: { ...DEFAULT_SONG_MIXER, tracks: {} },
    },
    activeSectionId: "parte-exemplo",
    selectedVoice,
    selectedTrackId: selected,
    selectedSlotId,
  }), [loading, documentVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const privateDocument = useMemo<Partial<SnapshotWithTrack> | undefined>(() => loading ? undefined : ({
    title: privateTitle,
    bpm: privateBpm,
    arrangement: {
      sections: [{
        id: "parte-estudo",
        name: "Estudo",
        bars: 2,
        tracks: {
          [privateTrackId]: songTrackFromConfig(privateTrackId, privateSoundSlots, privateComposition),
        },
      }],
      mixer: { ...DEFAULT_SONG_MIXER, tracks: {} },
    },
    activeSectionId: "parte-estudo",
    selectedVoice: privateVoice,
    selectedTrackId: privateTrackId,
    selectedSlotId: privateSelectedSlotId,
  }), [loading, documentVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!current) return null;
  const hasSample = Boolean(currentSlot && sampleNames[`${selectedVoice}:${currentSlot.id}`]);

  function publicPanel(context: StudioDestinationPanelContext) {
    publicContextRef.current = context as PanelContext;
    const activeSection = context.snapshot.arrangement.sections.find((section) => section.id === context.snapshot.activeSectionId) ?? context.snapshot.arrangement.sections[0];
    const activeEntries = sectionTrackEntries(activeSection);
    const duplicateEntries = activeEntries.filter((entry) => entry.instance > 1);
    const isDuplicateSelected = trackInstanceNumber(selected) > 1;
    return <>
      {studyMode && <div className="rounded-3xl border border-lago/20 bg-lago-100/60 p-4">
        <p className="text-sm font-extrabold text-lago">Estudo de batida em andamento</p>
        <p className="mt-1 text-xs leading-relaxed text-tinta/70">Você veio do estudo de batida para editar o exemplo público. O estudo continua salvo neste aparelho — volte quando quiser.</p>
        <button type="button" onClick={() => onDestinationChange("composition")} className="btn btn-sol mt-3 !px-4 !py-2 text-sm">Voltar ao estudo de batida</button>
      </div>}
      <div className="rounded-3xl border border-sol/40 bg-sol-100/60 p-4">
        <p className="text-sm font-extrabold text-sol-700">Destino · Instrumentos públicos</p>
        <p className="mt-1 text-xs leading-relaxed text-tinta/70">Você está editando o exemplo na partitura completa. <strong>Publicar exemplo</strong> publica os instrumentos da parte ativa ({activeSection?.name ?? "parte ativa"}), um por um, e confirma a leitura pública. Tirar um naipe da parte não despublica o instrumento.</p>
        {duplicateEntries.length > 0 && <p className="mt-2 rounded-xl bg-white/70 p-2 text-xs font-semibold leading-relaxed text-sol-700">A parte ativa tem instâncias repetidas ({duplicateEntries.map((entry) => entry.label).join(", ")}): publicar publica também cada duplicata, com padrão e pauta próprios — não só a primária.</p>}
        <button type="button" onClick={() => void refresh()} disabled={loading} className="btn btn-creme mt-3 !px-4 !py-2 text-sm disabled:opacity-50"><RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Recarregar do servidor</button>
      </div>
      <div className="rounded-3xl border border-lago/20 bg-white p-4">
        <p className="text-sm font-bold text-lago">Biblioteca de percussão real · CC0</p>
        <p className="mt-1 text-xs leading-relaxed text-tinta/65">Importa gravações livres de surdo, dobra e martelo (com afinação), repinique, caixa, ganzá/chocalho e agogô para o banco do estúdio. Sons e padrões personalizados são preservados. O timbau baiano toca as 3 gravações reais do Felipe (open, slap e grave).</p>
        <button type="button" onClick={() => void importCc0Kit()} disabled={importingKit || loading} className="btn btn-sol mt-3 disabled:cursor-wait disabled:opacity-60">{importingKit ? "Importando gravações…" : "Importar bateria real"}</button>
      </div>
      <div className="rounded-3xl bg-areia p-4">
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-wider text-lago">Tipos de som · {current.name}</p><p className="mt-1 text-sm text-tinta/70">{current.soundSlots.length} de 10 atribuídos</p></div>
          <button type="button" onClick={addSlot} disabled={current.soundSlots.length >= 10 || selectedVoice === "guira" || selectedVoice === "timbau"} className="btn btn-sol disabled:opacity-40">＋ Novo som</button>
        </div>
        {isDuplicateSelected && <p className="mt-3 rounded-xl bg-white/80 p-3 text-xs font-semibold leading-relaxed text-sol-700">Você está editando {current.name}, uma instância repetida. O padrão ({current.beatSteps} passos) e a pauta são próprios dela e publicam separados; já as gravações (samples) são compartilhadas com a primária — enviar ou remover uma gravação aqui vale para todas as instâncias deste instrumento.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {current.soundSlots.map((slot) => <button key={slot.id} type="button" aria-pressed={currentSlot?.id === slot.id} onClick={() => setSelectedSlotId(slot.id)} className={`rounded-full px-4 py-2 text-sm font-bold ${currentSlot?.id === slot.id ? "bg-lago text-creme" : "bg-white text-tinta ring-1 ring-tinta/10"}`}>{slot.name}</button>)}
          {!current.soundSlots.length && <p className="text-sm text-tinta/60">Nenhum som criado. Use “Novo som” para começar.</p>}
        </div>
      </div>
      {currentSlot && <div className="space-y-3 rounded-3xl border border-tinta/10 bg-white p-4">
        <label className="field-label" htmlFor="sound-name">Nome deste som</label>
        <input id="sound-name" className="input" value={currentSlot.name} maxLength={36} onChange={(event) => updateSlot((slot) => ({ ...slot, name: event.target.value }))} placeholder="Ex.: Slap, Open, Tapa" />
        <label className="field-label" htmlFor="sound-source">Fonte do som</label>
        <select id="sound-source" className="input" disabled={isBundledBaseSlot(selectedVoice, currentSlot.id)} value={currentSlot.source} onChange={(event) => updateSlot((slot) => ({ ...slot, source: event.target.value as "synth" | "sample" }))}>
          <option value="synth">Sintético · timbre configurável</option><option value="sample">Gravação real · arquivo enviado</option>
        </select>
        {currentSlot.source === "sample" ? <div className="rounded-xl bg-areia p-3">
          <p className="break-words text-sm font-semibold text-tinta">{hasSample ? sampleNames[`${selectedVoice}:${currentSlot.id}`] : "Ainda não há gravação neste tipo de som."}</p>
          {hasSample && <audio key={`${selectedVoice}-${currentSlot.id}-${sampleNames[`${selectedVoice}:${currentSlot.id}`]}`} controls preload="none" className="mt-2 w-full max-w-full min-w-0" src={`/api/music/${selectedVoice}/sounds/${currentSlot.id}/sample`} />}
          {hasSample && <div className="mt-4 grid gap-4 rounded-xl bg-white p-3">
            <label className="text-xs font-bold text-tinta/75">Pitch · {currentSlot.samplePlayback.pitchSemitones > 0 ? "+" : ""}{currentSlot.samplePlayback.pitchSemitones} semitons
              <input className="mt-2 w-full accent-[#28799F]" type="range" min="-24" max="24" step="1" value={currentSlot.samplePlayback.pitchSemitones} onChange={(event) => updateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: Number(event.target.value) } }))} />
              <span className="mt-1 block font-normal text-tinta/50">−2 oitavas a +2 oitavas, pela velocidade de reprodução.</span>
            </label>
            {!isBundledBaseSlot(selectedVoice, currentSlot.id) && <label className="text-xs font-bold text-tinta/75">Duração {currentSlot.samplePlayback.durationSeconds === 0 ? "· original" : `· ${currentSlot.samplePlayback.durationSeconds.toFixed(2)} s`}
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
    </>;
  }

  function privatePanel(context: StudioDestinationPanelContext) {
    privateContextRef.current = context as PanelContext;
    const privateSection = context.snapshot.arrangement.sections.find((section) => section.id === context.snapshot.activeSectionId) ?? context.snapshot.arrangement.sections[0];
    const privateEntry = sectionTrackEntries(privateSection).find((entry) => entry.id === snapshotTrackId(context.snapshot));
    const studyInstrument = privateEntry?.label
      ?? items.find((item) => item.id === privateTrackId)?.name
      ?? INSTRUMENTS.find((item) => item.id === privateVoice)?.name
      ?? privateVoice;
    return <>
      <div className="rounded-3xl border border-sol/40 bg-sol-100/60 p-4">
        <p className="text-sm font-extrabold text-sol-700">Destino · Enviar estudo privado</p>
        <p className="mt-1 text-xs leading-relaxed text-tinta/70">A partitura pode ter vários instrumentos para montar o estudo. O envio leva a trilha do instrumento selecionado na parte ativa — agora <strong>{studyInstrument}</strong>{privateEntry && privateEntry.instance > 1 ? " (instância repetida; o título do estudo indica isso)" : ""} — só para os destinatários abaixo.</p>
      </div>
      <div className="space-y-3 rounded-3xl border border-tinta/10 bg-white p-4">
        <h4 className="font-display text-lg text-lago">Dados do estudo</h4>
        <div>
          <label className="field-label" htmlFor="private-title">Nome do estudo</label>
          <input id="private-title" className="input mt-1" value={privateTitle} onChange={(event) => { setPrivateTitle(event.target.value); context.setTitle(event.target.value); }} placeholder="Ex.: Surdo — levada 2" />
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
          <input id="private-bpm" type="range" min="40" max="220" value={privateBpm} onChange={(event) => { const bpm = Number(event.target.value); setPrivateBpm(bpm); context.setBpm(bpm); }} className="mt-1 w-full accent-[#28799F]" />
        </div>
        <button type="button" onClick={copyPublicToPrivate} className="btn btn-creme w-full">Copiar arranjo público de {studyInstrument}</button>
      </div>
      {privateVoice !== "voz" && <section className="rounded-3xl border border-tinta/10 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="font-bold text-lago">Tipos de som do estudo</h4><p className="mt-1 text-xs text-tinta/60">Cada slot mantém seu padrão, timbre e referência à gravação real.</p></div><button type="button" onClick={addPrivateSlot} disabled={privateSoundSlots.length >= 10 || privateVoice === "guira" || privateVoice === "timbau"} className="btn btn-creme disabled:opacity-40">＋ Novo som</button></div>
        <div className="mt-3 flex flex-wrap gap-2">{privateSoundSlots.map((slot) => <button key={slot.id} type="button" aria-pressed={privateCurrentSlot?.id === slot.id} onClick={() => setPrivateSelectedSlotId(slot.id)} className={`rounded-full px-4 py-2 text-sm font-bold ${privateCurrentSlot?.id === slot.id ? "bg-lago text-creme" : "bg-areia text-tinta ring-1 ring-tinta/10"}`}>{slot.name}</button>)}</div>
        {privateCurrentSlot && <div className="mt-4 grid gap-3 rounded-xl bg-areia/65 p-3">
          <label className="text-xs font-bold text-tinta/75" htmlFor="private-slot-name">Nome do som<input id="private-slot-name" className="input mt-1" maxLength={36} value={privateCurrentSlot.name} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, name: event.target.value }))} /></label>
          <label className="text-xs font-bold text-tinta/75" htmlFor="private-slot-source">Fonte configurada<select id="private-slot-source" className="input mt-1" disabled={privateVoice === "guira"} value={privateCurrentSlot.source} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, source: event.target.value as "synth" | "sample" }))}><option value="synth">Timbre sintético</option><option value="sample">Gravação real da biblioteca</option></select></label>
          {privateCurrentSlot.source === "sample" && <div className="rounded-xl bg-white p-3 text-xs text-tinta/70"><p className="font-bold text-lago">{sampleNames[`${privateVoice}:${privateCurrentSlot.id}`] ?? "A gravação será procurada na biblioteca deste instrumento e slot."}</p><div className="mt-3 grid gap-3"><label>Pitch · {privateCurrentSlot.samplePlayback.pitchSemitones > 0 ? "+" : ""}{privateCurrentSlot.samplePlayback.pitchSemitones} semitons<input className="mt-2 w-full accent-[#28799F]" type="range" min="-24" max="24" step="1" value={privateCurrentSlot.samplePlayback.pitchSemitones} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: Number(event.target.value) } }))} /></label>{privateVoice !== "guira" && <label>Duração · {privateCurrentSlot.samplePlayback.durationSeconds === 0 ? "original" : `${privateCurrentSlot.samplePlayback.durationSeconds.toFixed(2)} s`}<input className="mt-2 w-full accent-[#28799F]" type="range" min="0" max="4" step="0.05" value={privateCurrentSlot.samplePlayback.durationSeconds} onChange={(event) => updatePrivateSlot((slot) => ({ ...slot, samplePlayback: { ...slot.samplePlayback, durationSeconds: Number(event.target.value) } }))} /></label>}</div></div>}
          <div className="flex items-center justify-between gap-3"><span className="text-[11px] text-tinta/55">Remover o slot do rascunho não apaga a gravação da biblioteca.</span><button type="button" onClick={removePrivateSlot} disabled={privateSoundSlots.length <= 1} className="text-xs font-bold text-sol-700 underline disabled:opacity-40">Excluir este som</button></div>
        </div>}
      </section>}
      <div className="rounded-3xl bg-areia p-4">
        <h4 className="font-display text-lg text-lago">Entregas recentes</h4>
        <p className="mt-1 text-xs text-tinta/65">Estudos privados, só para os IDs destinatários.</p>
        <div className="mt-3 space-y-3">
          {assignments.length ? assignments.map((assignment) => <div key={assignment.id} className="rounded-2xl bg-white p-3">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-bold text-tinta">{assignment.title}</p><p className="break-words text-xs text-tinta/60">{assignment.audience === "oficina" ? "Oficina BSP" : "Profissional"} · {assignment.instrument} · {assignment.recipientMemberId}</p><p className="mt-1 text-xs text-tinta/45">{new Date(assignment.createdAt).toLocaleDateString("pt-BR")}</p></div><button type="button" onClick={() => void deleteAssignment(assignment.id)} className="text-xs font-bold text-sol-700 underline">Excluir</button></div>
          </div>) : <p className="rounded-2xl bg-white p-3 text-sm text-tinta/60">Nenhum estudo enviado por enquanto.</p>}
        </div>
      </div>
    </>;
  }

  if (loading) {
    return <section className="studio-scope mt-4 rounded-[2rem] bg-white p-6 shadow-sm ring-1 ring-tinta/10" aria-label="Carregando estúdio">
      <span className="chip bg-sol-100 text-sol-700">Área restrita · administrador</span>
      <h2 className="font-display mt-2 text-3xl text-lago">Estúdio musical BSP</h2>
      <p className="mt-2 text-sm text-tinta/65">Carregando configurações e materiais…</p>
      {message && <p role={error ? "alert" : "status"} className={`mt-3 rounded-2xl p-3 text-sm font-semibold ${error ? "bg-sol-100 text-sol-700" : "bg-lago-100 text-lago-700"}`}>{message}</p>}
    </section>;
  }

  return <div>
    <p className="studio-admin-note mt-1 hidden sm:block text-xs font-bold text-tinta/55"><span className="chip bg-sol-100 text-sol-700">Área restrita · administrador</span> <span className="ml-1">O destino fica no menu azul; a partitura é a mesma nos três destinos.</span></p>
    {message && <p role={error ? "alert" : "status"} className={`mt-3 break-words rounded-2xl p-3 text-sm font-semibold ${error ? "bg-sol-100 text-sol-700" : "bg-lago-100 text-lago-700"}`}>{message}</p>}
    {destination === "composition" ? <MusicCompositionStudio
      key="composition"
      initialDocument={transposed?.document}
      initialSongId={transposed?.songId ?? undefined}
      instruments={items.map((item) => ({ id: item.voice, trackId: item.id, name: item.name, family: item.family, soundSlots: item.soundSlots, composition: item.composition }))}
      destination={destination}
      onDestinationChange={onDestinationChange}
      canUseAdminDestinations
      showShare
      studyMode={studyMode}
      onStudyModeChange={setStudyMode}
      destinationPanel={() => <div className="rounded-3xl border border-sol/40 bg-sol-100/60 p-4">
        <p className="text-sm font-extrabold text-sol-700">Destino · Compor música inteira</p>
        <p className="mt-1 text-xs leading-relaxed text-tinta/70">Composição salva na sua conta, com os instrumentos públicos como ponto de partida. Para publicar o exemplo ou enviar estudo, troque o destino no menu azul.</p>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="btn btn-creme mt-3 !px-4 !py-2 text-sm disabled:opacity-50"><RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Atualizar instrumentos</button>
      </div>}
    /> : destination === "public" ? <MusicCompositionStudio
      key={`public-${documentVersion}`}
      instruments={items.map((item) => ({ id: item.voice, trackId: item.id, name: item.name, family: item.family, soundSlots: item.soundSlots, composition: item.composition }))}
      destination={destination}
      onDestinationChange={onDestinationChange}
      canUseAdminDestinations
      showShare={false}
      showSavedSongs={false}
      draftKey="publico"
      initialDocument={publicDocument}
      restoreDraft={publicDirtyRef.current}
      destinationAction={{ label: "Publicar exemplo", busyLabel: "Publicando…", busy: saving, disabled: loading, onClick: publishPublic }}
      destinationPanel={publicPanel}
      onSnapshotChange={handlePublicSnapshot}
    /> : <MusicCompositionStudio
      key={`private-${documentVersion}`}
      instruments={items.map((item) => ({ id: item.voice, trackId: item.id, name: item.name, family: item.family, soundSlots: item.soundSlots, composition: item.composition }))}
      destination={destination}
      onDestinationChange={onDestinationChange}
      canUseAdminDestinations
      showShare={false}
      showSavedSongs={false}
      draftKey="privado"
      initialDocument={privateDocument}
      destinationAction={{ label: "Enviar estudo privado", busyLabel: "Enviando…", busy: sending, onClick: sendPrivate }}
      destinationPanel={privatePanel}
      onSnapshotChange={handlePrivateSnapshot}
    />}
    {uploading && <p className="mt-3 text-sm font-semibold text-lago">Processando gravação de áudio…</p>}
  </div>;
}
