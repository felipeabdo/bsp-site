export type Voice = "surdo" | "surdo2" | "dobra" | "martelo" | "repinique" | "timbal" | "caixa" | "guira" | "agogo" | "baixo" | "guitarra" | "metais" | "piano" | "teclado" | "madeiras" | "cordas" | "voz";

export type Instrument = {
  id: Voice;
  name: string;
  family: string;
  role: string;
  detail: string;
  icon: "drum-tall" | "drum-small" | "snare" | "bell" | "shaker" | "guitar" | "horn" | "mic" | "piano" | "keys" | "woodwind" | "strings";
  color: "sol" | "lago" | "areia";
  pattern: number[]; // 16 passos: 0 = silêncio, 1 = toque normal, 2 = acento
  sample: boolean;
};

export const BPM_DEFAULT = 92;

export const INSTRUMENTS: Instrument[] = [
  {
    id: "surdo",
    name: "Surdo 1",
    family: "Percussão · grave",
    role: "O coração do bloco",
    detail:
      "Marca o pulso grave e dá o chão sobre o qual todo o resto dança. É o primeiro instrumento que o corpo da plateia reconhece — o “dum” que faz o peito vibrar. É o mais grave dos dois surdos do bloco.",
    icon: "drum-tall",
    color: "sol",
    pattern: [2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "surdo2",
    name: "Surdo 2",
    family: "Percussão · médio-grave",
    role: "A resposta do grave",
    detail:
      "O segundo surdo, mais agudo que o primeiro, responde à marcação grave e preenche o meio do grave do bloco. Junto com o Surdo 1, dá o balanço de dois andares que empurra o samba-reggae.",
    icon: "drum-tall",
    color: "lago",
    pattern: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    sample: true,
  },
  {
    id: "dobra",
    name: "Dobra",
    family: "Percussão · grave/médio",
    role: "A conversa com o surdo",
    detail:
      "Um surdo mais agudo que “dobra” a marcação, respondendo e preenchendo os espaços deixados pelo surdo grave. Cria o balanço que diferencia o samba-reggae de uma marcação reta.",
    icon: "drum-tall",
    color: "lago",
    pattern: [0, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 0, 1],
    sample: true,
  },
  {
    id: "martelo",
    name: "Martelo",
    family: "Percussão · grave seco",
    role: "O ataque e o peso",
    detail:
      "Tambor grave de ataque seco, tocado com baqueta, que ressalta as frases e as convenções do bloco. Dá o “golpe” que abre e fecha as passagens da música.",
    icon: "drum-tall",
    color: "areia",
    pattern: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0],
    sample: true,
  },
  {
    id: "repinique",
    name: "Repinique",
    family: "Percussão · agudo",
    role: "O solista que conduz",
    detail:
      "Tambor agudo tocado com baqueta e mão, faz os desenhos rítmicos mais chamativos, as viradas e os chamados que avisam ao bloco quando mudar. Quem toca repinique conduz a conversa.",
    icon: "drum-small",
    color: "sol",
    pattern: [2, 0, 1, 0, 1, 1, 0, 1, 2, 0, 1, 0, 1, 1, 0, 1],
    sample: true,
  },
  {
    id: "timbal",
    name: "Timbal",
    family: "Percussão · agudo",
    role: "A assinatura baiana",
    detail:
      "Tambor alto e esguio, tocado com as mãos, de som estalado. Popularizado pela Timbalada, traz o brilho e o balanço quebrado que lembram o carnaval de Salvador.",
    icon: "drum-tall",
    color: "lago",
    pattern: [2, 0, 0, 1, 0, 0, 2, 0, 0, 1, 0, 0, 2, 0, 1, 0],
    sample: true,
  },
  {
    id: "caixa",
    name: "Caixa",
    family: "Percussão · esteira",
    role: "O motor contínuo",
    detail:
      "Com a esteira vibrando, mantém o fluxo constante de semicolcheias. É o motor que não deixa a energia cair e costura os instrumentos graves com os agudos.",
    icon: "snare",
    color: "areia",
    pattern: [2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1],
    sample: true,
  },
  {
    id: "guira",
    name: "Guira",
    family: "Percussão · raspagem",
    role: "A textura e o arrasto",
    detail:
      "Instrumento raspador com 3 toques no painel de 16 passos: o seco ocupa 1 passo, o arrasto ocupa 2 passos e a tercina toca 3 secos em 2 passos.",
    icon: "shaker",
    color: "sol",
    pattern: [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2],
    sample: true,
  },
  {
    id: "agogo",
    name: "Agogô e percussão geral",
    family: "Percussão · metal e efeitos",
    role: "Os detalhes que sorriem",
    detail:
      "Sinos metálicos, pandeiros e efeitos coloridos. Funcionam como pontuação: acentuam a clave, abrem espaço para solos e enfeitam as convenções.",
    icon: "bell",
    color: "lago",
    pattern: [2, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 2, 0, 0, 0],
    sample: true,
  },
  {
    id: "baixo",
    name: "Baixo",
    family: "Cordas · grave",
    role: "A ponte entre ritmo e harmonia",
    detail:
      "Une a pegada do surdo à harmonia da música. No samba-reggae, herda do reggae a linha de baixo marcada e melódica, que sustenta a canção.",
    icon: "guitar",
    color: "areia",
    pattern: [2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 1, 0, 0, 0],
    sample: true,
  },
  {
    id: "guitarra",
    name: "Guitarra",
    family: "Cordas · harmonia",
    role: "O balanço do contratempo",
    detail:
      "Faz as levadas curtas e picadas no contratempo — herança direta do reggae — e os riffs que lembram as guitarras baianas dos trios elétricos.",
    icon: "guitar",
    color: "sol",
    pattern: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    sample: true,
  },
  {
    id: "metais",
    name: "Metais",
    family: "Sopros",
    role: "A fanfarra",
    detail:
      "Saxofone, trompete e trombone fazem os “stabs” e as melodias que cantam por cima da batucada. É o brilho dourado que anuncia o refrão.",
    icon: "horn",
    color: "lago",
    pattern: [2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 1, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "piano",
    name: "Piano",
    family: "Teclas",
    role: "O piano do bloco",
    detail:
      "Piano de cauda para harmonias e melodias que pedem peso e brilho. Som experimental e provisório (Salamander Grand Piano, CC BY 3.0) até o bloco gravar o seu próprio.",
    icon: "piano",
    color: "lago",
    pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "teclado",
    name: "Teclado",
    family: "Teclas · elétrico",
    role: "O Rhodes do bloco",
    detail:
      "Piano elétrico (Rhodes) para os balanços e as levadas com cara de soul. Som experimental e provisório (GeneralUser GS) até o bloco gravar o seu próprio.",
    icon: "keys",
    color: "sol",
    pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "madeiras",
    name: "Madeiras",
    family: "Sopros · madeiras",
    role: "O sopro doce",
    detail:
      "Flauta, oboé, clarinete e fagote em uníssono, para as melodias que pedem doçura. Som experimental e provisório (VSCO 2, CC0) até o bloco gravar o seu próprio.",
    icon: "woodwind",
    color: "areia",
    pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "cordas",
    name: "Cordas",
    family: "Cordas · arco",
    role: "O arco do bloco",
    detail:
      "Violino, viola e cello em uníssono, para as partes que pedem emoção. Som experimental e provisório (VSCO 2, CC0) até o bloco gravar o seu próprio.",
    icon: "strings",
    color: "lago",
    pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    sample: true,
  },
  {
    id: "voz",
    name: "Voz",
    family: "Canto",
    role: "Quem puxa a rua",
    detail:
      "A voz conduz o repertório, conversa com o público e dá o grito de guerra. Em um bloco de rua, cantar é tão percussivo quanto bater no tambor.",
    icon: "mic",
    color: "areia",
    pattern: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    sample: false,
  },
];

export const INSPIRATIONS = [
  {
    name: "Olodum",
    place: "Pelourinho · Salvador (BA)",
    year: "1979",
    tag: "Berço do samba-reggae",
    story:
      "Fundado em 1979 no Pelourinho, o Olodum nasceu como bloco afro e, sob a batuta de Mestre Neguinho do Samba, desenvolveu nos anos 1980 o samba-reggae, que mistura ritmos afro-baianos com o balanço do reggae. Ganhou o mundo ao tocar com Paul Simon e ao aparecer no clipe de “They Don’t Care About Us”, de Michael Jackson, gravado no Pelourinho.",
    gives: "A pegada percussiva do repertório e o jeito de transformar tambor em mensagem.",
  },
  {
    name: "Ilê Aiyê",
    place: "Liberdade · Salvador (BA)",
    year: "1974",
    tag: "O primeiro bloco afro",
    story:
      "Criado em 1974 no bairro da Liberdade, em Salvador, é considerado o primeiro bloco afro do Brasil. Nasceu para valorizar a cultura, a estética e a história negras, e até hoje é chamado de “o mais belo dos belos”.",
    gives: "O fundamento: como lembra Xéu, “os fundamentos são as bandas de samba-reggae e o próprio Ilê”.",
  },
  {
    name: "Timbalada",
    place: "Candeal · Salvador (BA)",
    year: "1991",
    tag: "A força do timbal",
    story:
      "Idealizada por Carlinhos Brown no bairro do Candeal, reúne dezenas de timbaleiros pintados com símbolos nos corpos. A Timbalada colocou o timbal no centro do palco e criou uma estética inconfundível de som e de cor.",
    gives: "O timbal, o brilho dos agudos e a alegria visual do cortejo.",
  },
  {
    name: "Chiclete com Banana",
    place: "Salvador (BA)",
    year: "anos 1980",
    tag: "Axé de trio elétrico",
    story:
      "Banda surgida em Salvador no início dos anos 1980, com Bell Marques entre suas vozes mais reconhecidas. É uma das grandes referências do axé e dos trios elétricos, com um repertório que o povo canta de cor.",
    gives: "Os hinos que todo folião sabe cantar e as levadas de guitarra baiana.",
  },
  {
    name: "Jorge Ben Jor",
    place: "Rio de Janeiro (RJ)",
    year: "nascido em 1939",
    tag: "Samba, funk e rock",
    story:
      "Compositor e violonista carioca que fundiu samba, funk, soul e rock num estilo único, em canções como “Mas Que Nada” e “País Tropical”. Seu balanço ensinou o Brasil a gingar sem pedir licença.",
    gives: "O swing do samba misturado ao groove — base para releituras do bloco.",
  },
  {
    name: "Tim Maia",
    place: "Rio de Janeiro (RJ)",
    year: "1942–1998",
    tag: "O Síndico do soul",
    story:
      "Voz inconfundível e pioneiro do soul e do funk brasileiros. Tim Maia colocou metais, groove e emoção em canções que seguem sendo cantadas em qualquer festa.",
    gives: "Os metais, o suingue e o repertório que o bloco reveste de samba-reggae.",
  },
  {
    name: "Bob Marley",
    place: "Jamaica",
    year: "1945–1981",
    tag: "O reggae do mundo",
    story:
      "Ícone do reggae e da música de resistência, Bob Marley espalhou a batida jamaicana pelo planeta. O contratempo e a linha de baixo do reggae estão no DNA do samba-reggae.",
    gives: "O contratempo da guitarra, o baixo marcado e a mensagem de paz.",
  },
  {
    name: "Paralamas do Sucesso",
    place: "Rio de Janeiro (RJ)",
    year: "anos 1980",
    tag: "Rock com reggae e ska",
    story:
      "Banda que misturou rock, reggae, ska e ritmos latinos e popularizou a ginga jamaicana no rock brasileiro. Suas músicas aparecem nos repertórios de bloco como pontes entre o pop e a percussão.",
    gives: "Versões roqueiras na batida do samba-reggae.",
  },
];


export type SynthWaveform = "sine" | "triangle" | "sawtooth" | "square";
export type GuiraSubdivision = "straight" | "triplet" | "sextuplet";

// Sons reais de percussão embarcados no repositório, para o site
// publicado tocar exatamente as gravações aprovadas localmente.
// Antes eles existiam só no banco local; no banco publicado os slots
// guardavam a textura antiga do kit CC0, e era ela que soava.
// A Guira veio primeiro (wavs aprovados do Felipe); os surdos 1 e 2
// são as gravações reais dele (grave ~86 Hz, agudo ~106 Hz).
// O timbal tem 3 sons reais do vídeo do Daniel Penido (dez/2026):
// open (grave), slap (agudo) e nota fantasma (fraca).
export const BUNDLED_PERCUSSION_SAMPLES: Partial<Record<Voice, Record<string, { file: string; onsetSeconds: number; name?: string }>>> = {
  guira: {
    "sound-1": { file: "/audio/guira/1%20tempo%20curto%20seco.wav", onsetSeconds: 0.057, name: "Seco · 1 tempo" },
    "sound-2": { file: "/audio/guira/2%20tempos%20arrastado.wav", onsetSeconds: 0.002, name: "Arrastado · 2 tempos" },
  },
  surdo: {
    "sound-1": { file: "/audio/surdo/surdo-1-grave.mp3", onsetSeconds: 0.023, name: "Surdo 1 · grave" },
  },
  surdo2: {
    "sound-1": { file: "/audio/surdo/surdo-2-agudo.mp3", onsetSeconds: 0.023, name: "Surdo 2 · agudo" },
  },
  timbal: {
    "sound-1": { file: "/audio/timbau/timbau-open.mp3", onsetSeconds: 0.005, name: "Open · grave" },
    "sound-2": { file: "/audio/timbau/timbau-slap.mp3", onsetSeconds: 0.005, name: "Slap · agudo" },
    "sound-3": { file: "/audio/timbau/timbau-fantasma.mp3", onsetSeconds: 0.005, name: "Nota fantasma · fraca" },
  },
};

export function bundledSampleUrl(voice: Voice, slotId: string): string | null {
  return BUNDLED_PERCUSSION_SAMPLES[voice]?.[slotId]?.file ?? null;
}

// Onset real dentro de cada arquivo embarcado (medido nos arquivos):
// a Guira seca tem ~57 ms de silêncio antes do transiente, o arrasto
// já começa a raspar em ~2 ms e os surdos têm ~23 ms. Sem pular esse
// trecho inicial, o ataque cai atrasado no passo (o seco da Guira
// soava ~55 ms atrasado e o arrasto seguinte parecia adiantado).
// A reprodução pula esse trecho para o ataque cair no passo.
// e os 3 sons do timbal têm ~5 ms (o corte já começa 5 ms antes do
// transiente, com fade-in de 5 ms).
export function bundledSampleOnsetSeconds(voice: Voice, slotId: string): number {
  return BUNDLED_PERCUSSION_SAMPLES[voice]?.[slotId]?.onsetSeconds ?? 0;
}

/** Slot base embarcado (a gravação real do repositório; não pode ser trocado nem removido pelo editor). */
export function isBundledBaseSlot(voice: Voice, slotId: string): boolean {
  return slotId in (BUNDLED_PERCUSSION_SAMPLES[voice] ?? {});
}

export type SoundSlot = {
  id: string;
  name: string;
  pattern: number[];
  source: "synth" | "sample";
  synth: {
    waveform: SynthWaveform;
    pitch: number;
    decay: number;
    filterHz: number;
    noise: number;
  };
  samplePlayback: {
    pitchSemitones: number;
    durationSeconds: number; // 0 = duração original da gravação
  };
  scrapeSteps: number[]; // compatibilidade com estudos antigos
  // Nota MIDI real da gravação (só para samples melódicos de
  // baixo/guitarra/metais): o playback transpõe o sample a partir
  // desta raiz para a nota escrita na pauta/acorde.
  sampleRootMidi?: number;
  guiraEvents?: number[]; // 48 ticks por compasso: 0 silêncio, 1 seco, 2 arrastado, 3 tercina (3 secos em 2 passos)
  guiraDurations?: number[]; // fixo: seco 0,25, arrasto e tercina 0,5 tempo de compasso (= 1 e 2 dos 16 passos)
  guiraSubdivision?: GuiraSubdivision;
};
export type NoteTechnique =
  | "none" | "slide" | "hammer" | "pulloff" | "bend" | "vibrato"
  | "ghost" | "muted" | "slap" | "pop" | "harmonic"
  | "accent" | "staccato" | "strum";

export const NOTE_TECHNIQUES: NoteTechnique[] = [
  "none", "slide", "hammer", "pulloff", "bend", "vibrato",
  "ghost", "muted", "slap", "pop", "harmonic", "accent", "staccato", "strum",
];

export type StaffClef = "treble" | "bass" | "alto" | "tenor" | "percussion";

/** Fórmulas de compasso que a pauta desenha (a grade continua com 16 passos). */
export const TIME_SIGNATURES = [
  { value: "2/4", label: "2/4 — dois tempos" },
  { value: "3/4", label: "3/4 — três tempos (valsa)" },
  { value: "4/4", label: "4/4 — quatro tempos" },
  { value: "6/8", label: "6/8 — dois tempos ternários" },
  { value: "12/8", label: "12/8 — quatro tempos ternários" },
] as const;

/** Passos (semicolcheias) por compasso para cada fórmula. */
export function stepsPerBarFor(timeSignature: string): number {
  const [top, bottom] = timeSignature.split("/").map(Number);
  if (bottom === 8) return (top || 6) * 2;
  return (top || 4) * 4;
}

/** Inícios de tempo (passos) da fórmula: 6/8 e 12/8 agrupam em 6 passos. */
export function beatStartsFor(timeSignature: string): number[] {
  const [top, bottom] = timeSignature.split("/").map(Number);
  if (bottom === 8) {
    const beats = top === 12 ? 4 : top === 6 ? 2 : 1;
    return Array.from({ length: beats }, (_, i) => i * 6);
  }
  return Array.from({ length: top || 4 }, (_, i) => i * 4);
}

/** Vozes de percussão: o ritmo da grade pode virar notação na pauta. */
export const PERCUSSION_VOICES: ReadonlySet<Voice> = new Set([
  "surdo", "surdo2", "dobra", "martelo", "repinique", "timbal", "caixa", "guira", "agogo",
]);

export type InstrumentComposition = {
  notes: string[];
  bassNotes: string[];
  techniques: NoteTechnique[];
  bassTechniques: NoteTechnique[];
  techniqueAmounts: number[];
  bassTechniqueAmounts: number[];
  durations: number[];
  bassDurations: number[];
  ties: boolean[];
  bassTies: boolean[];
  dynamics: number[];
  bassDynamics: number[];
  chords: string[];
  guitarBase: number[];
  keySignature: string;
  chordVoicings: string[][];
  trebleClef: StaffClef;
  bassClef: StaffClef;
  timeSignature: string;
};

export const EMPTY_COMPOSITION: InstrumentComposition = {
  notes: Array(16).fill(""),
  bassNotes: Array(16).fill(""),
  techniques: Array(16).fill("none"),
  bassTechniques: Array(16).fill("none"),
  techniqueAmounts: Array(16).fill(1),
  bassTechniqueAmounts: Array(16).fill(1),
  durations: Array(16).fill(1),
  bassDurations: Array(16).fill(1),
  ties: Array(16).fill(false),
  bassTies: Array(16).fill(false),
  dynamics: Array(16).fill(3),
  bassDynamics: Array(16).fill(3),
  chords: Array(16).fill(""),
  guitarBase: Array(16).fill(0),
  keySignature: "C",
  chordVoicings: Array.from({ length: 16 }, () => [] as string[]),
  trebleClef: "treble",
  bassClef: "bass",
  timeSignature: "4/4",
};

const SYNTH_DEFAULTS: Record<Voice, SoundSlot["synth"]> = {
  surdo: { waveform: "sine", pitch: 86, decay: 0.62, filterHz: 220, noise: 0 },
  surdo2: { waveform: "sine", pitch: 106, decay: 0.5, filterHz: 260, noise: 0 },
  dobra: { waveform: "sine", pitch: 125, decay: 0.4, filterHz: 340, noise: 0 },
  martelo: { waveform: "triangle", pitch: 165, decay: 0.24, filterHz: 1800, noise: 22 },
  repinique: { waveform: "triangle", pitch: 380, decay: 0.18, filterHz: 3400, noise: 32 },
  timbal: { waveform: "sine", pitch: 540, decay: 0.2, filterHz: 2600, noise: 8 },
  caixa: { waveform: "triangle", pitch: 210, decay: 0.12, filterHz: 4200, noise: 76 },
  guira: { waveform: "sawtooth", pitch: 680, decay: 0.09, filterHz: 7200, noise: 100 },
  agogo: { waveform: "sine", pitch: 920, decay: 0.32, filterHz: 5200, noise: 0 },
  baixo: { waveform: "sawtooth", pitch: 55, decay: 0.46, filterHz: 420, noise: 0 },
  guitarra: { waveform: "sawtooth", pitch: 220, decay: 0.18, filterHz: 2500, noise: 0 },
  metais: { waveform: "sawtooth", pitch: 440, decay: 0.34, filterHz: 3200, noise: 4 },
  piano: { waveform: "triangle", pitch: 220, decay: 0.5, filterHz: 2800, noise: 0 },
  teclado: { waveform: "sawtooth", pitch: 220, decay: 0.4, filterHz: 1800, noise: 0 },
  madeiras: { waveform: "sine", pitch: 440, decay: 0.4, filterHz: 3000, noise: 0 },
  cordas: { waveform: "sawtooth", pitch: 220, decay: 0.6, filterHz: 2200, noise: 0 },
  voz: { waveform: "triangle", pitch: 220, decay: 0.3, filterHz: 2600, noise: 0 },
};

export function createDefaultSoundSlot(instrument: Instrument, index = 0): SoundSlot {
  return {
    id: `sound-${index + 1}`,
    name: index === 0 ? "Base" : `Som ${index + 1}`,
    pattern: index === 0 ? [...instrument.pattern] : Array(16).fill(0),
    source: "synth",
    synth: { ...SYNTH_DEFAULTS[instrument.id] },
    samplePlayback: { pitchSemitones: 0, durationSeconds: 0 },
    scrapeSteps: Array(16).fill(0),
  };
}

// Tercina do timbal (open/slap): 3 toques no espaço de 2 passos,
// marcada por scrapeSteps = 3 na célula — o mesmo marcador da
// tercina da Guira. A nota fantasma não tem tercina. O passo
// seguinte é continuação (sem som próprio, sem começar outro toque)
// e no passo 16 só cabe o toque simples.
export const TIMBAL_TRIPLET_SCRAPE_STEPS = 3;
export function isTimbalTripletSlot(voice: Voice, slotId: string): boolean {
  return voice === "timbal" && (slotId === "sound-1" || slotId === "sound-2");
}
export function isTimbalTripletCell(slot: SoundSlot, index: number): boolean {
  return (slot.scrapeSteps?.[index] ?? 0) === TIMBAL_TRIPLET_SCRAPE_STEPS && index < 15 && (slot.pattern[index] ?? 0) > 0;
}
export function isTimbalTripletContinuation(slot: SoundSlot, index: number): boolean {
  return index > 0 && (slot.scrapeSteps?.[index - 1] ?? 0) === TIMBAL_TRIPLET_SCRAPE_STEPS && (slot.pattern[index - 1] ?? 0) > 0;
}

export function normalizeComposition(value: unknown): InstrumentComposition {
  const data = value && typeof value === "object" ? value as Partial<InstrumentComposition> : {};
  const strings = (input: unknown, fallback: string[], maxLength = 12) => Array.isArray(input)
    ? Array.from({ length: 16 }, (_, i) => typeof input[i] === "string" ? input[i].slice(0, maxLength) : "")
    : [...fallback];
  const techniques = (input: unknown): NoteTechnique[] => Array.isArray(input)
    ? Array.from({ length: 16 }, (_, i) => NOTE_TECHNIQUES.includes(input[i] as NoteTechnique) ? input[i] as NoteTechnique : "none" as const)
    : Array(16).fill("none" as const);
  const numbers = (input: unknown, fallback: number, min: number, max: number) => Array.isArray(input)
    ? Array.from({ length: 16 }, (_, i) => typeof input[i] === "number" && Number.isFinite(input[i]) ? Math.min(max, Math.max(min, input[i])) : fallback)
    : Array(16).fill(fallback);
  const booleans = (input: unknown) => Array.isArray(input)
    ? Array.from({ length: 16 }, (_, i) => input[i] === true)
    : Array(16).fill(false);
  const keySignature = typeof data.keySignature === "string"
    && /^[A-G][#b]?m?$/.test(data.keySignature.trim())
    ? data.keySignature.trim()
    : "C";
  const clef = (value: unknown, fallback: StaffClef): StaffClef =>
    value === "treble" || value === "bass" || value === "alto" || value === "tenor" || value === "percussion" ? value : fallback;
  const timeSignature = typeof data.timeSignature === "string"
    && TIME_SIGNATURES.some((item) => item.value === data.timeSignature)
    ? data.timeSignature
    : "4/4";
  const chordVoicings = Array.isArray(data.chordVoicings)
    ? Array.from({ length: 16 }, (_, i) => {
        const voicing = data.chordVoicings?.[i];
        if (!Array.isArray(voicing)) return [] as string[];
        return voicing
          .filter((note): note is string => typeof note === "string" && /^[A-Ga-g][#b♯♭]{0,2}-?\d{1,2}$/.test(note.trim()))
          .map((note) => note.trim().replaceAll("♯", "#").replaceAll("♭", "b"))
          .slice(0, 8);
      })
    : Array.from({ length: 16 }, () => [] as string[]);
  return {
    notes: strings(data.notes, EMPTY_COMPOSITION.notes, 12),
    bassNotes: strings(data.bassNotes, EMPTY_COMPOSITION.bassNotes, 12),
    techniques: techniques(data.techniques),
    bassTechniques: techniques(data.bassTechniques),
    techniqueAmounts: numbers(data.techniqueAmounts, 1, 0.5, 2),
    bassTechniqueAmounts: numbers(data.bassTechniqueAmounts, 1, 0.5, 2),
    durations: numbers(data.durations, 1, 1, 16).map(Math.round),
    bassDurations: numbers(data.bassDurations, 1, 1, 16).map(Math.round),
    ties: booleans(data.ties),
    bassTies: booleans(data.bassTies),
    dynamics: numbers(data.dynamics, 3, 1, 5).map(Math.round),
    bassDynamics: numbers(data.bassDynamics, 3, 1, 5).map(Math.round),
    chords: strings(data.chords, EMPTY_COMPOSITION.chords, 24),
    guitarBase: Array.isArray(data.guitarBase)
      ? Array.from({ length: 16 }, (_, i) => data.guitarBase?.[i] === 1 || data.guitarBase?.[i] === 2 ? data.guitarBase[i] : 0)
      : [...EMPTY_COMPOSITION.guitarBase],
    keySignature,
    chordVoicings,
    trebleClef: clef(data.trebleClef, "treble"),
    bassClef: clef(data.bassClef, "bass"),
    timeSignature,
  };
}

export function normalizeSoundSlots(value: unknown, instrument: Instrument): SoundSlot[] {
  const incoming = Array.isArray(value) ? value.slice(0, 10) : [];
  const normalized: SoundSlot[] = incoming.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Partial<SoundSlot>;
    const synth: Partial<SoundSlot["synth"]> = item.synth && typeof item.synth === "object" ? item.synth : {};
    const samplePlayback: Partial<SoundSlot["samplePlayback"]> = item.samplePlayback && typeof item.samplePlayback === "object" ? item.samplePlayback : {};
    const waveform = synth.waveform === "triangle" || synth.waveform === "sawtooth" || synth.waveform === "square" ? synth.waveform : "sine";
    return [{
      id: typeof item.id === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(item.id) ? item.id : `sound-${index + 1}`,
      name: typeof item.name === "string" ? item.name.slice(0, 36) : `Som ${index + 1}`,
      pattern: Array.isArray(item.pattern) && item.pattern.length === 16 ? item.pattern.map((v) => v === 1 || v === 2 ? v : 0) : Array(16).fill(0),
      source: item.source === "sample" ? "sample" as const : "synth" as const,
      synth: {
        waveform,
        pitch: typeof synth.pitch === "number" ? Math.min(1800, Math.max(35, synth.pitch)) : SYNTH_DEFAULTS[instrument.id].pitch,
        decay: typeof synth.decay === "number" ? Math.min(2, Math.max(0.04, synth.decay)) : SYNTH_DEFAULTS[instrument.id].decay,
        filterHz: typeof synth.filterHz === "number" ? Math.min(12000, Math.max(80, synth.filterHz)) : SYNTH_DEFAULTS[instrument.id].filterHz,
        noise: typeof synth.noise === "number" ? Math.min(100, Math.max(0, synth.noise)) : SYNTH_DEFAULTS[instrument.id].noise,
      },
      samplePlayback: {
        pitchSemitones: typeof samplePlayback.pitchSemitones === "number" ? Math.min(24, Math.max(-24, samplePlayback.pitchSemitones)) : 0,
        durationSeconds: instrument.id === "guira" ? 0 : typeof samplePlayback.durationSeconds === "number" ? Math.min(8, Math.max(0, samplePlayback.durationSeconds)) : 0,
      },
      scrapeSteps: Array.isArray(item.scrapeSteps)
        ? Array.from({ length: 16 }, (_, i) => {
            const steps = item.scrapeSteps?.[i];
            return typeof steps === "number" && Number.isFinite(steps) ? Math.min(64, Math.max(0, Math.round(steps))) : 0;
          })
        : Array(16).fill(0),
      ...(typeof item.sampleRootMidi === "number" && Number.isFinite(item.sampleRootMidi)
        ? { sampleRootMidi: Math.min(127, Math.max(0, Math.round(item.sampleRootMidi))) }
        : {}),
      ...(instrument.id === "guira" ? {
        guiraEvents: Array.isArray(item.guiraEvents)
          ? Array.from({ length: 48 }, (_, i) => item.guiraEvents?.[i] === 1 || item.guiraEvents?.[i] === 2 || item.guiraEvents?.[i] === 3 ? item.guiraEvents[i] as number : 0)
          : Array(48).fill(0),
        // Duração NÃO é configurável na Guira: seco = 1 dos 16
        // passos (0,25 tempo de compasso) e arrasto/tercina = 2 dos 16 passos
        // (0,5 tempo de compasso). Qualquer duração salva antes
        // (ex.: arrasto de 2 tempos de compasso = 8 passos) é ignorada.
        guiraDurations: Array.from({ length: 48 }, (_, i) => item.guiraEvents?.[i] === 2 || item.guiraEvents?.[i] === 3 ? 0.5 : item.guiraEvents?.[i] === 1 ? 0.25 : 0),
        guiraSubdivision: "straight" as const,
      } : {}),
    }];
  });

  if (instrument.id !== "guira") {
    // Slot base embarcado (surdos): a gravação real do repositório
    // é a fonte, com duração original — qualquer slot antigo salvo
    // no banco (textura CC0, duração cortada) é substituído aqui,
    // sem precisar mexer no banco publicado. O segundo tipo de som
    // (ex.: tan-tan do Surdo 1) não é tocado.
    const forceBundled = (slot: SoundSlot): SoundSlot => {
      const bundled = BUNDLED_PERCUSSION_SAMPLES[instrument.id]?.[slot.id];
      if (!bundled) return slot;
      return {
        ...slot,
        source: "sample",
        ...(bundled.name ? { name: bundled.name } : {}),
        samplePlayback: { ...slot.samplePlayback, durationSeconds: 0 },
      };
    };
    if (instrument.id === "timbal") {
      // O timbal tem 3 sons reais (open, slap, nota fantasma), cada
      // um com seu próprio padrão de 16 passos; a grade mostra o som
      // escolhido no seletor "Tipo de som" e a reprodução mistura os 3.
      // O padrão antigo (1 slot) vira o open; slap e fantasma começam vazios.
      const open = normalized.find((slot) => slot.id === "sound-1") ?? createDefaultSoundSlot(instrument, 0);
      const slap = normalized.find((slot) => slot.id === "sound-2") ?? createDefaultSoundSlot(instrument, 1);
      const ghost = normalized.find((slot) => slot.id === "sound-3") ?? createDefaultSoundSlot(instrument, 2);
      const extras = normalized.filter((slot) => slot.id !== "sound-1" && slot.id !== "sound-2" && slot.id !== "sound-3");
      return [open, slap, ghost, ...extras].map(forceBundled).slice(0, 10);
    }
    if (!Array.isArray(value) && instrument.id !== "voz") return [forceBundled(createDefaultSoundSlot(instrument))];
    return normalized.map(forceBundled);
  }

  const existingDry = normalized.find((slot) => slot.id === "sound-1") ?? normalized[0] ?? createDefaultSoundSlot(instrument, 0);
  const existingDrag = normalized.find((slot) => slot.id === "sound-2") ?? createDefaultSoundSlot(instrument, 1);
  const rawItems = Array.isArray(value) ? value as Partial<SoundSlot>[] : [];
  const rawDry = rawItems.find((slot) => slot?.id === existingDry.id) ?? rawItems[0];
  const hasAdvancedEvents = Array.isArray(rawDry?.guiraEvents) && rawDry.guiraEvents.length === 48;
  // Modelo único da Guira: painel de 16 passos, 3 toques (seco, arrasto, tercina).
  // 1 = seco (ocupa 1 passo), 2 = arrasto (ocupa o passo e o seguinte).
  const cells = Array(16).fill(0);
  if (hasAdvancedEvents) {
    const savedEvents = existingDry.guiraEvents ?? Array(48).fill(0);
    for (let tick = 0; tick < 48; tick++) {
      const event = savedEvents[tick];
      if (event !== 1 && event !== 2) continue;
      const cell = Math.min(15, Math.round(tick / 3));
      if (!cells[cell] || event === 2) cells[cell] = event;
    }
  } else {
    for (let index = 0; index < 16; index++) {
      if (!(existingDry.pattern[index] ?? 0)) continue;
      cells[index] = (existingDry.scrapeSteps[index] ?? 0) > 0 ? 2 : 1;
    }
  }
  for (let index = 0; index < 16; index++) {
    if (index > 0 && cells[index - 1] === 2) cells[index] = 0; // continuação: sem som próprio
    if (index === 15 && cells[index] === 2) cells[index] = 1; // arrasto não cabe no passo 16
  }
  const events = Array(48).fill(0);
  const durations = Array(48).fill(0);
  cells.forEach((event, index) => {
    if (!event) return;
    events[index * 3] = event;
    durations[index * 3] = event === 2 ? 0.5 : 0.25;
  });
  const legacyPattern = [...cells];
  // scrapeSteps em passos do painel de 16: arrasto = 2, seco = 0.
  const legacyScrapeSteps = cells.map((event) => event === 2 ? 2 : 0);
  const dry: SoundSlot = {
    ...existingDry,
    id: "sound-1",
    name: "Seco · 1 tempo",
    source: "sample",
    pattern: legacyPattern,
    scrapeSteps: legacyScrapeSteps,
    guiraEvents: events,
    guiraDurations: durations,
    guiraSubdivision: "straight",
  };
  const drag: SoundSlot = {
    ...existingDrag,
    id: "sound-2",
    name: "Arrastado · 2 tempos",
    source: "sample",
    pattern: Array(16).fill(0),
    scrapeSteps: Array(16).fill(0),
    guiraEvents: Array(48).fill(0),
    guiraDurations: Array(48).fill(0),
    guiraSubdivision: "straight",
  };
  const extras = normalized
    .filter((slot) => slot.id !== "sound-1" && slot.id !== "sound-2")
    .map((slot) => ({ ...slot, scrapeSteps: slot.scrapeSteps.map((steps) => steps > 0 ? 2 : 0) }));
  return [dry, drag, ...extras].slice(0, 10);
}


export type SongTrack = {
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
};

export type SongSection = {
  id: string;
  name: string;
  bars: number;
  tracks: Partial<Record<Voice, SongTrack>>;
};

export type TrackMixer = { volume: number; pan: number; mute: boolean; solo: boolean };
export type SongMixer = { masterVolume: number; tracks: Partial<Record<Voice, TrackMixer>> };
export const DEFAULT_TRACK_MIXER: TrackMixer = { volume: 0.85, pan: 0, mute: false, solo: false };
export const DEFAULT_SONG_MIXER: SongMixer = { masterVolume: 0.9, tracks: {} };

export function normalizeSongMixer(value: unknown): SongMixer {
  const data = value && typeof value === "object" ? value as Partial<SongMixer> : {};
  const rawTracks = data.tracks && typeof data.tracks === "object" ? data.tracks as Record<string, unknown> : {};
  const tracks: Partial<Record<Voice, TrackMixer>> = {};
  for (const instrument of INSTRUMENTS) {
    const raw = rawTracks[instrument.id];
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<TrackMixer>;
    tracks[instrument.id] = {
      volume: typeof item.volume === "number" && Number.isFinite(item.volume) ? Math.min(1.5, Math.max(0, item.volume)) : DEFAULT_TRACK_MIXER.volume,
      pan: typeof item.pan === "number" && Number.isFinite(item.pan) ? Math.min(1, Math.max(-1, item.pan)) : 0,
      mute: item.mute === true,
      solo: item.solo === true,
    };
  }
  return {
    masterVolume: typeof data.masterVolume === "number" && Number.isFinite(data.masterVolume)
      ? Math.min(1.5, Math.max(0, data.masterVolume)) : DEFAULT_SONG_MIXER.masterVolume,
    tracks,
  };
}

export function mixerAudible(mixer: SongMixer, voice: Voice): boolean {
  const anySolo = Object.values(mixer.tracks).some((track) => track?.solo);
  const own = mixer.tracks[voice] ?? DEFAULT_TRACK_MIXER;
  return !own.mute && (!anySolo || own.solo);
}

export type SongArrangement = { sections: SongSection[]; mixer: SongMixer };

export function normalizeSongArrangement(value: unknown): SongArrangement {
  const data = value && typeof value === "object" ? value as Partial<SongArrangement> : {};
  const sourceSections = Array.isArray(data.sections) ? data.sections.slice(0, 32) : [];
  const sections = sourceSections.flatMap((raw, sectionIndex) => {
    if (!raw || typeof raw !== "object") return [];
    const section = raw as Partial<SongSection>;
    const rawTracks = section.tracks && typeof section.tracks === "object"
      ? section.tracks as Record<string, unknown>
      : {};
    const tracks: Partial<Record<Voice, SongTrack>> = {};
    for (const instrument of INSTRUMENTS) {
      const rawTrack = rawTracks[instrument.id];
      if (!rawTrack || typeof rawTrack !== "object") continue;
      const track = rawTrack as Partial<SongTrack>;
      tracks[instrument.id] = {
        soundSlots: normalizeSoundSlots(track.soundSlots, instrument),
        composition: normalizeComposition(track.composition),
      };
    }
    const rawId = typeof section.id === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(section.id)
      ? section.id
      : `section-${sectionIndex + 1}`;
    return [{
      id: rawId,
      name: typeof section.name === "string" && section.name.trim()
        ? section.name.trim().slice(0, 48)
        : `Parte ${sectionIndex + 1}`,
      bars: typeof section.bars === "number" && Number.isFinite(section.bars)
        ? Math.min(64, Math.max(1, Math.round(section.bars)))
        : 2,
      tracks,
    }];
  });
  const boundedSections: SongSection[] = [];
  let remainingBars = 256;
  for (const section of sections) {
    if (remainingBars <= 0) break;
    const bars = Math.min(section.bars, remainingBars);
    boundedSections.push({ ...section, bars });
    remainingBars -= bars;
  }
  return { sections: boundedSections.length ? boundedSections : [{ id: "section-1", name: "Introdução", bars: 2, tracks: {} }], mixer: normalizeSongMixer(data.mixer) };
}
