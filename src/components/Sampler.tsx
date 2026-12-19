"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Spiral } from "@/components/art";
import { ArrowUpRightIcon, MusicNoteIcon, PlayIcon, RefreshIcon, StopIcon } from "@/components/BspIcons";
import { BPM_DEFAULT, INSTRUMENTS, PERCUSSION_VOICES, beatStepsForLength, canonicalTrackId, createDefaultSoundSlot, isTimbauDoubleEvent, isTimbauTripletEvent, timbauAttackTicks, timbauCellEvent, timbauContinuationEvent, timbauEventAttackTicks, timbauEventLabel, timbauEventSlotId, timbauEventSoundIndex, timbauEventSpanSteps, timbauNextAttackIntervalTicks, hasTimbauStaff, hasWrittenStaff, timbauStaffAttackTicks, timbauStaffBars, timbauStaffSoundingDurationTicks, trackInstanceNumber, voiceFromTrackId, TIMBAU_SOUNDS, normalizeComposition, normalizeSoundSlots, bundledSampleOnsetSeconds, bundledSampleUrl, type BeatSteps, type Instrument, type InstrumentComposition, type SoundSlot, type Voice } from "@/lib/music";
import { sustainedTimbauBuffer } from "@/lib/timbau-sustain";
import { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import { TimbauSourceIndicator } from "@/components/TimbauStaffEditor";
import { chordToMidiNotes, frequencyToMidi, midiToFrequency, noteToMidi } from "@/lib/music-theory";
import { MULTISAMPLES } from "@/lib/music-multisamples";
import { pickRealNote } from "@/lib/music-preview";

type Ctx = AudioContext;
type InstrumentConfig = { soundSlots: SoundSlot[]; composition: InstrumentComposition };
type MusicResponse = { instruments?: Record<string, { soundSlots?: SoundSlot[]; composition?: InstrumentComposition }> };

/** Um módulo do Sampler: uma instância publicada ("timbau", "timbau#2"…). */
type SamplerEntry = {
  trackId: string;
  voice: Voice;
  instance: number;
  label: string;
  instrument: Instrument;
  config: InstrumentConfig;
  beatSteps: BeatSteps;
  /** Ciclo desta instância em passos: trecho (16/32/64) ou pauta do Timbau. */
  cycleSteps: number;
};

function entryCycleSteps(voice: Voice, config: InstrumentConfig): number {
  const patternSteps = beatStepsForLength(Math.max(16, ...config.soundSlots.map((slot) => slot.pattern.length)));
  const staffSteps = voice === "timbau" && hasTimbauStaff(config.composition)
    ? timbauStaffBars(config.composition) * 16
    : 16;
  return Math.max(patternSteps, staffSteps);
}

function makeEntry(trackId: string, instrument: Instrument, config: InstrumentConfig, label: string): SamplerEntry {
  return {
    trackId,
    voice: instrument.id,
    instance: trackInstanceNumber(trackId),
    label,
    instrument,
    config,
    beatSteps: beatStepsForLength(Math.max(16, ...config.soundSlots.map((slot) => slot.pattern.length))),
    cycleSteps: entryCycleSteps(instrument.id, config),
  };
}

function entryPlayable(entry: SamplerEntry): boolean {
  const { config } = entry;
  return config.soundSlots.some((slot) => slot.pattern.some((step) => step > 0))
    || hasTimbauStaff(config.composition)
    || config.composition.notes.some(Boolean)
    || config.composition.bassNotes.some(Boolean)
    || config.composition.chords.some(Boolean)
    || config.composition.guitarBase.some((step) => step > 0);
}

function noiseBuffer(ctx: Ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function env(ctx: Ctx, t: number, peak: number, decay: number, dest: AudioNode) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, decay));
  g.connect(dest);
  return g;
}

function midiFrequency(value: string) {
  const midi = noteToMidi(value);
  return midi === null ? null : midiToFrequency(midi);
}

// Vozes que tocam pauta/acordes com gravação real transposta a partir da
// raiz do sample (sampleRootMidi). A voz (canto) não tem sample real.
const MELODIC_SAMPLE_VOICES = new Set<Voice>(["baixo", "guitarra", "metais", "piano", "teclado", "madeiras", "cordas"]);
const MELODIC_MAX_TRANSPOSE_SEMITONES = 3;

type MelodicSample = { rootMidi: number; instrument: string; buffer: AudioBuffer };

function melodicSamplesFor(voice: Voice, buffers: Map<string, AudioBuffer>): MelodicSample[] {
  if (!MELODIC_SAMPLE_VOICES.has(voice)) return [];
  return MULTISAMPLES.filter((entry) => entry.voice === voice).flatMap((entry) => {
    const buffer = buffers.get(entry.file);
    return buffer ? [{ rootMidi: entry.rootMidi, instrument: entry.instrument, buffer }] : [];
  });
}

function pickMelodicSamples(samples: MelodicSample[], midi: number): MelodicSample[] {
  const byInstrument = new Map<string, MelodicSample>();
  for (const sample of samples) {
    const distance = Math.abs(midi - sample.rootMidi);
    if (distance > MELODIC_MAX_TRANSPOSE_SEMITONES) continue;
    const current = byInstrument.get(sample.instrument);
    if (!current || distance < Math.abs(midi - current.rootMidi)) byInstrument.set(sample.instrument, sample);
  }
  return [...byInstrument.values()];
}

function playMelodicSample(
  ctx: Ctx,
  out: AudioNode,
  sample: MelodicSample,
  midi: number,
  at: number,
  velocity: number,
  duration: number,
  options?: { slideFromMidi?: number; hammer?: boolean; gainScale?: number; technique?: string },
) {
  const root = sample.rootMidi;
  const semitones = midi - root;
  const source = ctx.createBufferSource();
  // Duração do valor escrito no BPM atual, derivada da gravação:
  // cauda estendida com grãos da própria gravação quando ela é
  // mais curta que o valor (sem buraco seco).
  source.buffer = sustainedTimbauBuffer(ctx, sample.buffer, 0, duration, Math.pow(2, semitones / 12));
  if (options?.slideFromMidi !== undefined) {
    const fromSemitones = options.slideFromMidi - root;
    source.playbackRate.setValueAtTime(Math.pow(2, fromSemitones / 12), at);
    source.playbackRate.exponentialRampToValueAtTime(Math.pow(2, semitones / 12), at + Math.min(0.09, duration * 0.4));
  } else if (options?.technique === "bend") {
    const rate = Math.pow(2, semitones / 12);
    source.playbackRate.setValueAtTime(rate, at);
    source.playbackRate.exponentialRampToValueAtTime(rate * Math.pow(2, 1 / 12), at + Math.min(0.28, duration * 0.45));
  } else if (options?.technique === "vibrato") {
    const rate = Math.pow(2, semitones / 12);
    const points = Math.max(8, Math.floor(duration * 60));
    const curve = new Float32Array(points);
    for (let i = 0; i < points; i++) {
      const time = (i / (points - 1)) * duration;
      curve[i] = rate * Math.pow(2, Math.sin(time * 2 * Math.PI * 5.5) * 0.3 / 12);
    }
    source.playbackRate.setValueCurveAtTime(curve, at, duration);
  } else {
    source.playbackRate.setValueAtTime(Math.pow(2, semitones / 12), at);
  }
  const level = (velocity === 2 ? 0.9 : 0.62) * (options?.gainScale ?? 1) * (options?.hammer ? 0.75 : 1);
  const gain = ctx.createGain();
  const fade = Math.min(0.05, duration * 0.25);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.004);
  gain.gain.setValueAtTime(level, at + Math.max(0.005, duration - fade));
  gain.gain.linearRampToValueAtTime(0.0001, at + duration);
  if (options?.hammer) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, at);
    source.connect(filter);
    filter.connect(gain);
  } else {
    source.connect(gain);
  }
  gain.connect(out);
  source.start(at);
  source.stop(at + duration);
}

