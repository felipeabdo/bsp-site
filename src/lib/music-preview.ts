import {
  DEFAULT_TRACK_MIXER,
  INSTRUMENTS,
  mixerAudible,
  normalizeSongMixer,
  type InstrumentComposition,
  type NoteTechnique,
  type SongMixer,
  type SoundSlot,
  type Voice,
  createDefaultSoundSlot,
  isTimbauDoubleEvent,
  isTimbauTripletEvent,
  isValidTimbauEvent,
  timbauAttackTicks,
  timbauCellEvent,
  timbauEventAttackTicks,
  timbauEventSlotId,
  timbauEventSoundIndex,
  timbauEventSpanSteps,
  timbauNextAttackIntervalTicks,
  hasTimbauStaff,
  hasWrittenStaff,
  timbauStaffAttackTicks,
  timbauStaffSoundingDurationTicks,
  TIMBAU_SOUNDS,
  type TimbauStaffNote,
  cellIsBeatStart,
  compositionColumns,
  normalizeComposition,
  PERCUSSION_VOICES,
  bundledSampleOnsetSeconds,
  bundledSampleUrl,
  beatStepsForLength,
  sectionTrackEntries,
  ticksPerCellFor,
  timbauStaffTicks,
  trackSubdivision,
  voiceFromTrackId,
  type SongArrangement,
  type SongSection,
  type NotationMark,
  notationArticulationsAtTick,
  notationDynamicAtTick,
  notationSwingDelayTicks,
  type Subdivision,
} from "./music";
import {
  MULTISAMPLES,
  MULTISAMPLE_MAX_TRANSPOSE,
  type MultisampleArticulation,
  type MultisampleEntry,
} from "./music-multisamples";
import { chordToMidiNotes, frequencyToMidi, midiToFrequency, noteToMidi } from "./music-theory";
import { sustainedTimbauBuffer, sustainedUntilSilentBuffer } from "./timbau-sustain";

export type SourceMode = "synth" | "real" | "experimental";

/** "real" = só os sons do bloco; "experimental" = sons do bloco + placeholders. */
export const usesRealSamples = (mode: SourceMode | undefined) => mode === "real" || mode === "experimental";
export const allowsExperimental = (mode: SourceMode | undefined) => mode === "experimental";

export type MusicPreviewOptions = {
  voice: Voice;
  soundSlots: SoundSlot[];
  composition?: InstrumentComposition;
  bpm: number;
  patternOverride?: number[];
  loop?: boolean;
  sourceMode?: SourceMode;
  playbackLengthSteps?: number;
  onStep?: (step: number) => void;
  mixer?: SongMixer;
  /** Subdivisão do naipe (o Studio passa a do naipe; sem ela, deriva
   *  do marcador nos slots ou das colunas da pauta). */
  subdivision?: Subdivision;
};

/** Atualização de mixagem aplicada durante a reprodução, sem parar
 *  o transporte: mixer novo e/ou nova seleção de naipes audíveis
 *  (onlyVoices null = todos). */
export type LiveMixUpdate = {
  mixer?: SongMixer;
  /** Instâncias audíveis (ids de trilha, ex.: "timbau#2"); null = todas. */
  onlyTrackIds?: string[] | null;
  /** Compatível: vozes audíveis (vale para todas as instâncias da voz). */
  onlyVoices?: Voice[] | null;
};

/** Controle de uma reprodução em andamento. Continua chamável como
 *  a antiga função stop() para os chamadores existentes, e expõe
 *  updateMix para regular mute/solo/volume/pan/master e a seleção
 *  de naipes ao vivo, no meio do play. */
export type MusicPreviewHandle = (() => void) & {
  stop: () => void;
  updateMix: (update: LiveMixUpdate) => void;
};

function makePreviewHandle(
  stop: () => void,
  updateMix: (update: LiveMixUpdate) => void,
): MusicPreviewHandle {
  const handle = (() => stop()) as MusicPreviewHandle;
  handle.stop = stop;
  handle.updateMix = updateMix;
  return handle;
}

let sharedContext: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
/** Teto dos caches de buffers: sem evicção, cada sample/multisample
 *  carregado ficava em memória até fechar a aba (154 multisamples).
 *  Evictar é seguro: quem já está tocando guarda a própria referência
 *  ao AudioBuffer; um buffer evictado só é baixado de novo se for
 *  pedido outra vez. */
