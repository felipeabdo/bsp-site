import type { Voice } from "@/lib/music";

/**
 * Public, CC0-only starter library for the Santo Pecado studio
 * (percussion plus melodic one-shots for baixo/guitarra/metais).
 * We intentionally use the public Freesound preview streams: they are small,
 * directly fetchable MP3s and remain subject to the original CC0 dedication.
 * Source URLs and creators are retained for provenance even when CC0 does not
 * require attribution.
 */
type PublicCc0SampleBase = {
  key: string;
  title: string;
  creator: string;
  sourceUrl: string;
  audioUrl: string;
  /** Corte aplicado ao slot; 0 = duração original da gravação. */
  durationSeconds: number;
  pitchSemitones?: number;
  pattern?: number[];
  /** Slot sugerido na importação (usado só se estiver livre). */
  slotId?: string;
};

export type PublicCc0PercussionSample = PublicCc0SampleBase & {
  voice: Exclude<Voice, "baixo" | "guitarra" | "metais" | "voz">;
  rootMidi?: undefined;
  rootMidiProvisional?: undefined;
};

export type PublicCc0MelodicSample = PublicCc0SampleBase & {
  voice: "baixo" | "guitarra" | "metais";
  /** Nota MIDI real da gravação; o playback transpõe a partir dela. */
  rootMidi: number;
  /**
   * true quando a oitava ainda não foi confirmada: confirmar a oitava
   * por análise de pitch antes de importar (e corrigir rootMidi aqui).
   */
  rootMidiProvisional?: boolean;
};

export type PublicCc0Sample = PublicCc0PercussionSample | PublicCc0MelodicSample;

export function isMelodicCc0Sample(sample: PublicCc0Sample): sample is PublicCc0MelodicSample {
  return sample.voice === "baixo" || sample.voice === "guitarra" || sample.voice === "metais";
}

const agogoHighPattern = [0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0];
const caixaRimPattern = [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0];

export const CC0_SAMPLE_PREFIX = "Kit CC0 Santo Pecado · ";