function playSynthSlot(ctx: Ctx, out: AudioNode, nb: AudioBuffer, voice: Voice, slot: SoundSlot, at: number, velocity: number, step: number, decayOverride?: number) {
  const { pitch, filterHz, noise: noisePercent } = slot.synth;
  const decay = decayOverride && decayOverride > 0 ? decayOverride : slot.synth.decay;
  const power = velocity === 2 ? 1 : 0.62;
  const hit = (frequency: number, level: number, seconds: number, type: OscillatorType = "sine", end?: number, cutoff = filterHz) => {
    const oscillator = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.setValueAtTime(cutoff, at); filter.Q.value = voice === "agogo" ? 2 : 0.65;
    oscillator.type = type; oscillator.frequency.setValueAtTime(Math.max(22, frequency), at);
    if (end && end !== frequency) oscillator.frequency.exponentialRampToValueAtTime(Math.max(22, end), at + Math.min(seconds * 0.72, 0.28));
    oscillator.connect(filter); filter.connect(env(ctx, at, level * power, seconds, out));
    oscillator.start(at); oscillator.stop(at + seconds + 0.03);
  };
  const noiseHit = (level: number, seconds: number, filterType: BiquadFilterType, cutoff: number, when = at) => {
    const source = ctx.createBufferSource(); const filter = ctx.createBiquadFilter();
    filter.type = filterType; filter.frequency.setValueAtTime(cutoff, when); filter.Q.value = filterType === "bandpass" ? 1.2 : 0.7;
    source.buffer = nb; source.connect(filter); filter.connect(env(ctx, when, level * power, seconds, out));
    source.start(when); source.stop(when + seconds + 0.02);
  };

  if (voice === "surdo" || voice === "surdo2" || voice === "dobra" || voice === "martelo") {
    const fall = voice === "surdo" ? 0.43 : voice === "surdo2" ? 0.5 : voice === "dobra" ? 0.58 : 0.72;
    hit(pitch, 0.42, decay, "sine", pitch * fall, Math.min(filterHz, 1400));
    hit(pitch * 1.48, 0.06, Math.min(decay * 0.48, 0.18), "triangle", pitch * 1.05, 2400);
    noiseHit(voice === "martelo" ? 0.11 : 0.035, 0.026, "bandpass", 1700);
    return;
  }
  if (voice === "repinique" || voice === "timbau") {
    hit(pitch, 0.35, decay, "triangle", pitch * (voice === "repinique" ? 0.82 : 0.7), filterHz);
    hit(pitch * 2.72, 0.085, decay * 0.42, "sine", undefined, filterHz);
    noiseHit(0.06 + noisePercent / 100 * 0.18, 0.034, "highpass", Math.max(1100, filterHz * 0.45));
    return;
  }
  if (voice === "caixa") {
    hit(pitch, 0.055, Math.min(decay, 0.12), "triangle", pitch * 0.8, 1200);
    noiseHit(0.26, Math.min(0.15, decay * 1.1), "highpass", 1600);
    return;
  }
  if (voice === "guira") {
    noiseHit(0.28, Math.min(0.14, decay * 1.4), "bandpass", Math.min(9000, Math.max(2200, filterHz * 0.72)));
    noiseHit(0.13, Math.min(0.1, decay), "highpass", 4200, at + 0.024);
    return;
  }
  if (voice === "agogo") {
    const bell = pitch * (step % 8 === 0 || step % 8 === 4 ? 1.5 : 1);
    [1, 2.76, 5.4].forEach((ratio, index) => hit(bell * ratio, [0.27, 0.1, 0.035][index], decay * [1, 0.64, 0.42][index], "sine", undefined, filterHz));
    return;
  }
  // String family: a Karplus-Strong style pluck gives a decaying string body.
  const base = voice === "baixo" ? pitch * 0.5 : pitch;
  if (voice === "baixo" || voice === "guitarra") {
    playPluckedString(ctx, out, base, at, decay, power, voice === "baixo" ? 0.38 : 0.66);
    return;
  }
  hit(base, 0.32, decay, "triangle", base * 0.995, filterHz);
  hit(base * 2.01, 0.11, decay * 0.45, "sine", undefined, filterHz);
  hit(base * 3.02, 0.04, decay * 0.22, "sine", undefined, filterHz);
  if (voice === "metais") {
    hit(base * 1.006, 0.06, decay * 0.82, "sawtooth", undefined, Math.min(filterHz, 4200));
    noiseHit(0.025, 0.025, "bandpass", 1800);
  }
}
function playSample(ctx: Ctx, out: AudioNode, buffer: AudioBuffer, at: number, velocity: number, slot: SoundSlot, maxDurationSeconds?: number, sampleOffsetSeconds = 0, sustainIntervalSeconds = 0) {
  const source = ctx.createBufferSource();
  const playbackRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
  // Timbau: o toque soa até o próximo entrar — cauda estendida com
  // grãos da própria gravação quando ela acaba antes (sem corte da
  // sobra cheia quando ela já soa além do próximo toque).
  source.buffer = sustainIntervalSeconds > 0
    ? sustainedTimbauBuffer(ctx, buffer, sampleOffsetSeconds, sustainIntervalSeconds, playbackRate)
    : buffer;
  source.playbackRate.setValueAtTime(playbackRate, at);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(velocity === 2 ? 1 : 0.68, at);
  if (maxDurationSeconds && maxDurationSeconds > 0) {
    const fade = Math.min(0.045, maxDurationSeconds * 0.15);
    gain.gain.setValueAtTime(velocity === 2 ? 1 : 0.68, at + Math.max(0, maxDurationSeconds - fade));
    gain.gain.linearRampToValueAtTime(0.0001, at + maxDurationSeconds);
  }
  source.connect(gain); gain.connect(out);
  // Pula o silêncio inicial do wav da Guira (seco: ~57 ms) para
  // o ataque cair no passo, sem o arrasto seguinte parecer adiantado.
  source.start(at, Math.min(Math.max(0, sampleOffsetSeconds), Math.max(0, buffer.duration - 0.001)));
  const stopAfter = maxDurationSeconds && maxDurationSeconds > 0
    ? maxDurationSeconds
    : sustainIntervalSeconds > 0 ? 0 : slot.samplePlayback.durationSeconds;
  if (stopAfter > 0) source.stop(at + stopAfter);
}

function playPluckedString(ctx: Ctx, out: AudioNode, frequency: number, at: number, duration: number, velocity = 1, brightness = 0.62) {
  const delay = ctx.createDelay(0.08);
  const filter = ctx.createBiquadFilter();
  const feedback = ctx.createGain();
  const level = ctx.createGain();
  const excitation = ctx.createBufferSource();
  const burst = ctx.createBuffer(1, Math.max(64, Math.floor(ctx.sampleRate * 0.022)), ctx.sampleRate);
  const data = burst.getChannelData(0);
  for (let index = 0; index < data.length; index++) data[index] = (Math.random() * 2 - 1) * (1 - index / data.length);
  excitation.buffer = burst;
  delay.delayTime.value = Math.max(1 / ctx.sampleRate, Math.min(0.075, 1 / Math.max(28, frequency)));
  filter.type = "lowpass";
  filter.frequency.value = Math.min(10500, Math.max(700, frequency * (5 + brightness * 9)));
  filter.Q.value = 0.55;
  feedback.gain.value = brightness > 0.7 ? 0.955 : 0.925;
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(0.2 * velocity, at + 0.004);
  level.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.09, duration));
  excitation.connect(delay);
  delay.connect(filter);
  filter.connect(feedback);
  feedback.connect(delay);
  filter.connect(level);
  level.connect(out);
  excitation.start(at);
  excitation.stop(at + 0.022);
  window.setTimeout(() => {
    try { excitation.disconnect(); delay.disconnect(); filter.disconnect(); feedback.disconnect(); level.disconnect(); } catch { /* nós já finalizados */ }
  }, Math.max(100, (at - ctx.currentTime + duration + 0.2) * 1000));
}