const AUDIO_BUFFER_CACHE_MAX_ENTRIES = 64;
function cacheAudioBuffer(
  cache: Map<string, Promise<AudioBuffer | null>>,
  key: string,
  pending: Promise<AudioBuffer | null>,
): void {
  cache.set(key, pending);
  // O Map mantém a ordem de inserção: o mais antigo sai primeiro.
  while (cache.size > AUDIO_BUFFER_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
function touchAudioBuffer(
  cache: Map<string, Promise<AudioBuffer | null>>,
  key: string,
  entry: Promise<AudioBuffer | null>,
): void {
  // Reuso marca como recente (LRU de verdade).
  cache.delete(key);
  cache.set(key, entry);
}
const sampleBufferCache = new Map<string, Promise<AudioBuffer | null>>();

function getAudioContext(): AudioContext {
  if (typeof window === "undefined") {
    throw new Error("AudioContext disponível apenas no navegador.");
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedContext) {
    sharedContext = new AudioCtx();
  }
  if (sharedContext.state === "suspended") {
    void sharedContext.resume();
  }
  return sharedContext;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const length = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  sharedNoiseBuffer = buffer;
  return buffer;
}

async function loadPreviewSample(ctx: AudioContext, voice: Voice, slotId: string): Promise<AudioBuffer | null> {
  const key = `${voice}:${slotId}`;
  const existing = sampleBufferCache.get(key);
  if (existing) {
    touchAudioBuffer(sampleBufferCache, key, existing);
    return existing;
  }
  const pending = (async () => {
    try {
      const response = await fetch(bundledSampleUrl(voice, slotId) ?? `/api/music/${voice}/sounds/${slotId}/sample`, { cache: "force-cache" });
      if (!response.ok) return null;
      const bytes = await response.arrayBuffer();
      return await ctx.decodeAudioData(bytes.slice(0));
    } catch {
      return null;
    }
  })();
  cacheAudioBuffer(sampleBufferCache, key, pending);
  const buffer = await pending;
  if (!buffer && sampleBufferCache.get(key) === pending) sampleBufferCache.delete(key);
  return buffer;
}

function registerActiveSource(source: AudioScheduledSourceNode, activeSources?: Set<AudioScheduledSourceNode>) {
  if (!activeSources) return;
  activeSources.add(source);
  source.addEventListener("ended", () => activeSources.delete(source), { once: true });
}

function stopActiveSources(activeSources: Set<AudioScheduledSourceNode>, ctx: AudioContext) {
  const stopAt = ctx.currentTime + 0.01;
  for (const source of activeSources) {
    try { source.stop(stopAt); } catch { /* fonte já encerrada */ }
  }
  activeSources.clear();
}

function triggerSampleVoice(
  ctx: AudioContext,
  when: number,
  buffer: AudioBuffer,
  slot: SoundSlot,
  velocity: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  durationOverrideSeconds?: number,
  loopForDuration = false,
  baseDurationSeconds?: number,
  sampleOffsetSeconds = 0,
  destination?: AudioNode,
  gainScale = 1,
): { source: AudioBufferSourceNode; gain: GainNode } {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  const pitchRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
  const baseDuration = typeof baseDurationSeconds === "number" && Number.isFinite(baseDurationSeconds) && baseDurationSeconds > 0
    ? baseDurationSeconds
    : 0;
  const tempoRate = baseDuration > 0 ? buffer.duration / baseDuration : 1;
  const playbackRate = pitchRate * tempoRate;
  const duration = durationOverrideSeconds ?? slot.samplePlayback.durationSeconds;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;

  source.buffer = buffer;
  source.playbackRate.setValueAtTime(playbackRate, when);
  source.loop = loopForDuration && safeDuration > 0;
  if (source.loop) {
    source.loopStart = 0;
    source.loopEnd = buffer.duration;
  }

  const level = (velocity === 2 ? 0.92 : 0.62) * Math.max(0, gainScale);
  gain.gain.setValueAtTime(level, when);
  if (safeDuration > 0 && durationOverrideSeconds !== undefined) {
    const fade = Math.min(0.045, safeDuration * 0.15);
    gain.gain.setValueAtTime(level, when + Math.max(0, safeDuration - fade));
    gain.gain.linearRampToValueAtTime(0.0001, when + safeDuration);
  }

  source.connect(gain);
  gain.connect(destination ?? ctx.destination);
  registerActiveSource(source, activeSources);
  // Pula o silêncio inicial do wav (Guira seco: ~57 ms) para o
  // transiente cair exatamente no passo agendado, como no guira.mp3.
  const offset = Math.min(Math.max(0, sampleOffsetSeconds), Math.max(0, buffer.duration - 0.001));
  source.start(when, offset);
  if (safeDuration > 0) source.stop(when + safeDuration);
  return { source, gain };
}

/**
 * Surdo 1, Surdo 2 e Dobra: cada toque soa até o som acabar de soar
 * de verdade — sem duração fixa em tempos. O toque representa
 * 1 tempo; a cauda passa dele. Só o próximo toque do mesmo
 * instrumento interrompe a cauda: cada voz é monofônica (o surdo 1
 * não corta o surdo 2, e vice-versa).
 *
 * Surdo 1 e 2 trazem a cauda completa pré-renderizada no mp3; a
 * Dobra continua com a cauda estendida em tempo real (ver
 * sustainedUntilSilentBuffer em timbau-sustain.ts).
 *
 * O corte não dá salto de ganho: cancela o fade agendado e desce
 * exponencialmente a partir do nível em que a cauda está
 * (setTargetAtTime, τ = 8 ms) — sem o estalo que o corte antigo
 * dava ao voltar o ganho para o nível cheio no fim do fade.
 */
type TailVoiceState = { source: AudioBufferSourceNode; gain: GainNode; level: number };
const tailVoiceByContext = new WeakMap<AudioContext, Map<Voice, TailVoiceState>>();

const TAIL_VOICES: ReadonlySet<Voice> = new Set(["surdo", "surdo2", "dobra"]);

/**
 * Surdo 1 e Surdo 2: o mp3 já traz a cauda completa pré-renderizada
 * offline (a gravação do Felipe + extensão da própria cauda, feita
 * com time-stretch de qualidade) — nada de re-síntese por grãos em
 * tempo real aqui: ela degradava a qualidade e deixava artefatos que
 * a medição não pegava mas o ouvido pegava. O sample toca cru, com
 * o corte monofônico de sempre. A dobra continua com o mecanismo
 * atual (aprovado).
 */
const BAKED_TAIL_VOICES: ReadonlySet<Voice> = new Set(["surdo", "surdo2"]);

/** Corta a cauda do toque anterior da mesma voz no instante `when`. */
function cutPreviousTailVoice(ctx: AudioContext, voice: Voice, when: number): void {
  const byVoice = tailVoiceByContext.get(ctx);
  const prev = byVoice?.get(voice);
  if (!prev) return;
  byVoice?.delete(voice);
  try {
    prev.gain.gain.cancelScheduledValues(when);
    prev.gain.gain.setTargetAtTime(0, when, 0.008);
    prev.source.stop(when + 0.08);
  } catch { /* fonte já encerrada */ }
}

/**
 * Dispara um toque de surdo/dobra como triggerSampleVoice, mas antes
 * corta a cauda do toque anterior da mesma voz no mesmo instante. A
 * assinatura espelha a de triggerSampleVoice e devolve a fonte.
 */
function triggerTailSampleVoice(
  ctx: AudioContext,
  voice: Voice,
  when: number,
  buffer: AudioBuffer,
  slot: SoundSlot,
  velocity: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  durationOverrideSeconds?: number,
  loopForDuration = false,
  baseDurationSeconds?: number,
  sampleOffsetSeconds = 0,
  destination?: AudioNode,
  gainScale = 1,
): { source: AudioBufferSourceNode; gain: GainNode } {
  cutPreviousTailVoice(ctx, voice, when);
  const played = triggerSampleVoice(ctx, when, buffer, slot, velocity, activeSources,
    durationOverrideSeconds, loopForDuration, baseDurationSeconds, sampleOffsetSeconds,
    destination, gainScale);
  const level = (velocity === 2 ? 0.92 : 0.62) * Math.max(0, gainScale);
  let byVoice = tailVoiceByContext.get(ctx);
  if (!byVoice) {
    byVoice = new Map();
    tailVoiceByContext.set(ctx, byVoice);
  }
  byVoice.set(voice, { source: played.source, gain: played.gain, level });
  played.source.addEventListener("ended", () => {
    if (tailVoiceByContext.get(ctx)?.get(voice)?.source === played.source) {
      tailVoiceByContext.get(ctx)?.delete(voice);
    }
  }, { once: true });
  return played;
}


/* ------------------------------------------------------------------ */
/* Playback melódico por sample (baixo/guitarra/metais)               */
/* ------------------------------------------------------------------ */

// Vozes que tocam a pauta/acordes com gravação real transposta.
// A voz (canto) não tem sample real e continua em síntese.
export const MELODIC_SAMPLE_VOICES = new Set<Voice>(["baixo", "guitarra", "metais", "piano", "teclado", "madeiras", "cordas"]);
// Transposição máxima a partir da raiz gravada; além disso o sample
// descaracteriza e a nota cai para o fallback de síntese.
const MELODIC_MAX_TRANSPOSE_SEMITONES = MULTISAMPLE_MAX_TRANSPOSE;

type MelodicSamplePick = { slot: SoundSlot; buffer: AudioBuffer };

/**
 * Escolhe, entre os slots source="sample" com sampleRootMidi e buffer
 * carregado, o de raiz mais próxima da nota pedida.
 */
function pickMelodicSample(
  slots: SoundSlot[],
  bufferForSlot: (slot: SoundSlot) => AudioBuffer | null | undefined,
  midi: number,
): MelodicSamplePick | null {
  let best: MelodicSamplePick | null = null;
  let bestDistance = Infinity;
  for (const slot of slots) {
    if (slot.source !== "sample") continue;
    const root = slot.sampleRootMidi;
    if (typeof root !== "number" || !Number.isFinite(root) || root < 0 || root > 127) continue;
    const distance = Math.abs(midi - root);
    if (distance > MELODIC_MAX_TRANSPOSE_SEMITONES || distance >= bestDistance) continue;
    const buffer = bufferForSlot(slot);
    if (!buffer) continue;
    best = { slot, buffer };
    bestDistance = distance;
  }
  return best;
}

function triggerMelodicSample(
  ctx: AudioContext,
  when: number,
  pick: MelodicSamplePick,
  midi: number,
  velocity: number,
  durationSeconds: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  options?: { slideFromMidi?: number; hammer?: boolean; gainScale?: number; destination?: AudioNode; technique?: NoteTechnique; techniqueAmount?: number; rootMidi?: number },
) {
  const { slot, buffer } = pick;
  const root = options?.rootMidi ?? slot.sampleRootMidi ?? midi;
  const semitones = Math.min(24, Math.max(-24, midi - root + slot.samplePlayback.pitchSemitones));
  const rate = Math.pow(2, semitones / 12);
  const duration = Math.max(0.03, durationSeconds);
  const source = ctx.createBufferSource();
  // Duração adaptada ao BPM a partir da gravação original: se o
  // valor escrito (no andamento atual) pede mais tempo do que a
  // gravação tem, a cauda é estendida com grãos da própria gravação
  // — sem buraco seco e sem síntese disfarçada. Se a gravação já
  // soa além do valor, o buffer original toca e o fade fecha no
  // fim do valor escrito.
  source.buffer = sustainedTimbauBuffer(ctx, buffer, 0, duration, rate);
  const technique = options?.technique ?? "none";
  if (options?.slideFromMidi !== undefined || technique === "slide") {
    const fromMidi = options?.slideFromMidi ?? midi - 2;
    const fromSemitones = Math.min(24, Math.max(-24, fromMidi - root + slot.samplePlayback.pitchSemitones));
    source.playbackRate.setValueAtTime(Math.pow(2, fromSemitones / 12), when);
    source.playbackRate.exponentialRampToValueAtTime(rate, when + Math.min(0.12, duration * 0.45));
  } else if (technique === "bend") {
    const amount = Math.min(2, Math.max(0.5, options?.techniqueAmount ?? 1));
    const bentRate = rate * Math.pow(2, amount / 12);
    const rise = Math.min(0.28, duration * 0.45);
    source.playbackRate.setValueAtTime(rate, when);
    source.playbackRate.exponentialRampToValueAtTime(bentRate, when + rise);
    if (duration > rise * 2.2) {
      source.playbackRate.setValueAtTime(bentRate, when + duration * 0.7);
      source.playbackRate.exponentialRampToValueAtTime(rate, when + Math.min(duration, duration * 0.7 + 0.18));
    }
  } else if (technique === "vibrato") {
    const points = Math.max(8, Math.floor(duration * 60));
    const curve = new Float32Array(points);
    for (let i = 0; i < points; i++) {
      const time = (i / (points - 1)) * duration;
      const depth = Math.min(1, Math.max(0, (time - 0.12) / 0.25)) * 0.35;
      curve[i] = rate * Math.pow(2, (Math.sin(time * 2 * Math.PI * 5.5) * depth) / 12);
    }
    source.playbackRate.setValueCurveAtTime(curve, when, duration);
  } else {
    source.playbackRate.setValueAtTime(rate, when);
  }
  const level = (velocity === 2 ? 0.9 : 0.62) * (options?.gainScale ?? 1) * (options?.hammer ? 0.75 : 1);
  const gain = ctx.createGain();
  const fade = Math.min(0.05, duration * 0.25);
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(level, when + 0.004);
  gain.gain.setValueAtTime(level, when + Math.max(0.005, duration - fade));
  gain.gain.linearRampToValueAtTime(0.0001, when + duration);
  if (options?.hammer) {
    // Hammer-on: ataque mais macio, sem nova palhetada/sopro.
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, when);
    source.connect(filter);
    filter.connect(gain);
  } else {
    source.connect(gain);
  }
  gain.connect(options?.destination ?? ctx.destination);
  registerActiveSource(source, activeSources);
  source.start(when);
  source.stop(when + duration);
}

/** Notas MIDI da abertura escolhida (chordVoicings) ou do símbolo do acorde. */
function voicingOrChordMidis(voicing: string[] | undefined, chordSymbol: string, octave = 3): number[] | null {
  if (voicing && voicing.length) {
    const midis = voicing.map((note) => noteToMidi(note)).filter((midi): midi is number => midi !== null);
    if (midis.length) return midis;
  }
  return chordSymbol ? chordToMidiNotes(chordSymbol, octave) : null;
}


/* ------------------------------------------------------------------ */
/* Multisamples reais (baixo/guitarra/metais)                          */
/* ------------------------------------------------------------------ */

const multisampleBufferCache = new Map<string, Promise<AudioBuffer | null>>();

async function loadMultisample(ctx: AudioContext, entry: MultisampleEntry): Promise<AudioBuffer | null> {
  const existing = multisampleBufferCache.get(entry.file);
  if (existing) {
    touchAudioBuffer(multisampleBufferCache, entry.file, existing);
    return existing;
  }
  const pending = (async () => {
    try {
      const response = await fetch(entry.file, { cache: "force-cache" });
      if (!response.ok) return null;
      return await ctx.decodeAudioData((await response.arrayBuffer()).slice(0));
    } catch { return null; }
  })();
  cacheAudioBuffer(multisampleBufferCache, entry.file, pending);
  const buffer = await pending;
  if (!buffer && multisampleBufferCache.get(entry.file) === pending) multisampleBufferCache.delete(entry.file);
  return buffer;
}

export function articulationForTechnique(voice: Voice, technique: NoteTechnique): MultisampleArticulation {
  if (voice === "baixo" && technique === "ghost") return "ghost";
  if (voice === "baixo" && (technique === "muted" || technique === "staccato")) return "staccato";
  if (voice === "guitarra" && technique === "hammer") return "hammer";
  if (voice === "guitarra" && (technique === "muted" || technique === "staccato")) return "staccato";
  return "normal";
}

export type RealNotePick = { entry: MultisampleEntry; transpose: number };

export function pickRealNote(voice: Voice, midi: number, technique: NoteTechnique = "none", dynamic = 3, allowExperimental = false): RealNotePick[] {
  const articulation = articulationForTechnique(voice, technique);
  const wantedVelocity = dynamic >= 4 || technique === "accent" ? "f" : dynamic <= 2 ? "p" : null;
  // Sem o modo experimental, os placeholders não entram: o som do bloco não muda.
  const inScope = (entry: MultisampleEntry) => allowExperimental || entry.fonte !== "experimental";
  const candidates = MULTISAMPLES.filter((entry) =>
    inScope(entry) && entry.voice === voice && entry.articulation === articulation
    && Math.abs(midi - entry.rootMidi) <= MULTISAMPLE_MAX_TRANSPOSE);
  const pool = candidates.length ? candidates
    : MULTISAMPLES.filter((entry) => inScope(entry) && entry.voice === voice && entry.articulation === "normal"
      && Math.abs(midi - entry.rootMidi) <= MULTISAMPLE_MAX_TRANSPOSE);
  const byInstrument = new Map<string, RealNotePick>();
  for (const entry of pool) {
    const distance = Math.abs(midi - entry.rootMidi);
    const velocityPenalty = wantedVelocity && entry.velocity !== wantedVelocity ? 0.6 : 0;
    const current = byInstrument.get(entry.instrument);
    const currentScore = current ? Math.abs(midi - current.entry.rootMidi) + (wantedVelocity && current.entry.velocity !== wantedVelocity ? 0.6 : 0) : Infinity;
    if (distance + velocityPenalty < currentScore) {
      byInstrument.set(entry.instrument, { entry, transpose: midi - entry.rootMidi });
    }
  }
  return [...byInstrument.values()];
}

export function realNoteAvailable(voice: Voice, midi: number, technique: NoteTechnique = "none", allowExperimental = false): boolean {
  return pickRealNote(voice, midi, technique, 3, allowExperimental).length > 0;
}

type LoadedRealNote = { pick: RealNotePick; buffer: AudioBuffer };
const realNoteKey = (voice: Voice, midi: number, technique: NoteTechnique, dynamic: number) =>
  `${voice}:${midi}:${articulationForTechnique(voice, technique)}:${dynamic >= 4 || technique === "accent" ? "f" : dynamic <= 2 ? "p" : "mf"}`;

async function loadRealNotes(
  ctx: AudioContext,
  requests: { voice: Voice; midi: number; technique: NoteTechnique; dynamic: number }[],
  allowExperimental = false,
): Promise<Map<string, LoadedRealNote[]>> {
  const loaded = new Map<string, LoadedRealNote[]>();
  const jobs = new Map<string, Promise<void>>();
  for (const request of requests) {
    const key = realNoteKey(request.voice, request.midi, request.technique, request.dynamic);
    if (jobs.has(key)) continue;
    jobs.set(key, (async () => {
      const picks = pickRealNote(request.voice, request.midi, request.technique, request.dynamic, allowExperimental);
      const notes: LoadedRealNote[] = [];
      for (const pick of picks) {
        const buffer = await loadMultisample(ctx, pick.entry);
        if (buffer) notes.push({ pick, buffer });
      }
      loaded.set(key, notes);
    })());
  }
  await Promise.all(jobs.values());
  return loaded;
}

function collectCompositionRequests(voice: Voice, comp: InstrumentComposition) {
  const requests: { voice: Voice; midi: number; technique: NoteTechnique; dynamic: number }[] = [];
  if (!MELODIC_SAMPLE_VOICES.has(voice)) return requests;
  // A pauta tambem toca no inicio de tempo com dinamica +1 (acento,
  // ate 5) e o dedilhado/acorde com dinamica 4 — sem pedir a variante
  // acentuada aqui, o `triggerRealNote` procuraria a chave `...:f`,
  // que nunca foi carregada, e a nota ficaria em silencio no modo real.
  // O `loadRealNotes` desduplica por chave, entao o pedido extra nao
  // custa nada quando a chave ja existe.
  const push = (midi: number, technique: NoteTechnique, dynamic: number) => {
    requests.push({ voice, midi, technique, dynamic });
    const accented = Math.min(5, dynamic + 1);
    if (accented !== dynamic) requests.push({ voice, midi, technique, dynamic: accented });
  };
  comp.notes.forEach((note, i) => {
    const midi = note?.trim() ? noteToMidi(note.trim()) : null;
    if (midi !== null) push(midi, comp.techniques[i] ?? "none", comp.dynamics?.[i] ?? 3);
  });
  comp.bassNotes.forEach((note, i) => {
    const midi = note?.trim() ? noteToMidi(note.trim()) : null;
    if (midi !== null) push(midi, comp.bassTechniques[i] ?? "none", comp.bassDynamics?.[i] ?? 3);
  });
  const markedLevels = new Set<number>();
  for (const mark of comp.notationMarks ?? []) {
    if (mark.kind === "dynamic") {
      const level = { pp: 1, p: 2, mp: 3, mf: 3, f: 4, ff: 5, sf: 5, rf: 4, sfz: 5 }[mark.value];
      if (level) markedLevels.add(level);
    }
    if (mark.kind === "hairpin") { markedLevels.add(2); markedLevels.add(4); }
  }
  if (markedLevels.size) {
    const written = [...comp.notes, ...comp.bassNotes];
    written.forEach((note, i) => {
      const midi = note?.trim() ? noteToMidi(note.trim()) : null;
      if (midi === null) return;
      const technique = i < 16 ? comp.techniques[i] ?? "none" : comp.bassTechniques[i - 16] ?? "none";
      markedLevels.forEach((level) => requests.push({ voice, midi, technique, dynamic: level }));
    });
  }
  comp.chords.forEach((chord, i) => {
    const midis = voicingOrChordMidis(comp.chordVoicings?.[i], chord?.trim() ?? "", 3) ?? [];
    midis.forEach((midi) => push(midi, "none", 3));
    const bassMidis = chord?.trim() ? chordToMidiNotes(chord.trim(), 2) ?? [] : [];
    bassMidis.slice(0, 1).forEach((midi) => push(midi, "none", 3));
  });
  return requests;
}

// Grade de voz melódica: a célula não tem altura própria; ela toca o
// sample real da raiz mais próxima do pitch do synth do slot (o mesmo
// pitch que a síntese usaria). Sem sample no alcance (ex.:
// teclado/madeiras/cordas no modo real, cujos placeholders são
// experimentais), a célula cai para a síntese atual.
function gridSampleRequests(voice: Voice, slots: SoundSlot[]): { voice: Voice; midi: number; technique: NoteTechnique; dynamic: number }[] {
  if (!MELODIC_SAMPLE_VOICES.has(voice)) return [];
  const seen = new Set<number>();
  const requests: { voice: Voice; midi: number; technique: NoteTechnique; dynamic: number }[] = [];
  for (const slot of slots) {
    const midi = frequencyToMidi(slot.synth.pitch);
    if (seen.has(midi)) continue;
    seen.add(midi);
    requests.push({ voice, midi, technique: "none", dynamic: 3 });
    requests.push({ voice, midi, technique: "none", dynamic: 4 });
  }
  return requests;
}

const DYNAMIC_GAIN = [0, 0.32, 0.5, 0.72, 0.92, 1.05];

function dynamicGain(level: number): number {
  const clamped = Math.min(5, Math.max(1, level));
  const lower = Math.floor(clamped);
  const upper = Math.min(5, lower + 1);
  return DYNAMIC_GAIN[lower] + (DYNAMIC_GAIN[upper] - DYNAMIC_GAIN[lower]) * (clamped - lower);
}

type NotationEffect = {
  dynamic: number | null;
  articulations: string[];
  gainScale: number;
  durationScale: number;
  delayTicks: number;
};

/** Efeito sonoro dos símbolos da pauta num tick: dinâmica escrita
 *  (com hairpin interpolando), articulação e swing. Sem símbolo,
 *  tudo neutro — o som aprovado não muda. */
function notationEffect(
  marks: readonly NotationMark[] | undefined,
  tick: number,
  cycleTicks = 96,
): NotationEffect {
  const dynamic = notationDynamicAtTick(marks, tick, cycleTicks);
  const articulations = notationArticulationsAtTick(marks, tick, cycleTicks);
  let gainScale = dynamic === null ? 1 : dynamicGain(dynamic) / DYNAMIC_GAIN[3];
  let durationScale = 1;
  for (const articulation of articulations) {
    if (articulation === "accent") gainScale *= 1.28;
    if (articulation === "marcato") gainScale *= 1.42;
    if (articulation === "staccato") durationScale *= 0.45;
    if (articulation === "tenuto") durationScale *= 1.15;
    if (articulation === "fermata") durationScale *= 1.8;
    if (articulation === "cesura" || articulation === "breath") durationScale *= 0.55;
  }
  return {
    dynamic,
    articulations,
    gainScale,
    durationScale,
    delayTicks: notationSwingDelayTicks(marks, tick, cycleTicks),
  };
}

function triggerRealNote(
  ctx: AudioContext,
  when: number,
  loaded: Map<string, LoadedRealNote[]>,
  voice: Voice,
  midi: number,
  technique: NoteTechnique,
  dynamic: number,
  durationSeconds: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  options?: { slideFromMidi?: number; techniqueAmount?: number; destination?: AudioNode; gainScale?: number },
): boolean {
  const notes = loaded.get(realNoteKey(voice, midi, technique, dynamic)) ?? [];
  if (!notes.length) return false;
  const sectionScale = notes.length > 1 ? 0.62 : 1;
  const softAttack = technique === "pulloff" || technique === "hammer";
  for (const { pick, buffer } of notes) {
    const slot = { samplePlayback: { pitchSemitones: 0, durationSeconds: 0 } } as SoundSlot;
    triggerMelodicSample(ctx, when, { slot, buffer }, midi,
      dynamic >= 4 ? 2 : 1,
      technique === "staccato" || technique === "muted" || technique === "ghost"
        ? Math.min(durationSeconds, 0.32) : durationSeconds,
      activeSources, {
        slideFromMidi: options?.slideFromMidi,
        hammer: softAttack && pick.entry.articulation === "normal",
        gainScale: (options?.gainScale ?? 1) * sectionScale * dynamicGain(dynamic) / 0.72
          * (technique === "ghost" ? 0.8 : 1) * (technique === "pulloff" ? 0.78 : 1),
        destination: options?.destination,
        technique,
        techniqueAmount: options?.techniqueAmount,
        rootMidi: pick.entry.rootMidi,
      });
  }
  return true;
}

export async function playRealNotesPreview(
  voice: Voice,
  midis: number[],
  options?: { technique?: NoteTechnique; techniqueAmount?: number; strum?: boolean; durationSeconds?: number },
): Promise<boolean> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const technique = options?.technique ?? "none";
  const loaded = await loadRealNotes(ctx, midis.map((midi) => ({ voice, midi, technique, dynamic: 4 })));
  const when = ctx.currentTime + 0.03;
  const gainScale = 1 / Math.sqrt(Math.max(1, midis.length));
  let played = false;
  midis.forEach((midi, index) => {
    const at = when + (options?.strum ? index * 0.045 : index * 0.012);
    played = triggerRealNote(ctx, at, loaded, voice, midi, technique, 4,
      options?.durationSeconds ?? 1.6, undefined,
      { techniqueAmount: options?.techniqueAmount, gainScale }) || played;
  });
  return played;
}

