import type { Voice } from "@/lib/music";

/**
 * Public, CC0-only starter library for the Santo Pecado percussion studio.
 * We intentionally use the public Freesound preview streams: they are small,
 * directly fetchable MP3s and remain subject to the original CC0 dedication.
 * Source URLs and creators are retained for provenance even when CC0 does not
 * require attribution.
 */
export type PublicCc0Sample = {
  key: string;
  voice: Exclude<Voice, "baixo" | "guitarra" | "metais" | "voz">;
  title: string;
  creator: string;
  sourceUrl: string;
  audioUrl: string;
  durationSeconds: number;
  pitchSemitones?: number;
  pattern?: number[];
};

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

  // GUIRA / GANZÁ: a real rice ganzá plus forward/back chocalho strokes.
  {
    key: "ganza-arroz-ilson-junior",
    voice: "guira",
    title: "Ganzá de arroz",
    creator: "Ilson_Junior",
    sourceUrl: "https://freesound.org/people/Ilson_Junior/sounds/609774/",
    audioUrl: "https://cdn.freesound.org/previews/609/609774_7096110-hq.mp3",
    durationSeconds: 0.55,
  },
  {
    key: "chocalho-back-camtarn",
    voice: "guira",
    title: "Chocalho de platinela · volta",
    creator: "CamTarn",
    sourceUrl: "https://freesound.org/people/CamTarn/sounds/556067/",
    audioUrl: "https://cdn.freesound.org/previews/556/556067_77117-hq.mp3",
    durationSeconds: 0.65,
  },
  {
    key: "chocalho-forward-camtarn",
    voice: "guira",
    title: "Chocalho de platinela · ida",
    creator: "CamTarn",
    sourceUrl: "https://freesound.org/people/CamTarn/sounds/556075/",
    audioUrl: "https://cdn.freesound.org/previews/556/556075_77117-hq.mp3",
    durationSeconds: 0.65,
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
];

export const CC0_SAMPLE_MISSING_VOICES: Exclude<Voice, "baixo" | "guitarra" | "metais" | "voz">[] = ["timbal"];
