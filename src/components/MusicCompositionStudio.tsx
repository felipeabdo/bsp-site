"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MusicStaveEditor from "@/components/MusicStaveEditor";
import {
  BPM_DEFAULT,
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  createDefaultSoundSlot,
  normalizeComposition,
  normalizeSongArrangement,
  type InstrumentComposition,
  type SongArrangement,
  type SongSection,
  type SongTrack,
  type SoundSlot,
  type Voice,
} from "@/lib/music";
import { startSongArrangementPreview } from "@/lib/music-preview";

type StudioInstrument = {
  id: Voice;
  name: string;
  family: string;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
};
type SavedSong = {
  id: number;
  title: string;
  bpm: number;
  arrangement: SongArrangement;
  updatedAt: string;
};

const STEP_NAMES = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];
const STARTER_SECTIONS = ["Introdução", "Parte A", "Parte B", "Refrão", "Ponte", "Final"];

function makeId() {
  return `section-${Math.random().toString(36).slice(2, 10)}`;
}
function cloneTrack(track: SongTrack): SongTrack {
  return {
    soundSlots: track.soundSlots.map((slot) => ({
      ...slot,
      pattern: [...slot.pattern],
      scrapeSteps: [...(slot.scrapeSteps ?? Array(16).fill(0))],
      synth: { ...slot.synth },
      samplePlayback: { ...slot.samplePlayback },
    })),
    composition: normalizeComposition(track.composition),
  };
}
function copyPublishedTrack(instrument: StudioInstrument): SongTrack {
  const soundSlots = instrument.soundSlots.length
    ? instrument.soundSlots.map((slot) => ({ ...slot, pattern: [...slot.pattern], scrapeSteps: [...(slot.scrapeSteps ?? Array(16).fill(0))], synth: { ...slot.synth }, samplePlayback: { ...slot.samplePlayback } }))
    : instrument.id === "voz" ? [] : [createDefaultSoundSlot(INSTRUMENTS.find((item) => item.id === instrument.id)!)];
  return { soundSlots, composition: normalizeComposition(instrument.composition ?? EMPTY_COMPOSITION) };
}
function initialArrangement(): SongArrangement {
  return { sections: [{ id: "section-intro", name: "Introdução", bars: 2, tracks: {} }] };
}
function durationLabel(totalBars: number, bpm: number) {
  const seconds = Math.round(totalBars * 4 * 60 / Math.max(40, bpm));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function MusicCompositionStudio({ instruments }: { instruments: StudioInstrument[] }) {
  const [title, setTitle] = useState("Nova composição BSP");
  const [bpm, setBpm] = useState(BPM_DEFAULT);
  const [arrangement, setArrangement] = useState<SongArrangement>(initialArrangement);
  const [savedSongs, setSavedSongs] = useState<SavedSong[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<number | null>(null);
  const [activeSectionId, setActiveSectionId] = useState("section-intro");
  const [selectedVoice, setSelectedVoice] = useState<Voice>("surdo");
  const [selectedSlotId, setSelectedSlotId] = useState("sound-1");
  const [sourceMode, setSourceMode] = useState<"synth" | "real">("real");
  const [scrapeLengthSteps, setScrapeLengthSteps] = useState(8);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [previewSection, setPreviewSection] = useState(-1);
  const [previewStep, setPreviewStep] = useState(-1);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const stopPreviewRef = useRef<(() => void) | null>(null);

  const activeSection = useMemo(
    () => arrangement.sections.find((section) => section.id === activeSectionId) ?? arrangement.sections[0],
    [arrangement.sections, activeSectionId],
  );
  const currentTrack = activeSection?.tracks[selectedVoice] ?? null;
  const currentSlot = currentTrack?.soundSlots.find((slot) => slot.id === selectedSlotId) ?? currentTrack?.soundSlots[0] ?? null;
  const selectedInstrument = instruments.find((item) => item.id === selectedVoice) ?? instruments[0];
  const isMelodic = selectedVoice === "baixo" || selectedVoice === "guitarra" || selectedVoice === "metais";
  const totalBars = arrangement.sections.reduce((sum, section) => sum + section.bars, 0);
  const activeVoices = activeSection ? Object.keys(activeSection.tracks) as Voice[] : [];

  const refreshSaved = useCallback(async () => {
    const response = await fetch("/api/music/compositions", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar suas composições salvas.");
    const data = await response.json() as { compositions?: SavedSong[] };
    setSavedSongs(data.compositions ?? []);
  }, []);

  useEffect(() => {
    let alive = true;

    // A carga inicial ocorre de forma assíncrona. Mantê-la neste fluxo de
    // fetch evita atualizar estado de forma síncrona durante a montagem.
    void fetch("/api/music/compositions", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Não foi possível carregar suas composições salvas.");
        return await response.json() as { compositions?: SavedSong[] };
      })
      .then((data) => {
        if (alive) setSavedSongs(data.compositions ?? []);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setMessage(error instanceof Error ? error.message : "Erro ao carregar composições.");
        setIsError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      stopPreviewRef.current?.();
    };
  }, []);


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
    setPreviewSection(-1);
    setPreviewStep(-1);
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
      tracks: Object.fromEntries(Object.entries(activeSection.tracks).map(([voice, track]) => [voice, track ? cloneTrack(track) : track])) as SongSection["tracks"],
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

  function addTrack() {
    if (!activeSection || !selectedInstrument) return;
    if (activeSection.tracks[selectedVoice]) {
      setMessage("Esse instrumento já está nesta parte da música.");
      setIsError(true);
      return;
    }
    const track = copyPublishedTrack(selectedInstrument);
    updateSection((section) => ({ ...section, tracks: { ...section.tracks, [selectedVoice]: track } }));
    setSelectedSlotId(track.soundSlots[0]?.id ?? "");
    setMessage(`${selectedInstrument.name} adicionado à parte ${activeSection.name}, com a configuração pública como ponto de partida.`);
    setIsError(false);
  }

  function removeTrack(voice: Voice) {
    updateSection((section) => {
      const tracks = { ...section.tracks };
      delete tracks[voice];
      return { ...section, tracks };
    });
  }

  function updateTrack(update: (track: SongTrack) => SongTrack) {
    if (!currentTrack) return;
    updateSection((section) => ({
      ...section,
      tracks: { ...section.tracks, [selectedVoice]: update(section.tracks[selectedVoice]!) },
    }));
  }

  function updateCell(index: number) {
    if (!currentSlot) return;
    const value = currentSlot.pattern[index] ?? 0;
    const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
    let next = 0;
    let nextScrape = 0;
    if (selectedVoice === "guira") {
      if (value === 0) next = 1;
      else if (value === 1 && scrape === 0) { next = 1; nextScrape = scrapeLengthSteps; }
      else if (value === 1 && scrape > 0) next = 2;
      else next = 0;
    } else {
      next = (value + 1) % 3;
    }
    updateTrack((track) => ({
      ...track,
      soundSlots: track.soundSlots.map((slot) => slot.id === currentSlot.id
        ? {
            ...slot,
            pattern: slot.pattern.map((old, cell) => cell === index ? next : old),
            scrapeSteps: Array.from({ length: 16 }, (_, cell) => cell === index ? nextScrape : (slot.scrapeSteps?.[cell] ?? 0)),
          }
        : slot),
    }));
  }

  function updateComposition<K extends keyof InstrumentComposition>(key: K, index: number, value: InstrumentComposition[K][number]) {
    updateTrack((track) => ({
      ...track,
      composition: { ...track.composition, [key]: track.composition[key].map((old, cell) => cell === index ? value : old) },
    }));
  }

  function newSong() {
    stopPreview();
    setTitle("Nova composição BSP");
    setBpm(BPM_DEFAULT);
    setArrangement(initialArrangement());
    setActiveSectionId("section-intro");
    setSelectedSongId(null);
    setMessage("Nova composição criada. As partes e os instrumentos serão salvos separadamente dos arranjos públicos.");
    setIsError(false);
  }

  function loadSong(song: SavedSong) {
    stopPreview();
    const normalized = normalizeSongArrangement(song.arrangement);
    setTitle(song.title);
    setBpm(song.bpm);
    setArrangement(normalized);
    setActiveSectionId(normalized.sections[0]?.id ?? "section-intro");
    setSelectedSongId(song.id);
    const firstVoice = Object.keys(normalized.sections[0]?.tracks ?? {})[0] as Voice | undefined;
    if (firstVoice) setSelectedVoice(firstVoice);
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

  async function deleteSong(song: SavedSong) {
    if (!window.confirm(`Excluir a composição “${song.title}”?`)) return;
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

  async function playFullSong() {
    if (previewing) { stopPreview(); return; }
    if (!arrangement.sections.length || totalBars < 1) return;
    try {
      setPreparingPreview(true);
      setMessage(sourceMode === "real"
        ? "Carregando gravações reais. Onde não houver sample compatível, a prévia usa síntese como reserva."
        : "Reproduzindo com os timbres sintéticos do estúdio.");
      setIsError(false);
      const stop = await startSongArrangementPreview({
        arrangement: normalizeSongArrangement(arrangement),
        bpm,
        sourceMode,
        onPosition: (sectionIndex, step) => {
          setPreviewSection(sectionIndex);
          setPreviewStep(step);
          if (sectionIndex < 0) {
            stopPreviewRef.current = null;
            setPreviewing(false);
          }
        },
      });
      stopPreviewRef.current = stop;
      setPreviewing(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível reproduzir a composição.");
      setIsError(true);
    } finally {
      setPreparingPreview(false);
    }
  }

  const previewSectionName = previewSection >= 0 ? arrangement.sections[previewSection]?.name : "";

  return <section className="mt-7 space-y-7" aria-labelledby="full-song-title">
    <div className="rounded-3xl bg-tinta p-5 text-creme sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><span className="chip bg-sol text-creme">Composição multipista</span><h3 id="full-song-title" className="font-display mt-3 text-3xl sm:text-4xl">Compor uma música inteira</h3><p className="mt-2 max-w-2xl text-sm leading-relaxed text-creme/75">Monte introdução, partes, refrões, pontes e final. Cada instrumento tem seu próprio arranjo em cada trecho.</p></div>
        <button type="button" onClick={newSong} className="btn btn-creme">＋ Nova composição</button>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_180px]">
        <label className="text-xs font-bold text-creme/75">Nome da composição<input className="input mt-1 !bg-creme !text-tinta" value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} placeholder="Ex.: Santo Pecado — abertura" /></label>
        <label className="text-xs font-bold text-creme/75">Andamento · {bpm} BPM<input className="mt-3 w-full accent-[#F9834E]" type="range" min="40" max="220" value={bpm} onChange={(event) => setBpm(Number(event.target.value))} /></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-creme/70"><span>{arrangement.sections.length} partes</span><span>·</span><span>{totalBars} compassos</span><span>·</span><span>Duração aproximada: {durationLabel(totalBars, bpm)}</span></div>
      <div className="mt-5 flex flex-wrap gap-2">
        <label className="flex items-center gap-2 rounded-full bg-creme/10 px-3 py-2 text-xs font-bold">Fonte da prévia<select aria-label="Fonte de áudio da composição" className="rounded-full bg-creme px-3 py-1.5 text-xs font-bold text-tinta" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as "synth" | "real")}><option value="synth">Sintético</option><option value="real">Instrumentos reais</option></select></label>
        <button type="button" onClick={() => void playFullSong()} disabled={preparingPreview} className="btn btn-sol disabled:opacity-60">{preparingPreview ? "Carregando instrumentos…" : previewing ? "■ Parar música" : "▶ Ouvir música inteira"}</button>
        <button type="button" onClick={() => void saveSong()} disabled={saving || !title.trim()} className="btn btn-creme">{saving ? "Salvando…" : selectedSongId ? "Salvar alterações" : "Salvar composição"}</button>
      </div>
      <p className="mt-3 text-xs text-creme/65">No modo real, os instrumentos com gravações disponíveis usam seus samples. Baixo, guitarra, metais, voz e qualquer timbre ainda sem gravação compatível continuam sintetizados.</p>
      {previewing && <div className="mt-4 rounded-2xl bg-creme/10 p-3"><div className="flex items-center justify-between gap-2 text-xs font-bold"><span>Reproduzindo · {previewSectionName}</span><span>{previewStep >= 0 ? `${previewStep + 1}/16` : "Preparando…"}</span></div><div className="mt-2 flex gap-1">{Array.from({ length: 16 }, (_, index) => <span key={index} className={`h-2 flex-1 rounded ${previewStep === index ? "bg-sol" : index % 4 === 0 ? "bg-creme/40" : "bg-creme/15"}`} />)}</div></div>}
    </div>

    {message && <p role={isError ? "alert" : "status"} className={`rounded-2xl p-3 text-sm font-semibold ${isError ? "bg-sol-100 text-sol-700" : "bg-lago-100 text-lago-700"}`}>{message}</p>}

    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(280px,.85fr)]">
      <div className="space-y-5">
        <div className="rounded-3xl border border-tinta/10 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="font-display text-2xl text-lago">Estrutura da música</h4><p className="text-xs text-tinta/55">Cada parte pode ter duração e instrumentos diferentes.</p></div><button type="button" onClick={addSection} disabled={totalBars >= 256 || arrangement.sections.length >= 32} className="btn btn-sol disabled:opacity-40">＋ Adicionar parte</button></div>
          <div className="mt-4 space-y-2">
            {arrangement.sections.map((section, index) => <div key={section.id} className={`flex items-center gap-2 rounded-2xl border p-2 transition ${section.id === activeSectionId ? "border-lago bg-lago/5 ring-1 ring-lago/15" : "border-tinta/10 bg-areia/50"}`}>
              <button type="button" onClick={() => moveSection(section.id, -1)} disabled={index === 0} aria-label={`Mover ${section.name} para cima`} className="rounded-lg px-2 py-1 text-sm font-bold text-lago disabled:opacity-25">↑</button>
              <button type="button" onClick={() => moveSection(section.id, 1)} disabled={index === arrangement.sections.length - 1} aria-label={`Mover ${section.name} para baixo`} className="rounded-lg px-2 py-1 text-sm font-bold text-lago disabled:opacity-25">↓</button>
              <button type="button" onClick={() => { stopPreview(); setActiveSectionId(section.id); }} className="flex min-w-0 flex-1 items-center gap-3 p-1 text-left">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sol text-sm font-black text-creme">{String(index + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-bold text-tinta">{section.name}</span><span className="text-xs text-tinta/55">{section.bars} compassos · {Object.keys(section.tracks).length} naipes</span></span>
                <span className="text-xs font-bold text-lago">{section.id === activeSectionId ? "Editando" : "Abrir"}</span>
              </button>
            </div>)}
          </div>
        </div>

        {activeSection && <div className="rounded-3xl border border-tinta/10 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><span className="chip bg-sol-100 text-sol-700">Parte selecionada</span><h4 className="font-display mt-2 text-2xl text-lago">{activeSection.name}</h4></div><div className="flex flex-wrap gap-2"><button type="button" onClick={duplicateSection} className="btn btn-creme">Duplicar</button><button type="button" onClick={removeSection} disabled={arrangement.sections.length <= 1} className="btn btn-creme disabled:opacity-40">Excluir parte</button></div></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_150px]">
            <label className="field-label">Nome da parte<input className="input mt-1" value={activeSection.name} maxLength={48} onChange={(event) => updateSection((section) => ({ ...section, name: event.target.value }))} /></label>
            <label className="field-label">Compassos<input className="input mt-1" type="number" min={1} max={Math.min(64, Math.max(1, 256 - (totalBars - activeSection.bars)))} value={activeSection.bars} onChange={(event) => updateSection((section) => ({ ...section, bars: Math.min(Math.min(64, Math.max(1, 256 - (totalBars - section.bars))), Math.max(1, Number(event.target.value) || 1)) }))} /></label>
          </div>
          <div className="mt-5 border-t border-tinta/10 pt-4">
            <div className="flex flex-wrap items-end gap-2"><label className="field-label min-w-0 flex-1">Adicionar instrumento<select className="input mt-1" value={selectedVoice} onChange={(event) => setSelectedVoice(event.target.value as Voice)}>{instruments.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.name}</option>)}</select></label><button type="button" onClick={addTrack} disabled={Boolean(activeSection.tracks[selectedVoice])} className="btn btn-sol disabled:opacity-40">＋ Adicionar naipe</button></div>
            {activeVoices.length > 0 ? <div className="mt-4 flex flex-wrap gap-2">{activeVoices.map((voice) => <button key={voice} type="button" onClick={() => { setSelectedVoice(voice); setSelectedSlotId(activeSection.tracks[voice]?.soundSlots[0]?.id ?? ""); }} className={`rounded-full px-3 py-2 text-xs font-bold ${selectedVoice === voice ? "bg-lago text-creme" : "bg-areia text-tinta"}`}>{INSTRUMENTS.find((instrument) => instrument.id === voice)?.name ?? voice}</button>)}</div> : <p className="mt-4 rounded-xl bg-areia p-4 text-sm text-tinta/60">Nenhum instrumento nesta parte. Adicione o primeiro naipe para começar.</p>}
          </div>
        </div>}
      </div>

      <div className="space-y-5">
        {activeSection && currentTrack ? <div className="rounded-3xl border border-tinta/10 bg-white p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3"><div><span className="chip bg-lago text-creme">{activeSection.name}</span><h4 className="font-display mt-2 text-2xl text-lago">{selectedInstrument?.name ?? selectedVoice}</h4><p className="mt-1 text-xs text-tinta/55">Edite o arranjo deste instrumento somente nesta parte.</p></div><button type="button" onClick={() => removeTrack(selectedVoice)} className="text-xs font-bold text-sol-700 underline">Remover naipe</button></div>
          {currentTrack.soundSlots.length > 0 && <><label className="field-label mt-5">Tipo de som<select className="input mt-1" value={currentSlot?.id ?? ""} onChange={(event) => setSelectedSlotId(event.target.value)}>{currentTrack.soundSlots.map((slot) => <option key={slot.id} value={slot.id}>{slot.name}</option>)}</select></label>
            {currentSlot && <><div className="mt-4 flex flex-wrap items-center justify-between gap-2"><div><h5 className="font-bold text-tinta">Ritmo · 16 passos</h5><p className="text-xs text-tinta/55">O padrão se repete pelo número de compassos desta parte.</p></div><span className="text-xs text-lago">{currentSlot.source === "sample" ? "Gravação real configurada" : "Timbre sintético"}</span></div><div className="music-step-grid mt-3 w-full min-w-0" style={{ display: "grid", gridTemplateColumns: "repeat(8,minmax(0,1fr))", gap: "clamp(4px,1vw,8px)" }}>{currentSlot.pattern.map((value, index) => {
            const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
            const gesture = selectedVoice === "guira" && scrape > 0 ? `arrasto de ${scrape} semicolcheias` : value === 0 ? "silêncio" : selectedVoice === "guira" ? (value === 2 ? "toque seco acentuado" : "toque seco") : (value === 2 ? "acento" : "toque normal");
            return <button key={index} type="button" onClick={() => updateCell(index)} aria-label={`Passo ${index + 1}: ${gesture}`} aria-pressed={value > 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${scrape > 0 ? "ring-2 ring-sol" : ""}`}><span className="step-pad-count">{scrape > 0 ? `${index + 1} ↗` : index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>;
          })}</div>{selectedVoice === "guira" ? <div className="mt-4 rounded-xl bg-areia p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="composition-reco-reco-length" className="text-xs font-extrabold text-lago">Duração dos próximos arrastos</label><span className="text-xs font-black text-sol-700">{scrapeLengthSteps} semicolcheias</span></div>
              <input id="composition-reco-reco-length" className="mt-2 w-full accent-[#E77948]" type="range" min="1" max="64" step="1" value={scrapeLengthSteps} onChange={(event) => setScrapeLengthSteps(Number(event.target.value))} />
              <div className="flex justify-between text-[10px] font-semibold text-tinta/50"><span>1 · curto</span><span>16 · 1 compasso</span><span>64 · 4 compassos</span></div>
              <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Silêncio → seco → arrasto ↗ → seco acentuado → silêncio. O arrasto continua entre compassos e se mantém durante a reprodução da música inteira.</p>
            </div> : <p className="mt-2 text-[11px] text-tinta/50">Clique para alternar entre silêncio, toque normal e acento.</p>}</>}
          </>}
          {isMelodic && <div className="mt-5 border-t border-tinta/10 pt-4"><h5 className="font-bold text-lago">Melodia e notas</h5><MusicStaveEditor instrument={selectedVoice} composition={currentTrack.composition} onChange={updateComposition} /></div>}
          {(selectedVoice === "baixo" || selectedVoice === "guitarra") && <div className="mt-5 border-t border-tinta/10 pt-4"><h5 className="font-bold text-lago">Acordes · passo a passo</h5><div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">{currentTrack.composition.chords.map((chord, index) => <label key={index} className="text-center text-[10px] font-bold text-tinta/55">{index + 1}<input aria-label={`Acorde no passo ${index + 1}`} className="mt-1 w-full min-w-0 rounded-lg border border-tinta/10 bg-areia px-1 py-2 text-center text-xs font-bold text-tinta" value={chord} maxLength={12} onChange={(event) => updateComposition("chords", index, event.target.value)} placeholder="—" /></label>)}</div></div>}
          {selectedVoice === "guitarra" && <div className="mt-5 border-t border-tinta/10 pt-4"><h5 className="font-bold text-lago">Batida base da guitarra</h5><div className="mt-3 grid grid-cols-8 gap-1.5">{currentTrack.composition.guitarBase.map((value, index) => <button key={index} type="button" onClick={() => updateComposition("guitarBase", index, ((value + 1) % 3) as 0 | 1 | 2)} className={`rounded-lg py-2 text-xs font-bold ${value === 2 ? "bg-sol text-creme" : value === 1 ? "bg-lago text-creme" : "bg-areia text-tinta/50"}`}>{index + 1}</button>)}</div></div>}
        </div> : <div className="rounded-3xl bg-areia p-6"><h4 className="font-display text-xl text-lago">Escolha um instrumento</h4><p className="mt-2 text-sm text-tinta/65">Adicione um naipe à parte selecionada para começar a escrever sua linha.</p></div>}

        <div className="rounded-3xl border border-tinta/10 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2"><div><h4 className="font-display text-xl text-lago">Composições salvas</h4><p className="text-xs text-tinta/55">Rascunhos privados do estúdio.</p></div><button type="button" onClick={() => void refreshSaved()} disabled={loading} className="text-xs font-bold text-lago underline">Atualizar</button></div>
          {loading ? <p className="mt-4 text-sm text-tinta/55">Carregando…</p> : savedSongs.length ? <div className="mt-4 space-y-2">{savedSongs.map((song) => <div key={song.id} className={`flex items-center gap-2 rounded-xl p-3 ${selectedSongId === song.id ? "bg-lago/10" : "bg-areia/60"}`}><button type="button" onClick={() => loadSong(song)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-bold text-tinta">{song.title}</span><span className="text-xs text-tinta/55">{song.bpm} BPM · {song.arrangement.sections.length} partes</span></button><button type="button" onClick={() => void deleteSong(song)} aria-label={`Excluir ${song.title}`} className="px-2 text-sm font-bold text-sol-700">×</button></div>)}</div> : <p className="mt-4 rounded-xl bg-areia p-4 text-sm text-tinta/55">Nenhuma composição salva ainda.</p>}
        </div>
      </div>
    </div>
  </section>;
}
