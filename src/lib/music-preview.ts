import {
  INSTRUMENTS,
  type InstrumentComposition,
  type SoundSlot,
  type Voice,
  createDefaultSoundSlot,
  normalizeComposition,
  type SongArrangement,
  type SongSection,
} from "./music";
import { chordToMidiNotes, midiToFrequency, noteToMidi } from "./music-theory";

export type MusicPreviewOptions = {
  voice: Voice;
  soundSlots: SoundSlot[];
  composition?: InstrumentComposition;
  bpm: number;
  patternOverride?: number[];
  loop?: boolean;
  sourceMode?: "synth" | "real";
  playbackLengthSteps?: number;
  onStep?: (step: number) => void;
};

let sharedContext: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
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
  if (existing) return existing;
  const pending = (async () => {
    try {
      const response = await fetch(`/api/music/${voice}/sounds/${slotId}/sample`, { cache: "no-store" });
      if (!response.ok) return null;
      const bytes = await response.arrayBuffer();
      return await ctx.decodeAudioData(bytes.slice(0));
    } catch {
      return null;
    }
  })();
  sampleBufferCache.set(key, pending);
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
) {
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

  const level = velocity === 2 ? 0.92 : 0.62;
  gain.gain.setValueAtTime(level, when);
  if (safeDuration > 0 && durationOverrideSeconds !== undefined) {
    const fade = Math.min(0.045, safeDuration * 0.15);
    gain.gain.setValueAtTime(level, when + Math.max(0, safeDuration - fade));
    gain.gain.linearRampToValueAtTime(0.0001, when + safeDuration);
  }

  source.connect(gain);
  gain.connect(ctx.destination);
  registerActiveSource(source, activeSources);
  source.start(when);
  if (safeDuration > 0) source.stop(when + safeDuration);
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
) {
  const baseFreq = overrideFreq ?? synth.pitch;
  const decay = durationOverride ?? synth.decay;
  const gainLevel = velocity === 2 ? 0.55 : 0.34;
  const noiseMix = Math.min(100, Math.max(0, synth.noise)) / 100;
  const toneMix = 1 - noiseMix * 0.7;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(
    velocity === 2 ? Math.min(16000, synth.filterHz * 1.25) : synth.filterHz,
    when
  );
  filter.Q.setValueAtTime(1.4, when);
  filter.connect(ctx.destination);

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
    noiseGain.connect(ctx.destination);
    registerActiveSource(noise, activeSources);
    noise.start(when);
    noise.stop(when + decay + 0.02);
  }
}