export const PUBLIC_CC0_SAMPLES: PublicCc0Sample[] = [
  // SURDO: real one-shot plus a short tan-tan (lap surdo) reference.
  {
    key: "surdo-hit-gilblack1234",
    voice: "surdo",
    title: "Surdo · ataque",
    creator: "gilblack1234",
    sourceUrl: "https://freesound.org/people/gilblack1234/sounds/527796/",
    audioUrl: "https://cdn.freesound.org/previews/527/527796_1950939-hq.mp3",
    durationSeconds: 0.18,
  },
  {
    key: "surdo-tantan-justinrobert",
    voice: "surdo",
    title: "Tan-tan · surdo de colo",
    creator: "justinrobert",
    sourceUrl: "https://freesound.org/people/justinrobert/sounds/73754/",
    audioUrl: "https://cdn.freesound.org/previews/73/73754_209414-hq.mp3",
    durationSeconds: 0.55,
  },

  // DOBRA and MARTELO are roles/voicings in this kit, not different drum models.
  // They use the same authentic surdo recording, transposed for the higher and
  // drier register described by the existing instrument definitions.
  {
    key: "dobra-surdo-pitched",
    voice: "dobra",
    title: "Surdo · dobra aguda (+5 semitons)",
    creator: "gilblack1234 · edição de afinação",
    sourceUrl: "https://freesound.org/people/gilblack1234/sounds/527796/",
    audioUrl: "https://cdn.freesound.org/previews/527/527796_1950939-hq.mp3",
    durationSeconds: 0.18,
    pitchSemitones: 5,
  },
  {
    key: "martelo-surdo-pitched",
    voice: "martelo",
    title: "Surdo · martelo seco (-3 semitons)",
    creator: "gilblack1234 · edição de afinação",
    sourceUrl: "https://freesound.org/people/gilblack1234/sounds/527796/",
    audioUrl: "https://cdn.freesound.org/previews/527/527796_1950939-hq.mp3",
    durationSeconds: 0.16,
    pitchSemitones: -3,
  },

  // REPINIQUE: acoustic head, hand, rod and rimshot articulations.
  {
    key: "repinique-head-beppeb",
    voice: "repinique",
    title: "Pele · baqueta",
    creator: "BeppeB",
    sourceUrl: "https://freesound.org/people/BeppeB/sounds/329750/",
    audioUrl: "https://cdn.freesound.org/previews/329/329750_3097509-hq.mp3",
    durationSeconds: 0.55,
  },
  {
    key: "repinique-hand-beppeb",
    voice: "repinique",
    title: "Pele · mão aberta",
    creator: "BeppeB",
    sourceUrl: "https://freesound.org/people/BeppeB/sounds/329751/",
    audioUrl: "https://cdn.freesound.org/previews/329/329751_3097509-hq.mp3",
    durationSeconds: 0.55,
  },
  {
    key: "repinique-rod-beppeb",
    voice: "repinique",
    title: "Haste · baqueta",
    creator: "BeppeB",
    sourceUrl: "https://freesound.org/people/BeppeB/sounds/329748/",
    audioUrl: "https://cdn.freesound.org/previews/329/329748_3097509-hq.mp3",
    durationSeconds: 0.55,
  },
  {
    key: "repinique-rimshot-beppeb",
    voice: "repinique",
    title: "Rimshot",
    creator: "BeppeB",
    sourceUrl: "https://freesound.org/people/BeppeB/sounds/329749/",
    audioUrl: "https://cdn.freesound.org/previews/329/329749_3097509-hq.mp3",
    durationSeconds: 0.55,
  },

  // CAIXA: actual Brazilian samba caixa / caixa vazada / tarol articulations.
  {
    key: "caixa-vazada-hit-sassaby",
    voice: "caixa",
    title: "Caixa vazada · pele",
    creator: "Sassaby",
    sourceUrl: "https://freesound.org/people/Sassaby/sounds/531787/",
    audioUrl: "https://cdn.freesound.org/previews/531/531787_2771755-hq.mp3",
    durationSeconds: 0.42,
  },
  {
    key: "caixa-rimshot-sassaby",
    voice: "caixa",
    title: "Caixa · rimshot",
    creator: "Sassaby",
    sourceUrl: "https://freesound.org/people/Sassaby/sounds/531784/",
    audioUrl: "https://cdn.freesound.org/previews/531/531784_2771755-hq.mp3",
    durationSeconds: 0.52,
    pattern: caixaRimPattern,
  },
  {
    key: "caixa-rim-sassaby",
    voice: "caixa",
    title: "Caixa · aro",
    creator: "Sassaby",
    sourceUrl: "https://freesound.org/people/Sassaby/sounds/531785/",
    audioUrl: "https://cdn.freesound.org/previews/531/531785_2771755-hq.mp3",
    durationSeconds: 0.52,
  },
  {
    key: "caixa-tarol-hit-sassaby",
    voice: "caixa",
    title: "Tarol · pele",
    creator: "Sassaby",
    sourceUrl: "https://freesound.org/people/Sassaby/sounds/531782/",
    audioUrl: "https://cdn.freesound.org/previews/531/531782_2771755-hq.mp3",
    durationSeconds: 0.42,
  },
  {
    key: "caixa-tarol-rim-sassaby",
    voice: "caixa",
    title: "Tarol · aro",
    creator: "Sassaby",
    sourceUrl: "https://freesound.org/people/Sassaby/sounds/531788/",
    audioUrl: "https://cdn.freesound.org/previews/531/531788_2771755-hq.mp3",
    durationSeconds: 0.50,
  },

  // RECO-RECO: textura real CC0 de raspagem. O ataque seco usa um recorte
  // curto da gravação; o arrasto sustenta/repete a mesma textura pelo tempo
  // escolhido no sequenciador.
  {
    key: "reco-reco-texture-andrescompovigo",
    voice: "guira",
    title: "Reco-reco · raspagem real",
    creator: "andrescompovigo",
    sourceUrl: "https://freesound.org/people/andrescompovigo/sounds/219634/",
    audioUrl: "https://cdn.freesound.org/samples/andrescompovigo/3172b105021b09a480c2a340b7330673f330c2c6.wav",
    durationSeconds: 15.0,
  },

  // AGOGÔ: real high and low bell strikes from an acoustic agogo sample set.
  {
    key: "agogo-low-1-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino grave 1",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524019/",
    audioUrl: "https://cdn.freesound.org/previews/524/524019_11603483-hq.mp3",
    durationSeconds: 0.48,
  },
  {
    key: "agogo-high-1-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino agudo 1",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524022/",
    audioUrl: "https://cdn.freesound.org/previews/524/524022_11603483-hq.mp3",
    durationSeconds: 0.48,
    pattern: agogoHighPattern,
  },
  {
    key: "agogo-low-2-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino grave 2",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524024/",
    audioUrl: "https://cdn.freesound.org/previews/524/524024_11603483-hq.mp3",
    durationSeconds: 0.48,
  },
  {
    key: "agogo-high-2-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino agudo 2",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524021/",
    audioUrl: "https://cdn.freesound.org/previews/524/524021_11603483-hq.mp3",
    durationSeconds: 0.48,
  },
  {
    key: "agogo-low-3-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino grave 3",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524025/",
    audioUrl: "https://cdn.freesound.org/previews/524/524025_11603483-hq.mp3",
    durationSeconds: 0.48,
  },
  {
    key: "agogo-high-3-bluecirclesounds",
    voice: "agogo",
    title: "Agogô · sino agudo 3",
    creator: "BlueCircleSounds",
    sourceUrl: "https://freesound.org/people/BlueCircleSounds/sounds/524026/",
    audioUrl: "https://cdn.freesound.org/previews/524/524026_11603483-hq.mp3",
    durationSeconds: 0.48,
  },

  // GUITARRA: nota seca real, CC0. Oitava confirmada por análise de pitch
  // do preview em 2026-12-05: f0 ≈ 131 Hz = C3 (MIDI 48).
  {
    key: "guitarra-nota-c-nobody0101",
    voice: "guitarra",
    title: "Guitarra · nota C3 seca",
    creator: "nobody0101",
    sourceUrl: "https://freesound.org/people/nobody0101/sounds/717652/",
    audioUrl: "https://cdn.freesound.org/previews/717/717652_15556857-lq.mp3",
    durationSeconds: 0,
    rootMidi: 48,
    slotId: "sound-2",
    pattern: Array(16).fill(0),
  },

  // METAIS: trompete real, CC0. Oitava confirmada por análise de pitch do
  // preview em 2026-12-05: f0 ≈ 658 Hz = E5 (MIDI 76).
  {
    key: "metais-trompete-e-ttptp",
    voice: "metais",
    title: "Trompete · nota E5",
    creator: "ttptp",
    sourceUrl: "https://freesound.org/people/ttptp/sounds/91350/",
    audioUrl: "https://cdn.freesound.org/previews/91/91350_729102-lq.mp3",
    durationSeconds: 0,
    rootMidi: 76,
    slotId: "sound-2",
    pattern: Array(16).fill(0),
  },
  // BAIXO: Squier Jazz Bass real de cabled_mess, CC0. Previews verificados
  // em 2026-12-05 (HTTP 200, durações iguais às das páginas) e pitch
  // conferido por análise: A1/C2/E2/G2 exatos.
  {
    key: "baixo-a1-cabled-mess",
    voice: "baixo",
    title: "Baixo · A1 (Squier Jazz Bass)",
    creator: "cabled_mess",
    sourceUrl: "https://freesound.org/people/cabled_mess/sounds/396122/",
    audioUrl: "https://cdn.freesound.org/previews/396/396122_5450487-hq.mp3",
    durationSeconds: 0,
    rootMidi: 33,
    slotId: "sound-2",
    pattern: Array(16).fill(0),
  },
  {
    key: "baixo-c2-cabled-mess",
    voice: "baixo",
    title: "Baixo · C2 (Squier Jazz Bass)",
    creator: "cabled_mess",
    sourceUrl: "https://freesound.org/people/cabled_mess/sounds/396121/",
    audioUrl: "https://cdn.freesound.org/previews/396/396121_5450487-hq.mp3",
    durationSeconds: 0,
    rootMidi: 36,
    slotId: "sound-3",
    pattern: Array(16).fill(0),
  },
  {
    key: "baixo-e2-cabled-mess",
    voice: "baixo",
    title: "Baixo · E2 (Squier Jazz Bass)",
    creator: "cabled_mess",
    sourceUrl: "https://freesound.org/people/cabled_mess/sounds/396119/",
    audioUrl: "https://cdn.freesound.org/previews/396/396119_5450487-hq.mp3",
    durationSeconds: 0,
    rootMidi: 40,
    slotId: "sound-4",
    pattern: Array(16).fill(0),
  },
  {
    key: "baixo-g2-cabled-mess",
    voice: "baixo",
    title: "Baixo · G2 (Squier Jazz Bass)",
    creator: "cabled_mess",
    sourceUrl: "https://freesound.org/people/cabled_mess/sounds/396120/",
    audioUrl: "https://cdn.freesound.org/previews/396/396120_5450487-hq.mp3",
    durationSeconds: 0,
    rootMidi: 43,
    slotId: "sound-5",
    pattern: Array(16).fill(0),
  },
];


/**
 * Candidatos melódicos CC0 ainda NÃO importáveis (sem preview verificado).
 * Vazio desde 2026-12-05: os candidatos de baixo foram verificados e
 * promovidos para PUBLIC_CC0_SAMPLES.
 */
export type MelodicCc0Candidate = {
  key: string;
  voice: "baixo";
  title: string;
  creator: string;
  sourceUrl: string;
  rootMidi: number;
  durationSeconds: number;
  note: string;
};

export const MELODIC_CC0_CANDIDATES: MelodicCc0Candidate[] = [];

/**
 * Vozes sem sample CC0 importável nesta biblioteca: timbal (sem gravação
 * compatível) e voz (sem sample real; continua síntese/só ao vivo).
 */
export const CC0_SAMPLE_MISSING_VOICES: Voice[] = ["timbal", "voz"];