export function outOfRangeNotes(arrangement: SongArrangement, allowExperimental = false): string[] {
  const missing = new Set<string>();
  for (const section of arrangement.sections) {
    for (const { voice, track, label } of sectionTrackEntries(section)) {
      if (!MELODIC_SAMPLE_VOICES.has(voice)) continue;
      const comp = normalizeComposition(track.composition);
      for (const request of collectCompositionRequests(voice, comp)) {
        if (!realNoteAvailable(voice, request.midi, request.technique, allowExperimental)) {
          missing.add(`${label} MIDI ${request.midi}`);
        }
      }
    }
  }
  return [...missing];
}

/**
 * Roteamento persistente da sessão de reprodução: um ganho (+ pan)
 * por pista ligado ao master. Todos os eventos — inclusive os já
 * agendados na janela de lookahead — passam por esses nós, então
 * updateMix regula mute/solo/volume/pan/master e a seleção de
 * naipes imediatamente, sem parar nem reiniciar o playhead.
 */
function createMixerRouting(
  ctx: AudioContext,
  initialMixer: SongMixer,
  initialOnlyTrackIds?: string[] | null,
  initialOnlyVoices?: Voice[] | null,
) {
  let mixer = normalizeSongMixer(initialMixer);
  let allowedTrackIds = initialOnlyTrackIds ? new Set<string>(initialOnlyTrackIds) : null;
  let allowedVoices = initialOnlyVoices ? new Set<Voice>(initialOnlyVoices) : null;
  const master = ctx.createGain();
  master.gain.value = mixer.masterVolume;
  master.connect(ctx.destination);
  let masterTarget = mixer.masterVolume;
  const channels = new Map<string, {
    gain: GainNode;
    panner: StereoPannerNode | null;
    reverbSend: GainNode;
    targetGain: number;
    targetPan: number;
    targetReverb: number;
  }>();
  // Reverberação gerada no aparelho (resposta ao impulso sintética,
  // decaimento exponencial): nenhum arquivo, nenhum servidor. O
  // envio é por instrumento/instância e vale ao vivo no mixer.
  const convolver = ctx.createConvolver();
  {
    const seconds = 1.9;
    const length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    let seed = 22222;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 1073741824 - 1; };
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        data[i] = random() * Math.pow(1 - i / length, 2.6);
      }
    }
    convolver.buffer = impulse;
  }
  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = 0.9;
  convolver.connect(reverbReturn);
  reverbReturn.connect(master);

  const audibleGain = (trackId: string): number => {
    if (allowedTrackIds && !allowedTrackIds.has(trackId)) return 0;
    const voice = voiceFromTrackId(trackId);
    if (allowedVoices && (!voice || !allowedVoices.has(voice))) return 0;
    const own = mixer.tracks[trackId] ?? DEFAULT_TRACK_MIXER;
    return mixerAudible(mixer, trackId) ? own.volume : 0;
  };

  // Suavização curta anti-clique, aplicada SOMENTE ao parâmetro cujo
  // alvo mudou: mutar uma pista não re-automatiza o master nem os
  // ganhos/pans das outras pistas, que seguem tocando intocados.
  const smoothParam = (param: AudioParam, value: number) => {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, 0.006);
  };

  const applyMix = () => {
    if (Math.abs(mixer.masterVolume - masterTarget) > 1e-6) {
      masterTarget = mixer.masterVolume;
      smoothParam(master.gain, masterTarget);
    }
    for (const [trackId, channel] of channels) {
      const targetGain = audibleGain(trackId);
      if (Math.abs(targetGain - channel.targetGain) > 1e-6) {
        channel.targetGain = targetGain;
        smoothParam(channel.gain.gain, targetGain);
      }
      const targetPan = (mixer.tracks[trackId] ?? DEFAULT_TRACK_MIXER).pan;
      if (channel.panner && Math.abs(targetPan - channel.targetPan) > 1e-6) {
        channel.targetPan = targetPan;
        smoothParam(channel.panner.pan, targetPan);
      }
      const targetReverb = (mixer.tracks[trackId] ?? DEFAULT_TRACK_MIXER).reverb;
      if (Math.abs(targetReverb - channel.targetReverb) > 1e-6) {
        channel.targetReverb = targetReverb;
        smoothParam(channel.reverbSend.gain, targetReverb * 0.85);
      }
    }
  };

  const updateMix = (update: LiveMixUpdate) => {
    if (update.mixer) mixer = normalizeSongMixer(update.mixer);
    if ("onlyTrackIds" in update) {
      allowedTrackIds = update.onlyTrackIds ? new Set<string>(update.onlyTrackIds) : null;
    }
    if ("onlyVoices" in update) {
      allowedVoices = update.onlyVoices ? new Set<Voice>(update.onlyVoices) : null;
    }
    applyMix();
  };

  const destinationFor = (trackId: string): AudioNode => {
    const existing = channels.get(trackId);
    if (existing) return existing.gain;
    const own = mixer.tracks[trackId] ?? DEFAULT_TRACK_MIXER;
    const gain = ctx.createGain();
    gain.gain.value = audibleGain(trackId);
    let panner: StereoPannerNode | null = null;
    let node: AudioNode = gain;
    if (typeof ctx.createStereoPanner === "function") {
      panner = ctx.createStereoPanner();
      panner.pan.value = own.pan;
      gain.connect(panner);
      node = panner;
    }
    node.connect(master);
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = own.reverb * 0.85;
    node.connect(reverbSend);
    reverbSend.connect(convolver);
    channels.set(trackId, { gain, panner, reverbSend, targetGain: gain.gain.value, targetPan: own.pan, targetReverb: own.reverb });
    return gain;
  };

  const dispose = () => {
    for (const channel of channels.values()) {
      try { channel.gain.disconnect(); } catch { /* já desconectado */ }
      try { channel.panner?.disconnect(); } catch { /* já desconectado */ }
      try { channel.reverbSend.disconnect(); } catch { /* já desconectado */ }
    }
    channels.clear();
    try { convolver.disconnect(); } catch { /* já desconectado */ }
    try { reverbReturn.disconnect(); } catch { /* já desconectado */ }
    try { master.disconnect(); } catch { /* já desconectado */ }
  };

  return { master, destinationFor, updateMix, dispose };
}

function triggerSynthVoice(
  ctx: AudioContext,
  when: number,
  synth: SoundSlot["synth"],
  velocity: number,
  overrideFreq?: number,
  slideFromFreq?: number,
  durationOverride?: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  sustain = false,
  destination?: AudioNode,
  gainScale = 1,
) {
  const baseFreq = overrideFreq ?? synth.pitch;
  const decay = durationOverride ?? synth.decay;
  const gainLevel = (velocity === 2 ? 0.55 : 0.34) * Math.max(0, gainScale);
  const noiseMix = Math.min(100, Math.max(0, synth.noise)) / 100;
  const toneMix = 1 - noiseMix * 0.7;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(
    velocity === 2 ? Math.min(16000, synth.filterHz * 1.25) : synth.filterHz,
    when
  );
  filter.Q.setValueAtTime(1.4, when);
  filter.connect(destination ?? ctx.destination);

  if (toneMix > 0.05) {
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = synth.waveform;

    if (slideFromFreq && slideFromFreq > 0) {
      osc.frequency.setValueAtTime(slideFromFreq, when);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, baseFreq),
        when + Math.min(0.09, decay * 0.4)
      );
    } else if (!overrideFreq && baseFreq < 260) {
      osc.frequency.setValueAtTime(baseFreq * 1.35, when);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, baseFreq), when + 0.045);
    } else {
      osc.frequency.setValueAtTime(Math.max(20, baseFreq), when);
    }

    oscGain.gain.setValueAtTime(0.0001, when);
    oscGain.gain.linearRampToValueAtTime(gainLevel * toneMix, when + 0.006);
    if (sustain) {
      const fade = Math.min(0.045, decay * 0.15);
      oscGain.gain.setValueAtTime(gainLevel * toneMix, when + Math.max(0.007, decay - fade));
      oscGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    } else {
      oscGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    }

    osc.connect(oscGain);
    oscGain.connect(filter);
    registerActiveSource(osc, activeSources);
    osc.start(when);
    osc.stop(when + decay + 0.02);
  }

  if (noiseMix > 0.02) {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = sustain;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = synth.filterHz > 3500 ? "highpass" : "bandpass";
    noiseFilter.frequency.setValueAtTime(synth.filterHz, when);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, when);
    noiseGain.gain.linearRampToValueAtTime(gainLevel * noiseMix * 0.85, when + 0.004);
    if (sustain) {
      const fade = Math.min(0.045, decay * 0.15);
      noiseGain.gain.setValueAtTime(gainLevel * noiseMix * 0.85, when + Math.max(0.005, decay - fade));
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    } else {
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.05, decay * 0.85));
    }

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(destination ?? ctx.destination);
    registerActiveSource(noise, activeSources);
    noise.start(when);
    noise.stop(when + decay + 0.02);
  }
}

/** Toca um evento do Timbau (grade única) no instante `when`.
 *  Open, slap e grave soam até o próximo toque entrar, sem buraco
 *  seco: `sustainIntervalsSeconds` traz, para cada ataque da figura,
 *  o intervalo até o próximo ataque do Timbau. Se a gravação acaba
 *  antes, a cauda é estendida com grãos da própria gravação sob um
 *  envelope de decaimento (ver timbau-sustain.ts); se ela já soa além
 *  do próximo toque, toca o buffer inteiro, sem corte — a sobra
 *  cheia continua sobreposta. Os ataques vêm de
 *  `timbauEventAttackTicks` (1 tick = 1/6 de passo): simples [0],
 *  duplo [0, 12] (duas colcheias num tempo inteiro), tercinas nas
 *  posições 0/4/8 que soam. Sem sample (modo sintético), cai para a
 *  síntese do slot, com o decaimento dimensionado pelo intervalo. */
function triggerTimbauEvent(
  ctx: AudioContext,
  when: number,
  event: number,
  slotFor: (slotId: string) => SoundSlot | undefined,
  bufferFor: (slotId: string) => AudioBuffer | null | undefined,
  tickSeconds: number,
  activeSources: Set<AudioScheduledSourceNode>,
  simpleVelocity = 1,
  destination?: AudioNode,
  sustainIntervalsSeconds: readonly number[] = [],
  gainScale = 1,
): void {
  const slotId = timbauEventSlotId(event);
  const slot = slotFor(slotId);
  if (!slot) return;
  const sample = slot.source === "sample" ? bufferFor(slotId) : null;
  const onset = bundledSampleOnsetSeconds("timbau", slotId);
  const playHit = (at: number, velocity: number, intervalSeconds = 0) => {
    if (sample) {
      const playbackRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
      const sustained = sustainedTimbauBuffer(ctx, sample, onset, intervalSeconds, playbackRate);
      triggerSampleVoice(ctx, at, sustained, slot, velocity, activeSources, undefined, false, undefined, onset, destination, gainScale);
    } else {
      const decay = intervalSeconds > 0
        ? Math.max(slot.synth.decay, Math.min(intervalSeconds, 3))
        : undefined;
      triggerSynthVoice(ctx, at, slot.synth, velocity, undefined, undefined, decay, activeSources, false, destination, gainScale);
    }
  };
  // Acento de início de tempo só no toque simples, como nas demais
  // vozes de percussão; duplo e tercinas tocam sem acento.
  const velocity = isTimbauDoubleEvent(event) || isTimbauTripletEvent(event) ? 1 : simpleVelocity;
  timbauEventAttackTicks(event).forEach((tick, index) => {
    playHit(when + tick * tickSeconds, velocity, sustainIntervalsSeconds[index] ?? 0);
  });
}

/** Toca uma nota escrita na pauta do Timbau. Só gravação real:
 *  sem sample carregado, silêncio honesto — nunca síntese. A nota
 *  sustenta pela duração escrita (cauda estendida com grãos da
 *  própria gravação) e desvanhece no fim dela, mesmo se a gravação
 *  natural for mais longa. */
function triggerTimbauStaffNote(
  ctx: AudioContext,
  when: number,
  note: TimbauStaffNote,
  slots: readonly SoundSlot[],
  bufferFor: (slotId: string) => AudioBuffer | null | undefined,
  tickSeconds: number,
  activeSources: Set<AudioScheduledSourceNode>,
  destination?: AudioNode,
  nextAttackIntervalTicks?: number | null,
  soundingDurationTicks?: number,
  effect?: { gainScale?: number; durationScale?: number; dynamic?: number | null },
): void {
  if (note.sound === "rest" || note.tieStop) return;
  const slotId = TIMBAU_SOUNDS.find((sound) => sound.id === note.sound)?.slotId ?? "sound-1";
  const slot = slots.find((item) => item.id === slotId) ?? slots[0];
  const sample = bufferFor(slotId);
  if (!slot || !sample) return;
  const writtenTicks = soundingDurationTicks ?? note.durationTicks;
  const durationTicks = nextAttackIntervalTicks && nextAttackIntervalTicks > 0
    ? Math.min(writtenTicks, nextAttackIntervalTicks)
    : writtenTicks;
  const durationSeconds = Math.max(0.01, durationTicks * tickSeconds * (effect?.durationScale ?? 1));
  const onset = bundledSampleOnsetSeconds("timbau", slotId);
  const playbackRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
  const sustained = sustainedTimbauBuffer(ctx, sample, onset, durationSeconds, playbackRate);
  triggerSampleVoice(
    ctx,
    when,
    sustained,
    slot,
    (effect?.dynamic ?? note.dynamic ?? 3) >= 4 ? 2 : 1,
    activeSources,
    durationSeconds,
    false,
    undefined,
    onset,
    destination,
    effect?.gainScale ?? 1,
  );
}

/** Altura central da pauta de percussão: linha do meio = C4 = som
 *  natural do instrumento. Acima transpõe a gravação real para o
 *  agudo, abaixo para o grave (teto de uma oitava para não
 *  descaracterizar); instrumento com vários sons (slots) usa o som
 *  cuja altura de referência está mais perto da nota escrita. */
const PERCUSSION_STAFF_CENTER_MIDI = 60;