function playMelodyNote(ctx: Ctx, out: AudioNode, voice: Voice, note: string, technique: string, at: number, duration: number, velocity = 1, melodicSamples: MelodicSample[] = [], prevNote?: string) {
  const midi = noteToMidi(note);
  const frequency = midiFrequency(note);
  if (midi === null || !frequency) return;
  const samples = pickMelodicSamples(melodicSamples, midi);
  if (samples.length) {
    const prevMidi = prevNote ? noteToMidi(prevNote) : null;
    samples.forEach((sample) => playMelodicSample(ctx, out, sample, midi, at, velocity, duration, {
      slideFromMidi: technique === "slide" && prevMidi !== null ? prevMidi : undefined,
      hammer: technique === "hammer" || technique === "pulloff",
      technique, gainScale: samples.length > 1 ? 0.62 : 1,
    }));
    return;
  }
  if (MELODIC_SAMPLE_VOICES.has(voice)) return;
  if (voice === "baixo" || voice === "guitarra") {
    const startFrequency = technique === "slide" ? frequency * 0.55 : technique === "hammer" ? frequency * 0.88 : frequency;
    playPluckedString(ctx, out, startFrequency, at, duration, velocity === 2 ? 1.3 : 1, voice === "baixo" ? 0.4 : 0.68);
    return;
  }
  const oscillator = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  oscillator.type = voice === "metais" ? "sawtooth" : "triangle";
  filter.type = "lowpass";
  filter.frequency.value = voice === "metais" ? 4200 : 900;
  const startFrequency = technique === "slide" ? frequency * 0.55 : technique === "hammer" ? frequency * 0.88 : frequency;
  oscillator.frequency.setValueAtTime(startFrequency, at);
  if (technique === "slide") oscillator.frequency.exponentialRampToValueAtTime(frequency, at + Math.min(0.2, duration * 0.55));
  if (technique === "hammer") oscillator.frequency.exponentialRampToValueAtTime(frequency, at + Math.min(0.045, duration * 0.18));
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.18 * (velocity === 2 ? 1.35 : 1), at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(filter); filter.connect(gain); gain.connect(out);
  oscillator.start(at); oscillator.stop(at + duration + 0.03);
}

function playChord(ctx: Ctx, out: AudioNode, voice: Voice, chord: string, at: number, velocity = 1, melodicSamples: MelodicSample[] = [], voicingNotes: string[] = []) {
  const voicingMidis = voicingNotes.map((note) => noteToMidi(note)).filter((midi): midi is number => midi !== null);
  const chordMidis = chordToMidiNotes(chord, voice === "baixo" ? 2 : 3);
  const midis = voicingMidis.length ? (voice === "baixo" ? voicingMidis.slice(0, 1) : voicingMidis) : chordMidis ? (voice === "baixo" ? chordMidis.slice(0, 1) : chordMidis) : null;
  if (!midis) return;
  const frequencies = midis.map(midiToFrequency);
  frequencies.forEach((frequency, index) => {
    const noteAt = at + index * (voice === "baixo" ? 0 : 0.008);
    const samples = pickMelodicSamples(melodicSamples, midis[index]);
    if (samples.length) {
      samples.forEach((sample) => playMelodicSample(ctx, out, sample, midis[index], noteAt, velocity, voice === "baixo" ? 0.5 : 0.4, {
        gainScale: (1 / Math.sqrt(midis.length)) * (samples.length > 1 ? 0.62 : 1),
      }));
      return;
    }
    if (MELODIC_SAMPLE_VOICES.has(voice)) return;
    if (voice === "guitarra" || voice === "baixo") {
      playPluckedString(ctx, out, frequency, noteAt, voice === "baixo" ? 0.42 : 0.24, velocity === 2 ? 1.25 : 1, voice === "baixo" ? 0.38 : 0.66);
      return;
    }
    const oscillator = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    oscillator.type = "sawtooth";
    oscillator.frequency.value = frequency;
    filter.type = "lowpass"; filter.frequency.value = 2400;
    oscillator.connect(filter);
    filter.connect(env(ctx, noteAt, 0.085 * (velocity === 2 ? 1.35 : 1), 0.19, out));
    oscillator.start(noteAt); oscillator.stop(noteAt + 0.27);
  });
}

/**
 * O Sampler público só mostra naipes com som do bloco; os naipes
 * experimentais (piano, teclado, madeiras, cordas) ficam fora até o
 * Felipe gravar os sons próprios — senão um visitante ouviria um
 * placeholder como se fosse o som do bloco.
 */
const SAMPLER_INSTRUMENTS = INSTRUMENTS.filter((instrument) =>
  !MELODIC_SAMPLE_VOICES.has(instrument.id)
  || MULTISAMPLES.some((entry) => entry.voice === instrument.id && entry.fonte !== "experimental"));

const DEFAULT_ENTRIES: SamplerEntry[] = SAMPLER_INSTRUMENTS.map((instrument) => makeEntry(instrument.id, instrument, {
  soundSlots: instrument.id === "voz" ? [] : normalizeSoundSlots([createDefaultSoundSlot(instrument)], instrument),
  composition: normalizeComposition(null),
}, instrument.name));