export async function startMusicPreview(options: MusicPreviewOptions): Promise<() => void> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") {
    await ctx.resume();
  }

  const instrument = INSTRUMENTS.find((item) => item.id === options.voice) ?? INSTRUMENTS[0];
  const slots = options.soundSlots.length
    ? options.soundSlots
    : [createDefaultSoundSlot(instrument)];
  const comp = normalizeComposition(options.composition);
  const bpm = Math.min(260, Math.max(40, options.bpm || 92));
  const beatSeconds = 60 / bpm;
  const advancedGuira = options.voice === "guira" && Array.isArray(slots[0]?.guiraEvents) && slots[0].guiraEvents.length === 48;
  const stepsPerBar = advancedGuira ? 48 : 16;
  const stepSeconds = beatSeconds / (advancedGuira ? 12 : 4);
  const loop = options.loop ?? true;
  const requestedLength = Math.round(options.playbackLengthSteps ?? stepsPerBar);
  const playbackLengthSteps = advancedGuira
    ? Math.min(768, Math.max(1, requestedLength))
    : Math.min(256, Math.max(16, requestedLength));
  const sourceMode = options.voice === "guira" ? "real" : (options.sourceMode ?? "synth");
  const sampleBuffers = new Map<string, AudioBuffer | null>();
  if (sourceMode === "real") {
    const loaded = await Promise.all(slots.map(async (slot) => [slot.id, await loadPreviewSample(ctx, options.voice, slot.id)] as const));
    for (const [slotId, buffer] of loaded) sampleBuffers.set(slotId, buffer);
  }
  if (options.voice === "guira") {
    const missingSamples = slots.filter((slot) => slot.source === "sample" && !sampleBuffers.get(slot.id));
    if (missingSamples.length) throw new Error("Não consegui carregar as gravações reais do reco-reco (seco/arrastado). Confira os slots sound-1 e sound-2 na biblioteca de áudio.");
  }

  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let currentStep = 0;
  let nextNoteTime = ctx.currentTime + 0.03;
  let activeChordSymbol = "";
  let timerId: ReturnType<typeof setInterval> | null = null;
  const uiTimers: ReturnType<typeof setTimeout>[] = [];

  function scheduleStep(step: number, when: number) {
    if (advancedGuira) {
      const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
      const eventType = master.guiraEvents?.[step] ?? 0;
      if (eventType > 0) {
        const slot = slots.find((item) => item.id === (eventType === 2 ? "sound-2" : "sound-1")) ?? master;
        const rawDuration = master.guiraDurations?.[step] ?? (eventType === 2 ? 2 : 1);
        const durationBeats = eventType === 2
          ? Math.min(64, Math.max(2, rawDuration))
          : Math.min(1, Math.max(1 / 12, rawDuration));
        const durationSeconds = beatSeconds * durationBeats;
        const activeUntil = eventType === 2 ? (activeUntilBySlot.get(slot.id) ?? -1) : -1;
        if (when >= activeUntil) {
          if (eventType === 2) activeUntilBySlot.set(slot.id, when + durationSeconds);
          const sample = sourceMode === "real" && slot.source === "sample" ? sampleBuffers.get(slot.id) : null;
          if (sample) {
            triggerSampleVoice(ctx, when, sample, slot, 1, activeSources, durationSeconds, eventType === 2, beatSeconds * (eventType === 2 ? 2 : 1));
          } else {
            triggerSynthVoice(ctx, when, slot.synth, 1, undefined, undefined, durationSeconds, activeSources, eventType === 2);
          }
        }
      }
    } else {
      slots.forEach((slot, slotIdx) => {
        const pattern = slotIdx === 0 && options.patternOverride ? options.patternOverride : slot.pattern;
        const velocity = pattern[step] ?? 0;
        const rawScrapeSteps = options.voice === "guira" ? (slot.scrapeSteps?.[step] ?? 0) : 0;
        const scrapeSteps = Number.isFinite(rawScrapeSteps) ? Math.min(64, Math.max(0, Math.round(rawScrapeSteps))) : 0;
        const activeUntil = activeUntilBySlot.get(slot.id) ?? -1;
        if (when < activeUntil || velocity <= 0) return;
        const isScrape = scrapeSteps > 0;
        const scrapeDuration = isScrape ? stepSeconds * scrapeSteps : undefined;
        if (isScrape && scrapeDuration) activeUntilBySlot.set(slot.id, when + scrapeDuration);
        const sample = sourceMode === "real" ? sampleBuffers.get(slot.id) : null;
        if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources, scrapeDuration, isScrape);
        else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, scrapeDuration, activeSources, isScrape);
      });
    }

    const compositionStep = advancedGuira ? Math.floor(step / 3) : step;
    if (!advancedGuira || step % 3 === 0) {
    const baseSynth = slots[0].synth;

    const trebleNote = comp.notes[compositionStep]?.trim();
    if (trebleNote) {
      const midi = noteToMidi(trebleNote);
      if (midi !== null) {
        const freq = midiToFrequency(midi);
        const tech = comp.techniques[compositionStep];
        const prevNote = step > 0 ? comp.notes[compositionStep - 1]?.trim() : "";
        const prevMidi = prevNote ? noteToMidi(prevNote) : null;
        const slideFrom =
          tech === "slide" && prevMidi !== null ? midiToFrequency(prevMidi) : undefined;
        triggerSynthVoice(
          ctx,
          when,
          baseSynth,
          tech === "hammer" ? 1 : 2,
          freq,
          slideFrom,
          Math.max(baseSynth.decay, stepSeconds * 1.4),
          activeSources
        );
      }
    }

    const bassNote = comp.bassNotes[compositionStep]?.trim();
    if (bassNote) {
      const midi = noteToMidi(bassNote);
      if (midi !== null) {
        const freq = midiToFrequency(midi);
        const tech = comp.bassTechniques[compositionStep];
        const prevNote = step > 0 ? comp.bassNotes[compositionStep - 1]?.trim() : "";
        const prevMidi = prevNote ? noteToMidi(prevNote) : null;
        const slideFrom =
          tech === "slide" && prevMidi !== null ? midiToFrequency(prevMidi) : undefined;
        triggerSynthVoice(
          ctx,
          when,
          { ...baseSynth, filterHz: Math.min(baseSynth.filterHz, 520) },
          tech === "hammer" ? 1 : 2,
          freq,
          slideFrom,
          Math.max(baseSynth.decay, stepSeconds * 1.8),
          activeSources
        );
      }
    }

    if (comp.chords[compositionStep]?.trim()) {
      activeChordSymbol = comp.chords[compositionStep].trim();
    }
    const strumVelocity = comp.guitarBase[compositionStep] ?? 0;
    if (strumVelocity > 0 && activeChordSymbol) {
      const chordMidis = chordToMidiNotes(activeChordSymbol, 3);
      if (chordMidis) {
        chordMidis.forEach((midi, idx) => {
          triggerSynthVoice(
            ctx,
            when + idx * 0.012,
            baseSynth,
            strumVelocity,
            midiToFrequency(midi),
            undefined,
            Math.max(0.14, stepSeconds * 1.2),
            activeSources
          );
        });
      }
    }

    }

    const delayMs = Math.max(0, (when - ctx.currentTime) * 1000);
    const uiTimer = setTimeout(() => {
      if (!stopped) {
        if (advancedGuira) {
          const subdivision = slots[0].guiraSubdivision ?? "straight";
          const cells = subdivision === "triplet" ? 12 : subdivision === "sextuplet" ? 24 : 16;
          options.onStep?.(Math.floor(step / (48 / cells)));
        } else options.onStep?.(step);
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
      if (stepToPlay === 0) activeChordSymbol = "";
      scheduleStep(stepToPlay, nextNoteTime);

      nextNoteTime += stepSeconds;
      currentStep += 1;
    }
  };

  scheduler();
  timerId = setInterval(scheduler, 25);

  return stop;
}