/** Duração que soa de uma nota da pauta genérica, somando a cadeia
 *  de ligaduras (mesma nota encostada com tie). */
function writtenSoundingSteps(
  notes: readonly string[],
  durations: readonly number[],
  ties: readonly boolean[],
  step: number,
): number {
  let total = Math.max(1, durations[step] ?? 1);
  let current = step;
  while (ties[current] && current + 1 < notes.length && notes[current + 1]?.trim() === notes[step]?.trim()) {
    current += 1;
    total += Math.max(1, durations[current] ?? 1);
  }
  return total;
}

/** Toca uma nota escrita na pauta de um instrumento de percussão.
 *  Com gravação real (modo real), o som é a gravação do instrumento
 *  transposta pela altura escrita e sustentada pela duração
 *  escrita no BPM atual (cauda estendida da própria gravação,
 *  sem buraco seco; sobra natural além do valor não é cortada).
 *  Sem gravação (ex.: caixa), síntese honesta na altura e duração
 *  escritas. Guira mantém os sons aprovados: valor de 1 passo =
 *  seco, 2+ passos = arrasto, sem transpor a gravação. Timbau sem
 *  pauta própria: altura escolhe grave/open/slap. */
function triggerPercussionStaffNote(
  ctx: AudioContext,
  when: number,
  voice: Voice,
  slots: readonly SoundSlot[],
  bufferFor: (slotId: string) => AudioBuffer | null | undefined,
  midi: number,
  durationSteps: number,
  stepSeconds: number,
  dynamic: number,
  activeSources: Set<AudioScheduledSourceNode> | undefined,
  destination: AudioNode | undefined,
  gainScale: number,
  useReal: boolean,
  /** Ticks por célula (6 em semicolcheia, 3 em fusa): a duração do
   *  Timbau na pauta é em ticks, não em passos. */
  ticksPerCell = 6,
): boolean {
  const durationSeconds = Math.max(0.03, durationSteps * stepSeconds);
  const velocity = dynamic >= 4 ? 2 : 1;
  if (voice === "guira") {
    const slotId = durationSteps >= 2 ? "sound-2" : "sound-1";
    const slot = slots.find((item) => item.id === slotId) ?? slots[0];
    const sample = slot ? bufferFor(slot.id) : null;
    if (!slot || !sample) return false;
    triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources,
      durationSeconds, false, undefined,
      bundledSampleOnsetSeconds(voice, slot.id), destination, gainScale);
    return true;
  }
  if (voice === "timbau") {
    const sound = midi >= 65 ? "slap" : midi <= 55 ? "grave" : "open";
    const slotId = TIMBAU_SOUNDS.find((item) => item.id === sound)?.slotId ?? "sound-1";
    if (!bufferFor(slotId)) return false;
    triggerTimbauStaffNote(ctx, when,
      { tick: 0, durationTicks: Math.max(1, Math.round(durationSteps * ticksPerCell)), sound, dynamic },
      slots, bufferFor, stepSeconds / ticksPerCell, activeSources ?? new Set(), destination,
      null, Math.max(1, Math.round(durationSteps * ticksPerCell)), { gainScale });
    return true;
  }
  // Som mais próximo da altura escrita entre os slots com gravação.
  const byPitchDistance = [...slots].sort((a, b) =>
    Math.abs(frequencyToMidi(a.synth.pitch) - midi) - Math.abs(frequencyToMidi(b.synth.pitch) - midi));
  if (useReal) {
    for (const slot of byPitchDistance) {
      if (slot.source !== "sample") continue;
      const sample = bufferFor(slot.id);
      if (!sample) continue;
      const transpose = Math.min(12, Math.max(-12, midi - PERCUSSION_STAFF_CENTER_MIDI))
        + slot.samplePlayback.pitchSemitones;
      const rate = Math.pow(2, transpose / 12);
      const onset = bundledSampleOnsetSeconds(voice, slot.id);
      // Surdo 1, Surdo 2 e Dobra: o valor escrito representa o tempo,
      // e o toque soa até o som acabar de soar (a cauda passa do
      // valor); o próximo toque da mesma voz corta a cauda. Nas
      // demais vozes vale o valor escrito.
      const isTailVoice = TAIL_VOICES.has(voice);
      const sustained = isTailVoice && !BAKED_TAIL_VOICES.has(voice)
        ? sustainedUntilSilentBuffer(ctx, sample, onset, rate, { junctionFill: voice === "surdo" || voice === "surdo2", smoothTail: voice === "surdo" || voice === "surdo2" ? "both" : undefined })
        : isTailVoice
          ? sample
          : sustainedTimbauBuffer(ctx, sample, onset, durationSeconds, rate);
      const extended = sustained !== sample;
      const hitDuration = extended
        ? isTailVoice
          ? (sustained.duration - onset) / rate
          : durationSeconds
        : isTailVoice
          ? (sample.duration - onset) / rate
          : undefined;
      const playedSlot = { ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: transpose } };
      if (isTailVoice) {
        triggerTailSampleVoice(ctx, voice, when, sustained, playedSlot,
          velocity, activeSources,
          // A cauda acaba no silêncio; o fade fecha no fim dela.
          hitDuration,
          false, undefined, onset, destination, gainScale);
      } else {
        triggerSampleVoice(ctx, when, sustained, playedSlot,
          velocity, activeSources,
          // Estendida: fecha com fade no fim do valor escrito.
          // Natural mais longa que o valor: sobra cheia sem corte.
          hitDuration,
          false, undefined, onset, destination, gainScale);
      }
      return true;
    }
  }
  const slot = byPitchDistance[0] ?? slots[0];
  if (!slot) return false;
  triggerSynthVoice(ctx, when, slot.synth, velocity, midiToFrequency(midi),
    undefined, durationSeconds, activeSources, true, destination, gainScale);
  return true;
}

/** Audição de uma nota da pauta do Timbau ao clicar nela: toca a
 *  gravação real do som escrito, pela duração escrita (92 BPM de
 *  referência), sem dar play na música e sem síntese. */
export async function auditionTimbauStaffNote(
  note: TimbauStaffNote,
  soundingDurationTicks?: number,
  effect?: { gainScale?: number; durationScale?: number; dynamic?: number },
): Promise<void> {
  if (note.sound === "rest") return;
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const slotId = TIMBAU_SOUNDS.find((sound) => sound.id === note.sound)?.slotId ?? "sound-1";
  const sample = await loadPreviewSample(ctx, "timbau", slotId);
  if (!sample) return;
  const instrument = INSTRUMENTS.find((item) => item.id === "timbau") ?? INSTRUMENTS[0];
  const slot = createDefaultSoundSlot(instrument);
  const durationSeconds = Math.max(0.05, (soundingDurationTicks ?? note.durationTicks) * (60 / 92 / 12) * (effect?.durationScale ?? 1));
  const onset = bundledSampleOnsetSeconds("timbau", slotId);
  const sustained = sustainedTimbauBuffer(ctx, sample, onset, durationSeconds, 1);
  triggerSampleVoice(
    ctx,
    ctx.currentTime + 0.01,
    sustained,
    slot,
    (effect?.dynamic ?? note.dynamic ?? 3) >= 4 ? 2 : 1,
    undefined,
    durationSeconds,
    false,
    undefined,
    onset,
    undefined,
    effect?.gainScale ?? 1,
  );
}


/** Audição de uma nota da pauta genérica/melódica/percussão ao
 *  clicar nela: sample real quando existe (multisample melódico ou
 *  gravação do slot), senão a síntese atual do instrumento — a
 *  mesma que a reprodução usaria, sem fingir gravação. */
export async function auditionStaffNote(options: {
  voice: Voice;
  note?: string;
  durationSteps?: number;
  dynamic?: number;
  technique?: NoteTechnique;
  sourceMode?: SourceMode;
  soundSlots?: SoundSlot[];
  /** Subdivisão do naipe: a duração escrita é em células (1 = fusa
   *  em 32, semicolcheia em 16). */
  subdivision?: Subdivision;
}): Promise<boolean> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const instrument = INSTRUMENTS.find((item) => item.id === options.voice) ?? INSTRUMENTS[0];
  const slots = options.soundSlots?.length ? options.soundSlots : [createDefaultSoundSlot(instrument)];
  const slot = slots[0];
  const when = ctx.currentTime + 0.02;
  const subdivision = options.subdivision ?? 16;
  const cellSeconds = 60 / 92 / (subdivision / 4);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const durationSeconds = Math.max(0.12, (options.durationSteps ?? 2) * cellSeconds);
  const dynamic = options.dynamic ?? 3;
  const midi = options.note ? noteToMidi(options.note) : null;
  const useReal = usesRealSamples(options.sourceMode ?? "real");
  if (midi !== null && useReal && MELODIC_SAMPLE_VOICES.has(options.voice)) {
    const loaded = await loadRealNotes(ctx, [{
      voice: options.voice, midi, technique: options.technique ?? "none", dynamic: Math.round(dynamic),
    }], allowsExperimental(options.sourceMode));
    if (triggerRealNote(ctx, when, loaded, options.voice, midi, options.technique ?? "none",
      dynamic, durationSeconds, undefined, {})) return true;
  }
  if (PERCUSSION_VOICES.has(options.voice)) {
    // Clicar na nota toca o som dela: gravação real transposta pela
    // altura escrita (Guira: seco/arrasto pelo valor), sustentada
    // pela duração escrita; sem gravação, síntese honesta.
    const buffers = new Map<string, AudioBuffer | null>();
    await Promise.all(slots.map(async (item) => {
      buffers.set(item.id, await loadPreviewSample(ctx, options.voice, item.id));
    }));
    const played = triggerPercussionStaffNote(ctx, when, options.voice, slots,
      (slotId) => buffers.get(slotId), midi ?? PERCUSSION_STAFF_CENTER_MIDI,
      Math.max(1, options.durationSteps ?? 2), cellSeconds,
      dynamic, undefined, undefined, 1,
      useReal || options.voice === "guira" || options.voice === "timbau", ticksPerCell);
    if (played) return true;
    if (options.voice === "guira" || options.voice === "timbau") return false;
  }
  triggerSynthVoice(ctx, when, slot.synth, dynamic >= 4 ? 2 : 1,
    midi !== null ? midiToFrequency(midi) : undefined, undefined,
    Math.max(slot.synth.decay, durationSeconds * 0.8));
  return true;
}


/** Audição de uma célula do editor de batidas ao clicar nela: toca o
 *  som do estado resultante da célula (a cor que ficou) como
 *  referência — um toque só, sem dar play na grade e sem mexer no que
 *  já estava tocando. O som é o mesmo que a reprodução usaria para
 *  aquela célula (mesmo sample/voz e mesma duração no BPM atual):
 *  Guira seco/arrasto/tercina, Timbau com a figura inteira
 *  (simples, duplo e tercinas) e, nas demais vozes, o toque normal
 *  (valor 1) ou o acento (valor 2) do slot da grade. Célula vazia
 *  não toca nada. Sem síntese fingindo gravação: onde a reprodução
 *  usa sample real, a audição usa o mesmo sample. */
export async function auditionBeatCell(options: {
  voice: Voice;
  slot: SoundSlot;
  soundSlots: SoundSlot[];
  bpm: number;
  sourceMode?: SourceMode;
  guiraKind?: "dry" | "drag" | "triplet";
  timbauEvent?: number;
  /** Subdivisão do naipe: o seco da Guira é 1 célula (0,125 tempo
   *  em fusa, 0,25 em semicolcheia). */
  subdivision?: Subdivision;
  value?: number;
}): Promise<boolean> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const bpm = Math.min(260, Math.max(40, options.bpm || 92));
  const beatSeconds = 60 / bpm;
  const stepSeconds = beatSeconds / 4;
  const tickSeconds = beatSeconds / 24;
  const when = ctx.currentTime + 0.02;
  const sourceMode = options.voice === "guira" ? "real" : (options.sourceMode ?? "synth");
  const useReal = usesRealSamples(sourceMode);

  if (options.voice === "guira") {
    const kind = options.guiraKind;
    if (!kind) return false;
    const slotId = kind === "drag" ? "sound-2" : "sound-1";
    const slot = options.soundSlots.find((item) => item.id === slotId) ?? options.slot;
    const sample = slot.source === "sample" ? await loadPreviewSample(ctx, "guira", slot.id) : null;
    if (!sample) return false;
    const onset = bundledSampleOnsetSeconds("guira", slot.id);
    if (kind === "triplet") {
      // 3 secos em 2 passos (ataques nos ticks 0, 4 e 8), cada hit com
      // a sobra de 4 ticks — igual à reprodução.
      for (let hit = 0; hit < 3; hit++) {
        triggerSampleVoice(ctx, when + hit * 4 * tickSeconds, sample, slot, 1, undefined, beatSeconds / 6, false, undefined, onset);
      }
    } else {
      triggerSampleVoice(ctx, when, sample, slot, 1, undefined, beatSeconds * (kind === "drag" ? 0.5 : ticksPerCellFor(options.subdivision ?? 16) / 24), false, undefined, onset);
    }
    return true;
  }

  if (options.voice === "timbau") {
    const event = options.timbauEvent ?? 0;
    if (!isValidTimbauEvent(event)) return false;
    const slotId = timbauEventSlotId(event);
    const slot = options.soundSlots.find((item) => item.id === slotId) ?? options.slot;
    const sample = slot.source === "sample" ? await loadPreviewSample(ctx, "timbau", slotId) : null;
    // Cada ataque sustenta até o próximo ataque da figura; o último,
    // até o fim da figura — como na reprodução, sem o próximo toque
    // da grade para sustentar até ele.
    const spanTicks = timbauEventSpanSteps(event) * 6;
    const attacks = timbauEventAttackTicks(event);
    const sustainIntervals = attacks.map((attack, attackIndex) => {
      const nextAttack = attacks[attackIndex + 1] ?? spanTicks;
      return (nextAttack - attack) * tickSeconds;
    });
    triggerTimbauEvent(
      ctx, when, event,
      (id) => options.soundSlots.find((item) => item.id === id),
      (id) => (id === slotId ? sample : null),
      tickSeconds, new Set(), 1, undefined, sustainIntervals, 1,
    );
    return true;
  }

  const value = options.value ?? 0;
  if (value <= 0) return false;
  const slot = options.slot;
  const velocity = value >= 2 ? 2 : 1;
  const sample = useReal && slot.source === "sample" ? await loadPreviewSample(ctx, options.voice, slot.id) : null;
  if (sample) {
    // Surdo 1, Surdo 2 e Dobra: a audição do tempo soa até o som
    // acabar de soar, com o mesmo comportamento da reprodução — a
    // referência que se ouve no clique é o som que soa na grade.
    const isTailVoice = TAIL_VOICES.has(options.voice);
    const onset = bundledSampleOnsetSeconds(options.voice, slot.id);
    const rate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
    const hit = isTailVoice && !BAKED_TAIL_VOICES.has(options.voice)
      ? sustainedUntilSilentBuffer(ctx, sample, onset, rate, { junctionFill: options.voice === "surdo" || options.voice === "surdo2", smoothTail: options.voice === "surdo" || options.voice === "surdo2" ? "both" : undefined })
      : sample;
    const hitDuration = isTailVoice ? (hit.duration - onset) / rate : undefined;
    if (isTailVoice) {
      triggerTailSampleVoice(ctx, options.voice, when, hit, slot, velocity, undefined, hitDuration, false, undefined, onset);
    } else {
      triggerSampleVoice(ctx, when, hit, slot, velocity, undefined, hitDuration, false, undefined, onset);
    }
    return true;
  }
  if (useReal && MELODIC_SAMPLE_VOICES.has(options.voice)) {
    const midi = frequencyToMidi(slot.synth.pitch);
    const dynamic = velocity === 2 ? 4 : 3;
    const loaded = await loadRealNotes(ctx, [{ voice: options.voice, midi, technique: "none", dynamic }], allowsExperimental(sourceMode));
    if (triggerRealNote(ctx, when, loaded, options.voice, midi, "none", dynamic, slot.synth.decay, undefined, {})) return true;
  }
  triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, undefined, undefined, false, undefined, 1);
  return true;
}