export default function Sampler({ compact = false, featuredVoices }: { compact?: boolean; featuredVoices?: Voice[] } = {}) {
  const [active, setActive] = useState<string[]>([]);
  const [bpm, setBpm] = useState(BPM_DEFAULT);
  const [step, setStep] = useState(-1);
  const [cycleSteps, setCycleSteps] = useState(16);
  const [publicSyncing, setPublicSyncing] = useState(false);
  const [lastPublicSync, setLastPublicSync] = useState<number | null>(null);
  const [entries, setEntries] = useState<SamplerEntry[]>(DEFAULT_ENTRIES);
  const ctxRef = useRef<Ctx | null>(null);
  const nbRef = useRef<AudioBuffer | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const activeRef = useRef<string[]>([]);
  const entriesRef = useRef<SamplerEntry[]>(DEFAULT_ENTRIES);
  const sampleBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const samplePromisesRef = useRef<Map<string, Promise<AudioBuffer | null>>>(new Map());
  const bpmRef = useRef(bpm);
  const nextTime = useRef(0);
  const stepRef = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const startGenerationRef = useRef(0);

  useEffect(() => { bpmRef.current = bpm; }, [bpm]);

  /** Ciclo do transporte: o maior tamanho entre as instâncias ativas. */
  const cycleFor = useCallback((ids: string[], pool: SamplerEntry[] = entriesRef.current) => {
    const cycles = ids
      .map((id) => pool.find((entry) => entry.trackId === id)?.cycleSteps ?? 16);
    return cycles.length ? Math.max(...cycles) : 16;
  }, []);

  const refreshPublicConfiguration = useCallback(async () => {
    const response = await fetch("/api/music", { cache: "no-store" });
    if (!response.ok) throw new Error("music config unavailable");
    const data = await response.json() as MusicResponse;
    const published = data.instruments ?? {};
    // Primárias + duplicatas publicadas ("timbau#2"), cada uma com
    // módulo próprio; os samples continuam os da voz base.
    const trackIds: string[] = [];
    for (const instrument of SAMPLER_INSTRUMENTS) trackIds.push(instrument.id);
    for (const rawId of Object.keys(published)) {
      const trackId = canonicalTrackId(rawId);
      if (!trackId || trackInstanceNumber(trackId) <= 1 || trackIds.includes(trackId)) continue;
      const voice = voiceFromTrackId(trackId);
      if (voice && SAMPLER_INSTRUMENTS.some((instrument) => instrument.id === voice)) trackIds.push(trackId);
    }
    const counts = new Map<Voice, number>();
    for (const trackId of trackIds) {
      const voice = voiceFromTrackId(trackId)!;
      counts.set(voice, (counts.get(voice) ?? 0) + 1);
    }
    const next = trackIds.map((trackId) => {
      const voice = voiceFromTrackId(trackId)!;
      const instrument = SAMPLER_INSTRUMENTS.find((item) => item.id === voice)!;
      const raw = published[trackId];
      const slots = raw?.soundSlots ?? (voice === "voz" ? [] : [createDefaultSoundSlot(instrument)]);
      const config: InstrumentConfig = {
        soundSlots: normalizeSoundSlots(slots, instrument),
        composition: normalizeComposition(raw?.composition),
      };
      const instance = trackInstanceNumber(trackId);
      const label = (counts.get(voice) ?? 1) > 1 || instance > 1
        ? `${instrument.name} ${instance}`
        : instrument.name;
      return makeEntry(trackId, instrument, {
        ...config,
        soundSlots: config.soundSlots,
      }, label);
    }).sort((a, b) => {
      const order = SAMPLER_INSTRUMENTS.findIndex((item) => item.id === a.voice)
        - SAMPLER_INSTRUMENTS.findIndex((item) => item.id === b.voice);
      return order || a.instance - b.instance;
    });
    sampleBuffersRef.current.clear();
    samplePromisesRef.current.clear();
    entriesRef.current = next;
    setEntries(next);
    const stillActive = activeRef.current.filter((id) => next.some((entry) => entry.trackId === id));
    if (stillActive.length !== activeRef.current.length) {
      activeRef.current = stillActive;
      setActive(stillActive);
    }
    setCycleSteps(cycleFor(activeRef.current, next));
    setLastPublicSync(Date.now());
  }, [cycleFor]);

  const syncPublicNow = async () => {
    setPublicSyncing(true);
    try { await refreshPublicConfiguration(); }
    catch { setLastPublicSync(0); }
    finally { setPublicSyncing(false); }
  };

  useEffect(() => {
    let alive = true;
    const reload = () => { if (alive) void refreshPublicConfiguration().catch(() => undefined); };
    const onVisibility = () => { if (document.visibilityState === "visible") reload(); };
    const onStorage = (event: StorageEvent) => { if (event.key === "bsp:music-public-updated") reload(); };
    reload();
    window.addEventListener("focus", reload);
    window.addEventListener("storage", onStorage);
    window.addEventListener("bsp:music-public-updated", reload);
    document.addEventListener("visibilitychange", onVisibility);
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("bsp-music-public");
      channel.addEventListener("message", reload);
    } catch { /* BroadcastChannel não está disponível em alguns navegadores */ }
    return () => {
      alive = false;
      window.removeEventListener("focus", reload);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("bsp:music-public-updated", reload);
      document.removeEventListener("visibilitychange", onVisibility);
      channel?.removeEventListener("message", reload);
      channel?.close();
    };
  }, [refreshPublicConfiguration]);

  const ensureCtx = () => {
    if (!ctxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const master = ctx.createGain(); master.gain.value = 0.85;
      const compressor = ctx.createDynamicsCompressor(); master.connect(compressor); compressor.connect(ctx.destination);
      ctxRef.current = ctx; masterRef.current = master; nbRef.current = noiseBuffer(ctx);
    }
    return ctxRef.current;
  };

  const loadSample = async (ctx: Ctx, voice: Voice, slotId: string): Promise<AudioBuffer | null> => {
    const key = `${voice}:${slotId}`;
    const cached = sampleBuffersRef.current.get(key); if (cached) return cached;
    const pending = samplePromisesRef.current.get(key); if (pending) return pending;
    const task = (async () => {
      try {
        const response = await fetch(bundledSampleUrl(voice, slotId) ?? `/api/music/${voice}/sounds/${slotId}/sample`, { cache: "force-cache" });
        if (!response.ok) return null;
        const bytes = await response.arrayBuffer();
        const decoded = await ctx.decodeAudioData(bytes.slice(0));
        sampleBuffersRef.current.set(key, decoded); return decoded;
      } catch { return null; }
      finally { samplePromisesRef.current.delete(key); }
    })();
    samplePromisesRef.current.set(key, task); return task;
  };

  const stop = useCallback(() => {
    startGenerationRef.current += 1;
    if (timer.current) clearInterval(timer.current);
    timer.current = null; activeRef.current = []; setActive([]); setStep(-1); setCycleSteps(16);
  }, []);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); ctxRef.current?.close().catch(() => {}); }, []);

  const startLoop = async () => {
    const generation = ++startGenerationRef.current;
    const ctx = ensureCtx();
    if (ctx.state === "suspended") await ctx.resume();
    const activeEntries = () => activeRef.current
      .map((id) => entriesRef.current.find((entry) => entry.trackId === id))
      .filter((entry): entry is SamplerEntry => Boolean(entry));
    // Samples são da voz base: duplicatas compartilham os arquivos.
    const sampleKeys = new Map<string, { voice: Voice; slotId: string }>();
    for (const entry of activeEntries()) {
      for (const slot of entry.config.soundSlots) {
        if (slot.source === "sample") sampleKeys.set(`${entry.voice}:${slot.id}`, { voice: entry.voice, slotId: slot.id });
      }
    }
    await Promise.all([...sampleKeys.values()].map(({ voice, slotId }) => loadSample(ctx, voice, slotId)));
    const realFiles = new Set<string>();
    for (const entry of activeEntries()) {
      const voice = entry.voice;
      const composition = entry.config.composition;
      if (!MELODIC_SAMPLE_VOICES.has(voice)) continue;
      const midis = [...composition.notes, ...composition.bassNotes]
        .map((note) => note ? noteToMidi(note) : null).filter((midi): midi is number => midi !== null);
      composition.chords.forEach((chord) => {
        (chordToMidiNotes(chord, 3) ?? []).forEach((midi) => midis.push(midi));
        (chordToMidiNotes(chord, 2) ?? []).slice(0, 1).forEach((midi) => midis.push(midi));
      });
      composition.chordVoicings.flat().forEach((note) => { const midi = noteToMidi(note); if (midi !== null) midis.push(midi); });
      midis.forEach((midi) => pickRealNote(voice, midi).forEach((pick) => realFiles.add(pick.entry.file)));
      composition.notes.forEach((note, i) => { const midi = note ? noteToMidi(note) : null; if (midi !== null) pickRealNote(voice, midi, composition.techniques[i]).forEach((pick) => realFiles.add(pick.entry.file)); });
      composition.bassNotes.forEach((note, i) => { const midi = note ? noteToMidi(note) : null; if (midi !== null) pickRealNote(voice, midi, composition.bassTechniques[i]).forEach((pick) => realFiles.add(pick.entry.file)); });
    }
    // Grade de voz melódica: a célula não tem altura própria; ela toca
    // o sample real da raiz mais próxima do pitch do synth do slot.
    for (const entry of activeEntries()) {
      const voice = entry.voice;
      const config = entry.config;
      if (!MELODIC_SAMPLE_VOICES.has(voice)) continue;
      for (const slot of config.soundSlots) {
        pickRealNote(voice, frequencyToMidi(slot.synth.pitch)).forEach((pick) => realFiles.add(pick.entry.file));
      }
    }
    await Promise.all([...realFiles].map(async (file) => {
      if (sampleBuffersRef.current.has(file)) return;
      try {
        const response = await fetch(file, { cache: "force-cache" });
        if (response.ok) sampleBuffersRef.current.set(file, await ctx.decodeAudioData((await response.arrayBuffer()).slice(0)));
      } catch { /* silêncio honesto */ }
    }));
    if (generation !== startGenerationRef.current || activeRef.current.length === 0 || timer.current) return;
    nextTime.current = ctx.currentTime + 0.08; stepRef.current = 0;
    timer.current = setInterval(() => {
      const current = ctxRef.current; const output = masterRef.current; const noiseSource = nbRef.current;
      if (!current || !output || !noiseSource) return;
      while (nextTime.current < current.currentTime + 0.12) {
        const globalStep = stepRef.current; const at = nextTime.current;
        const cycle = cycleFor(activeRef.current);
        const currentStep = globalStep % cycle;
        for (const trackId of activeRef.current) {
          const entry = entriesRef.current.find((item) => item.trackId === trackId);
          if (!entry) continue;
          const voice = entry.voice;
          const config = entry.config;
          // Cada instância gira no seu próprio ciclo (trecho de
          // 16/32/64 ou pauta de vários compassos) dentro do ciclo
          // maior do transporte.
          const localStep = globalStep % entry.cycleSteps;
          const patternStep = localStep % entry.beatSteps;
          const compositionStep = localStep % 16;
          // Pauta escrita assume o som no Sampler também: grade muda.
          const staffActive = voice !== "timbau" && hasWrittenStaff(config.composition);
          if (voice === "guira" && !staffActive) {
            // 3 toques, duração fixa: seco = 1 passo, arrasto = 2
            // passos, tercina = 3 secos em 2 passos (sem som na
            // continuação), no trecho de 16/32/64 desta instância.
            const master = config.soundSlots.find((slot) => slot.id === "sound-1") ?? config.soundSlots[0];
            const event = master?.guiraEvents?.[patternStep * 6] ?? 0;
            if (master && event > 0) {
              const slot = config.soundSlots.find((item) => item.id === (event === 2 ? "sound-2" : "sound-1")) ?? master;
              const stepSeconds = 60 / bpmRef.current / 4;
              const sample = slot.source === "sample" ? sampleBuffersRef.current.get(`${voice}:${slot.id}`) : null;
              if (sample) {
                if (event === 3) {
                  // Tercina: 3 secos no espaço de 2 passos, um a
                  // cada 2/3 de passo. Cada hit é cortado após 1/3
                  // de passo (2 ticks): com o hit ocupando os 2/3
                  // inteiros, a cauda do seco preenchia o intervalo
                  // e os 2 primeiros ataques pareciam grudados num
                  // passo só. Corto, cada ataque fica nítido e os 3
                  // soam distribuídos. Só o último hit ganha a sobra
                  // do trecho (2/3 de passo): a cauda dele decai até
                  // o próximo passo, sem o corte seco e robótico.
                  for (let hit = 0; hit < 3; hit++) {
                    const duration = hit === 2 ? stepSeconds * 2 / 3 : stepSeconds / 3;
                    playSample(current, output, sample, at + hit * stepSeconds * 2 / 3, 1, slot, duration, bundledSampleOnsetSeconds(voice, slot.id));
                  }
                } else {
                  playSample(current, output, sample, at, 1, slot, stepSeconds * (event === 2 ? 2 : 1), bundledSampleOnsetSeconds(voice, slot.id));
                }
              }
            }
          } else if (voice === "timbau" && hasTimbauStaff(config.composition)) {
            // Pauta escrita assume no Sampler: a grade não dobra.
            // Notas podem começar em qualquer tick do passo (tercinas
            // e ajustes finos), soam pela duração escrita e só com
            // as gravações reais — sem sample, silêncio, sem síntese.
            const stepSeconds = 60 / bpmRef.current / 4;
            const tickSeconds = stepSeconds / 6;
            const attackTickList = timbauStaffAttackTicks(config.composition.timbauStaff);
            for (const note of config.composition.timbauStaff) {
              if (note.sound === "rest" || note.tieStop || Math.floor(note.tick / 6) !== localStep) continue;
              const slotId = TIMBAU_SOUNDS.find((sound) => sound.id === note.sound)?.slotId ?? "sound-1";
              const slot = config.soundSlots.find((item) => item.id === slotId) ?? config.soundSlots[0];
              const sample = sampleBuffersRef.current.get(`${voice}:${slotId}`);
              if (!slot || !sample) continue;
              const staffTicks = timbauStaffBars(config.composition) * 96;
              const nextInterval = timbauNextAttackIntervalTicks(attackTickList, note.tick, staffTicks) ?? staffTicks;
              const durationSeconds = Math.min(timbauStaffSoundingDurationTicks(config.composition.timbauStaff, note), nextInterval) * tickSeconds;
              playSample(
                current,
                output,
                sample,
                at + (note.tick % 6) * tickSeconds,
                (note.dynamic ?? 3) >= 4 ? 2 : 1,
                slot,
                durationSeconds,
                bundledSampleOnsetSeconds(voice, slotId),
                durationSeconds,
              );
            }
          } else if (voice === "timbau" && !staffActive) {
            // Grade única: 27 tipos no slot mestre (open/slap/grave ×
            // simples, duplo de um tempo inteiro e 7 figuras de
            // tercina). Os slots sound-2/sound-3 são só fontes dos
            // samples e não tocam por conta própria. Cada ataque soa
            // até o próximo entrar (cauda sustentada, sem buraco seco
            // e sem cortar a sobra cheia), nos ticks da figura.
            const master = config.soundSlots.find((slot) => slot.id === "sound-1") ?? config.soundSlots[0];
            const event = master ? timbauCellEvent(master, patternStep) : 0;
            if (master && event > 0) {
              const slotId = timbauEventSlotId(event);
              const slot = config.soundSlots.find((item) => item.id === slotId) ?? master;
              const stepSeconds = 60 / bpmRef.current / 4;
              const tickSeconds = stepSeconds / 6;
              const sample = slot.source === "sample" ? sampleBuffersRef.current.get(`${voice}:${slotId}`) : null;
              const attackTickList = timbauAttackTicks(
                Array.from({ length: entry.beatSteps }, (_, index) => timbauCellEvent(master, index)),
              );
              for (const tick of timbauEventAttackTicks(event)) {
                const hitAt = at + tick * tickSeconds;
                const intervalTicks = timbauNextAttackIntervalTicks(
                  attackTickList,
                  patternStep * 6 + tick,
                  entry.beatSteps * 6,
                ) ?? entry.beatSteps * 6;
                const intervalSeconds = intervalTicks * tickSeconds;
                if (sample) playSample(current, output, sample, hitAt, 1, slot, undefined, bundledSampleOnsetSeconds(voice, slotId), intervalSeconds);
                else playSynthSlot(current, output, noiseSource, voice, slot, hitAt, 1, patternStep, Math.max(slot.synth.decay, Math.min(intervalSeconds, 3)));
              }
            }
          } else if (!staffActive) for (const sound of config.soundSlots) {
            const velocity = sound.pattern[patternStep] ?? 0;
            if (!velocity) continue;
            const sample = sound.source === "sample" ? sampleBuffersRef.current.get(`${voice}:${sound.id}`) : null;
            if (sample) playSample(current, output, sample, at, velocity, sound, undefined, bundledSampleOnsetSeconds(voice, sound.id));
            else if (MELODIC_SAMPLE_VOICES.has(voice)) {
              // Grade de voz melódica: sample real da raiz mais próxima
              // do pitch do synth do slot; sem sample no alcance, cai
              // para a síntese atual.
              const gridMidi = frequencyToMidi(sound.synth.pitch);
              const picks = pickMelodicSamples(melodicSamplesFor(voice, sampleBuffersRef.current), gridMidi);
              if (picks.length) {
                picks.forEach((pick) => playMelodicSample(current, output, pick, gridMidi, at, velocity, sound.synth.decay, {
                  gainScale: picks.length > 1 ? 0.62 : 1,
                }));
              } else {
                playSynthSlot(current, output, noiseSource, voice, sound, at, velocity, patternStep);
              }
            }
            else playSynthSlot(current, output, noiseSource, voice, sound, at, velocity, patternStep);
          }
          const stepSeconds = 60 / bpmRef.current / 4;
          const melodicSamples = melodicSamplesFor(voice, sampleBuffersRef.current);
          const prevStep = (compositionStep + 15) % 16;
          const trebleNote = voice === "timbau" && hasTimbauStaff(config.composition) ? "" : config.composition.notes[compositionStep];
          const bassNote = voice === "timbau" && hasTimbauStaff(config.composition) ? "" : config.composition.bassNotes[compositionStep];
          // Nota escrita soa na altura e duração escritas (BPM atual):
          // percussão com a gravação real transposta a partir do som
          // natural (linha do meio = C4), sustentada pela cauda da
          // própria gravação; sem gravação, síntese honesta.
          const playWritten = (note: string, durations: number[], ties: boolean[], notes: string[], technique: string, prevNote: string) => {
            const midi = noteToMidi(note);
            if (midi === null) return;
            const prevMidi = prevNote ? noteToMidi(prevNote) : null;
            if (compositionStep > 0 && ties[compositionStep - 1] && prevMidi === midi) return;
            let soundingSteps = Math.max(1, durations[compositionStep] ?? 1);
            let cursor = compositionStep;
            while (ties[cursor] && cursor + 1 < 16 && notes[cursor + 1]?.trim() === note.trim()) {
              cursor += 1;
              soundingSteps += Math.max(1, durations[cursor] ?? 1);
            }
            const duration = Math.max(0.09, soundingSteps * stepSeconds);
            if (PERCUSSION_VOICES.has(voice)) {
              if (voice === "guira") {
                const slotId = soundingSteps >= 2 ? "sound-2" : "sound-1";
                const slot = config.soundSlots.find((item) => item.id === slotId) ?? config.soundSlots[0];
                const sample = slot ? sampleBuffersRef.current.get(`${voice}:${slot.id}`) : null;
                if (slot && sample) playSample(current, output, sample, at, 1, slot, duration, bundledSampleOnsetSeconds(voice, slot.id));
                return;
              }
              if (voice === "timbau") {
                const sound = midi >= 65 ? "slap" : midi <= 55 ? "grave" : "open";
                const slotId = TIMBAU_SOUNDS.find((item) => item.id === sound)?.slotId ?? "sound-1";
                const slot = config.soundSlots.find((item) => item.id === slotId) ?? config.soundSlots[0];
                const sample = slot ? sampleBuffersRef.current.get(`${voice}:${slotId}`) : null;
                if (slot && sample) playSample(current, output, sample, at, 1, slot, duration, bundledSampleOnsetSeconds(voice, slotId), duration);
                return;
              }
              const byPitch = [...config.soundSlots].sort((a, b) =>
                Math.abs(frequencyToMidi(a.synth.pitch) - midi) - Math.abs(frequencyToMidi(b.synth.pitch) - midi));
              for (const slot of byPitch) {
                if (slot.source !== "sample") continue;
                const sample = sampleBuffersRef.current.get(`${voice}:${slot.id}`);
                if (!sample) continue;
                const transpose = Math.min(12, Math.max(-12, midi - 60)) + slot.samplePlayback.pitchSemitones;
                playSample(current, output, sample, at, 1,
                  { ...slot, samplePlayback: { ...slot.samplePlayback, pitchSemitones: transpose } },
                  undefined, bundledSampleOnsetSeconds(voice, slot.id), duration);
                return;
              }
              const slot = byPitch[0] ?? config.soundSlots[0];
              if (slot) playSynthSlot(current, output, noiseSource, voice,
                { ...slot, synth: { ...slot.synth, pitch: midiToFrequency(midi) } },
                at, 1, compositionStep, duration);
              return;
            }
            playMelodyNote(current, output, voice, note, technique, at,
              Math.max(duration, stepSeconds * 1.2), 1, melodicSamples, prevNote);
          };
          if (trebleNote) playWritten(trebleNote, config.composition.durations, config.composition.ties, config.composition.notes, config.composition.techniques[compositionStep], config.composition.notes[prevStep]);
          if (bassNote) playWritten(bassNote, config.composition.bassDurations, config.composition.bassTies, config.composition.bassNotes, config.composition.bassTechniques[compositionStep], config.composition.bassNotes[prevStep]);
          const chord = PERCUSSION_VOICES.has(voice) ? "" : config.composition.chords[compositionStep];
          const voicing = PERCUSSION_VOICES.has(voice) ? [] : config.composition.chordVoicings[compositionStep] ?? [];
          if (voice === "baixo" && (chord || voicing.length)) playChord(current, output, voice, chord, at, 1, melodicSamples, voicing);
          // Metais: acorde/abertura escrita vira stab no passo (como o baixo toca a fundamental).
          if (voice === "metais" && (chord || voicing.length)) playChord(current, output, voice, chord, at, 1, melodicSamples, voicing);
          if (voice === "guitarra") {
            const baseVelocity = config.composition.guitarBase[compositionStep];
            if (baseVelocity) {
              let baseChord = chord;
              let baseVoicing = voicing;
              if (!baseChord && !baseVoicing.length) {
                for (let offset = 1; offset <= 16; offset++) {
                  const index = (compositionStep - offset + 16) % 16;
                  if (config.composition.chords[index] || config.composition.chordVoicings[index]?.length) {
                    baseChord = config.composition.chords[index];
                    baseVoicing = config.composition.chordVoicings[index] ?? [];
                    break;
                  }
                }
              }
              if (baseChord || baseVoicing.length) playChord(current, output, voice, baseChord, at, baseVelocity as 1 | 2, melodicSamples, baseVoicing);
            } else if (chord || voicing.length) {
              playChord(current, output, voice, chord, at, 1, melodicSamples, voicing);
            }
          }
        }
        const delay = Math.max(0, (at - current.currentTime) * 1000);
        setTimeout(() => { setCycleSteps(cycle); setStep(currentStep); }, delay);
        nextTime.current += 60 / bpmRef.current / 4;
        stepRef.current = globalStep + 1;
      }
    }, 25);
  };

  const toggle = (id: string) => {
    const next = activeRef.current.includes(id) ? activeRef.current.filter((trackId) => trackId !== id) : [...activeRef.current, id];
    activeRef.current = next; setActive(next);
    setCycleSteps(cycleFor(next));
    if (next.length === 0) stop(); else void startLoop();
  };
  const visibleEntries = compact
    ? entries.filter((entry) => (featuredVoices ?? ["surdo", "repinique", "timbau", "caixa"] as Voice[]).includes(entry.voice))
    : entries;
  const all = () => {
    const ids = visibleEntries.filter(entryPlayable).map((entry) => entry.trackId);
    activeRef.current = ids; setActive(ids);
    setCycleSteps(cycleFor(ids));
    void startLoop();
  };
  const running = active.length > 0;
  const progressLabel = cycleSteps > 16 && step >= 0
    ? `Compasso ${Math.floor(step / 16) + 1} de ${cycleSteps / 16} · passo ${step % 16 + 1} de 16`
    : cycleSteps > 16
      ? `Ciclo de ${cycleSteps} passos (${cycleSteps / 16} compassos)`
      : null;

  return (
    <div className="w-full min-w-0">
      {!compact && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-lago/10 bg-white/80 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-lago">Arranjos publicados pelo estúdio BSP</p>
            <p className="text-xs text-tinta/55">{lastPublicSync ? `Sincronizado em ${new Date(lastPublicSync).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "Carregando os arranjos publicados…"}</p>
          </div>
          <button type="button" onClick={() => void syncPublicNow()} disabled={publicSyncing} className="btn btn-creme">{publicSyncing ? "Atualizando…" : (<><RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Atualizar arranjos</>)}</button>
        </div>
      )}
      {compact ? (
        <div className="relative min-w-0 overflow-hidden rounded-[2rem] bg-lago p-5 text-creme sm:p-7">
          <Spiral className={`pointer-events-none absolute -right-12 -top-14 h-52 w-52 text-sol/30 ${running ? "animate-spin-slow" : ""}`} stroke={7} />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div><span className="chip bg-sol text-creme">Sons & Inspirações</span><h3 className="font-display mt-3 text-3xl sm:text-4xl">Sinta a pressão da bateria</h3><p className="mt-2 max-w-xl text-sm text-creme/80">Uma demonstração interativa dos naipes que dão o pulso e o brilho do Santo Pecado.</p></div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button type="button" onClick={all} className="btn btn-sol">{running ? (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Tocar novamente</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir a bateria</>)}</button>
              <button type="button" onClick={stop} className="btn btn-creme" disabled={!running}>Parar</button>
            </div>
          </div>
          <div className="relative mt-5 space-y-1.5" aria-label="Progresso da batida">
            {Array.from({ length: cycleSteps / 16 }).map((_, bar) => (
              <div key={bar} className="flex gap-1">{Array.from({ length: 16 }).map((_, offset) => { const index = bar * 16 + offset; return <span key={index} className={`h-2.5 flex-1 rounded-full transition-all duration-75 ${step === index ? "scale-y-[1.7] bg-sol" : index % 4 === 0 ? "bg-creme/50" : "bg-creme/20"}`} />; })}</div>
            ))}
            {progressLabel && <p className="text-xs font-bold text-creme/75">{progressLabel}</p>}
          </div>
        </div>
      ) : (
        <div className="relative min-w-0 overflow-hidden rounded-[2.5rem] bg-tinta p-6 text-creme sm:p-10">
          <Spiral className={`absolute -right-24 -top-24 h-80 w-80 text-sol-600 ${running ? "animate-spin-slow" : ""}`} stroke={7} />
          <div className="relative grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
            <div><span className="chip bg-sol text-creme">Estúdio BSP · simulação em samba-reggae</span><h3 className="font-display mt-4 text-4xl sm:text-5xl">Monte a bateria e aperte o play</h3><p className="mt-3 max-w-xl text-creme/85">Cada instrumento pode combinar vários tipos de som, gravações reais e timbres sintéticos. Guitarra, baixo e metais também podem receber linhas melódicas e acordes: quando há uma gravação real publicada para o naipe, ela é transposta nota a nota; sem gravação, a melodia usa o timbre sintético. A voz não tem sample real — é só ao vivo.</p></div>
            <div className="space-y-5 rounded-3xl bg-creme/10 p-5"><div className="flex flex-wrap gap-3"><button onClick={all} className="btn btn-sol"><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Banda completa</button><button onClick={stop} className="btn btn-creme" disabled={!running}><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</button></div><label className="block"><span className="flex justify-between text-sm font-semibold"><span>Andamento</span><span>{bpm} BPM</span></span><input type="range" min={40} max={220} value={bpm} onChange={(event) => setBpm(Number(event.target.value))} className="mt-2 w-full accent-[#F9834E]" /></label><div className="space-y-1.5" aria-hidden="true">
                {Array.from({ length: cycleSteps / 16 }).map((_, bar) => (
                  <div key={bar} className="flex gap-1">{Array.from({ length: 16 }).map((_, offset) => { const index = bar * 16 + offset; return <span key={index} className={`h-3 flex-1 rounded-full transition-all duration-75 ${step === index ? "scale-y-[2] bg-sol" : index % 4 === 0 ? "bg-creme/50" : "bg-creme/20"}`} />; })}</div>
                ))}
                {progressLabel && <p className="text-xs font-bold text-creme/75">{progressLabel}</p>}
              </div></div>
          </div>
        </div>
      )}
      <ul className={`${compact ? "mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" : "mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"}`}>{visibleEntries.map((entry) => (
        <InstrumentCard key={entry.trackId} entry={entry} playable={entryPlayable(entry)} on={active.includes(entry.trackId)} step={step} compact={compact} onToggle={() => toggle(entry.trackId)} />
      ))}</ul>
    </div>
  );
}

const CARD = {
  sol: "bg-sol text-creme",
  lago: "bg-lago text-creme",
  areia: "bg-areia text-tinta",
};

function InstrumentCard({ entry, playable, on, step, compact = false, onToggle }: { entry: SamplerEntry; playable: boolean; on: boolean; step: number; compact?: boolean; onToggle: () => void }) {
  const inst = entry.instrument;
  const config = entry.config;
  const dark = inst.color !== "areia";
  // Passo local desta instância dentro do ciclo do transporte.
  const localStep = step < 0 ? -1 : step % entry.cycleSteps;
  const staffBars = inst.id === "timbau" && hasTimbauStaff(config.composition) ? timbauStaffBars(config.composition) : 0;
  return (
    <li className={`relative flex min-w-0 flex-col overflow-hidden rounded-[2rem] ${compact ? "p-5" : "p-6"} ${CARD[inst.color]} ${on ? "ring-4 ring-tinta/80 ring-offset-4 ring-offset-creme" : ""}`}>
      <Spiral className={`pointer-events-none absolute -right-10 -top-10 h-36 w-36 opacity-20 ${on ? "animate-spin-slow" : ""}`} stroke={8} />
      <div className="relative flex items-start justify-between gap-3">
        <div className={`grid ${compact ? "h-12 w-12 rounded-xl" : "h-16 w-16 rounded-2xl"} place-items-center ${dark ? "bg-creme text-tinta" : "bg-sol text-creme"} ${on ? "animate-float" : ""}`}>
          <Icon kind={inst.icon} />
        </div>
        {!compact && <span className={`chip ${dark ? "bg-creme/20" : "bg-tinta/10"}`}>{inst.family}</span>}
      </div>
      <h3 className={`font-display relative ${compact ? "mt-3 text-2xl" : "mt-5 text-3xl"}`}>{entry.label}</h3>
      <p className={`relative text-sm font-bold uppercase tracking-wider ${dark ? "text-creme/80" : "text-sol-700"}`}>{inst.role}</p>
      {!compact && <p className="relative mt-1 text-xs font-bold opacity-80">Trecho de {entry.beatSteps} passos{staffBars > 0 ? ` · pauta de ${staffBars} ${staffBars === 1 ? "compasso" : "compassos"}` : ""}{entry.instance > 1 ? " · gravações compartilhadas com a primária" : ""}</p>}
      {!compact && <p className="relative mt-3 flex-1 leading-relaxed opacity-95">{inst.detail}</p>}

      {playable ? (
        <>
          {!compact && (
            <div className="relative mt-5 space-y-2" aria-label="Padrões públicos salvos">
              {(config?.soundSlots ?? []).filter((slot) => inst.id !== "timbau" || slot.id === "sound-1").slice(0, 10).map((slot) => (
                <div key={slot.id}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider opacity-80"><span className="truncate">{slot.name}</span><span>{slot.source === "sample" ? "Áudio real" : "Timbre BSP"}</span></div>
                  {Array.from({ length: slot.pattern.length / 16 }).map((_, bar) => (
                  <div key={bar} className={bar > 0 ? "mt-1.5" : ""}>
                    {slot.pattern.length > 16 && <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wider opacity-70">Compasso {bar + 1} de {slot.pattern.length / 16}</p>}
                  <div className="public-pattern-grid w-full min-w-0">{slot.pattern.slice(bar * 16, bar * 16 + 16).map((value, offset) => {
                    const index = bar * 16 + offset;
                    // Timbau, grade única: o pattern do mestre guarda o
                    // código do evento (0–27) — uma cor por som, tercina
                    // com anel e o desenho da figura dentro da célula.
                    const event = inst.id === "timbau" ? timbauCellEvent(slot, index) : value;
                    const isTriplet = inst.id === "timbau" && isTimbauTripletEvent(event);
                    const isDouble = inst.id === "timbau" && isTimbauDoubleEvent(event);
                    const continuationEvent = inst.id === "timbau" ? timbauContinuationEvent(slot, index) : 0;
                    const isContinuation = continuationEvent > 0;
                    const soundIndex = timbauEventSoundIndex(event);
                    const color = inst.id === "timbau"
                      ? isContinuation ? "bg-sol/60 text-creme"
                      : event <= 0 ? (dark ? "bg-creme/15" : "bg-tinta/10")
                      : soundIndex === 1 ? (dark ? "bg-sol text-[#431407]" : "bg-sol-700 text-creme")
                      : soundIndex === 2 ? "bg-[#123F57] text-creme"
                      : dark ? "bg-creme/80 text-tinta" : "bg-lago text-creme"
                      : value === 3 ? (dark ? "bg-creme/80" : "bg-lago") : value === 2 ? (dark ? "bg-sol" : "bg-sol-700") : value === 1 ? (dark ? "bg-creme/80" : "bg-lago") : dark ? "bg-creme/15" : "bg-tinta/10";
                    return <span key={index} title={inst.id === "timbau" ? `Compasso ${bar + 1}, passo ${offset + 1}: ${isContinuation ? (isTimbauDoubleEvent(continuationEvent) ? "continuação do duplo" : "continuação da tercina") : event > 0 ? timbauEventLabel(event) : "silêncio"}` : `Compasso ${bar + 1}, passo ${offset + 1}`} className={`${inst.id === "timbau" ? "flex h-8 items-center justify-center" : "h-2.5"} rounded-sm transition ${on && localStep === index ? "ring-2 ring-tinta" : ""} ${isTriplet || (inst.id === "guira" && value === 3) ? "ring-1 ring-sol" : isDouble ? "ring-1 ring-tinta" : ""} ${color}`}>{inst.id === "timbau" && event > 0 ? <TimbauPatternIcon event={event} className="timbau-public-icon" /> : null}</span>;
                  })}</div>
                  </div>
                  ))}
                </div>
              ))}
              {inst.id === "timbau" && config && <p className="pt-1"><TimbauSourceIndicator composition={config.composition} /></p>}
              {inst.id !== "timbau" && config?.composition.notes.some(Boolean) && <p className="pt-1 text-xs font-semibold opacity-90"><MusicNoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Melodia: {config.composition.notes.filter(Boolean).slice(0, 4).join(" · ")}{config.composition.notes.filter(Boolean).length > 4 ? " …" : ""}</p>}
              {config?.composition.bassNotes.some(Boolean) && <p className="text-xs font-semibold opacity-90"><MusicNoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Linha grave: {config.composition.bassNotes.filter(Boolean).slice(0, 4).join(" · ")}{config.composition.bassNotes.filter(Boolean).length > 4 ? " …" : ""}</p>}
              {config?.composition.chords.some(Boolean) && <p className="text-xs font-semibold opacity-90">Acordes: {config.composition.chords.filter(Boolean).slice(0, 4).join(" · ")}{config.composition.chords.filter(Boolean).length > 4 ? " …" : ""}</p>}
              {config?.composition.guitarBase.some((step) => step > 0) && <p className="text-xs font-semibold opacity-90"><ArrowUpRightIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Batida base de acompanhamento publicada</p>}
              {(inst.id === "baixo" || inst.id === "guitarra" || inst.id === "metais") && (
                <p className="pt-1 text-xs font-semibold opacity-90">
                  <MusicNoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
                  {(config?.soundSlots ?? []).some((slot) => slot.source === "sample" && typeof slot.sampleRootMidi === "number")
                    ? "Melodia e acordes com gravação real, transposta por nota"
                    : "Melodia e acordes em timbre sintético (sem gravação real publicada)"}
                </p>
              )}
              {inst.id === "voz" && <p className="pt-1 text-xs font-semibold opacity-90">Voz sem sample real: só ao vivo (a pauta, se houver, é referência sintética)</p>}
            </div>
          )}
          <button onClick={onToggle} className={`btn relative mt-4 ${on ? "btn-creme" : dark ? "btn-creme" : "btn-sol"}`} aria-pressed={on}>
            {on ? (<><StopIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Parar</>) : compact ? (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir este naipe</>) : (<><PlayIcon className="mr-1 inline h-4 w-4 align-[-2px]" />Ouvir no samba-reggae</>)}
          </button>
        </>
      ) : (
        <p className="chip relative mt-5 w-fit bg-tinta/10">Só ao vivo · sem amostra</p>
      )}
    </li>
  );
}

function Icon({ kind }: { kind: Instrument["icon"] }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="0 0 48 48" className="h-9 w-9" aria-hidden="true" {...p}>
      {kind === "drum-tall" && (
        <>
          <ellipse cx="24" cy="10" rx="12" ry="4" />
          <path d="M12 10v24c0 6 6 6 12 6s12 0 12-6V10" />
          <path d="M14 14l6 22M34 14l-6 22M24 14v26" opacity=".6" />
        </>
      )}
      {kind === "drum-small" && (
        <>
          <ellipse cx="24" cy="16" rx="15" ry="5" />
          <path d="M9 16v12c0 6 7 7 15 7s15-1 15-7V16" />
          <path d="M38 6l-8 10M10 6l8 10" />
        </>
      )}
      {kind === "snare" && (
        <>
          <ellipse cx="24" cy="18" rx="16" ry="5" />
          <path d="M8 18v8c0 5 8 6 16 6s16-1 16-6v-8" />
          <path d="M14 36l-4 8M34 36l4 8" />
        </>
      )}
      {kind === "bell" && (
        <>
          <path d="M10 10h14v10L10 34h0" />
          <path d="M24 20l14 14" />
          <circle cx="38" cy="36" r="4" />
          <circle cx="10" cy="34" r="4" />
        </>
      )}
      {kind === "shaker" && (
        <>
          <rect x="16" y="6" width="16" height="24" rx="8" />
          <path d="M24 30v12M20 14h8M20 20h8" />
        </>
      )}
      {kind === "guitar" && (
        <>
          <path d="M30 6l12 12M26 10l12 12M33 15L20 28" />
          <circle cx="14" cy="34" r="8" />
          <circle cx="14" cy="34" r="2" />
        </>
      )}
      {kind === "horn" && (
        <>
          <path d="M6 20h10l18-10v28L16 28H6z" />
          <path d="M40 18c3 2 3 10 0 12" />
        </>
      )}
      {kind === "mic" && (
        <>
          <rect x="17" y="5" width="14" height="22" rx="7" />
          <path d="M10 22c0 8 6 12 14 12s14-4 14-12M24 34v8M17 42h14" />
        </>
      )}
      {kind === "piano" && (
        <>
          <rect x="6" y="16" width="36" height="18" rx="2" />
          <path d="M14 16v18M22 16v18M30 16v18M38 16v18" />
          <path d="M11 16h4v9h-4zM19 16h4v9h-4zM27 16h4v9h-4zM35 16h4v9h-4z" fill="currentColor" stroke="none" />
        </>
      )}
      {kind === "keys" && (
        <>
          <rect x="6" y="18" width="36" height="16" rx="2" />
          <path d="M14 18v16M22 18v16M30 18v16M38 18v16" />
          <circle cx="13" cy="9" r="2.5" />
          <circle cx="24" cy="9" r="2.5" />
        </>
      )}
      {kind === "woodwind" && (
        <>
          <rect x="5" y="20" width="38" height="8" rx="4" />
          <circle cx="15" cy="24" r="1.8" fill="currentColor" stroke="none" />
          <circle cx="24" cy="24" r="1.8" fill="currentColor" stroke="none" />
          <circle cx="33" cy="24" r="1.8" fill="currentColor" stroke="none" />
        </>
      )}
      {kind === "strings" && (
        <>
          <circle cx="20" cy="30" r="9" />
          <circle cx="20" cy="30" r="3" />
          <path d="M20 21l6-13M26 8l4-3" />
        </>
      )}
    </svg>
  );
}