export type SongPreviewOptions = {
  arrangement: SongArrangement;
  bpm: number;
  sourceMode: "synth" | "real";
  onPosition?: (sectionIndex: number, step: number) => void;
};

export async function startSongArrangementPreview(options: SongPreviewOptions): Promise<() => void> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const bpm = Math.min(260, Math.max(40, options.bpm || 92));
  const beatSeconds = 60 / bpm;
  const stepSeconds = beatSeconds / 4;
  const tickSeconds = beatSeconds / 12;
  const sections: SongSection[] = options.arrangement.sections.length
    ? options.arrangement.sections
    : [{ id: "empty", name: "Introdução", bars: 1, tracks: {} }];
  const timeline: { sectionIndex: number; step: number; bar: number }[] = [];
  sections.forEach((section, sectionIndex) => {
    for (let bar = 0; bar < Math.min(64, Math.max(1, section.bars)); bar++) {
      for (let step = 0; step < 48; step++) timeline.push({ sectionIndex, step, bar });
    }
  });

  const buffers = new Map<string, AudioBuffer | null>();
  if (options.sourceMode === "real" || sections.some((section) => Boolean(section.tracks.guira))) {
    const requests: Promise<void>[] = [];
    sections.forEach((section) => {
      Object.entries(section.tracks).forEach(([voiceKey, track]) => {
        const voice = voiceKey as Voice;
        track?.soundSlots.forEach((slot) => {
          const key = `${voice}:${slot.id}`;
          if (buffers.has(key)) return;
          requests.push(loadPreviewSample(ctx, voice, slot.id).then((buffer) => { buffers.set(key, buffer); }));
        });
      });
    });
    await Promise.all(requests);
  }
  const missingRecoSamples = sections.flatMap((section) => {
    const track = section.tracks.guira;
    return track?.soundSlots?.filter((slot) => slot.source === "sample" && !buffers.get(`guira:${slot.id}`)) ?? [];
  });
  if (missingRecoSamples.length) throw new Error("A música contém reco-reco, mas não consegui carregar os samples reais seco/arrastado.");

  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let cursor = 0;
  let nextTime = ctx.currentTime + 0.05;
  let timer: ReturnType<typeof setInterval> | null = null;
  const uiTimers: ReturnType<typeof setTimeout>[] = [];
  const activeChords = new Map<string, string>();

  function schedulePosition(position: { sectionIndex: number; step: number; bar: number }, when: number) {
    const section = sections[position.sectionIndex];
    for (const [voiceKey, track] of Object.entries(section.tracks)) {
      if (!track) continue;
      const voice = voiceKey as Voice;
      const instrument = INSTRUMENTS.find((item) => item.id === voice) ?? INSTRUMENTS[0];
      const slots = track.soundSlots?.length ? track.soundSlots : (voice === "voz" ? [] : [createDefaultSoundSlot(instrument)]);
      if (position.step === 0) activeChords.set(`${section.id}:${voice}`, "");
      const advancedGuira = voice === "guira" && Array.isArray(slots[0]?.guiraEvents) && slots[0].guiraEvents.length === 48;
      const trackStep = Math.floor(position.step / 3);
      if (advancedGuira) {
        const master = slots.find((slot) => slot.id === "sound-1") ?? slots[0];
        const eventType = master.guiraEvents?.[position.step] ?? 0;
        if (eventType > 0) {
          const slot = slots.find((item) => item.id === (eventType === 2 ? "sound-2" : "sound-1")) ?? master;
          const durationBeats = eventType === 2
            ? Math.min(64, Math.max(2, master.guiraDurations?.[position.step] ?? 2))
            : Math.min(1, Math.max(1 / 12, master.guiraDurations?.[position.step] ?? 1));
          const durationSeconds = beatSeconds * durationBeats;
          const scrapeKey = `${voice}:${slot.id}`;
          const activeUntil = eventType === 2 ? (activeUntilBySlot.get(scrapeKey) ?? -1) : -1;
          if (when >= activeUntil) {
            if (eventType === 2) activeUntilBySlot.set(scrapeKey, when + durationSeconds);
            const sample = (options.sourceMode === "real" || voice === "guira") && slot.source === "sample" ? buffers.get(scrapeKey) : null;
            if (sample) triggerSampleVoice(ctx, when, sample, slot, 1, activeSources, durationSeconds, eventType === 2, beatSeconds * (eventType === 2 ? 2 : 1));
            else triggerSynthVoice(ctx, when, slot.synth, 1, undefined, undefined, durationSeconds, activeSources, eventType === 2);
          }
        }
      } else {
        if (position.step % 3 !== 0) continue;
        for (const slot of slots) {
          const velocity = slot.pattern[trackStep] ?? 0;
          const scrapeSteps = voice === "guira" ? (slot.scrapeSteps?.[trackStep] ?? 0) : 0;
          const scrapeKey = `${voice}:${slot.id}`;
          const activeUntil = activeUntilBySlot.get(scrapeKey) ?? -1;
          if (!velocity || when < activeUntil) continue;
          const isScrape = scrapeSteps > 0;
          const scrapeDuration = isScrape ? (60 / bpm / 4) * scrapeSteps : undefined;
          if (isScrape && scrapeDuration) activeUntilBySlot.set(scrapeKey, when + scrapeDuration);
          const sample = (options.sourceMode === "real" || voice === "guira") && slot.source === "sample" ? buffers.get(scrapeKey) : null;
          if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources, scrapeDuration, isScrape);
          else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, scrapeDuration, activeSources, isScrape);
        }
      }

      if (advancedGuira && position.step % 3 !== 0) continue;
      const baseSynth = slots[0]?.synth ?? createDefaultSoundSlot(instrument).synth;
      const composition = normalizeComposition(track.composition);
      const note = composition.notes[trackStep]?.trim();
      if (note) {
        const midi = noteToMidi(note);
        if (midi !== null) {
          const previous = trackStep > 0 ? noteToMidi(composition.notes[trackStep - 1]?.trim() ?? "") : null;
          const slideFrom = composition.techniques[trackStep] === "slide" && previous !== null
            ? midiToFrequency(previous) : undefined;
          triggerSynthVoice(ctx, when, baseSynth, composition.techniques[trackStep] === "hammer" ? 1 : 2,
            midiToFrequency(midi), slideFrom, Math.max(baseSynth.decay, stepSeconds * 1.4), activeSources);
        }
      }
      const bassNote = composition.bassNotes[trackStep]?.trim();
      if (bassNote) {
        const midi = noteToMidi(bassNote);
        if (midi !== null) {
          const previous = trackStep > 0 ? noteToMidi(composition.bassNotes[trackStep - 1]?.trim() ?? "") : null;
          const slideFrom = composition.bassTechniques[trackStep] === "slide" && previous !== null
            ? midiToFrequency(previous) : undefined;
          triggerSynthVoice(ctx, when, { ...baseSynth, filterHz: Math.min(baseSynth.filterHz, 520) },
            composition.bassTechniques[trackStep] === "hammer" ? 1 : 2,
            midiToFrequency(midi), slideFrom, Math.max(baseSynth.decay, stepSeconds * 1.8), activeSources);
        }
      }
      const chordKey = `${section.id}:${voice}`;
      if (composition.chords[trackStep]?.trim()) activeChords.set(chordKey, composition.chords[trackStep].trim());
      const chord = activeChords.get(chordKey) ?? "";
      const strumVelocity = composition.guitarBase[trackStep] ?? 0;
      if (strumVelocity > 0 && chord) {
        const chordMidis = chordToMidiNotes(chord, 3);
        chordMidis?.forEach((midi, index) => triggerSynthVoice(ctx, when + index * 0.012, baseSynth,
          strumVelocity, midiToFrequency(midi), undefined, Math.max(0.14, stepSeconds * 1.2), activeSources));
      } else if (voice === "baixo" && chord) {
        const notes = chordToMidiNotes(chord, 2);
        notes?.slice(0, 1).forEach((midi) => triggerSynthVoice(ctx, when, baseSynth, 1, midiToFrequency(midi), undefined, Math.max(0.2, stepSeconds * 1.5), activeSources));
      }
    }
    const delay = Math.max(0, (when - ctx.currentTime) * 1000);
    const ui = setTimeout(() => { if (!stopped) options.onPosition?.(position.sectionIndex, Math.floor(position.step / 3)); }, delay);
    uiTimers.push(ui);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearInterval(timer);
    uiTimers.forEach(clearTimeout);
    stopActiveSources(activeSources, ctx);
    options.onPosition?.(-1, -1);
  }

  const scheduler = () => {
    if (stopped) return;
    while (cursor < timeline.length && nextTime < ctx.currentTime + 0.12) {
      schedulePosition(timeline[cursor], nextTime);
      nextTime += tickSeconds;
      cursor += 1;
    }
    if (cursor >= timeline.length && timer !== null) {
      clearInterval(timer);
      timer = null;
      const remaining = Math.max(0, (nextTime - ctx.currentTime) * 1000);
      const end = setTimeout(stop, remaining);
      uiTimers.push(end);
    }
  };

  scheduler();
  timer = setInterval(scheduler, 25);
  return stop;
}