export async function startMusicPreview(options: MusicPreviewOptions): Promise<MusicPreviewHandle> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") {
    await ctx.resume();
  }

  const instrument = INSTRUMENTS.find((item) => item.id === options.voice) ?? INSTRUMENTS[0];
  const slots = options.soundSlots.length
    ? options.soundSlots
    : [createDefaultSoundSlot(instrument)];
  const comp = normalizeComposition(options.composition);
  // Subdivisão do naipe: explícita, marcador nos slots normalizados
  // ou 32 colunas na pauta. Não deriva do formato ×3 dos eventos
  // (em v1, 3 ticks por passo é o formato nativo, não fusa).
  const subdivision = options.subdivision
    ?? slots.find((slot) => slot.subdivision === 32)?.subdivision
    ?? (compositionColumns(comp) === 32 ? 32 : 16);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const bpm = Math.min(260, Math.max(40, options.bpm || 92));
  const beatSeconds = 60 / bpm;
  const advancedGuira = options.voice === "guira" && Array.isArray(slots[0]?.guiraEvents) && slots[0].guiraEvents.length >= 96;
  const timbauStaffActive = options.voice === "timbau" && hasTimbauStaff(comp);
  // Pauta escrita (qualquer instrumento) assume o som: a grade fica
  // muda para não dobrar. Pauta vazia: quem soa é a grade.
  const staffActive = !timbauStaffActive && hasWrittenStaff(comp);
  const advancedTimbau = options.voice === "timbau"
    && (timbauStaffActive || (Array.isArray(slots[0]?.timbauEvents) && slots[0].timbauEvents.length >= 96));
  const advanced = advancedGuira || advancedTimbau;
  // Ciclo da prévia: o tamanho do trecho (16/32/64 passos) ou da
  // pauta escrita do Timbau, o que for maior. A pauta melódica de
  // 16 passos se repete dentro do ciclo.
  const patternSteps = beatStepsForLength(Math.max(16, ...slots.map((slot) => slot.pattern?.length ?? 16)));
  const staffTicks = timbauStaffActive ? timbauStaffTicks(comp) : 96;
  const cycleSteps = advanced
    ? Math.max(patternSteps, Math.ceil(staffTicks / ticksPerCell))
    : patternSteps;
  const cycleTicks = cycleSteps * ticksPerCell;
  const stepsPerBar = advanced ? cycleTicks : cycleSteps;
  const stepSeconds = beatSeconds / (advanced ? 24 : subdivision / 4);
  const loop = options.loop ?? true;
  const requestedLength = Math.round(options.playbackLengthSteps ?? stepsPerBar);
  const playbackLengthSteps = advanced
    ? Math.min(768 * 4, Math.max(1, requestedLength))
    : Math.min(256, Math.max(16, requestedLength));
  const timbauMaster = advancedTimbau
    ? slots.find((slot) => slot.id === "sound-1") ?? slots[0]
    : null;
  const timbauAttackTickList = timbauStaffActive
    ? timbauStaffAttackTicks(comp.timbauStaff)
    : timbauMaster
      ? timbauAttackTicks(Array.from({ length: patternSteps }, (_, index) => timbauCellEvent(timbauMaster, index, ticksPerCell)))
      : [];
  const sourceMode = options.voice === "guira" ? "real" : (options.sourceMode ?? "synth");
  const useReal = usesRealSamples(sourceMode);
  const allowExperimental = allowsExperimental(sourceMode);
  const sampleBuffers = new Map<string, AudioBuffer | null>();
  if (useReal || timbauStaffActive || (staffActive && PERCUSSION_VOICES.has(options.voice))) {
    const loaded = await Promise.all(slots.map(async (slot) => [slot.id, slot.source === "sample" ? await loadPreviewSample(ctx, options.voice, slot.id) : null] as const));
    for (const [slotId, buffer] of loaded) sampleBuffers.set(slotId, buffer);
  }
  const realNotes = useReal
    ? await loadRealNotes(ctx, [...collectCompositionRequests(options.voice, comp), ...gridSampleRequests(options.voice, slots)], allowExperimental)
    : new Map<string, LoadedRealNote[]>();
  const routing = createMixerRouting(ctx, normalizeSongMixer(options.mixer), [options.voice]);
  const trackDestination = routing.destinationFor(options.voice);
  if (options.voice === "guira") {
    const missingSamples = slots.filter((slot) => slot.source === "sample" && !sampleBuffers.get(slot.id));
    if (missingSamples.length) throw new Error("Não consegui carregar as gravações reais da Guira (seco/arrastado). Confira os arquivos embarcados da Guira.");
  }

  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let currentStep = 0;
  let nextNoteTime = ctx.currentTime + 0.03;
  let activeChordSymbol = "";
  let activeChordVoicing: string[] = [];
  let timerId: ReturnType<typeof setInterval> | null = null;
  const uiTimers: ReturnType<typeof setTimeout>[] = [];

  function scheduleStep(step: number, baseWhen: number, absoluteStep = 0) {
    const compositionStep = (advanced ? Math.floor(step / ticksPerCell) : step) % subdivision;
    const patternStep = (advanced ? Math.floor(step / ticksPerCell) : step) % patternSteps;
    // Acento de tempo: o início de cada tempo da fórmula soa um pouco
    // mais forte. A Guira fica fora — o som aprovado dela não se mexe.
    const onBeatStart = options.voice !== "guira"
      && cellIsBeatStart(compositionStep, comp.timeSignature ?? "4/4", subdivision);
    const effect = notationEffect(
      comp.notationMarks,
      timbauStaffActive ? step % staffTicks : compositionStep * ticksPerCell,
      timbauStaffActive ? staffTicks : 96,
    );
    const when = baseWhen + effect.delayTicks * (beatSeconds / 24);
    if (advancedGuira && !staffActive) {
      const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
      const eventType = step % ticksPerCell === 0 ? master.guiraEvents?.[patternStep * ticksPerCell] ?? 0 : 0;
      if (eventType > 0) {
        const slot = slots.find((item) => item.id === (eventType === 2 ? "sound-2" : "sound-1")) ?? master;
        // Fixo, sem duração configurável: seco = 1 célula (0,25
        // tempo em semicolcheia, 0,125 em fusa), arrasto = 2 passos (0,5).
        // Tercina = 3 secos dentro de 2 passos (0,5): os ataques
        // caem a cada 4 dos 12 ticks do trecho (ticks 0, 4 e 8).
        // Durações salvas antes são ignoradas; o sample toca na
        // velocidade natural e é cortado no fim do(s) passo(s).
        const durationSeconds = beatSeconds * (eventType === 2 || eventType === 3 ? 0.5 : ticksPerCell / 24);
        const activeUntil = activeUntilBySlot.get("guira") ?? -1;
        if (when + 1e-9 >= activeUntil) {
          activeUntilBySlot.set("guira", when + durationSeconds);
          const sample = useReal && slot.source === "sample" ? sampleBuffers.get(slot.id) : null;
          if (sample) {
            if (eventType === 3) {
              // 3 secos no espaço de 2 passos: ataques a cada 4 ticks
              // (ticks 0, 4 e 8). Cada hit ganha a sobra do trecho
              // (4 ticks): a cauda de cada seco decai até o ataque
              // seguinte, sem o corte seco e robótico — os ataques
              // continuam nos ticks 0, 4 e 8, então o ritmo não muda.
              // (Antes só o último hit tinha a sobra; os 2 primeiros
              // eram cortados após 1 tick. Felipe pediu a sobra nos 3
              // em 2026-12-17.)
              for (let hit = 0; hit < 3; hit++) {
                triggerSampleVoice(ctx, when + hit * 4 * stepSeconds, sample, slot, 1, activeSources, (beatSeconds / 6) * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(options.voice, slot.id), trackDestination, effect.gainScale);
              }
            } else {
              triggerSampleVoice(ctx, when, sample, slot, 1, activeSources, durationSeconds * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(options.voice, slot.id), trackDestination, effect.gainScale);
            }
          }
        }
      }
    } else if (advancedTimbau && timbauStaffActive) {
      // Pauta escrita assume: a grade desta voz não soa junto.
      for (const note of comp.timbauStaff) {
        if (note.tick !== step % staffTicks || note.sound === "rest" || note.tieStop) continue;
        const cyclic = timbauNextAttackIntervalTicks(timbauAttackTickList, note.tick, staffTicks);
        const remaining = playbackLengthSteps - absoluteStep;
        const nextInterval = loop ? cyclic : cyclic === null ? null : Math.min(cyclic, Math.max(0, remaining));
        triggerTimbauStaffNote(
          ctx,
          when,
          note,
          slots,
          (slotId) => sampleBuffers.get(slotId),
          stepSeconds,
          activeSources,
          trackDestination,
          nextInterval,
          timbauStaffSoundingDurationTicks(comp.timbauStaff, note),
          effect,
        );
      }
    } else if (advancedTimbau && !staffActive) {
      const master = timbauMaster ?? slots[0];
      const event = step % ticksPerCell === 0 ? timbauCellEvent(master, patternStep, ticksPerCell) : 0;
      if (event > 0) {
        // Tercina ocupa 2 passos e duplo ocupa 4 (um tempo inteiro):
        // as continuações não têm som próprio e não começam outro
        // toque (a normalização já limpa, isto é rede de segurança).
        const activeUntil = activeUntilBySlot.get("timbau") ?? -1;
        if (when + 1e-9 >= activeUntil) {
          const spanTicks = timbauEventSpanSteps(event) * 6;
          if (spanTicks > 6) activeUntilBySlot.set("timbau", when + stepSeconds * spanTicks);
          const slotFor = (slotId: string) => slots.find((item) => item.id === slotId);
          const bufferFor = (slotId: string) => useReal ? sampleBuffers.get(slotId) : null;
          // Cada toque sustenta até o próximo ataque do compasso
          // (atravessando a fronteira no loop); sem loop, sustenta
          // até o fim da prévia quando não há próximo toque nela.
          const sustainIntervals = timbauEventAttackTicks(event).map((attack) => {
            const attackTickInBar = patternStep * ticksPerCell + attack;
            const cyclic = timbauNextAttackIntervalTicks(timbauAttackTickList, attackTickInBar, patternSteps * 6) ?? patternSteps * 6;
            const remaining = playbackLengthSteps - (absoluteStep + attack);
            const intervalTicks = loop ? cyclic : Math.min(cyclic, Math.max(0, remaining));
            return intervalTicks * stepSeconds;
          });
          // Acento de início de tempo no toque simples, como nas
          // demais vozes de percussão; duplo e tercinas sem acento.
          triggerTimbauEvent(ctx, when, event, slotFor, bufferFor, stepSeconds, activeSources,
            onBeatStart && !isTimbauDoubleEvent(event) && !isTimbauTripletEvent(event) ? 2 : 1,
            trackDestination, sustainIntervals.map((interval) => interval * effect.durationScale), effect.gainScale);
        }
      }
    } else if (!staffActive) {
      slots.forEach((slot, slotIdx) => {
        const pattern = slotIdx === 0 && options.patternOverride ? options.patternOverride : slot.pattern;
        const velocity = pattern[patternStep] ?? 0;
        const accentVelocity = (onBeatStart || effect.articulations.includes("accent") || effect.articulations.includes("marcato") || (effect.dynamic ?? 3) >= 4) && velocity === 1 ? 2 : velocity;
        const isGuira = options.voice === "guira";
        const isScrape = isGuira && (slot.scrapeSteps?.[patternStep] ?? 0) > 0 && patternStep < patternSteps - 1;
        const activeKey = isGuira ? "guira" : slot.id;
        const activeUntil = activeUntilBySlot.get(activeKey) ?? -1;
        if (when + 1e-9 < activeUntil || velocity <= 0) return;
        // Guira: seco dura exatamente 1 célula, arrasto 2 passos (4 células em fusa).
        const scrapeDuration = isGuira ? stepSeconds * (isScrape ? (subdivision === 32 ? 4 : 2) : 1) * effect.durationScale : undefined;
        if (scrapeDuration) activeUntilBySlot.set(activeKey, when + scrapeDuration);
        const sampleSlotId = isGuira ? (isScrape ? "sound-2" : "sound-1") : slot.id;
        const sample = useReal ? sampleBuffers.get(sampleSlotId) ?? sampleBuffers.get(slot.id) : null;
        // Surdo 1, Surdo 2 e Dobra: cada toque soa até o som acabar
        // de soar, com o próximo toque da mesma voz cortando a cauda
        // do anterior. Os demais seguem como antes (sem duração =
        // sample inteiro).
        const isTailVoice = TAIL_VOICES.has(options.voice);
        const surdoOnset = bundledSampleOnsetSeconds(options.voice, sampleSlotId);
        const hitRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
        const hitSample = sample && isTailVoice && !BAKED_TAIL_VOICES.has(options.voice)
          ? sustainedUntilSilentBuffer(ctx, sample, surdoOnset, hitRate, { junctionFill: options.voice === "surdo" || options.voice === "surdo2", smoothTail: options.voice === "surdo" || options.voice === "surdo2" ? "both" : undefined })
          : sample;
        const hitDuration = hitSample && isTailVoice
          ? (hitSample.duration - surdoOnset) / hitRate
          : undefined;
        if (sample && isTailVoice) triggerTailSampleVoice(ctx, options.voice, when, hitSample ?? sample, slot, accentVelocity, activeSources, hitDuration, false, undefined, surdoOnset, trackDestination, effect.gainScale);
        else if (sample) triggerSampleVoice(ctx, when, hitSample ?? sample, slot, accentVelocity, activeSources, hitDuration ?? scrapeDuration, false, undefined, surdoOnset, trackDestination, effect.gainScale);
        else if (!isGuira && useReal && MELODIC_SAMPLE_VOICES.has(options.voice)) {
          // Grade de voz melódica no modo real: sample real da raiz
          // mais próxima do pitch do synth do slot; sem sample no
          // alcance, cai para a síntese atual.
          const played = triggerRealNote(ctx, when, realNotes, options.voice, frequencyToMidi(slot.synth.pitch), "none", effect.dynamic ?? (accentVelocity === 2 ? 4 : 3), slot.synth.decay * effect.durationScale, activeSources, { destination: trackDestination, gainScale: effect.gainScale });
          if (!played) triggerSynthVoice(ctx, when, slot.synth, accentVelocity, undefined, undefined, scrapeDuration, activeSources, isScrape, trackDestination, effect.gainScale);
        }
        else if (!isGuira) triggerSynthVoice(ctx, when, slot.synth, accentVelocity, undefined, undefined, scrapeDuration, activeSources, isScrape, trackDestination, effect.gainScale);
      });
    }

    // Pauta escrita soa no play para todos os instrumentos (a grade
    // já ficou muda acima quando há algo escrito). Percussão: som
    // real transposto pela altura escrita; melódicos: altura
    // escrita no sample real. Duração = valor escrito no BPM atual.
    if (!advancedGuira && !advancedTimbau || step % ticksPerCell === 0) {
    const baseSynth = slots[0].synth;
    // Sample melódico real (baixo/guitarra/metais) no modo "real";
    // sem slot compatível, cada nota cai para a síntese atual.
    const melodicPick = (midi: number) => useReal && MELODIC_SAMPLE_VOICES.has(options.voice)
      ? pickMelodicSample(slots, (slot) => sampleBuffers.get(slot.id), midi)
      : null;
    const playWrittenNote = (
      midi: number,
      synth: SoundSlot["synth"],
      tech: NoteTechnique,
      prevMidi: number | null,
      duration: number,
      dynamic = 3,
      techniqueAmount = 1,
    ) => {
      const effectiveDynamic = effect.dynamic ?? dynamic;
      const effectiveDuration = duration * effect.durationScale;
      const velocity = effectiveDynamic >= 4 ? 2 : 1;
      if (useReal && MELODIC_SAMPLE_VOICES.has(options.voice)) {
        triggerRealNote(ctx, when, realNotes, options.voice, midi, tech, effectiveDynamic, effectiveDuration, activeSources, {
          slideFromMidi: tech === "slide" && prevMidi !== null ? prevMidi : undefined,
          techniqueAmount, destination: trackDestination, gainScale: effect.gainScale,
        });
        return;
      }
      const pick = melodicPick(midi);
      if (pick) {
        triggerMelodicSample(ctx, when, pick, midi, velocity, effectiveDuration, activeSources, {
          slideFromMidi: tech === "slide" && prevMidi !== null ? prevMidi : undefined,
          hammer: tech === "hammer", destination: trackDestination, technique: tech, techniqueAmount, gainScale: effect.gainScale,
        });
      } else {
        triggerSynthVoice(ctx, when, synth, velocity, midiToFrequency(midi),
          tech === "slide" && prevMidi !== null ? midiToFrequency(prevMidi) : undefined,
          effectiveDuration, activeSources, false, trackDestination, effect.gainScale);
      }
    };

    const writtenStepSeconds = beatSeconds / (subdivision / 4);
    const playStaffNote = (
      note: string | undefined,
      notes: string[],
      durations: number[],
      ties: boolean[],
      techniques: NoteTechnique[],
      dynamics: number[],
      amounts: number[],
      synth: SoundSlot["synth"],
      minSteps: number,
    ) => {
      const trimmed = note?.trim();
      if (!trimmed) return;
      const midi = noteToMidi(trimmed);
      const prevMidi = compositionStep > 0 ? noteToMidi(notes[compositionStep - 1]?.trim() ?? "") : null;
      const tied = compositionStep > 0 && ties[compositionStep - 1] && prevMidi === midi;
      if (midi === null || tied) return;
      const soundingSteps = writtenSoundingSteps(notes, durations, ties, compositionStep);
      const dynamic = Math.min(5, (dynamics[compositionStep] ?? 3) + (onBeatStart ? 1 : 0));
      if (PERCUSSION_VOICES.has(options.voice)) {
        triggerPercussionStaffNote(ctx, when, options.voice, slots,
          (slotId) => sampleBuffers.get(slotId), midi,
          soundingSteps * effect.durationScale, writtenStepSeconds,
          effect.dynamic ?? dynamic, activeSources, trackDestination,
          effect.gainScale, useReal || options.voice === "guira" || options.voice === "timbau", ticksPerCell);
        return;
      }
      playWrittenNote(midi, synth, techniques[compositionStep], prevMidi,
        Math.max(writtenStepSeconds * soundingSteps, writtenStepSeconds * minSteps),
        dynamic, amounts[compositionStep] ?? 1);
    };
    playStaffNote(comp.notes[compositionStep], comp.notes, comp.durations, comp.ties,
      comp.techniques, comp.dynamics, comp.techniqueAmounts, baseSynth, 1.2);
    playStaffNote(comp.bassNotes[compositionStep], comp.bassNotes, comp.bassDurations, comp.bassTies,
      comp.bassTechniques, comp.bassDynamics, comp.bassTechniqueAmounts,
      { ...baseSynth, filterHz: Math.min(baseSynth.filterHz, 520) }, 1.4);

    const writtenChord = comp.chords[compositionStep]?.trim();
    const writtenVoicing = comp.chordVoicings[compositionStep] ?? [];
    if (writtenChord) {
      activeChordSymbol = writtenChord;
      activeChordVoicing = writtenVoicing;
    } else if (writtenVoicing.length) {
      activeChordVoicing = writtenVoicing;
    }
    const strumVelocity = comp.guitarBase[compositionStep] ?? 0;
    const strumAccent = onBeatStart && strumVelocity === 1 ? 2 : strumVelocity;
    if (strumVelocity > 0 && (activeChordSymbol || activeChordVoicing.length) && !PERCUSSION_VOICES.has(options.voice)) {
      const chordMidis = voicingOrChordMidis(activeChordVoicing, activeChordSymbol, 3);
      if (chordMidis) {
        const gainScale = 1 / Math.sqrt(chordMidis.length);
        chordMidis.forEach((midi, idx) => {
          const at = when + idx * 0.03;
          const duration = Math.max(0.2, stepSeconds * 1.6);
          if (useReal && MELODIC_SAMPLE_VOICES.has(options.voice)) {
            triggerRealNote(ctx, at, realNotes, options.voice, midi, "strum", (strumVelocity === 2 || onBeatStart) ? 4 : 3,
              duration, activeSources, { gainScale, destination: trackDestination });
            return;
          }
          const pick = melodicPick(midi);
          if (pick) triggerMelodicSample(ctx, at, pick, midi, strumAccent, duration, activeSources, { gainScale, destination: trackDestination });
          else triggerSynthVoice(ctx, at, baseSynth, strumAccent, midiToFrequency(midi), undefined, duration, activeSources, false, trackDestination);
        });
      }
    }

    }

    const delayMs = Math.max(0, (baseWhen - ctx.currentTime) * 1000);
    const uiTimer = setTimeout(() => {
      if (!stopped) {
        if (advancedGuira || advancedTimbau) options.onStep?.(Math.floor(step / ticksPerCell));
        else options.onStep?.(step);
      }
    }, delayMs);
    uiTimers.push(uiTimer);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) clearInterval(timerId);
    uiTimers.forEach(clearTimeout);
    stopActiveSources(activeSources, ctx);
    routing.dispose();
    options.onStep?.(-1);
  }

  const scheduler = () => {
    if (stopped) return;
    while (nextNoteTime < ctx.currentTime + 0.1) {
      if (!loop && currentStep >= playbackLengthSteps) {
        const endDelay = Math.max(0, (nextNoteTime - ctx.currentTime) * 1000);
        const endTimer = setTimeout(stop, endDelay);
        uiTimers.push(endTimer);
        if (timerId !== null) clearInterval(timerId);
        return;
      }

      const stepToPlay = currentStep % stepsPerBar;
      if (stepToPlay === 0) { activeChordSymbol = ""; activeChordVoicing = []; }
      scheduleStep(stepToPlay, nextNoteTime, currentStep);

      nextNoteTime += stepSeconds;
      currentStep += 1;
    }
  };

  scheduler();
  timerId = setInterval(scheduler, 25);

  return makePreviewHandle(stop, routing.updateMix);
}


export type SongPreviewOptions = {
  arrangement: SongArrangement;
  bpm: number;
  sourceMode: SourceMode;
  onPosition?: (sectionIndex: number, step: number, bar?: number) => void;
  loopMode?: "none" | "section" | "song";
  startSectionIndex?: number;
  /** Trecho selecionado da pauta: toca só esse intervalo de ticks da
   *  parte indicada, repetindo em loop, nos instrumentos de
   *  onlyTrackIds — sincronizados no mesmo tempo. */
  excerpt?: { sectionIndex: number; startTick: number; endTick: number };
  /** Quando definido, só estas instâncias soam (individual ou seleção).
   *  Volume/pan/mute/solo/master do mixer continuam valendo. */
  onlyTrackIds?: string[];
  /** Compatível: só estas vozes soam (todas as instâncias delas). */
  onlyVoices?: Voice[];
  /** Seleção ao vivo: agenda e carrega todos os naipes presentes e
   *  controla quem soa pelo ganho da pista, para os chips de
   *  "só selecionados" entrarem/saírem durante o play via updateMix. */
  liveSelection?: boolean;
};

/** Naipes que de fato soam numa prévia: os presentes no arranjo,
 *  filtrados por onlyVoices quando a seleção é explícita. */
export function previewVoices(arrangement: SongArrangement, onlyVoices?: Voice[]): Voice[] {
  const present = new Set<Voice>();
  for (const section of arrangement.sections) {
    for (const entry of sectionTrackEntries(section)) present.add(entry.voice);
  }
  if (!onlyVoices) return [...present];
  const allowed = new Set(onlyVoices);
  return [...present].filter((voice) => allowed.has(voice));
}

/** Instâncias que de fato soam numa prévia, filtradas pela seleção. */
export function previewTrackIds(arrangement: SongArrangement, onlyTrackIds?: string[]): string[] {
  const present = new Set<string>();
  for (const section of arrangement.sections) {
    for (const entry of sectionTrackEntries(section)) present.add(entry.id);
  }
  if (!onlyTrackIds) return [...present];
  const allowed = new Set(onlyTrackIds);
  return [...present].filter((id) => allowed.has(id));
}

export async function startSongArrangementPreview(options: SongPreviewOptions): Promise<MusicPreviewHandle> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const bpm = Math.min(260, Math.max(40, options.bpm || 92));
  const beatSeconds = 60 / bpm;
  const stepSeconds = beatSeconds / 4;
  const useReal = usesRealSamples(options.sourceMode);
  const allowExperimental = allowsExperimental(options.sourceMode);
  const tickSeconds = beatSeconds / 24;
  const sections: SongSection[] = options.arrangement.sections.length
    ? options.arrangement.sections
    : [{ id: "empty", name: "Introdução", bars: 1, tracks: {} }];
  const excerpt = options.excerpt && options.excerpt.endTick > options.excerpt.startTick
    ? {
        sectionIndex: Math.min(sections.length - 1, Math.max(0, options.excerpt.sectionIndex)),
        startTick: Math.max(0, Math.floor(options.excerpt.startTick / 6) * 6),
        endTick: Math.max(0, Math.ceil(options.excerpt.endTick / 6) * 6),
      }
    : null;
  const startSection = excerpt
    ? excerpt.sectionIndex
    : Math.min(sections.length - 1, Math.max(0, options.startSectionIndex ?? 0));
  const looping = Boolean(excerpt) || options.loopMode === "section" || options.loopMode === "song";
  const timeline: { sectionIndex: number; step: number; bar: number }[] = [];
  if (excerpt) {
    const section = sections[excerpt.sectionIndex];
    const sectionTicks = Math.min(64, Math.max(1, section.bars)) * 96;
    const endTick = Math.min(sectionTicks, excerpt.endTick);
    for (let tick = excerpt.startTick; tick < endTick; tick++) {
      timeline.push({ sectionIndex: excerpt.sectionIndex, step: tick % 96, bar: Math.floor(tick / 96) });
    }
  } else {
    const bars: { sectionIndex: number; bar: number }[] = [];
    sections.forEach((section, sectionIndex) => {
      if (options.loopMode === "section" && sectionIndex !== startSection) return;
      if ((!options.loopMode || options.loopMode === "none") && sectionIndex < startSection) return;
      for (let bar = 0; bar < Math.min(64, Math.max(1, section.bars)); bar++) bars.push({ sectionIndex, bar });
    });
    // Repetições, casas e navegação (segno/coda/D.C./D.S./fine)
    // escritos em qualquer pauta valem para a partitura inteira.
    // O trecho em loop ignora a navegação global de propósito.
    const marksAtBar = (index: number) => {
      const item = bars[index];
      if (!item) return [] as NotationMark[];
      const section = sections[item.sectionIndex];
      const marks: NotationMark[] = [];
      for (const entry of sectionTrackEntries(section)) {
        for (const mark of normalizeComposition(entry.track.composition).notationMarks) {
          if (mark.kind !== "repeat" && mark.kind !== "ending" && mark.kind !== "navigation") continue;
          const endLike = mark.value === "repeat-end" || mark.value === "repeat-both"
            || mark.value === "barline-final" || mark.value === "fine" || mark.value === "to-coda"
            || mark.value.startsWith("dc") || mark.value.startsWith("ds");
          const markBar = endLike && mark.tick > 0 && mark.tick % 96 === 0
            ? mark.tick / 96 - 1
            : Math.floor(mark.tick / 96);
          if (markBar === item.bar) marks.push(mark);
        }
      }
      return marks;
    };
    const hasMark = (index: number, values: string[]) =>
      marksAtBar(index).some((mark) => values.includes(mark.value));
    const codaIndex = bars.findIndex((_, index) => hasMark(index, ["coda"]));
    let index = 0;
    let repeatStart = 0;
    let segnoIndex = 0;
    let pass = 1;
    let jumped = false;
    let codaJumped = false;
    const repeatedEnds = new Set<number>();
    let guard = 0;
    while (index >= 0 && index < bars.length && guard < 4096) {
      guard++;
      const marks = marksAtBar(index);
      if (marks.some((mark) => mark.value === "repeat-start" || mark.value === "repeat-both") && index !== repeatStart) {
        // repeat-both na barra anterior também abre a próxima repetição;
        // o início explícito neste compasso manda.
        if (marks.some((mark) => mark.value === "repeat-start")) repeatStart = index;
      }
      if (marks.some((mark) => mark.value === "segno")) segnoIndex = index;
      const ending = marks.find((mark) => mark.kind === "ending");
      if (ending) {
        const endingNumber = Number(ending.value.slice(-1)) || 1;
        if (endingNumber !== pass) { index++; continue; }
      }
      for (let step = 0; step < 96; step++) timeline.push({ ...bars[index], step });
      if (jumped && marks.some((mark) => mark.value === "fine")) break;
      if (jumped && !codaJumped && codaIndex >= 0 && marks.some((mark) => mark.value === "to-coda")) {
        codaJumped = true;
        index = codaIndex;
        continue;
      }
      if (marks.some((mark) => mark.value === "repeat-end" || mark.value === "repeat-both")
        && !repeatedEnds.has(index)) {
        repeatedEnds.add(index);
        pass++;
        if (marks.some((mark) => mark.value === "repeat-both")) repeatStart = Math.min(bars.length - 1, index + 1);
        index = repeatStart;
        continue;
      }
      const jump = marks.find((mark) => mark.value.startsWith("dc") || mark.value.startsWith("ds"));
      if (jump && !jumped) {
        jumped = true;
        pass = Math.max(pass, 2);
        index = jump.value.startsWith("ds") ? segnoIndex : 0;
        continue;
      }
      if (marks.some((mark) => mark.value === "barline-final")) break;
      index++;
    }
  }

  const initialAllowedTrackIds = options.onlyTrackIds ? new Set<string>(options.onlyTrackIds) : null;
  const initialAllowedVoices = options.onlyVoices ? new Set<Voice>(options.onlyVoices) : null;
  // Com seleção ao vivo, todos os naipes presentes são carregados e
  // agendados; quem soa é decidido pelo ganho da pista (updateMix),
  // então incluir um naipe no meio do play não exige recarregar nada.
  const scheduleAllVoices = (!initialAllowedTrackIds && !initialAllowedVoices) || options.liveSelection === true;
  const trackScheduled = (trackId: string, voice: Voice) =>
    scheduleAllVoices
    || ((initialAllowedTrackIds ? initialAllowedTrackIds.has(trackId) : true)
      && (initialAllowedVoices ? initialAllowedVoices.has(voice) : true));
  // Ataques de cada Timbau em toda a linha do tempo do arranjo
  // (ticks desde o início da prévia), para cada toque sustentar até
  // o próximo da MESMA instância — inclusive atravessando compasso
  // e seção. Dois timbaus não encurtam a sustentação um do outro.
  const timbauAttackTimelineByTrack = new Map<string, number[]>();
  timeline.forEach((position, timelineIndex) => {
    const section = sections[position.sectionIndex];
    for (const entry of sectionTrackEntries(section)) {
      if (entry.voice !== "timbau" || !trackScheduled(entry.id, entry.voice)) continue;
      const composition = normalizeComposition(entry.track.composition);
      const list = timbauAttackTimelineByTrack.get(entry.id) ?? [];
      if (hasTimbauStaff(composition)) {
        const staffTick = (position.bar * 96 + position.step) % timbauStaffTicks(composition);
        if (composition.timbauStaff.some((note) => note.tick === staffTick && note.sound !== "rest" && !note.tieStop)) {
          list.push(timelineIndex);
        }
      } else if (position.step % ticksPerCellFor(trackSubdivision(entry.track)) === 0) {
        const master = entry.track.soundSlots.find((slot) => slot.id === "sound-1") ?? entry.track.soundSlots[0];
        const entrySub = trackSubdivision(entry.track);
        const entryTpc = ticksPerCellFor(entrySub);
        const patternStep = (position.bar * entrySub + Math.floor(position.step / entryTpc)) % entry.track.beatSteps;
        const event = master ? timbauCellEvent(master, patternStep, entryTpc) : 0;
        for (const attack of timbauEventAttackTicks(event)) list.push(timelineIndex + attack);
      }
      timbauAttackTimelineByTrack.set(entry.id, list);
    }
  });
  for (const list of timbauAttackTimelineByTrack.values()) list.sort((a, b) => a - b);
  const buffers = new Map<string, AudioBuffer | null>();
  if (useReal || sections.some((section) => sectionTrackEntries(section).some((entry) =>
    entry.voice === "guira"
    || (PERCUSSION_VOICES.has(entry.voice) && hasWrittenStaff(normalizeComposition(entry.track.composition)))
    || (entry.voice === "timbau" && hasTimbauStaff(normalizeComposition(entry.track.composition)))))) {
    const requests: Promise<void>[] = [];
    sections.forEach((section) => {
      sectionTrackEntries(section).forEach(({ id, voice, track }) => {
        if (!trackScheduled(id, voice)) return;
        track.soundSlots.forEach((slot) => {
          const key = `${voice}:${slot.id}`;
          if (buffers.has(key)) return;
          if (slot.source !== "sample") return;
          requests.push(loadPreviewSample(ctx, voice, slot.id).then((buffer) => { buffers.set(key, buffer); }));
        });
      });
    });
    await Promise.all(requests);
  }
  const realRequests = useReal
    ? sections.flatMap((section) => sectionTrackEntries(section).flatMap(({ id, voice, track }) => {
        if (!trackScheduled(id, voice)) return [];
        const instrument = INSTRUMENTS.find((item) => item.id === voice) ?? INSTRUMENTS[0];
        const slots = track.soundSlots?.length ? track.soundSlots : [createDefaultSoundSlot(instrument)];
        return [...collectCompositionRequests(voice, normalizeComposition(track.composition)), ...gridSampleRequests(voice, slots)];
      }))
    : [];
  const realNotes = await loadRealNotes(ctx, realRequests, allowExperimental);
  const routing = createMixerRouting(ctx, normalizeSongMixer(options.arrangement.mixer), options.onlyTrackIds ?? null, options.onlyVoices ?? null);
  const missingGuiraSamples = sections.flatMap((section) =>
    sectionTrackEntries(section)
      .filter((entry) => entry.voice === "guira" && trackScheduled(entry.id, entry.voice))
      .flatMap((entry) => entry.track.soundSlots.filter((slot) => slot.source === "sample" && !buffers.get(`guira:${slot.id}`))));
  if (missingGuiraSamples.length) throw new Error("A música contém Guira, mas não consegui carregar os samples reais seco/arrastado.");

  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let cursor = 0;
  let nextTime = ctx.currentTime + 0.05;
  let timer: ReturnType<typeof setInterval> | null = null;
  const uiTimers: ReturnType<typeof setTimeout>[] = [];
  const activeChords = new Map<string, string>();
  const activeVoicings = new Map<string, string[]>();

  function schedulePosition(position: { sectionIndex: number; step: number; bar: number }, baseWhen: number, timelineIndex = 0) {
    const section = sections[position.sectionIndex];
    for (const entry of sectionTrackEntries(section)) {
      const { id: trackId, voice, track } = entry;
      if (!trackScheduled(trackId, voice)) continue;
      const trackDestination = routing.destinationFor(trackId);
      const instrument = INSTRUMENTS.find((item) => item.id === voice) ?? INSTRUMENTS[0];
      const slots = track.soundSlots?.length ? track.soundSlots : (voice === "voz" ? [] : [createDefaultSoundSlot(instrument)]);
      if (position.step === 0) { activeChords.set(`${section.id}:${trackId}`, ""); activeVoicings.set(`${section.id}:${trackId}`, []); }
      const advancedGuira = voice === "guira" && Array.isArray(slots[0]?.guiraEvents) && slots[0].guiraEvents.length >= 96;
      const trackComp = normalizeComposition(track.composition);
      const sub = trackSubdivision(track);
      const ticksPerCell = ticksPerCellFor(sub);
      const trackStepSeconds = beatSeconds / (sub / 4);
      const timbauStaffActive = voice === "timbau" && hasTimbauStaff(trackComp);
      // Pauta escrita assume o som desta instância; grade muda.
      const staffActive = !timbauStaffActive && hasWrittenStaff(trackComp);
      const advancedTimbau = voice === "timbau"
        && (timbauStaffActive || (Array.isArray(slots[0]?.timbauEvents) && slots[0].timbauEvents.length >= 96));
      // Passo dentro do compasso (pauta melódica) e passo dentro do
      // trecho do editor de batidas (16/32/64, repetindo na parte).
      const trackStep = Math.floor(position.step / ticksPerCell);
      const patternStep = (position.bar * sub + trackStep) % track.beatSteps;
      // Acordes e base de guitarra seguem em 16 por compasso (1 por
      // semicolcheia), mesmo com a grade em 32 células.
      const chordStep = Math.floor(trackStep / (sub / 16));
      const staffTick = (position.bar * 96 + position.step) % timbauStaffTicks(trackComp);
      const onBeatStart = voice !== "guira"
        && cellIsBeatStart(trackStep, trackComp.timeSignature ?? "4/4", sub);
      const effect = notationEffect(
        trackComp.notationMarks,
        timbauStaffActive ? staffTick : position.step,
        timbauStaffActive ? timbauStaffTicks(trackComp) : 96,
      );
      const when = baseWhen + effect.delayTicks * tickSeconds;
      if (advancedGuira && !staffActive) {
        const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
        if (excerpt && timelineIndex === 0 && position.step % ticksPerCell === 0) {
          const previousStep = (patternStep - 1 + track.beatSteps) % track.beatSteps;
          const previousEvent = master.guiraEvents?.[previousStep * ticksPerCell] ?? 0;
          if (previousEvent === 2 || previousEvent === 3) {
            const slot = slots.find((item) => item.id === (previousEvent === 2 ? "sound-2" : "sound-1")) ?? master;
            const sample = slot.source === "sample" ? buffers.get(`guira:${slot.id}`) : null;
            if (sample && previousEvent === 2) {
              triggerSampleVoice(ctx, when, sample, slot, 1, activeSources, beatSeconds * 0.25 * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(voice, slot.id), trackDestination, effect.gainScale);
            } else if (sample) {
              // Tercina começada no passo anterior: falta o 3º seco,
              // 2 ticks depois do início do trecho.
              triggerSampleVoice(ctx, when + 2 * tickSeconds, sample, slot, 1, activeSources, beatSeconds / 6 * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(voice, slot.id), trackDestination, effect.gainScale);
            }
          }
        }
        const eventType = position.step % ticksPerCell === 0 ? master.guiraEvents?.[patternStep * ticksPerCell] ?? 0 : 0;
        if (eventType > 0) {
          const slot = slots.find((item) => item.id === (eventType === 2 ? "sound-2" : "sound-1")) ?? master;
          // Fixo: seco = 1 célula, arrasto e tercina = 2 passos.
          const durationSeconds = beatSeconds * (eventType === 1 ? ticksPerCell / 24 : 0.5);
          const scrapeKey = `${voice}:${slot.id}`;
          const activeKey = `${trackId}:guira`;
          const activeUntil = activeUntilBySlot.get(activeKey) ?? -1;
          if (when + 1e-9 >= activeUntil) {
            activeUntilBySlot.set(activeKey, when + durationSeconds);
            const sample = (useReal || voice === "guira") && slot.source === "sample" ? buffers.get(scrapeKey) : null;
            if (sample && eventType === 3) {
              // Tercina no arranjo: 3 secos em 2 passos (ticks 0/4/8),
              // igual à prévia da voz — não um seco só. Cada hit ganha
              // a sobra do trecho (4 ticks), como na prévia da voz.
              for (let hit = 0; hit < 3; hit++) {
                triggerSampleVoice(ctx, when + hit * 4 * tickSeconds, sample, slot, 1, activeSources, (beatSeconds / 6) * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(voice, slot.id), trackDestination, effect.gainScale);
              }
            } else if (sample) {
              triggerSampleVoice(ctx, when, sample, slot, 1, activeSources, durationSeconds * effect.durationScale, false, undefined, bundledSampleOnsetSeconds(voice, slot.id), trackDestination, effect.gainScale);
            }
          }
        }
      } else if (advancedTimbau && timbauStaffActive) {
        // Pauta escrita assume no arranjo: a grade do Timbau não dobra.
        if (excerpt && timelineIndex === 0) {
          const staffTicks = timbauStaffTicks(trackComp);
          for (const note of trackComp.timbauStaff) {
            if (note.sound === "rest") continue;
            const delta = (staffTick - note.tick + staffTicks) % staffTicks;
            if (delta === 0 || delta >= note.durationTicks) continue;
            const remaining = timbauStaffSoundingDurationTicks(trackComp.timbauStaff, note) - delta;
            if (remaining <= 0) continue;
            const nextInterval = timbauNextAttackIntervalTicks(
              timbauAttackTimelineByTrack.get(trackId) ?? [],
              0,
              timeline.length,
            );
            triggerTimbauStaffNote(
              ctx,
              when,
              { ...note, tieStop: false },
              slots,
              (slotId) => buffers.get(`timbau:${slotId}`),
              tickSeconds,
              activeSources,
              trackDestination,
              Math.min(nextInterval ?? timeline.length, timeline.length),
              remaining,
              effect,
            );
            break;
          }
        }
        for (const note of trackComp.timbauStaff) {
          if (note.tick !== staffTick || note.sound === "rest" || note.tieStop) continue;
          const nextInterval = timbauNextAttackIntervalTicks(
            timbauAttackTimelineByTrack.get(trackId) ?? [],
            timelineIndex,
            looping ? timeline.length : undefined,
          );
          triggerTimbauStaffNote(
            ctx,
            when,
            note,
            slots,
            (slotId) => buffers.get(`timbau:${slotId}`),
            tickSeconds,
            activeSources,
            trackDestination,
            nextInterval === null ? null : Math.min(nextInterval, Math.max(0, timeline.length - timelineIndex)),
            timbauStaffSoundingDurationTicks(trackComp.timbauStaff, note),
            effect,
          );
        }
      } else if (advancedTimbau && !staffActive) {
        // Timbau, grade única: tercina expande nos ataques dela e o
        // duplo toca as duas colcheias do tempo inteiro aqui também.
        const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
        if (excerpt && timelineIndex === 0 && position.step % ticksPerCell === 0) {
          for (let back = 1; back <= 3; back++) {
            const previousStep = (patternStep - back + track.beatSteps) % track.beatSteps;
            const previousEvent = timbauCellEvent(master, previousStep, ticksPerCell);
            if (!previousEvent) continue;
            const remainingAttacks = timbauEventAttackTicks(previousEvent)
              .filter((attack) => attack > back * ticksPerCell);
            if (!remainingAttacks.length) break;
            const simpleEvent = [1, 2, 3][timbauEventSoundIndex(previousEvent)] ?? 1;
            const slotFor = (slotId: string) => slots.find((item) => item.id === slotId);
            const bufferFor = (slotId: string) => useReal ? buffers.get(`timbau:${slotId}`) : null;
            for (const attack of remainingAttacks) {
              const offsetTicks = attack - back * ticksPerCell;
              if (offsetTicks >= timeline.length) continue;
              triggerTimbauEvent(
                ctx,
                when + offsetTicks * tickSeconds,
                simpleEvent,
                slotFor,
                bufferFor,
                tickSeconds,
                activeSources,
                1,
                trackDestination,
                [Math.min(timeline.length - offsetTicks, 24) * tickSeconds * effect.durationScale],
                effect.gainScale,
              );
            }
            break;
          }
        }
        const event = position.step % ticksPerCell === 0 ? timbauCellEvent(master, patternStep, ticksPerCell) : 0;
        if (event > 0) {
          const activeKey = `${trackId}:timbau`;
          const activeUntil = activeUntilBySlot.get(activeKey) ?? -1;
          if (when + 1e-9 >= activeUntil) {
            const spanTicks = timbauEventSpanSteps(event) * 6;
            if (spanTicks > 6) activeUntilBySlot.set(activeKey, when + tickSeconds * spanTicks);
            const slotFor = (slotId: string) => slots.find((item) => item.id === slotId);
            const bufferFor = (slotId: string) => useReal ? buffers.get(`timbau:${slotId}`) : null;
            const sustainIntervals = timbauEventAttackTicks(event).map((attack) => {
              const currentTick = timelineIndex + attack;
              const nextInterval = timbauNextAttackIntervalTicks(
                timbauAttackTimelineByTrack.get(trackId) ?? [],
                currentTick,
                looping ? timeline.length : undefined,
              );
              const remaining = timeline.length - currentTick;
              const intervalTicks = nextInterval === null
                ? Math.max(0, remaining)
                : looping ? nextInterval : Math.min(nextInterval, Math.max(0, remaining));
              return intervalTicks * tickSeconds;
            });
            triggerTimbauEvent(ctx, when, event, slotFor, bufferFor, tickSeconds, activeSources,
              onBeatStart && !isTimbauDoubleEvent(event) && !isTimbauTripletEvent(event) ? 2 : 1,
              trackDestination, sustainIntervals.map((interval) => interval * effect.durationScale), effect.gainScale);
          }
        }
      } else if (!staffActive) {
        if (position.step % ticksPerCell !== 0) continue;
        for (const slot of slots) {
          const velocity = slot.pattern[patternStep] ?? 0;
          const accentVelocity = (onBeatStart || effect.articulations.includes("accent") || effect.articulations.includes("marcato") || (effect.dynamic ?? 3) >= 4) && velocity === 1 ? 2 : velocity;
          const isGuira = voice === "guira";
          const isScrape = isGuira && (slot.scrapeSteps?.[patternStep] ?? 0) > 0 && patternStep < track.beatSteps - 1;
          const scrapeKey = `${voice}:${isScrape ? "sound-2" : slot.id}`;
          const activeKey = `${trackId}:guira`;
          const activeUntil = isGuira ? activeUntilBySlot.get(activeKey) ?? -1 : -1;
          if (!velocity || when + 1e-9 < activeUntil) continue;
          const scrapeDuration = isGuira ? trackStepSeconds * (isScrape ? (sub === 32 ? 4 : 2) : 1) * effect.durationScale : undefined;
          if (scrapeDuration) activeUntilBySlot.set(activeKey, when + scrapeDuration);
          const sample = (useReal || voice === "guira") && slot.source === "sample" ? buffers.get(scrapeKey) ?? buffers.get(`${voice}:${slot.id}`) : null;
          // Surdo 1, Surdo 2 e Dobra: cada toque soa até o som acabar
          // de soar, com o próximo toque da mesma voz cortando a cauda
          // do anterior.
          const isTailVoice = TAIL_VOICES.has(voice);
          const surdoOnset = bundledSampleOnsetSeconds(voice, isScrape ? "sound-2" : slot.id);
          const hitRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
          const hitSample = sample && isTailVoice && !BAKED_TAIL_VOICES.has(voice)
            ? sustainedUntilSilentBuffer(ctx, sample, surdoOnset, hitRate, { junctionFill: voice === "surdo" || voice === "surdo2", smoothTail: voice === "surdo" || voice === "surdo2" ? "both" : undefined })
            : sample;
          const hitDuration = hitSample && isTailVoice
            ? (hitSample.duration - surdoOnset) / hitRate
            : undefined;
          if (sample && isTailVoice) triggerTailSampleVoice(ctx, voice, when, hitSample ?? sample, slot, accentVelocity, activeSources, hitDuration, false, undefined, surdoOnset, trackDestination, effect.gainScale);
          else if (sample) triggerSampleVoice(ctx, when, hitSample ?? sample, slot, accentVelocity, activeSources, hitDuration ?? scrapeDuration, false, undefined, surdoOnset, trackDestination, effect.gainScale);
          else if (!isGuira && useReal && MELODIC_SAMPLE_VOICES.has(voice)) {
            // Grade de voz melódica no modo real: sample real da raiz
            // mais próxima do pitch do synth do slot; sem sample no
            // alcance, cai para a síntese atual.
            const played = triggerRealNote(ctx, when, realNotes, voice, frequencyToMidi(slot.synth.pitch), "none", effect.dynamic ?? (accentVelocity === 2 ? 4 : 3), slot.synth.decay * effect.durationScale, activeSources, { destination: trackDestination, gainScale: effect.gainScale });
            if (!played) triggerSynthVoice(ctx, when, slot.synth, accentVelocity, undefined, undefined, scrapeDuration, activeSources, isScrape, trackDestination);
          }
          else if (!isGuira) triggerSynthVoice(ctx, when, slot.synth, accentVelocity, undefined, undefined, scrapeDuration, activeSources, isScrape, trackDestination, effect.gainScale);
        }
      }

      // Nota escrita é alinhada a passo: só dispara na fronteira do
      // passo (sem isto, percussão genérica com pauta dispararia a
      // mesma nota nos 6 ticks do passo).
      if (position.step % ticksPerCell !== 0) continue;
      const baseSynth = slots[0]?.synth ?? createDefaultSoundSlot(instrument).synth;
      const composition = trackComp;
      // Sample melódico real (baixo/guitarra/metais) no modo "real";
      // sem slot compatível, cada nota cai para a síntese atual.
      const melodicPick = (midi: number) => useReal && MELODIC_SAMPLE_VOICES.has(voice)
        ? pickMelodicSample(slots, (slot) => buffers.get(`${voice}:${slot.id}`), midi)
        : null;
      const playWrittenNote = (
        midi: number,
        synth: SoundSlot["synth"],
        tech: NoteTechnique,
        previous: number | null,
        duration: number,
        dynamic = 3,
        techniqueAmount = 1,
      ) => {
        const effectiveDynamic = effect.dynamic ?? dynamic;
        const effectiveDuration = duration * effect.durationScale;
        if (PERCUSSION_VOICES.has(voice)) {
          triggerPercussionStaffNote(ctx, when, voice, slots,
            (slotId) => buffers.get(`${voice}:${slotId}`), midi,
            effectiveDuration / trackStepSeconds, trackStepSeconds,
            effectiveDynamic, activeSources, trackDestination,
            effect.gainScale, useReal || voice === "guira" || voice === "timbau", ticksPerCell);
          return;
        }
        if (useReal && MELODIC_SAMPLE_VOICES.has(voice)) {
          triggerRealNote(ctx, when, realNotes, voice, midi, tech, effectiveDynamic, effectiveDuration, activeSources, {
            slideFromMidi: tech === "slide" && previous !== null ? previous : undefined,
            techniqueAmount, destination: trackDestination, gainScale: effect.gainScale,
          });
          return;
        }
        const velocity = effectiveDynamic >= 4 ? 2 : 1;
        const pick = melodicPick(midi);
        if (pick) {
          triggerMelodicSample(ctx, when, pick, midi, velocity, effectiveDuration, activeSources, {
            slideFromMidi: tech === "slide" && previous !== null ? previous : undefined,
            hammer: tech === "hammer", destination: trackDestination, technique: tech, techniqueAmount, gainScale: effect.gainScale,
          });
        } else {
          triggerSynthVoice(ctx, when, synth, velocity, midiToFrequency(midi),
            tech === "slide" && previous !== null ? midiToFrequency(previous) : undefined,
            effectiveDuration, activeSources, false, trackDestination, effect.gainScale);
        }
      };
      if (excerpt && timelineIndex === 0 && excerpt.startTick % 96 !== 0) {
        const chordKeySeed = `${section.id}:${trackId}`;
        for (let back = 1; back <= 16; back++) {
          const step = ((chordStep - back) % 16 + 16) % 16;
          if (!activeChords.get(chordKeySeed) && composition.chords[step]?.trim()) {
            activeChords.set(chordKeySeed, composition.chords[step].trim());
          }
          if (!activeVoicings.get(chordKeySeed)?.length && composition.chordVoicings[step]?.length) {
            activeVoicings.set(chordKeySeed, composition.chordVoicings[step]);
          }
          if (activeChords.get(chordKeySeed) && activeVoicings.get(chordKeySeed)?.length) break;
        }
      }
      if (excerpt && timelineIndex === 0) {
        const playCrossing = (
          notes: string[],
          durations: number[],
          ties: boolean[],
          techniques: NoteTechnique[],
          amounts: number[],
          dynamics: number[],
          synth: SoundSlot["synth"],
        ) => {
          for (let back = 1; back <= 16; back++) {
            const step = ((trackStep - back) % 16 + 16) % 16;
            const crossingNote = notes[step]?.trim();
            if (!crossingNote) continue;
            const midi = noteToMidi(crossingNote);
            const previousStep = (step - 1 + 16) % 16;
            const previousMidi = noteToMidi(notes[previousStep]?.trim() ?? "");
            if (midi !== null && ties[previousStep] && previousMidi === midi) continue;
            const totalSteps = durations[step] ?? 1;
            if (midi !== null && back < totalSteps) {
              playWrittenNote(
                midi,
                synth,
                techniques[step],
                previousMidi,
                Math.max(trackStepSeconds * (totalSteps - back), trackStepSeconds * 1.2),
                Math.min(5, dynamics[step] ?? 3),
                amounts[step] ?? 1,
              );
            }
            break;
          }
        };
        playCrossing(
          composition.notes, composition.durations, composition.ties,
          composition.techniques, composition.techniqueAmounts, composition.dynamics,
          baseSynth,
        );
        playCrossing(
          composition.bassNotes, composition.bassDurations, composition.bassTies,
          composition.bassTechniques, composition.bassTechniqueAmounts, composition.bassDynamics,
          { ...baseSynth, filterHz: Math.min(baseSynth.filterHz, 520) },
        );
      }
      // Nota escrita soa para todos os instrumentos, na altura e
      // duração escritas (ligaduras somam). Percussão usa a
      // gravação real transposta; sem gravação, síntese honesta.
      const note = composition.notes[trackStep]?.trim();
      if (note) {
        const midi = noteToMidi(note);
        const previous = trackStep > 0 ? noteToMidi(composition.notes[trackStep - 1]?.trim() ?? "") : null;
        const tied = trackStep > 0 && composition.ties[trackStep - 1] && previous === midi;
        if (midi !== null && !tied) {
          const soundingSteps = writtenSoundingSteps(composition.notes, composition.durations, composition.ties, trackStep);
          playWrittenNote(midi, baseSynth, composition.techniques[trackStep], previous,
            PERCUSSION_VOICES.has(voice)
              ? trackStepSeconds * soundingSteps
              : Math.max(trackStepSeconds * soundingSteps, trackStepSeconds * 1.2),
            Math.min(5, (composition.dynamics[trackStep] ?? 3) + (onBeatStart ? 1 : 0)), composition.techniqueAmounts[trackStep] ?? 1);
        }
      }
      const bassNote = composition.bassNotes[trackStep]?.trim();
      if (bassNote) {
        const midi = noteToMidi(bassNote);
        const previous = trackStep > 0 ? noteToMidi(composition.bassNotes[trackStep - 1]?.trim() ?? "") : null;
        const tied = trackStep > 0 && composition.bassTies[trackStep - 1] && previous === midi;
        if (midi !== null && !tied) {
          const soundingSteps = writtenSoundingSteps(composition.bassNotes, composition.bassDurations, composition.bassTies, trackStep);
          playWrittenNote(midi, { ...baseSynth, filterHz: Math.min(baseSynth.filterHz, 520) },
            composition.bassTechniques[trackStep], previous,
            PERCUSSION_VOICES.has(voice)
              ? trackStepSeconds * soundingSteps
              : Math.max(trackStepSeconds * soundingSteps, trackStepSeconds * 1.4),
            Math.min(5, (composition.bassDynamics[trackStep] ?? 3) + (onBeatStart ? 1 : 0)), composition.bassTechniqueAmounts[trackStep] ?? 1);
        }
      }
      const chordKey = `${section.id}:${trackId}`;
      const writtenChord = composition.chords[chordStep]?.trim();
      const writtenVoicing = composition.chordVoicings[chordStep] ?? [];
      if (writtenChord) {
        activeChords.set(chordKey, writtenChord);
        activeVoicings.set(chordKey, writtenVoicing);
      } else if (writtenVoicing.length) {
        activeVoicings.set(chordKey, writtenVoicing);
      }
      const chord = activeChords.get(chordKey) ?? "";
      const voicing = activeVoicings.get(chordKey) ?? [];
      const strumVelocity = composition.guitarBase[chordStep] ?? 0;
      const strumAccent = onBeatStart && strumVelocity === 1 ? 2 : strumVelocity;
      if (strumVelocity > 0 && (chord || voicing.length) && !PERCUSSION_VOICES.has(voice)) {
        const chordMidis = voicingOrChordMidis(voicing, chord, 3);
        if (chordMidis) {
          const gainScale = 1 / Math.sqrt(chordMidis.length);
          chordMidis.forEach((midi, index) => {
            const at = when + index * 0.03;
          const duration = Math.max(0.2, stepSeconds * 1.6);
          if (useReal && MELODIC_SAMPLE_VOICES.has(voice)) {
            triggerRealNote(ctx, at, realNotes, voice, midi, "strum", effect.dynamic ?? ((strumVelocity === 2 || onBeatStart) ? 4 : 3),
              duration * effect.durationScale, activeSources, { gainScale: gainScale * effect.gainScale, destination: trackDestination });
            return;
          }
          const pick = melodicPick(midi);
          if (pick) triggerMelodicSample(ctx, at, pick, midi, strumAccent, duration * effect.durationScale, activeSources, { gainScale: gainScale * effect.gainScale, destination: trackDestination });
          else triggerSynthVoice(ctx, at, baseSynth, strumAccent, midiToFrequency(midi), undefined, duration * effect.durationScale, activeSources, false, trackDestination, effect.gainScale);
        });
        }
      } else if (voice === "baixo" && chord) {
        const notes = chordToMidiNotes(chord, 2);
        notes?.slice(0, 1).forEach((midi) => {
          const duration = Math.max(0.25, stepSeconds * 1.8);
          if (useReal) {
            triggerRealNote(ctx, when, realNotes, voice, midi, "none", effect.dynamic ?? (onBeatStart ? 4 : 3), duration * effect.durationScale, activeSources, { destination: trackDestination, gainScale: effect.gainScale });
            return;
          }
          const pick = melodicPick(midi);
          if (pick) triggerMelodicSample(ctx, when, pick, midi, onBeatStart ? 2 : 1, duration * effect.durationScale, activeSources, { destination: trackDestination, gainScale: effect.gainScale });
          else triggerSynthVoice(ctx, when, baseSynth, onBeatStart ? 2 : 1, midiToFrequency(midi), undefined, duration * effect.durationScale, activeSources, false, trackDestination, effect.gainScale);
        });
      }
    }
    const delay = Math.max(0, (baseWhen - ctx.currentTime) * 1000);
    const ui = setTimeout(() => { if (!stopped) options.onPosition?.(position.sectionIndex, Math.floor(position.step / 6), position.bar); }, delay);
    uiTimers.push(ui);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearInterval(timer);
    uiTimers.forEach(clearTimeout);
    stopActiveSources(activeSources, ctx);
    routing.dispose();
    options.onPosition?.(-1, -1);
  }

  const scheduler = () => {
    if (stopped) return;
    while (nextTime < ctx.currentTime + 0.12) {
      if (cursor >= timeline.length) {
        if (looping && timeline.length) cursor = 0;
        else break;
      }
      schedulePosition(timeline[cursor], nextTime, cursor);
      nextTime += tickSeconds;
      cursor += 1;
    }
    if (cursor >= timeline.length && !looping && timer !== null) {
      clearInterval(timer);
      timer = null;
      const remaining = Math.max(0, (nextTime - ctx.currentTime) * 1000);
      const end = setTimeout(stop, remaining);
      uiTimers.push(end);
    }
  };

  scheduler();
  timer = setInterval(scheduler, 25);
  return makePreviewHandle(stop, routing.updateMix);
}
