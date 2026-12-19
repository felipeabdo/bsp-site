import { frequencyToMidi, midiToNoteName } from "./music-theory";

export type Voice = "surdo" | "surdo2" | "dobra" | "martelo" | "repinique" | "timbau" | "caixa" | "guira" | "agogo" | "baixo" | "guitarra" | "metais" | "piano" | "teclado" | "madeiras" | "cordas" | "voz";

/** Tamanhos do editor de batidas: 1, 2 ou 4 compassos (16/32/64
 *  passos em semicolcheias; 32/64/128 células em fusas). */
export type BeatSteps = 16 | 32 | 64 | 128;
export const BEAT_STEP_OPTIONS: BeatSteps[] = [16, 32, 64];
export function normalizeBeatSteps(value: unknown, fallback: BeatSteps = 16): BeatSteps {
  return value === 32 || value === 64 || value === 128 || value === 16 ? value : fallback;
}
export function beatStepsForLength(length: number): BeatSteps {
  return length > 64 ? 128 : length > 32 ? 64 : length > 16 ? 32 : 16;
}

/** Subdivisão do editor de batidas e da pauta de um naipe: 16 = uma
 *  semicolcheia por célula (6 ticks), 32 = uma fusa por célula
 *  (3 ticks). O padrão é 16; naipes em 16 não mudam nada. */
export type Subdivision = 16 | 32;
export function normalizeSubdivision(value: unknown, fallback: Subdivision = 16): Subdivision {
  return value === 32 ? 32 : fallback;
}
/** Células por compasso numa subdivisão (16 ou 32). */
export function cellsPerBarFor(subdivision: Subdivision): 16 | 32 {
  return subdivision === 32 ? 32 : 16;
}
/** Ticks por célula (6 em 16, 3 em 32). */
export function ticksPerCellFor(subdivision: Subdivision): number {
  return subdivision === 32 ? 3 : 6;
}
/** Rótulo da célula na grade: "1", "e", "+", "a"… (semicolcheia) ou
 *  "1", "·", "e", "·"… (fusa: a 2ª fusa da semicolcheia é "·"). */
export function cellStepLabel(cell: number, subdivision: Subdivision): string {
  const names = ["1", "e", "+", "a", "2", "e", "+", "a", "3", "e", "+", "a", "4", "e", "+", "a"];
  return subdivision === 32 ? (cell % 2 === 0 ? names[cell / 2] : "·") : names[cell % 16];
}
/** A célula é início de tempo (para o contorno da grade)? */
export function cellIsBeatStart(cell: number, timeSignature: string, subdivision: Subdivision): boolean {
  if (subdivision === 32) return cell % 2 === 0 && beatStartsFor(timeSignature).includes(cell / 2);
  return beatStartsFor(timeSignature).includes(cell % 16);
}
/** Rótulo de tamanho + subdivisão, sem ambiguidade: "32 passos ·
 *  1 compasso em fusas" vs "32 passos · 2 compassos em semicolcheias". */
export function trackSizeLabel(beatSteps: number, subdivision: Subdivision): string {
  const cellsPerBar = cellsPerBarFor(subdivision);
  const bars = beatSteps / cellsPerBar;
  if (subdivision === 32) return `${beatSteps} passos · ${bars} ${bars === 1 ? "compasso" : "compassos"} em ${bars === 1 ? "fusa" : "fusas"}`;
  return `${beatSteps} passos · ${bars} ${bars === 1 ? "compasso" : "compassos"} em ${bars === 1 ? "semicolcheia" : "semicolcheias"}`;
}
/** Colunas da pauta de uma composição (16 ou 32): 32 quando algum
 *  array por passo tem 32 ou mais entradas. Acordes, base de
 *  guitarra e voicings ficam sempre em 16 (um por semicolcheia). */
export function compositionColumns(value: unknown): 16 | 32 {
  const data = value && typeof value === "object" ? value as Partial<InstrumentComposition> : {};
  for (const key of ["notes", "bassNotes", "durations", "bassDurations", "dynamics", "bassDynamics", "ties", "bassTies", "techniques", "bassTechniques", "techniqueAmounts", "bassTechniqueAmounts"] as const) {
    const arr = data[key];
    if (Array.isArray(arr) && arr.length >= 32) return 32;
  }
  return 16;
}
/** Deriva a subdivisão de slots salvos em régua v2: eventos de Guira/
 *  Timbau com `pattern.length × 3` ticks são células de fusa (modo
 *  32); com `× 6` são passos de semicolcheia (modo 16). Em régua v1 o
 *  mesmo formato (`× 3`) significa 3 ticks por passo — por isso isto
 *  só vale para dados v2 (com `rulerVersion: 2`). Sem evidência, 16. */
export function subdivisionFromSlots(slots: unknown, composition?: unknown): Subdivision {
  const items = Array.isArray(slots) ? slots : [];
  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<SoundSlot>;
    const patternLength = Array.isArray(item.pattern) ? item.pattern.length : 0;
    if (patternLength >= 32) {
      for (const key of ["guiraEvents", "timbauEvents"] as const) {
        const events = item[key];
        if (Array.isArray(events) && events.length === patternLength * 3) return 32;
      }
    }
  }
  if (composition && compositionColumns(composition) === 32) return 32;
  return 16;
}
/** Subdivisão efetiva de uma trilha: o campo guardado, o marcador
 *  nos slots, ou a derivação dos slots/composição quando o dado é
 *  antigo (sem o campo). A derivação só vale para dados v2 (com
 *  `rulerVersion: 2`): em v1 o formato `× 3` significa 3 ticks por
 *  passo, não fusa. */
export function trackSubdivision(track: { subdivision?: unknown; soundSlots?: unknown; composition?: unknown } | null | undefined, rulerVersion?: 1 | 2): Subdivision {
  if (!track) return 16;
  if (track.subdivision === 32) return 32;
  if (track.subdivision === 16) return 16;
  const slots = Array.isArray(track.soundSlots) ? track.soundSlots : [];
  if ((slots[0] as Partial<SoundSlot> | undefined)?.subdivision === 32) return 32;
  if (rulerVersion === 1) return 16;
  return subdivisionFromSlots(track.soundSlots, track.composition);
}
/** Redimensiona a pauta entre 16 e 32 colunas: 16→32 espalha cada passo
 *  na célula par (durations ×2); 32→16 junta pares (durations ÷2).
 *  Acordes, base de guitarra e voicings ficam em 16 nos dois modos.
 *  Marcas (ticks) e pickup (em células) acompanham a unidade. */
export function resizeCompositionColumns(composition: InstrumentComposition, columns: 16 | 32): InstrumentComposition {
  const comp = normalizeComposition(composition, compositionColumns(composition));
  const current = compositionColumns(comp);
  if (current === columns) return comp;
  const map = <T,>(values: T[], fill: T): T[] => {
    if (columns === 32) {
      return Array.from({ length: 32 }, (_, i) => (i % 2 === 0 ? values[i / 2] ?? fill : fill));
    }
    return Array.from({ length: 16 }, (_, i) => values[i * 2] ?? fill);
  };
  const mapDurations = (values: number[]): number[] => {
    if (columns === 32) {
      return Array.from({ length: 32 }, (_, i) => (i % 2 === 0 ? Math.max(1, Math.round(values[i / 2] ?? 1)) * 2 : 1));
    }
    return Array.from({ length: 16 }, (_, i) => Math.max(1, Math.round((values[i * 2] ?? 1) / 2)));
  };
  return normalizeComposition({
    ...comp,
    notes: map(comp.notes, ""),
    bassNotes: map(comp.bassNotes, ""),
    techniques: map(comp.techniques, "none" as const),
    bassTechniques: map(comp.bassTechniques, "none" as const),
    techniqueAmounts: map(comp.techniqueAmounts, 1),
    bassTechniqueAmounts: map(comp.bassTechniqueAmounts, 1),
    durations: mapDurations(comp.durations),
    bassDurations: mapDurations(comp.bassDurations),
    ties: map(comp.ties, false),
    bassTies: map(comp.bassTies, false),
    dynamics: map(comp.dynamics, 3),
    bassDynamics: map(comp.bassDynamics, 3),
    pickupSteps: columns === 32 ? (comp.pickupSteps ?? 0) * 2 : Math.round((comp.pickupSteps ?? 0) / 2),
  }, columns);
}

export type Instrument = {
  id: Voice;
  name: string;
  family: string;
  role: string;
  detail: string;
  icon: "drum-tall" | "drum-small" | "snare" | "bell" | "shaker" | "guitar" | "horn" | "mic" | "piano" | "keys" | "woodwind" | "strings";
  color: "sol" | "lago" | "areia";
  pattern: number[]; // 16 passos no padrão-base: 0 = silêncio, 1 = toque normal, 2 = acento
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
    id: "timbau",
    name: "Timbau",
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
      "Piano para harmonias e melodias que pedem peso e brilho, com a gravação real do Felipe nota a nota.",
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
    tag: "A força do timbau",
    story:
      "Idealizada por Carlinhos Brown no bairro do Candeal, reúne dezenas de timbaleiros pintados com símbolos nos corpos. A Timbalada colocou o timbau no centro do palco e criou uma estética inconfundível de som e de cor.",
    gives: "O timbau, o brilho dos agudos e a alegria visual do cortejo.",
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
// são um só arquivo novo dele (Surdo.wav, ~64 Hz, dez/2026): o
// Surdo 1 é o arquivo como ele é e o Surdo 2 é o mesmo arquivo com
// +3 semitons (~76 Hz). A cauda completa já vem pré-renderizada no
// mp3 (ver BAKED_TAIL_VOICES em music-preview.ts).
// O timbau tem 3 gravações reais do próprio Felipe (dez/2026):
// open, slap e grave.
/** Nome antigo da voz do timbau: o instrumento se chamava "timbal" até
 *  dez/2026 e composições, arranjos, estudos e configurações salvos no
 *  banco ainda usam esse id. A normalização resolve o alias para o id
 *  atual ("timbau"); nada é migrado no banco. */
export const LEGACY_VOICE_ID_ALIASES: Record<string, Voice> = { timbal: "timbau" };

/** Resolve um id de voz (salvo no banco, vindo da URL ou do cliente)
 *  para o id atual, aceitando o nome antigo do timbau. */
export function resolveVoiceId(value: unknown): Voice | null {
  if (typeof value !== "string") return null;
  if (value in LEGACY_VOICE_ID_ALIASES) return LEGACY_VOICE_ID_ALIASES[value];
  return INSTRUMENTS.some((instrument) => instrument.id === value) ? (value as Voice) : null;
}

/** Id antigo (se houver) que ainda pode aparecer salvo para esta voz. */
export function legacyVoiceId(voice: Voice): string | null {
  for (const [legacy, current] of Object.entries(LEGACY_VOICE_ID_ALIASES)) {
    if (current === voice) return legacy;
  }
  return null;
}

/** Instrumento pelo id de voz, aceitando o nome antigo do timbau. */
export function instrumentForVoice(value: unknown): Instrument | null {
  const id = resolveVoiceId(value);
  return id ? INSTRUMENTS.find((instrument) => instrument.id === id) ?? null : null;
}

export const BUNDLED_PERCUSSION_SAMPLES: Partial<Record<Voice, Record<string, { file: string; onsetSeconds: number; name?: string }>>> = {
  guira: {
    "sound-1": { file: "/audio/guira/1%20tempo%20curto%20seco.wav", onsetSeconds: 0.057, name: "Seco · 1 tempo" },
    "sound-2": { file: "/audio/guira/2%20tempos%20arrastado.wav", onsetSeconds: 0.002, name: "Arrastado · 2 tempos" },
  },
  surdo: {
    "sound-1": { file: "/audio/surdo/surdo-1-grave-v3.mp3", onsetSeconds: 0, name: "Surdo 1 · grave" },
  },
  surdo2: {
    "sound-1": { file: "/audio/surdo/surdo-2-agudo-v3.mp3", onsetSeconds: 0, name: "Surdo 2 · agudo" },
  },
  dobra: {
    "sound-1": { file: "/audio/surdo/dobra-v2.mp3", onsetSeconds: 0, name: "Dobra · gravação do Felipe" },
  },
  timbau: {
    "sound-1": { file: "/audio/timbau/timbau-open-v3.mp3", onsetSeconds: 0.005, name: "Open" },
    "sound-2": { file: "/audio/timbau/timbau-slap-v3.mp3", onsetSeconds: 0.005, name: "Slap" },
    "sound-3": { file: "/audio/timbau/timbau-grave-v2.mp3", onsetSeconds: 0.005, name: "Grave" },
  },
};

export function bundledSampleUrl(voice: Voice, slotId: string): string | null {
  return BUNDLED_PERCUSSION_SAMPLES[resolveVoiceId(voice) ?? voice]?.[slotId]?.file ?? null;
}

// Onset real dentro de cada arquivo embarcado (medido nos arquivos):
// a Guira seca tem ~57 ms de silêncio antes do transiente, o arrasto
// já começa a raspar em ~2 ms e os surdos 1 e 2 começam em 0 ms
// (o Surdo.wav soa desde o primeiro sample; as gravações anteriores
// tinham ~8 ms e ~6 ms). Sem pular esse
// trecho inicial, o ataque cai atrasado no passo (o seco da Guira
// soava ~55 ms atrasado e o arrasto seguinte parecia adiantado).
// A reprodução pula esse trecho para o ataque cair no passo.
// e os 3 sons do timbau têm ~5 ms (o corte já começa 5 ms antes do
// transiente, com fade-in de 5 ms).
// a dobra começa no transiente (0 ms).
export function bundledSampleOnsetSeconds(voice: Voice, slotId: string): number {
  return BUNDLED_PERCUSSION_SAMPLES[resolveVoiceId(voice) ?? voice]?.[slotId]?.onsetSeconds ?? 0;
}

/** Slot base embarcado (a gravação real do repositório; não pode ser trocado nem removido pelo editor). */
export function isBundledBaseSlot(voice: Voice, slotId: string): boolean {
  return slotId in (BUNDLED_PERCUSSION_SAMPLES[resolveVoiceId(voice) ?? voice] ?? {});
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
  /** Subdivisão das células desta trilha (16 = semicolcheia, 32 =
   *  fusa): os arrays de eventos usam 6 ticks por célula em 16 e 3
   *  em 32. Só é gravado quando 32; ausência = 16. */
  subdivision?: Subdivision;
  // Nota MIDI real da gravação (só para samples melódicos de
  // baixo/guitarra/metais): o playback transpõe o sample a partir
  // desta raiz para a nota escrita na pauta/acorde.
  sampleRootMidi?: number;
  guiraEvents?: number[]; // 6 ticks por passo (96/192/384): 0 silêncio, 1 seco, 2 arrastado, 3 tercina (3 secos em 2 passos)
  guiraDurations?: number[]; // fixo: seco 0,25, arrasto e tercina 0,5 tempo de compasso (= 1 e 2 passos)
  guiraSubdivision?: GuiraSubdivision;
  timbauEvents?: number[]; // 6 ticks por passo (96/192/384); códigos 0–27 do Timbau (ver TIMBAU_PATTERNS abaixo; só index*6 é usado)
  timbauDurations?: number[]; // fixo: simples 0,25, tercina 0,5 e duplo 1 tempo de compasso (= 1, 2 e 4 dos 16 passos)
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

/** Fórmulas de compasso rápidas da pauta. A paleta também aceita
 *  fórmula personalizável (unidade de compasso / unidade de tempo);
 *  a grade e a reprodução seguem quantizadas em 16 passos por
 *  compasso de referência, com o agrupamento da fórmula desenhado. */
export const TIME_SIGNATURES = [
  { value: "2/4", label: "2/4 — dois tempos" },
  { value: "3/4", label: "3/4 — três tempos (valsa)" },
  { value: "4/4", label: "4/4 — quatro tempos" },
  { value: "5/4", label: "5/4 — cinco tempos" },
  { value: "6/8", label: "6/8 — dois tempos ternários" },
  { value: "7/8", label: "7/8 — sete colcheias" },
  { value: "9/8", label: "9/8 — três tempos ternários" },
  { value: "12/8", label: "12/8 — quatro tempos ternários" },
] as const;

export function isValidTimeSignature(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{1,2})\/(2|4|8|16)$/.exec(value.trim());
  if (!match) return false;
  const top = Number(match[1]);
  return top >= 1 && top <= 16;
}

/** Passos (semicolcheias) por compasso para cada fórmula. */
export function stepsPerBarFor(timeSignature: string): number {
  if (!isValidTimeSignature(timeSignature)) return 16;
  const [top, bottom] = timeSignature.split("/").map(Number);
  return Math.max(1, Math.round(top * 16 / bottom));
}

/** Inícios de tempo (passos) da fórmula. Em /8 ternário agrupa de
 *  3 colcheias; em /16 agrupa de 4 semicolcheias; nos demais, cada
 *  unidade de tempo começa um grupo. */
export function beatStartsFor(timeSignature: string): number[] {
  if (!isValidTimeSignature(timeSignature)) return [0, 4, 8, 12];
  const [top, bottom] = timeSignature.split("/").map(Number);
  const stepsPerBar = stepsPerBarFor(timeSignature);
  const group = bottom === 8 && top % 3 === 0 ? 6
    : bottom === 16 ? 4
    : Math.max(1, Math.round(16 / bottom));
  return Array.from({ length: Math.ceil(stepsPerBar / group) }, (_, i) => i * group)
    .filter((step) => step < stepsPerBar);
}

/**
 * Símbolos de notação escritos na pauta (paletas tipo Flat.io).
 * `tick` usa a mesma régua do resto do estúdio: 96 ticks por
 * compasso, 6 por passo. Na pauta genérica/melódica (1 compasso
 * repetindo) o tick fica dentro do compasso; no Timbau pode apontar
 * para qualquer compasso escrito. `durationTicks` é o alcance de
 * símbolos de trecho (hairpin, casa, swing, agrupamento, pausa).
 * O que é só notação (clave/armadura no meio, marca de ensaio) é
 * desenhado e exportado sem fingir mudança de som; dinâmica,
 * articulação, swing e repetições também valem na reprodução.
 */
export type NotationMarkKind =
  | "articulation" | "dynamic" | "hairpin" | "swing" | "beam"
  | "repeat" | "ending" | "navigation" | "rehearsal"
  | "clef-change" | "key-change" | "time-change" | "rest" | "triplet";

export type NotationMark = {
  id: string;
  kind: NotationMarkKind;
  /** Ex.: accent, pp, crescendo, swing-16:60, repeat-end, ending-1,
   *  segno, clef:bass, key:G, time:7/8, beam:beat. */
  value: string;
  tick: number;
  durationTicks?: number;
  staff?: "treble" | "bass" | "percussion";
  text?: string;
};

export const NOTATION_MARK_KINDS: NotationMarkKind[] = [
  "articulation", "dynamic", "hairpin", "swing", "beam",
  "repeat", "ending", "navigation", "rehearsal",
  "clef-change", "key-change", "time-change", "rest", "triplet",
];

const NOTATION_MARK_VALUES: Record<NotationMarkKind, RegExp> = {
  articulation: /^(accent|staccato|tenuto|marcato|fermata|cesura|breath)$/,
  dynamic: /^(pp|p|mp|mf|f|ff|sf|rf|sfz)$/,
  hairpin: /^(crescendo|diminuendo)$/,
  swing: /^swing-(8|16):(50|55|60|66|75)$/,
  beam: /^beam:(auto|beat|measure|none)$/,
  repeat: /^(repeat-start|repeat-end|repeat-both|barline-final|barline-double)$/,
  ending: /^ending-[123]$/,
  navigation: /^(segno|coda|to-coda|fine|dc|ds|dc-al-fine|ds-al-coda|dc-al-coda)$/,
  rehearsal: /^[A-Za-z0-9]{1,4}$/,
  "clef-change": /^clef:(treble|bass|alto|tenor|percussion)$/,
  "key-change": /^key:[A-G][#b]?m?$/,
  "time-change": /^time:\d{1,2}\/(2|4|8|16)$/,
  rest: /^rest$/,
  triplet: /^triplet$/,
};

export function normalizeNotationMarks(value: unknown): NotationMark[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const marks: NotationMark[] = [];
  for (const entry of value.slice(0, 256)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<NotationMark>;
    if (!item.kind || !NOTATION_MARK_KINDS.includes(item.kind)) continue;
    const markValue = typeof item.value === "string" ? item.value.trim().slice(0, 32) : "";
    if (!NOTATION_MARK_VALUES[item.kind].test(markValue)) continue;
    if (item.kind === "time-change" && !isValidTimeSignature(markValue.slice(5))) continue;
    const tick = typeof item.tick === "number" && Number.isFinite(item.tick)
      ? Math.min(96 * 64, Math.max(0, Math.round(item.tick)))
      : 0;
    const durationTicks = typeof item.durationTicks === "number" && Number.isFinite(item.durationTicks)
      ? Math.min(96 * 64, Math.max(1, Math.round(item.durationTicks)))
      : undefined;
    const staff = item.staff === "treble" || item.staff === "bass" || item.staff === "percussion"
      ? item.staff : undefined;
    const id = typeof item.id === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(item.id)
      ? item.id
      : `mark-${item.kind}-${tick}-${markValue}`.replace(/[^a-zA-Z0-9_-]/g, "-");
    const dedupe = `${item.kind}:${markValue}:${tick}:${staff ?? ""}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    marks.push({
      id,
      kind: item.kind,
      value: markValue,
      tick,
      ...(durationTicks ? { durationTicks } : {}),
      ...(staff ? { staff } : {}),
      ...(typeof item.text === "string" && item.text.trim() ? { text: item.text.trim().slice(0, 24) } : {}),
    });
  }
  return marks.sort((a, b) => a.tick - b.tick || a.kind.localeCompare(b.kind));
}

/** Dinâmica escrita (pp…ff) como número contínuo 1–5,5. */
export const NOTATION_DYNAMIC_LEVEL: Record<string, number> = {
  pp: 1, p: 2, mp: 2.5, mf: 3, f: 4, ff: 5, sf: 4.6, rf: 4.4, sfz: 4.8,
};

/**
 * Dinâmica efetiva num tick: a última marca pp…ff até ali, com
 * crescendo/diminuendo interpolando até a próxima dinâmica (ou um
 * nível acima/abaixo no fim do hairpin). sf/rf/sfz são acento no
 * ponto e voltam à dinâmica anterior logo depois. Sem marca,
 * devolve null e quem chama usa a dinâmica da nota.
 */
export function notationDynamicAtTick(
  marks: readonly NotationMark[] | undefined,
  tick: number,
  cycleTicks = 96,
): number | null {
  if (!marks?.length) return null;
  const localTick = cycleTicks > 0 ? ((tick % cycleTicks) + cycleTicks) % cycleTicks : tick;
  const dynamics = marks
    .filter((mark) => mark.kind === "dynamic")
    .map((mark) => ({ ...mark, tick: cycleTicks > 0 ? mark.tick % cycleTicks : mark.tick }))
    .sort((a, b) => a.tick - b.tick);
  const hairpins = marks
    .filter((mark) => mark.kind === "hairpin")
    .map((mark) => ({ ...mark, tick: cycleTicks > 0 ? mark.tick % cycleTicks : mark.tick }));
  let level: number | null = null;
  for (const mark of dynamics) {
    if (mark.tick > localTick) break;
    if (mark.value === "sf" || mark.value === "rf" || mark.value === "sfz") {
      if (localTick - mark.tick <= 4) level = NOTATION_DYNAMIC_LEVEL[mark.value];
    } else {
      level = NOTATION_DYNAMIC_LEVEL[mark.value] ?? level;
    }
  }
  for (const hairpin of hairpins) {
    const duration = Math.max(6, hairpin.durationTicks ?? 96);
    if (localTick < hairpin.tick || localTick > hairpin.tick + duration) continue;
    const start = level ?? 3;
    const next = dynamics.find((mark) => mark.tick > hairpin.tick
      && mark.value !== "sf" && mark.value !== "rf" && mark.value !== "sfz");
    const end = next && next.tick <= hairpin.tick + duration + 6
      ? NOTATION_DYNAMIC_LEVEL[next.value] ?? start
      : Math.min(5, Math.max(1, start + (hairpin.value === "crescendo" ? 1 : -1)));
    const ratio = Math.min(1, Math.max(0, (localTick - hairpin.tick) / duration));
    level = start + (end - start) * ratio;
  }
  return level;
}

export function notationArticulationsAtTick(
  marks: readonly NotationMark[] | undefined,
  tick: number,
  cycleTicks = 96,
): string[] {
  if (!marks?.length) return [];
  const localTick = cycleTicks > 0 ? ((tick % cycleTicks) + cycleTicks) % cycleTicks : tick;
  return marks
    .filter((mark) => mark.kind === "articulation"
      && (cycleTicks > 0 ? mark.tick % cycleTicks : mark.tick) === localTick)
    .map((mark) => mark.value);
}

/**
 * Atraso de swing, em ticks, para um ataque neste tick. Swing de
 * colcheias atrasa a segunda colcheia do tempo; swing de
 * semicolcheias atrasa as semicolcheias ímpares. 50% = reto.
 */
export function notationSwingDelayTicks(
  marks: readonly NotationMark[] | undefined,
  tick: number,
  cycleTicks = 96,
): number {
  if (!marks?.length) return 0;
  const localTick = cycleTicks > 0 ? ((tick % cycleTicks) + cycleTicks) % cycleTicks : tick;
  const active = marks
    .filter((mark) => mark.kind === "swing")
    .map((mark) => ({ ...mark, tick: cycleTicks > 0 ? mark.tick % cycleTicks : mark.tick }))
    .filter((mark) => localTick >= mark.tick
      && localTick < mark.tick + Math.max(96, mark.durationTicks ?? cycleTicks))
    .sort((a, b) => b.tick - a.tick)[0];
  if (!active) return 0;
  const match = /^swing-(8|16):(\d+)$/.exec(active.value);
  if (!match) return 0;
  const percent = Number(match[2]);
  if (percent <= 50) return 0;
  if (match[1] === "8") {
    // Segunda colcheia do tempo (tick 12, 36, 60…): o par de colcheias
    // tem 24 ticks; a primeira ocupa percent% dele.
    return localTick % 24 === 12 ? (percent / 100) * 24 - 12 : 0;
  }
  return localTick % 12 === 6 ? (percent / 100) * 12 - 6 : 0;
}

/** Vozes de percussão: o ritmo da grade pode virar notação na pauta. */
export const PERCUSSION_VOICES: ReadonlySet<Voice> = new Set([
  "surdo", "surdo2", "dobra", "martelo", "repinique", "timbau", "caixa", "guira", "agogo",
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
  /** Anacruse: passos (semicolcheias) do compasso de entrada
   *  incompleto; 0 = começa no tempo 1. Fica escrita na pauta e sai
   *  no MusicXML como compasso implícito; a reprodução segue em
   *  compassos de 16 passos por enquanto. */
  pickupSteps: number;
  /** Pauta própria do Timbau, em ticks (96 por compasso). Quando tem
   *  qualquer nota/pausa escrita, ela assume o som e a grade não dobra.
   *  A pauta é a música inteira da parte: pode passar de um compasso
   *  (timbauStaffBars), enquanto o editor de batidas é só uma janela. */
  timbauStaff: TimbauStaffNote[];
  timbauStaffBars: number;
  /** Símbolos das paletas de notação escritos nesta pauta. */
  notationMarks: NotationMark[];
  /** Versão da régua de ticks (2 = 96 ticks por compasso; ausência = v1, 48 por compasso). */
  rulerVersion?: number;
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
  pickupSteps: 0,
  timbauStaff: [],
  timbauStaffBars: 1,
  notationMarks: [],
  rulerVersion: 2,
};

const SYNTH_DEFAULTS: Record<Voice, SoundSlot["synth"]> = {
  surdo: { waveform: "sine", pitch: 80, decay: 0.62, filterHz: 220, noise: 0 },
  surdo2: { waveform: "sine", pitch: 97, decay: 0.5, filterHz: 260, noise: 0 },
  dobra: { waveform: "sine", pitch: 125, decay: 0.4, filterHz: 340, noise: 0 },
  martelo: { waveform: "triangle", pitch: 165, decay: 0.24, filterHz: 1800, noise: 22 },
  repinique: { waveform: "triangle", pitch: 380, decay: 0.18, filterHz: 3400, noise: 32 },
  timbau: { waveform: "sine", pitch: 540, decay: 0.2, filterHz: 2600, noise: 8 },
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

// Timbau — grade única estilo Guira: 1 painel de 16 passos.
// Eventos (timbauEvents, 96 ticks; só index*6 é usado). Os códigos
// 0–9 são os originais e nunca mudam (padrões salvos continuam
// válidos); as variantes novas de tercina entram em 10–27:
// 0 silêncio;
// 1 open, 2 slap, 3 grave (simples, 1 passo);
// 4 tercina-open, 5 tercina-slap, 6 tercina-grave (cheia);
// 7 duplo-open, 8 duplo-slap, 9 duplo-grave (2 ataques espaçados);
// 10–12 tercina com pausa na 1ª nota (open/slap/grave);
// 13–15 tercina com pausa na 2ª nota;
// 16–18 tercina com pausa na 3ª nota;
// 19–21 tercina só com a 1ª nota; 22–24 só com a 2ª; 25–27 só com a 3ª.
// Toda tercina ocupa 2 passos (posições nos ticks 0, 4 e 8 de 12); o
// passo seguinte é continuação (sem som próprio, sem começar outro
// toque) e no passo 16 nenhuma tercina cabe. O duplo ocupa um tempo
// inteiro (4 passos/semicolcheias), com 2 ataques como duas colcheias
// nos ticks 0 e 12 de 24; os 3 passos seguintes são continuação e ele
// só cabe começando nos passos 1–13.
export const TIMBAU_EVENT_OPEN = 1;
export const TIMBAU_EVENT_SLAP = 2;
export const TIMBAU_EVENT_GRAVE = 3;
export const TIMBAU_EVENT_TRIPLET_OPEN = 4;
export const TIMBAU_EVENT_TRIPLET_SLAP = 5;
export const TIMBAU_EVENT_TRIPLET_GRAVE = 6;
export const TIMBAU_EVENT_DOUBLE_OPEN = 7;
export const TIMBAU_EVENT_DOUBLE_SLAP = 8;
export const TIMBAU_EVENT_DOUBLE_GRAVE = 9;
export const TIMBAU_MAX_EVENT = 30;

export type TimbauSoundId = "open" | "slap" | "grave";
export type TimbauPatternKind =
  | "simple" | "double" | "triplet" | "fusa"
  | "triplet-rest-1" | "triplet-rest-2" | "triplet-rest-3"
  | "triplet-only-1" | "triplet-only-2" | "triplet-only-3";

export const TIMBAU_SOUNDS: { id: TimbauSoundId; label: string; slotId: string }[] = [
  { id: "open", label: "Open", slotId: "sound-1" },
  { id: "slap", label: "Slap", slotId: "sound-2" },
  { id: "grave", label: "Grave", slotId: "sound-3" },
];

/** Som escrito na pauta do Timbau; `rest` é pausa explícita. */
export type TimbauStaffSound = TimbauSoundId | "rest";

/** Nota/pausa da pauta do Timbau. O compasso tem 96 ticks:
 *  fusa = 3, semicolcheia = 6, colcheia = 12, semínima = 24,
 *  mínima = 48 e semibreve = 96; semicolcheia pontuada = 9.
 *  Tercinas usam 4 (semicolcheia), 8 (colcheia), 16 (semínima)
 *  ou 32 (mínima) ticks por figura. A linha é monofônica:
 *  notas não se sobrepõem. */
export type TimbauStaffNote = {
  tick: number;
  durationTicks: number;
  sound: TimbauStaffSound;
  triplet?: boolean;
  dynamic?: number;
  /** Ligadura: esta nota liga na seguinte do mesmo som. */
  tieStart?: boolean;
  /** Ligadura: esta nota é continuação da anterior (não ataca). */
  tieStop?: boolean;
};

/** Régua da pauta/grade (Parte 4): 96 ticks por compasso, 6 por passo
 *  (1 tick = 1/6 de passo). A régua antiga (v1) tinha 48 ticks por
 *  compasso, 3 por passo; dados v1 migram na leitura (ver
 *  `migrateTimbauStaffToRulerV2` e `migrateSlotEventsToRulerV2`). */
export const TICKS_PER_STEP = 6;
export const TICKS_PER_BAR = 96;
/** Versão da régua gravada nos documentos (`rulerVersion`); ausência = v1. */
export const RULER_VERSION = 2;

/** Valores que a pauta do Timbau escreve, do maior para o menor.
 *  A fusa (3 ticks) e a semicolcheia pontuada (9) entraram com a
 *  régua de 96 ticks; a semifusa (1,5 tick) fica fora — precisaria
 *  de 192 ticks por compasso. */
export const TIMBAU_STAFF_DURATIONS: {
  ticks: number;
  label: string;
  shortLabel: string;
  triplet?: boolean;
  dotted?: boolean;
}[] = [
  { ticks: 96, label: "Semibreve", shortLabel: "Semibreve" },
  { ticks: 72, label: "Mínima pontuada", shortLabel: "Mínima ." , dotted: true },
  { ticks: 48, label: "Mínima", shortLabel: "Mínima" },
  { ticks: 36, label: "Semínima pontuada", shortLabel: "Semínima .", dotted: true },
  { ticks: 32, label: "Tercina de mínima", shortLabel: "Terc. mínima", triplet: true },
  { ticks: 24, label: "Semínima", shortLabel: "Semínima" },
  { ticks: 18, label: "Colcheia pontuada", shortLabel: "Colcheia .", dotted: true },
  { ticks: 16, label: "Tercina de semínima", shortLabel: "Terc. semínima", triplet: true },
  { ticks: 12, label: "Colcheia", shortLabel: "Colcheia" },
  { ticks: 9, label: "Semicolcheia pontuada", shortLabel: "Semicolcheia .", dotted: true },
  { ticks: 8, label: "Tercina de colcheia", shortLabel: "Terc. colcheia", triplet: true },
  { ticks: 6, label: "Semicolcheia", shortLabel: "Semicolcheia" },
  { ticks: 4, label: "Tercina de semicolcheia", shortLabel: "Terc. semicolcheia", triplet: true },
  { ticks: 3, label: "Fusa", shortLabel: "Fusa" },
];

export function timbauStaffDurationLabel(durationTicks: number): string {
  return TIMBAU_STAFF_DURATIONS.find((item) => item.ticks === durationTicks)?.label
    ?? `${durationTicks} ticks`;
}

/** Normaliza a pauta do Timbau: ordena, valida som/duração, corta no
 *  fim da pauta (maxTicks; padrão 16 compassos) e remove
 *  sobreposições (a primeira figura vence). */
export function normalizeTimbauStaff(value: unknown, maxTicks = TICKS_PER_BAR * 16): TimbauStaffNote[] {
  const limit = Math.max(TICKS_PER_BAR, Math.min(TICKS_PER_BAR * 16, Math.round(maxTicks) || TICKS_PER_BAR));
  if (!Array.isArray(value)) return [];
  const allowedDurations = new Set(TIMBAU_STAFF_DURATIONS.map((item) => item.ticks));
  const candidates = value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Partial<TimbauStaffNote>;
    const tick = typeof item.tick === "number" && Number.isFinite(item.tick) ? Math.round(item.tick) : -1;
    const durationTicks = typeof item.durationTicks === "number" && Number.isFinite(item.durationTicks)
      ? Math.round(item.durationTicks)
      : 0;
    const sound = item.sound === "open" || item.sound === "slap" || item.sound === "grave" || item.sound === "rest"
      ? item.sound
      : null;
    if (!sound || tick < 0 || tick >= limit || !allowedDurations.has(durationTicks) || tick + durationTicks > limit) return [];
    return [{
      tick,
      durationTicks,
      sound,
      triplet: item.triplet === true || [4, 8, 16, 32].includes(durationTicks),
      dynamic: typeof item.dynamic === "number" && Number.isFinite(item.dynamic)
        ? Math.min(5, Math.max(1, Math.round(item.dynamic)))
        : 3,
      tieStart: sound !== "rest" && item.tieStart === true,
      tieStop: sound !== "rest" && item.tieStop === true,
    } satisfies TimbauStaffNote];
  }).sort((a, b) => a.tick - b.tick);
  const out: TimbauStaffNote[] = [];
  let coveredUntil = 0;
  for (const note of candidates) {
    if (note.tick < coveredUntil) continue;
    out.push(note);
    coveredUntil = note.tick + note.durationTicks;
  }
  const trimmed = out.slice(0, TICKS_PER_BAR * 16);
  // Ligadura só vale entre notas encostadas do mesmo som.
  return trimmed.map((note, index) => {
    const previous = trimmed[index - 1];
    const next = trimmed[index + 1];
    return {
      ...note,
      tieStart: Boolean(note.tieStart && next && next.tick === note.tick + note.durationTicks && next.sound === note.sound && next.tieStop),
      tieStop: Boolean(note.tieStop && previous && previous.tick + previous.durationTicks === note.tick && previous.sound === note.sound && previous.tieStart),
    };
  });
}

/** A pauta do Timbau tem algo escrito (nota ou pausa explícita)? */
export function hasTimbauStaff(composition: Pick<InstrumentComposition, "timbauStaff"> | null | undefined): boolean {
  return Boolean(composition?.timbauStaff?.length);
}

/** A pauta genérica/melódica tem algo escrito (nota em qualquer
 *  pauta ou pausa explícita)? Com algo escrito, quem soa no play é
 *  a pauta — a grade do instrumento fica muda para não dobrar, como
 *  já valia para a pauta própria do Timbau. Pauta vazia: soa a grade. */
export function hasWrittenStaff(
  composition: Pick<InstrumentComposition, "notes" | "bassNotes" | "notationMarks"> | null | undefined,
): boolean {
  if (!composition) return false;
  return Boolean(
    composition.notes?.some((note) => note?.trim())
    || composition.bassNotes?.some((note) => note?.trim())
    || (composition.notationMarks ?? []).some((mark) => mark.kind === "rest"),
  );
}

/** Compassos escritos na pauta do Timbau (1–16), contando notas que
 *  passam do valor guardado para nada sumir na normalização. */
export function timbauStaffBars(composition: Pick<InstrumentComposition, "timbauStaff" | "timbauStaffBars"> | null | undefined): number {
  const notes = composition?.timbauStaff ?? [];
  const noteBars = notes.reduce((max, note) => Math.max(max, Math.ceil((note.tick + note.durationTicks) / TICKS_PER_BAR)), 1);
  const stored = typeof composition?.timbauStaffBars === "number" && Number.isFinite(composition.timbauStaffBars)
    ? Math.round(composition.timbauStaffBars) : 1;
  return Math.min(16, Math.max(1, stored, noteBars));
}
export function timbauStaffTicks(composition: Pick<InstrumentComposition, "timbauStaff" | "timbauStaffBars"> | null | undefined): number {
  return timbauStaffBars(composition) * TICKS_PER_BAR;
}

/** Ataques sonoros da pauta (pausas fora), em ticks desde o início dela. */
export function timbauStaffAttackTicks(notes: readonly TimbauStaffNote[]): number[] {
  return normalizeTimbauStaff(notes)
    .filter((note) => note.sound !== "rest" && !note.tieStop)
    .map((note) => note.tick);
}

/** Converte as células coloridas da grade (16, 32 ou 64 em 16;
 *  32, 64 ou 128 em 32) para a pauta, fiel às figuras: fusa = fusa
 *  (só em 32); simples = semicolcheia; duplo = duas colcheias;
 *  tercina cheia/variante = 3 figuras de tercina de semicolcheia,
 *  com pausa explícita nas posições que não soam. `startTick`
 *  coloca o trecho no lugar certo da pauta inteira. */
export function timbauStaffFromGridCells(cells: readonly number[], startTick = 0, ticksPerCell = TICKS_PER_STEP): TimbauStaffNote[] {
  const subdivision = ticksPerCell === 3 ? 32 as const : 16 as const;
  const normalized = normalizeTimbauCells([...cells], subdivision);
  const notes: TimbauStaffNote[] = [];
  // Acento no início de cada tempo (4 células em 16, 8 em 32).
  const beatCells = ticksPerCell === 3 ? 8 : 4;
  normalized.forEach((event, index) => {
    if (!isValidTimbauEvent(event)) return;
    const sound = timbauEventSound(event).id;
    const pattern = timbauEventPattern(event);
    const noteStartTick = startTick + index * ticksPerCell;
    if (pattern.kind === "fusa") {
      // Fusa (só em 32): 3 ticks, metade de um passo.
      notes.push({ tick: noteStartTick, durationTicks: 3, sound, dynamic: index % beatCells === 0 ? 4 : 3 });
    } else if (pattern.kind === "simple") {
      notes.push({ tick: noteStartTick, durationTicks: 6, sound, dynamic: index % beatCells === 0 ? 4 : 3 });
    } else if (pattern.kind === "double") {
      notes.push({ tick: noteStartTick, durationTicks: 12, sound, dynamic: 3 });
      notes.push({ tick: noteStartTick + 12, durationTicks: 12, sound, dynamic: 3 });
    } else {
      pattern.positions.forEach((sounds, position) => {
        notes.push({
          tick: noteStartTick + position * 4,
          durationTicks: 4,
          sound: sounds ? sound : "rest",
          triplet: true,
          dynamic: 3,
        });
      });
    }
  });
  return normalizeTimbauStaff(notes, startTick + normalized.length * ticksPerCell);
}

/** Um compasso da pauta genérica de percussão traduzido da grade
 *  (só leitura): um toque por célula, na linha do meio (C4 = som
 *  natural do instrumento), com a duração da figura — mesmo desenho
 *  do "Transpor pra pauta" do editor. A tercina tem 3 ataques em 2
 *  passos e a pauta genérica só guarda 1 nota por passo: as 2
 *  cabeças cobrem os 2 passos e o colchete 3 marca a tercina. Em
 *  32 o compasso tem 32 células (fusa) e o arrasto ocupa 4. */
export function genericPercussionBarFromGrid(
  voice: Voice,
  slot: SoundSlot,
  barStart: number,
  subdivision: Subdivision = 16,
): {
  notes: string[];
  durations: number[];
  dynamics: number[];
  marks: NotationMark[];
} {
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const notes = Array(cellsPerBar).fill("");
  const durations = Array(cellsPerBar).fill(1);
  const dynamics = Array(cellsPerBar).fill(3);
  const marks: NotationMark[] = [];
  const hasGuiraEvents = Array.isArray(slot.guiraEvents) && slot.guiraEvents.length >= TICKS_PER_BAR;
  for (let step = 0; step < cellsPerBar; step++) {
    const index = barStart + step;
    const addTripletMark = () => {
      // No último passo a tercina não cabe e vira seco, como no
      // Timbau (a figura que não cabe vira o toque simples).
      if (step > cellsPerBar - 2) return;
      if (!notes[step + 1]) notes[step + 1] = "C4";
      marks.push({
        id: `grid-triplet-${step}`,
        kind: "triplet",
        value: "triplet",
        tick: step * ticksPerCell,
        durationTicks: TICKS_PER_STEP * 2,
      });
    };
    if (voice === "guira") {
      if (hasGuiraEvents) {
        const event = slot.guiraEvents?.[index * ticksPerCell] ?? 0;
        // Arrasto e tercina ocupam 2 passos em 16 (2 células) e 4
        // células em 32: as células seguintes são continuação, sem
        // som próprio — igual à grade.
        const spanCells = ticksPerCell === 3 ? 4 : 2;
        let continuation = false;
        for (let back = 1; back < spanCells && index - back >= 0; back++) {
          const prev = slot.guiraEvents?.[(index - back) * ticksPerCell] ?? 0;
          if (prev === 2 || prev === 3) { continuation = true; break; }
          if (prev === 1) break; // seco começa figura nova: não é continuação
        }
        if (continuation) continue;
        if (event === 1) {
          notes[step] = "C4";
        } else if (event === 2) {
          notes[step] = "C4";
          durations[step] = spanCells;
        } else if (event === 3) {
          notes[step] = "C4";
          addTripletMark();
        }
        continue;
      }
      // Sem guiraEvents (estudo antigo): o pattern guarda o toque
      // (1 seco, 2 arrasto, 3 tercina), como no painel do admin.
      const coded = slot.pattern?.[index] ?? 0;
      if (coded === 1) {
        notes[step] = "C4";
      } else if (coded === 2) {
        notes[step] = "C4";
        durations[step] = ticksPerCell === 3 ? 4 : 2;
      } else if (coded === 3) {
        notes[step] = "C4";
        addTripletMark();
      }
      continue;
    }
    const value = slot.pattern?.[index] === 2 ? 2 : slot.pattern?.[index] === 1 ? 1 : 0;
    const scrape = slot.scrapeSteps?.[index] ?? 0;
    if (scrape === 3) {
      // Tercina (3 secos em 2 passos) vinda dos estudos antigos.
      notes[step] = "C4";
      addTripletMark();
      continue;
    }
    if (value <= 0 && scrape <= 0) continue;
    notes[step] = "C4";
    durations[step] = scrape > 0 ? 2 : 1;
    dynamics[step] = value === 2 ? 4 : 3;
  }
  return { notes, durations, dynamics, marks };
}

export type GridStaffTranslation = {
  /** Pauta derivada (cópia; o estudo original não é tocado). */
  composition: InstrumentComposition;
  /** Um compasso transcrito por compasso do estudo (1 item por
   *  compasso): o naipe mais longo mostra todos os seus compassos e
   *  os mais curtos repetem o padrão por escrito até o maior tempo —
   *  porque sonoramente eles repetem. A pauta genérica guarda 1
   *  compasso repetindo, então cada item é uma composição de 1
   *  compasso; o Timbau guarda a pauta inteira numa só composição. */
  bars: InstrumentComposition[];
  /** Todos os compassos transcritos são iguais entre si? */
  barsRepeat: boolean;
};

/** Pauta (só para mostrar) traduzida da grade de batidas de um
 *  naipe. Quando o estudo já tem pauta escrita, devolve null e quem
 *  chama mostra a pauta original; quando o estudo é só ritmo,
 *  devolve a pauta traduzida. Vozes melódicas sem pauta escrita não
 *  têm altura na grade para transcrever e devolvem null. O play não
 *  muda: continua vindo da grade original. `targetBars` é o tamanho
 *  do estudo em compassos (o maior tempo entre os naipes): o naipe
 *  mais longo mostra todos os seus compassos e os mais curtos têm o
 *  padrão repetido por escrito até lá — porque sonoramente eles
 *  repetem. Sem ele, usa só o tamanho do próprio naipe. */
export function staffCompositionFromBeatGrid(track: {
  voice: Voice;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
  beatSteps: number;
  subdivision?: Subdivision;
}, targetBars?: number): GridStaffTranslation | null {
  if (!PERCUSSION_VOICES.has(track.voice)) return null;
  if (track.voice === "timbau" ? hasTimbauStaff(track.composition) : hasWrittenStaff(track.composition)) return null;
  const slot = track.soundSlots[0];
  if (!slot) return null;
  const subdivision = trackSubdivision(track);
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const totalSteps = beatStepsForLength(slot.pattern.length);
  const trackBars = Math.max(1, totalSteps / cellsPerBar);
  const bars = Math.max(trackBars, targetBars ?? trackBars);
  if (track.voice === "timbau") {
    const cells = Array.from({ length: bars * cellsPerBar }, (_, index) => timbauCellEvent(slot, index % totalSteps, ticksPerCell));
    if (!cells.some((event) => event > 0)) return null;
    const composition = normalizeComposition({
      ...track.composition,
      notes: Array(16).fill(""),
      durations: Array(16).fill(1),
      timbauStaff: timbauStaffFromGridCells(cells, 0, ticksPerCell),
      timbauStaffBars: bars,
      trebleClef: "percussion",
    });
    const barsRepeat = Array.from({ length: totalSteps }, (_, index) => timbauCellEvent(slot, index, ticksPerCell))
      .every((event, index, own) => event === own[index % cellsPerBar]);
    return { composition, bars: [composition], barsRepeat };
  }
  const signature = (bar: { notes: string[]; durations: number[]; dynamics: number[]; marks: NotationMark[] }) =>
    JSON.stringify([bar.notes, bar.durations, bar.dynamics, bar.marks.map((mark) => [mark.tick, mark.durationTicks])]);
  const barCompositions: InstrumentComposition[] = [];
  let barsRepeat = true;
  let firstSignature = "";
  for (let barIndex = 0; barIndex < bars; barIndex++) {
    const bar = genericPercussionBarFromGrid(track.voice, slot, (barIndex % trackBars) * cellsPerBar, subdivision);
    const barSignature = signature(bar);
    if (barIndex === 0) firstSignature = barSignature;
    else if (barSignature !== firstSignature) barsRepeat = false;
    barCompositions.push(normalizeComposition({
      ...track.composition,
      notes: bar.notes,
      durations: bar.durations,
      dynamics: bar.dynamics,
      notationMarks: [...(barIndex === 0 ? (track.composition.notationMarks ?? []) : []), ...bar.marks],
      trebleClef: "percussion",
    }));
  }
  if (!barCompositions[0].notes.some((note) => note)) return null;
  return { composition: barCompositions[0], bars: barCompositions, barsRepeat };
}

/** Duração que soa de uma nota da pauta, somando a cadeia de
 *  ligaduras (notas seguintes do mesmo som, encostadas e com
 *  tieStop). Nota com tieStop não ataca: quem soa é a primeira. */
export function timbauStaffSoundingDurationTicks(
  notes: readonly TimbauStaffNote[],
  note: TimbauStaffNote,
): number {
  const sorted = normalizeTimbauStaff(notes);
  let total = note.durationTicks;
  let end = note.tick + note.durationTicks;
  let current = note;
  while (current.tieStart) {
    const next = sorted.find((item) => item.tick === end && item.sound === note.sound && item.tieStop);
    if (!next) break;
    total += next.durationTicks;
    end += next.durationTicks;
    current = next;
  }
  return total;
}

/** Conversão inversa (pauta → grade): devolve as células do trecho
 *  (16, 32 ou 64 passos a partir de `startTick`) quando a notação
 *  cabe nas figuras da grade (fusa, simples, duplo de duas colcheias
 *  e tercinas com pausas — a fusa só em 32, a tercina só em 16) e
 *  lista as notas que a grade não representa
 *  (valores longos, ligaduras, sons misturados numa tercina,
 *  posições fora das figuras e notas que cruzam a borda do trecho).
 *  Quem chama preserva as não representadas na pauta e avisa na
 *  tela — nada some em silêncio. */
export function timbauGridCellsFromStaff(
  notes: readonly TimbauStaffNote[],
  totalSteps: BeatSteps = 16,
  startTick = 0,
  subdivision: Subdivision = 16,
): {
  cells: number[];
  unrepresented: TimbauStaffNote[];
} {
  const ticksPerCell = ticksPerCellFor(subdivision);
  const endTick = startTick + totalSteps * ticksPerCell;
  const sorted = normalizeTimbauStaff(notes, Math.max(endTick, TICKS_PER_BAR));
  const cells = Array(totalSteps).fill(0);
  const unrepresented: TimbauStaffNote[] = [];
  const used = new Set<TimbauStaffNote>();
  const soundIndex = (sound: TimbauStaffSound) => TIMBAU_SOUNDS.findIndex((item) => item.id === sound);
  for (const note of sorted) {
    if (used.has(note)) continue;
    const noteEnd = note.tick + note.durationTicks;
    if (noteEnd <= startTick || note.tick >= endTick) continue;
    // Cruzando a borda do trecho (ou ligadura que cruza): a grade não
    // representa; a nota fica preservada na pauta.
    if (note.tick < startTick || noteEnd > endTick) {
      if (note.sound !== "rest") unrepresented.push(note);
      continue;
    }
    const rel = note.tick - startTick;
    if (note.sound === "rest" && !(note.durationTicks === 4 && note.triplet)) {
      // Pausa fora de tercina é só silêncio na grade: representada.
      if (note.durationTicks !== 4) continue;
    }
    // Tercina: grupo de 3 figuras de 4 ticks encostadas a partir de
    // um passo par (início de 2 passos). Só em 16: em 32 os ataques
    // de 4 ticks não alinham com as células de fusa de 3 ticks e a
    // tercina fica preservada na pauta.
    if (subdivision === 16 && note.durationTicks === 4 && note.triplet && rel % 12 === 0) {
      const group = [0, 4, 8].map((offset) => sorted.find((item) => item.tick === note.tick + offset && item.durationTicks === 4 && item.triplet));
      if (group.every(Boolean)) {
        const sounds = group.map((item) => item!.sound);
        const sounding = sounds.filter((sound) => sound !== "rest");
        const sameSound = sounding.every((sound) => sound === sounding[0]);
        if (sameSound && sounding.length > 0) {
          const positions = sounds.map((sound) => sound !== "rest");
          const pattern = TIMBAU_PATTERNS.find((item) => item.positions.length === 3
            && item.positions.every((value, index) => value === positions[index]));
          if (pattern) {
            cells[rel / TICKS_PER_STEP] = pattern.base + soundIndex(sounding[0]);
            group.forEach((item) => used.add(item!));
            continue;
          }
        }
      }
    }
    // Duplo: duas colcheias do mesmo som ocupando um tempo inteiro.
    if (note.sound !== "rest" && note.durationTicks === 12 && rel % 24 === 0 && !note.tieStart && !note.tieStop) {
      const second = sorted.find((item) => item.tick === note.tick + 12 && item.durationTicks === 12 && item.sound === note.sound && !item.tieStart && !item.tieStop);
      if (second) {
        cells[rel / ticksPerCell] = timbauEventFor(soundIndex(note.sound), "double");
        used.add(note);
        used.add(second);
        continue;
      }
    }
    // Simples: semicolcheia no início de um passo.
    if (note.sound !== "rest" && note.durationTicks === 6 && rel % 6 === 0 && !note.tieStart && !note.tieStop) {
      cells[rel / ticksPerCell] = timbauEventFor(soundIndex(note.sound), "simple");
      used.add(note);
      continue;
    }
    // Fusa (3 ticks): em 32 vira a figura de fusa na célula (rel %
    // 3 === 0); em 16 a grade não representa meio passo e a nota
    // fica preservada na pauta.
    if (note.sound !== "rest" && note.durationTicks === 3) {
      if (subdivision === 32 && rel % 3 === 0 && !note.tieStart && !note.tieStop) {
        cells[rel / 3] = timbauEventFor(soundIndex(note.sound), "fusa");
        used.add(note);
        continue;
      }
      unrepresented.push(note);
      continue;
    }
    if (note.sound !== "rest") unrepresented.push(note);
  }
  return { cells: normalizeTimbauCells(cells, subdivision), unrepresented };
}

/** Nota da pauta genérica que a grade não representa: fica
 *  preservada na pauta e continua soando. */
export type GenericPreservedNote = {
  /** Célula no compasso (0–15 em 16; 0–31 em 32). */
  step: number;
  /** Tick na pauta (célula × ticks por célula: 6 em 16, 3 em 32). */
  tick: number;
  /** Duração escrita, em células. */
  durationSteps: number;
  /** Altura escrita (ex.: "C4"). */
  pitch: string;
  dynamic: number;
  /** Ligadura para a frente (`ties[step]`). */
  tie: boolean;
  /** O passo faz parte de uma tercina (marca `triplet` na pauta). */
  triplet: boolean;
  /** Tick da marca de tercina que cobre o passo, para recolocá-la na volta. */
  tripletTick?: number;
  /** Duração da marca de tercina, em ticks. */
  tripletDurationTicks?: number;
  /** Pentagrama da marca de tercina, quando houver. */
  tripletStaff?: NotationMark["staff"];
  /** Pentagrama da nota (só nas melódicas: a conversão é por
   *  pentagrama; na percussão genérica não há pentagrama). */
  staff?: "treble" | "bass";
  /** Técnica e alvo (ex.: bend) da nota escrita, para a volta não
   *  apagar a técnica de uma nota preservada. */
  technique?: NoteTechnique;
  techniqueAmount?: number;
  /** Motivo: `long` (duração ≥ 3 células), `tie` (ligadura), `triplet`
   *  (tercina), `edge` (a figura de 2 passos não cabe no fim do
   *  trecho), `covered` (o passo é continuação da nota anterior
   *  de 2 passos) ou `noFigure` (a grade não tem figura para essa
   *  duração — Guira de 2 células em 32: nem seco de 1 nem arrasto
   *  de 4). */
  reason: "long" | "tie" | "triplet" | "edge" | "covered" | "noFigure";
};

/** Nota preservada num trecho carregado na grade: pauta do Timbau
 *  ou pauta genérica. */
export type PreservedStaffNote =
  | { kind: "timbau"; note: TimbauStaffNote }
  | { kind: "generic"; note: GenericPreservedNote };

/** Tick de uma nota preservada (para chaves e ordenação). */
export function preservedNoteTick(note: PreservedStaffNote): number {
  return note.note.tick;
}

/** A célula é a continuação de uma nota de 2 passos numa voz de
 *  percussão genérica (não guira/timbau): o passo anterior tem toque
 *  com `scrapeSteps` > 0. A continuação não tem som próprio e não
 *  começa outro toque. */
export function isGenericPercussionContinuation(slot: SoundSlot, index: number): boolean {
  if (index <= 0) return false;
  return (slot.pattern[index - 1] ?? 0) > 0 && (slot.scrapeSteps?.[index - 1] ?? 0) > 0;
}

/** Passos (1-based, no trecho) dos compassos 2+ da grade que diferem
 *  do 1º compasso (toque e `scrapeSteps`). A pauta genérica repete um
 *  só compasso, então esses passos não cabem nela. A continuação de
 *  uma nota de 2 passos que atravessa a virada do compasso não conta
 *  como diferença. */
export function gridLaterBarsDifferingSteps(slot: SoundSlot, totalSteps: BeatSteps, subdivision: Subdivision = 16): number[] {
  const differing: number[] = [];
  const cellsPerBar = cellsPerBarFor(subdivision);
  if (totalSteps <= cellsPerBar) return differing;
  for (let index = cellsPerBar; index < totalSteps; index++) {
    const step = index % cellsPerBar;
    if (step === 0) {
      const prevPattern = slot.pattern[index - 1] ?? 0;
      const prevScrape = slot.scrapeSteps?.[index - 1] ?? 0;
      if (prevPattern > 0 && prevScrape > 0) continue;
    }
    if ((slot.pattern[index] ?? 0) !== (slot.pattern[step] ?? 0)
      || (slot.scrapeSteps?.[index] ?? 0) !== (slot.scrapeSteps?.[step] ?? 0)) {
      differing.push(index + 1);
    }
  }
  return differing;
}

/** Dois estados de célula da grade são o mesmo toque? Na Guira o
 *  `pattern` guarda 1 (edição ao vivo) ou o tipo do toque 1/2/3
 *  (salvo e recarregado); o que vale é ter toque + `scrapeSteps`.
 *  Nas demais vozes vale o valor exato. */
export function sameGridCell(voice: Voice, aPattern: number, aScrape: number, bPattern: number, bScrape: number): boolean {
  if (voice === "guira") return (aPattern > 0) === (bPattern > 0) && aScrape === bScrape;
  return aPattern === bPattern && aScrape === bScrape;
}

/** Conversão inversa (pauta genérica → grade) para percussão
 *  genérica e Guira: espelho de `timbauGridCellsFromStaff`, com a
 *  régua atual (96 ticks por compasso) e a pauta de 1 compasso
 *  repetindo — o trecho é sempre o compasso, repetido até
 *  `totalSteps` (16/32/64 em 16; 32/64/128 em 32). Devolve o padrão
 *  da grade e, na Guira, os eventos/durações escritos diretamente
 *  (seco 1, arrasto 2, tercina 3, como em
 *  `genericPercussionBarFromGrid` ao contrário). Representa: nota de
 *  1 célula → toque (acento se dynamics ≥ 4); nota de 2 células →
 *  toque + `scrapeSteps` (1 na genérica, 2 na Guira); tercina limpa
 *  da Guira em 16 (marca `triplet` de 2 passos + 2 notas de 1 passo,
 *  sem ligadura) → código 3. Em 32 a tercina não alinha com as
 *  células de fusa e é preservada. O resto vai para
 *  `unrepresented` (durações ≥ 3, ligaduras, marcas de tercina, nota
 *  que cruza a borda do trecho e nota coberta pela continuação da
 *  anterior): quem chama preserva na pauta e avisa na tela — nada
 *  some em silêncio. */
export function genericStaffGridCellsFromStaff(
  composition: Pick<InstrumentComposition, "notes" | "durations" | "dynamics" | "ties" | "notationMarks">,
  voice: Voice,
  totalSteps: BeatSteps = 16,
  subdivision: Subdivision = 16,
): {
  pattern: number[];
  scrapeSteps: number[];
  guiraEvents: number[];
  guiraDurations: number[];
  unrepresented: GenericPreservedNote[];
} {
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const pattern = Array(totalSteps).fill(0);
  const scrapeSteps = Array(totalSteps).fill(0);
  const guiraEvents = Array(totalSteps * ticksPerCell).fill(0);
  const guiraDurations = Array(totalSteps * ticksPerCell).fill(0);
  const unrepresented: GenericPreservedNote[] = [];
  const isGuira = voice === "guira";
  const notes = composition.notes ?? [];
  const durations = composition.durations ?? [];
  const dynamics = composition.dynamics ?? [];
  const ties = composition.ties ?? [];
  const marks = composition.notationMarks ?? [];
  const tripletMarkCovering = (step: number): NotationMark | undefined =>
    marks.find((mark) => mark.kind === "triplet"
      && mark.tick <= step * ticksPerCell
      && step * ticksPerCell < mark.tick + (mark.durationTicks ?? TICKS_PER_STEP * 2));
  const represented = new Set<number>();
  const covered = new Set<number>();
  const preserve = (step: number, reason: GenericPreservedNote["reason"]) => {
    if (represented.has(step) || unrepresented.some((item) => item.step === step)) return;
    const mark = tripletMarkCovering(step);
    unrepresented.push({
      step,
      tick: step * ticksPerCell,
      durationSteps: Math.max(1, Math.round(durations[step] ?? 1)),
      pitch: notes[step]?.trim() || "C4",
      dynamic: dynamics[step] ?? 3,
      tie: ties[step] === true,
      triplet: mark !== undefined,
      ...(mark
        ? {
            tripletTick: mark.tick,
            tripletDurationTicks: mark.durationTicks ?? TICKS_PER_STEP * 2,
            ...(mark.staff ? { tripletStaff: mark.staff } : {}),
          }
        : {}),
      reason,
    });
  };
  for (let index = 0; index < totalSteps; index++) {
    const step = index % cellsPerBar;
    const note = notes[step]?.trim();
    if (covered.has(index)) {
      // Continuação de uma figura de 2 passos: sem som próprio. Se a
      // nota deste passo nunca foi representada (só acontece dentro do
      // compasso — nas repetições ela já apareceu), preserva.
      if (note && !represented.has(step)) preserve(step, "covered");
      continue;
    }
    if (!note) continue;
    const duration = Math.max(1, Math.round(durations[step] ?? 1));
    const mark = tripletMarkCovering(step);
    // Tercina limpa: marca de 2 passos + 2 notas de 1 passo, sem
    // ligadura, com os dois ataques dentro do compasso. Na Guira vira
    // o código 3 (3 secos em 2 passos); nas demais a grade não tem
    // figura de tercina e as notas são preservadas. Uma tercina que
    // começa no último passo cruza a virada do compasso e também é
    // preservada (a volta só escreve o 1º compasso).
    if (subdivision === 16 && mark && mark.tick === step * ticksPerCell && (mark.durationTicks ?? TICKS_PER_STEP * 2) === TICKS_PER_STEP * 2 && step <= cellsPerBar - 2) {
      const nextStep = step + 1;
      const nextNote = notes[nextStep]?.trim();
      const nextDuration = Math.max(1, Math.round(durations[nextStep] ?? 1));
      if (nextNote && nextDuration === 1 && duration === 1 && !ties[step] && !ties[nextStep] && index < totalSteps - 1) {
        if (isGuira) {
          pattern[index] = 1;
          scrapeSteps[index] = 3;
          guiraEvents[index * ticksPerCell] = 3;
          guiraDurations[index * ticksPerCell] = 0.5;
          covered.add(index + 1);
          represented.add(step);
          represented.add(nextStep);
          continue;
        }
        preserve(step, "triplet");
        continue;
      }
      preserve(step, "triplet");
      continue;
    }
    if (mark) {
      preserve(step, "triplet");
      continue;
    }
    if (ties[step]) {
      preserve(step, "tie");
      continue;
    }
    // Arrasto da Guira: 2 células em 16, 4 em 32 — a grade
    // representa o arrasto, então não é nota longa (as demais vozes
    // preservam durações de 3+ células, que a grade não escreve).
    const guiraDragCells = ticksPerCell === 3 ? 4 : 2;
    if (duration >= 3 && !(isGuira && duration === guiraDragCells)) {
      preserve(step, "long");
      continue;
    }
    // Guira em 32: 2 células (semicolcheia) não é seco (1 célula)
    // nem arrasto (4 células) — e na grade qualquer scrape vira
    // arrasto de 4 células, então a nota fica preservada e continua
    // soando em vez de dobrar de duração e engolir as vizinhas.
    if (isGuira && ticksPerCell === 3 && duration === 2) {
      preserve(step, "noFigure");
      continue;
    }
    if (duration === 2 || (isGuira && duration === guiraDragCells)) {
      // A figura precisa das células seguintes no trecho.
      if (index >= totalSteps - 1) {
        preserve(step, "edge");
        continue;
      }
      pattern[index] = dynamics[step] >= 4 ? 2 : 1;
      scrapeSteps[index] = isGuira ? 2 : 1;
      if (isGuira) {
        guiraEvents[index * ticksPerCell] = 2;
        guiraDurations[index * ticksPerCell] = 0.5;
      }
      for (let c = 1; c < (isGuira ? guiraDragCells : 2); c++) covered.add(index + c);
      represented.add(step);
      continue;
    }
    pattern[index] = dynamics[step] >= 4 ? 2 : 1;
    if (isGuira) {
      guiraEvents[index * ticksPerCell] = 1;
      guiraDurations[index * ticksPerCell] = ticksPerCell / 24;
    }
    represented.add(step);
  }
  return { pattern, scrapeSteps, guiraEvents, guiraDurations, unrepresented };
}

/** Pentagrama de uma voz melódica: a conversão pauta → grade opera
 *  por pentagrama (agudo `notes` e grave `bassNotes` separados) e o
 *  trecho precisa dizer qual. */
export type MelodicStaff = "treble" | "bass";

/** Altura de referência de um slot da grade: a altura do timbre
 *  configurado — a mesma que o ataque da grade toca no play
 *  (a prévia usa `frequencyToMidi(slot.synth.pitch)`). C4 em último
 *  caso. É o fallback para ataques novos da pauta melódica sem
 *  nenhuma nota escrita por perto: a grade não tem altura para
 *  inventar melodia, então a nota nova soa na altura que a grade já
 *  tocava. */
export function slotReferencePitch(slot: SoundSlot | null | undefined): string {
  const pitch = slot?.synth?.pitch;
  if (typeof pitch === "number" && Number.isFinite(pitch) && pitch > 0) {
    return midiToNoteName(frequencyToMidi(pitch));
  }
  return "C4";
}

/** Altura da nota escrita mais próxima do passo, no mesmo
 *  pentagrama (desempate: a nota anterior, a mais recente que já
 *  soou). Sem nota escrita, volta o fallback. */
export function nearestStaffPitch(
  notes: (string | undefined | null)[],
  step: number,
  fallbackPitch: string,
): string {
  let best = -1;
  let bestDistance = Infinity;
  for (let index = 0; index < notes.length; index++) {
    if (!notes[index]?.trim()) continue;
    const distance = Math.abs(index - step);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best >= 0 ? (notes[best] as string) : fallbackPitch;
}

/** Barra melódica a partir da grade (só o ritmo): cada ataque vira
 *  uma nota na altura de referência do naipe, duração 1 ou 2
 *  (`scrapeSteps` > 0) e dinâmica 4 no acento. Usado só para
 *  materializar um pentagrama vazio antes de enviar à grade — como
 *  a percussão genérica já faz com o C4 — para a volta não apagar o
 *  que está fora do trecho e os toques soarem durante a edição. */
export function melodicBarFromGrid(
  slot: SoundSlot,
  pitch: string,
  subdivision: Subdivision = 16,
): { notes: string[]; durations: number[]; dynamics: number[] } {
  const cellsPerBar = cellsPerBarFor(subdivision);
  const notes = Array(cellsPerBar).fill("");
  const durations = Array(cellsPerBar).fill(1);
  const dynamics = Array(cellsPerBar).fill(3);
  for (let step = 0; step < cellsPerBar; step++) {
    const value = slot.pattern?.[step] ?? 0;
    if (value <= 0) continue;
    notes[step] = pitch;
    durations[step] = (slot.scrapeSteps?.[step] ?? 0) > 0 ? 2 : 1;
    dynamics[step] = value === 2 ? 4 : 3;
  }
  return { notes, durations, dynamics };
}

/** Conversão inversa (pauta melódica → grade) para um pentagrama:
 *  espelho de `genericStaffGridCellsFromStaff`, sem Guira e sem
 *  altura — SÓ O RITMO vai para a grade (ataques e acentos por
 *  célula); a altura NÃO vai para a grade e fica preservada na pauta,
 *  que continua sendo a fonte do som e a editora de alturas.
 *  Representa: nota de 1 célula → toque (acento se dynamics ≥ 4);
 *  nota de 2 células → toque + `scrapeSteps` 1. O resto vai para
 *  `unrepresented` (durações ≥ 3, ligaduras, marcas de tercina, nota
 *  que cruza a borda do trecho e nota coberta pela continuação da
 *  anterior): quem chama preserva na pauta e avisa na tela — nada
 *  some em silêncio. Acordes (`chords`, `chordVoicings`) e
 *  `guitarBase` ficam fora da conversão (outra camada). Marcas de
 *  tercina só valem para o pentagrama delas (`mark.staff`); sem
 *  pentagrama definido, valem para os dois — como a pauta as
 *  desenha. */
export function melodicStaffGridCellsFromStaff(
  composition: Pick<InstrumentComposition, "notes" | "bassNotes" | "durations" | "bassDurations" | "dynamics" | "bassDynamics" | "ties" | "bassTies" | "techniques" | "bassTechniques" | "techniqueAmounts" | "bassTechniqueAmounts" | "notationMarks">,
  staff: MelodicStaff,
  totalSteps: BeatSteps = 16,
  subdivision: Subdivision = 16,
): {
  pattern: number[];
  scrapeSteps: number[];
  unrepresented: GenericPreservedNote[];
} {
  const cellsPerBar = cellsPerBarFor(subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const pattern = Array(totalSteps).fill(0);
  const scrapeSteps = Array(totalSteps).fill(0);
  const unrepresented: GenericPreservedNote[] = [];
  const inBass = staff === "bass";
  const notes = (inBass ? composition.bassNotes : composition.notes) ?? [];
  const durations = (inBass ? composition.bassDurations : composition.durations) ?? [];
  const dynamics = (inBass ? composition.bassDynamics : composition.dynamics) ?? [];
  const ties = (inBass ? composition.bassTies : composition.ties) ?? [];
  const techniques = (inBass ? composition.bassTechniques : composition.techniques) ?? [];
  const techniqueAmounts = (inBass ? composition.bassTechniqueAmounts : composition.techniqueAmounts) ?? [];
  const marks = composition.notationMarks ?? [];
  const tripletMarkCovering = (step: number): NotationMark | undefined =>
    marks.find((mark) => mark.kind === "triplet"
      && (mark.staff === undefined || mark.staff === staff)
      && mark.tick <= step * ticksPerCell
      && step * ticksPerCell < mark.tick + (mark.durationTicks ?? TICKS_PER_STEP * 2));
  const represented = new Set<number>();
  const covered = new Set<number>();
  const preserve = (step: number, reason: GenericPreservedNote["reason"]) => {
    if (represented.has(step) || unrepresented.some((item) => item.step === step)) return;
    const mark = tripletMarkCovering(step);
    unrepresented.push({
      step,
      tick: step * ticksPerCell,
      durationSteps: Math.max(1, Math.round(durations[step] ?? 1)),
      pitch: notes[step]?.trim() || "C4",
      dynamic: dynamics[step] ?? 3,
      tie: ties[step] === true,
      triplet: mark !== undefined,
      ...(mark
        ? {
            tripletTick: mark.tick,
            tripletDurationTicks: mark.durationTicks ?? TICKS_PER_STEP * 2,
            ...(mark.staff ? { tripletStaff: mark.staff } : {}),
          }
        : {}),
      staff,
      technique: techniques[step] ?? "none",
      techniqueAmount: techniqueAmounts[step] ?? 1,
      reason,
    });
  };
  for (let index = 0; index < totalSteps; index++) {
    const step = index % cellsPerBar;
    const note = notes[step]?.trim();
    if (covered.has(index)) {
      // Continuação de uma figura de 2 passos: sem som próprio. Se a
      // nota deste passo nunca foi representada (só acontece dentro do
      // compasso — nas repetições ela já apareceu), preserva.
      if (note && !represented.has(step)) preserve(step, "covered");
      continue;
    }
    if (!note) continue;
    const duration = Math.max(1, Math.round(durations[step] ?? 1));
    const mark = tripletMarkCovering(step);
    // A grade melódica não tem figura de tercina: qualquer nota sob
    // marca de tercina é preservada (a pauta continua soando).
    if (mark) {
      preserve(step, "triplet");
      continue;
    }
    if (ties[step]) {
      preserve(step, "tie");
      continue;
    }
    if (duration >= 3) {
      preserve(step, "long");
      continue;
    }
    if (duration === 2) {
      // A figura de 2 passos precisa do passo seguinte no trecho.
      if (index >= totalSteps - 1) {
        preserve(step, "edge");
        continue;
      }
      pattern[index] = dynamics[step] >= 4 ? 2 : 1;
      scrapeSteps[index] = 1;
      covered.add(index + 1);
      represented.add(step);
      continue;
    }
    pattern[index] = dynamics[step] >= 4 ? 2 : 1;
    represented.add(step);
  }
  return { pattern, scrapeSteps, unrepresented };
}

/** Pauta antiga de percussão (notas C4 por passo) lida como open,
 *  só para exibição/migração manual; não ativa a pauta sozinha. */
export function timbauStaffFromLegacyComposition(
  composition: Pick<InstrumentComposition, "notes" | "durations" | "dynamics">,
): TimbauStaffNote[] {
  const notes: TimbauStaffNote[] = [];
  composition.notes.forEach((note, index) => {
    if (!note?.trim()) return;
    const durationTicks = Math.min(TICKS_PER_BAR - index * TICKS_PER_STEP, Math.max(TICKS_PER_STEP, Math.round(composition.durations[index] ?? 1) * TICKS_PER_STEP));
    const snapped = TIMBAU_STAFF_DURATIONS
      .filter((item) => item.ticks <= TICKS_PER_BAR - index * TICKS_PER_STEP)
      .sort((a, b) => Math.abs(a.ticks - durationTicks) - Math.abs(b.ticks - durationTicks))[0];
    if (!snapped) return;
    notes.push({
      tick: index * TICKS_PER_STEP,
      durationTicks: snapped.ticks,
      sound: "open",
      triplet: snapped.triplet,
      dynamic: composition.dynamics[index] ?? 3,
    });
  });
  return normalizeTimbauStaff(notes, TICKS_PER_BAR);
}

/** Padrões do painel do Timbau, na ordem de exibição. `base` é o
 *  código do open; slap = base + 1 e grave = base + 2. `positions`
 *  marca quais posições da figura soam (tercina: 3 posições) e
 *  `spanSteps` é a ocupação na grade: simples 1,
 *  tercinas 2 e duplo 4 (um tempo inteiro). */
export const TIMBAU_PATTERNS: {
  kind: TimbauPatternKind;
  label: string;
  shortLabel: string;
  base: number;
  attacks: number[];
  positions: boolean[];
  spanSteps: number;
}[] = [
  { kind: "simple", label: "Simples", shortLabel: "Simples", base: 1, attacks: [0], positions: [true], spanSteps: 1 },
  { kind: "double", label: "Duplo", shortLabel: "Duplo", base: 7, attacks: [0, 12], positions: [true, true], spanSteps: 4 },
  { kind: "triplet", label: "Tercina cheia", shortLabel: "Tercina", base: 4, attacks: [0, 4, 8], positions: [true, true, true], spanSteps: 2 },
  { kind: "triplet-rest-1", label: "Tercina com pausa na 1ª nota", shortLabel: "Pausa na 1ª", base: 10, attacks: [4, 8], positions: [false, true, true], spanSteps: 2 },
  { kind: "triplet-rest-2", label: "Tercina com pausa na 2ª nota", shortLabel: "Pausa na 2ª", base: 13, attacks: [0, 8], positions: [true, false, true], spanSteps: 2 },
  { kind: "triplet-rest-3", label: "Tercina com pausa na 3ª nota", shortLabel: "Pausa na 3ª", base: 16, attacks: [0, 4], positions: [true, true, false], spanSteps: 2 },
  { kind: "triplet-only-1", label: "Tercina só com a 1ª nota", shortLabel: "Só a 1ª", base: 19, attacks: [0], positions: [true, false, false], spanSteps: 2 },
  { kind: "triplet-only-2", label: "Tercina só com a 2ª nota", shortLabel: "Só a 2ª", base: 22, attacks: [4], positions: [false, true, false], spanSteps: 2 },
  { kind: "triplet-only-3", label: "Tercina só com a 3ª nota", shortLabel: "Só a 3ª", base: 25, attacks: [8], positions: [false, false, true], spanSteps: 2 },
  // Fusa (só na grade em 32): 1 célula, 3 ticks, metade de um passo.
  { kind: "fusa", label: "Fusa", shortLabel: "Fusa", base: 28, attacks: [0], positions: [true], spanSteps: 0.5 },
];

export function isValidTimbauEvent(event: number): boolean {
  return Number.isInteger(event) && event >= 1 && event <= TIMBAU_MAX_EVENT;
}
/** Índice do som (0 open, 1 slap, 2 grave) de um evento. */
export function timbauEventSoundIndex(event: number): number {
  return isValidTimbauEvent(event) ? (event - 1) % 3 : 0;
}
export function timbauEventSound(event: number): (typeof TIMBAU_SOUNDS)[number] {
  return TIMBAU_SOUNDS[timbauEventSoundIndex(event)];
}
/** Padrão (simples, duplo, tercina e variantes) de um evento. */
export function timbauEventPattern(event: number): (typeof TIMBAU_PATTERNS)[number] {
  return TIMBAU_PATTERNS.find((pattern) => event >= pattern.base && event <= pattern.base + 2) ?? TIMBAU_PATTERNS[0];
}
export function timbauEventPatternKind(event: number): TimbauPatternKind {
  return timbauEventPattern(event).kind;
}
/** Código do evento de um som (0 open, 1 slap, 2 grave) num padrão. */
export function timbauEventFor(soundIndex: number, kind: TimbauPatternKind): number {
  const pattern = TIMBAU_PATTERNS.find((item) => item.kind === kind) ?? TIMBAU_PATTERNS[0];
  return pattern.base + Math.min(2, Math.max(0, soundIndex));
}
/** Ticks dos ataques dentro da figura (1 tick = 1/6 de passo). */
export function timbauEventAttackTicks(event: number): number[] {
  return isValidTimbauEvent(event) ? [...timbauEventPattern(event).attacks] : [];
}
/** Quantos passos a figura ocupa (fusa 0,5; simples 1, tercina 2, duplo 4). */
export function timbauEventSpanSteps(event: number): number {
  return isValidTimbauEvent(event) ? timbauEventPattern(event).spanSteps : 0;
}
/** Duração da figura em tempos de compasso (1 passo = 0,25). */
export function timbauEventDurationBeats(event: number): number {
  return timbauEventSpanSteps(event) / 4;
}
/** A figura cabe começando nesta célula, numa grade de `totalSteps`
 *  células? `cellsPerStep` é 1 em 16 e 2 em 32 (a fusa ocupa 1 célula). */
export function timbauEventFitsAt(event: number, index: number, totalSteps = 16, cellsPerStep = 1): boolean {
  return event === 0 || (isValidTimbauEvent(event) && index >= 0 && index + timbauEventSpanSteps(event) * cellsPerStep <= totalSteps);
}
/** Quantas células da grade a figura ocupa (simples 1 em 16 e 2 em
 *  32; fusa 1 em 32; duplo 4 em 16 e 8 em 32). */
export function timbauEventSpanCells(event: number, subdivision: Subdivision): number {
  return Math.max(1, Math.round(timbauEventSpanSteps(event) * (subdivision === 32 ? 2 : 1)));
}
/** Evento é tercina (cheia ou variante com pausa/só uma nota)? */
export function isTimbauTripletEvent(event: number): boolean {
  return isValidTimbauEvent(event) && timbauEventPatternKind(event).startsWith("triplet");
}
/** Evento é duplo (7, 8 ou 9)? */
export function isTimbauDoubleEvent(event: number): boolean {
  return event === TIMBAU_EVENT_DOUBLE_OPEN || event === TIMBAU_EVENT_DOUBLE_SLAP || event === TIMBAU_EVENT_DOUBLE_GRAVE;
}
/** Slot-fonte do sample de um evento (sound-1 open, sound-2 slap, sound-3 grave). */
export function timbauEventSlotId(event: number): string {
  return timbauEventSound(event).slotId;
}
/** Evento da célula no slot mestre do Timbau. `ticksPerCell` é 6
 *  em 16 e 3 em 32; sem ele, deriva da subdivisão guardada no slot. */
export function timbauCellEvent(slot: SoundSlot, index: number, ticksPerCell = ticksPerCellFor(slot.subdivision === 32 ? 32 : 16)): number {
  const event = slot.timbauEvents?.[index * ticksPerCell] ?? 0;
  return isValidTimbauEvent(event) ? event : 0;
}
/** Célula onde começa a figura que cobre esta como continuação,
 *  ou null se não é continuação. Vale para a tercina (1 continuação
 *  em 16) e para o duplo (3 em 16, 7 em 32). `ticksPerCell` e
 *  `cellsPerStep` derivam da subdivisão guardada no slot quando não
 *  são passados. */
export function timbauContinuationStart(slot: SoundSlot, index: number, ticksPerCell = ticksPerCellFor(slot.subdivision === 32 ? 32 : 16), cellsPerStep = ticksPerCell === 3 ? 2 : 1): number | null {
  const totalSteps = slot.pattern?.length || Math.floor((slot.timbauEvents?.length ?? TICKS_PER_BAR) / ticksPerCell);
  if (index <= 0 || index >= totalSteps) return null;
  for (let start = Math.max(0, index - 3 * cellsPerStep); start < index; start++) {
    const event = timbauCellEvent(slot, start, ticksPerCell);
    if (event > 0 && start + timbauEventSpanSteps(event) * cellsPerStep > index) return start;
  }
  return null;
}
/** A célula é continuação de uma figura (tercina ou duplo)? */
export function isTimbauContinuation(slot: SoundSlot, index: number, ticksPerCell?: number, cellsPerStep?: number): boolean {
  return timbauContinuationStart(slot, index, ticksPerCell, cellsPerStep) !== null;
}
/** A célula é continuação de uma tercina? */
export function isTimbauTripletContinuation(slot: SoundSlot, index: number, ticksPerCell?: number, cellsPerStep?: number): boolean {
  const start = timbauContinuationStart(slot, index, ticksPerCell, cellsPerStep);
  return start !== null && isTimbauTripletEvent(timbauCellEvent(slot, start, ticksPerCell));
}
/** Evento da figura que cobre esta célula como continuação (0 se não cobre). */
export function timbauContinuationEvent(slot: SoundSlot, index: number, ticksPerCell?: number, cellsPerStep?: number): number {
  const start = timbauContinuationStart(slot, index, ticksPerCell, cellsPerStep);
  return start === null ? 0 : timbauCellEvent(slot, start, ticksPerCell);
}
/** Nome do evento, para legendas e aria-labels. */
export function timbauEventLabel(event: number): string {
  if (!isValidTimbauEvent(event)) return "silêncio";
  const sound = timbauEventSound(event).id;
  const pattern = timbauEventPattern(event);
  if (pattern.kind === "simple") return sound;
  if (pattern.kind === "double") return `duplo de ${sound}`;
  if (pattern.kind === "triplet") return `tercina de ${sound}`;
  return `${pattern.label.charAt(0).toLowerCase()}${pattern.label.slice(1)} de ${sound}`;
}
/** Classe CSS da célula do Timbau para um evento (grade única).
 * open = lago, slap = sol, grave = azul-petróleo bem escuro;
 * tercina (qualquer variante) = cor do som + anel laranja
 * (classe step-pad-triplet). O desenho da nota vai dentro da célula. */
export function timbauCellClass(event: number, index: number): string {
  if (!isValidTimbauEvent(event)) return "step-pad-off";
  const base = ["step-pad-on", "step-pad-accent", "step-pad-grave"][timbauEventSoundIndex(event)];
  return isTimbauTripletEvent(event)
    ? `${base} step-pad-triplet ${index % 4 === 3 ? "step-pad-drag-wrap" : ""}`
    : base;
}
/** Velocidade MIDI de um evento do Timbau (open/grave 100, slap 127). */
export function timbauEventVelocity(event: number): number {
  return timbauEventSoundIndex(event) === 1 ? 127 : 100;
}
/** Eventos de reprodução derivados das células do Timbau
 *  (16/32/64 em 16; 32/64/128 em 32): 6 ticks por célula em 16,
 *  3 em 32. */
export function timbauEventsFromCells(cells: number[], subdivision: Subdivision = 16): { timbauEvents: number[]; timbauDurations: number[] } {
  const normalized = normalizeTimbauCells(cells, subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const timbauEvents = Array(normalized.length * ticksPerCell).fill(0);
  const timbauDurations = Array(normalized.length * ticksPerCell).fill(0);
  normalized.forEach((event, index) => {
    if (!isValidTimbauEvent(event)) return;
    timbauEvents[index * ticksPerCell] = event;
    timbauDurations[index * ticksPerCell] = timbauEventDurationBeats(event);
  });
  return { timbauEvents, timbauDurations };
}

/** Normaliza as células do Timbau (16/32/64 em 16; 32/64/128 em
 *  32), da esquerda para a direita: as continuações de uma figura não
 *  têm som próprio (tercina limpa 1 célula seguinte em 16; o duplo,
 *  que ocupa um tempo inteiro, limpa as 3 seguintes em 16 e as 7 em
 *  32 — é a migração dos padrões antigos, em que o duplo ocupava 1
 *  passo). Figura que não cabe no fim da grade (tercina no último
 *  passo; duplo nos 3 últimos) vira o toque simples do mesmo som,
 *  preservando um toque. Em 32 a tercina não alinha com as células
 *  de fusa (4 ticks não é múltiplo de 3): ela degrada para o toque
 *  simples do mesmo som — a pauta guarda a tercina original, que
 *  fica preservada na conversão pauta → grade. */
export function normalizeTimbauCells(cells: number[], subdivision: Subdivision = 16): number[] {
  const totalSteps = beatStepsForLength(cells.length);
  const cellsPerStep = subdivision === 32 ? 2 : 1;
  const out = Array.from({ length: totalSteps }, (_, index) => {
    const event = cells[index] ?? 0;
    return isValidTimbauEvent(event) ? event : 0;
  });
  let coveredUntil = 0;
  for (let index = 0; index < totalSteps; index++) {
    if (index < coveredUntil) {
      out[index] = 0;
      continue;
    }
    let event = out[index];
    if (event > 0 && subdivision === 32 && isTimbauTripletEvent(event)) {
      event = timbauEventSoundIndex(event) + 1;
      out[index] = event;
    }
    if (event > 0 && !timbauEventFitsAt(event, index, totalSteps, cellsPerStep)) {
      event = timbauEventSoundIndex(event) + 1;
      out[index] = event;
    }
    if (event > 0) coveredUntil = index + timbauEventSpanSteps(event) * cellsPerStep;
  }
  return out;
}

/** Ticks absolutos de todos os ataques do trecho, em ordem. Em 32
 *  cada célula tem 3 ticks. */
export function timbauAttackTicks(cells: number[], subdivision: Subdivision = 16): number[] {
  const normalized = normalizeTimbauCells(cells, subdivision);
  const ticksPerCell = ticksPerCellFor(subdivision);
  const ticks: number[] = [];
  normalized.forEach((event, index) => {
    for (const attack of timbauEventAttackTicks(event)) ticks.push(index * ticksPerCell + attack);
  });
  return ticks.sort((a, b) => a - b);
}

/** Intervalo, em ticks, do ataque em `currentTick` até o próximo
 *  ataque da lista. Com `cycleTicks`, a lista se repete (loop do
 *  compasso/arranjo) e o intervalo atravessa a fronteira; sem ciclo,
 *  devolve null quando não há próximo ataque. */
export function timbauNextAttackIntervalTicks(
  attackTicks: readonly number[],
  currentTick: number,
  cycleTicks?: number,
): number | null {
  const next = attackTicks.find((tick) => tick > currentTick + 1e-9);
  if (next !== undefined) return next - currentTick;
  if (cycleTicks && cycleTicks > 0 && attackTicks.length) {
    return attackTicks[0] + cycleTicks - currentTick;
  }
  return null;
}
/** Mescla os 3 padrões antigos do Timbau (um por slot) numa só grade
 *  de 16 células. Prioridade quando dois sons caem no mesmo passo:
 *  tercina-slap > tercina-open > slap > open > grave (a ordem antiga
 *  é mantida para padrões salvos não mudarem de som no mesmo passo).
 *  A tercina antiga é marcada por scrapeSteps = 3 (o marcador do
 *  modelo anterior). O acento antigo (pattern 2) não existe no
 *  modelo novo e vira o toque simples do mesmo som. */
function timbauCellsFromSlots(open: SoundSlot, slap: SoundSlot, grave: SoundSlot, totalSteps: BeatSteps = 16): number[] {
  const cells = Array(totalSteps).fill(0);
  for (let index = 0; index < totalSteps; index++) {
    const openTriplet = (open.scrapeSteps?.[index] ?? 0) === 3 && (open.pattern[index] ?? 0) > 0;
    const slapTriplet = (slap.scrapeSteps?.[index] ?? 0) === 3 && (slap.pattern[index] ?? 0) > 0;
    if (slapTriplet) cells[index] = TIMBAU_EVENT_TRIPLET_SLAP;
    else if (openTriplet) cells[index] = TIMBAU_EVENT_TRIPLET_OPEN;
    else if ((slap.pattern[index] ?? 0) > 0) cells[index] = TIMBAU_EVENT_SLAP;
    else if ((open.pattern[index] ?? 0) > 0) cells[index] = TIMBAU_EVENT_OPEN;
    else if ((grave.pattern[index] ?? 0) > 0) cells[index] = TIMBAU_EVENT_GRAVE;
  }
  return normalizeTimbauCells(cells);
}

/** Migração v1→v2 da pauta do Timbau: tick e durationTicks dobram
 *  (régua de 48 para 96 ticks por compasso). Dados sem `rulerVersion`
 *  são v1; dados com `rulerVersion: 2` já estão na régua nova. */
function migrateTimbauStaffToRulerV2(notes: unknown): TimbauStaffNote[] {
  if (!Array.isArray(notes)) return [];
  return notes.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Partial<TimbauStaffNote>;
    if (typeof item.tick !== "number" || typeof item.durationTicks !== "number") return [];
    return [{ ...item, tick: item.tick * 2, durationTicks: item.durationTicks * 2 } as TimbauStaffNote];
  });
}

/** Migração v1→v2 das marcas de notação: tick e durationTicks dobram. */
function migrateNotationMarksToRulerV2(marks: unknown): NotationMark[] {
  if (!Array.isArray(marks)) return [];
  return marks.map((entry) => {
    if (!entry || typeof entry !== "object") return entry as NotationMark;
    const item = entry as Partial<NotationMark>;
    return {
      ...item,
      tick: typeof item.tick === "number" ? item.tick * 2 : item.tick,
      ...(typeof item.durationTicks === "number" ? { durationTicks: item.durationTicks * 2 } : {}),
    } as NotationMark;
  });
}

/** Expande um array endereçado em ticks da régua v1 (3 por passo) para
 *  a régua v2 (6 por passo): o evento do passo `i` vai de `i*3` para
 *  `i*6`. Só expande quando o comprimento casa com `steps*3`
 *  (evidência positiva de v1); qualquer outro formato passa intacto. */
function expandTickEventsToRulerV2(events: unknown, steps: number): number[] | undefined {
  if (!Array.isArray(events)) return undefined;
  const values = events.map((value) => typeof value === "number" && Number.isFinite(value) ? value : 0);
  if (steps > 0 && values.length === steps * 3) {
    const next = Array(steps * 6).fill(0);
    values.forEach((value, index) => { if (index % 3 === 0) next[index * 2] = value; });
    return next;
  }
  return values;
}

/** Migra os arrays de eventos de um slot (Guira/Timbau) para a régua
 *  v2. `rulerVersion`: 2 = já está em v2 (nada muda); 1 = v1 declarado
 *  (expande tudo); sem ele, a heurística usa o `pattern` (passos)
 *  para decidir por array. */
function migrateSlotEventsToRulerV2(entry: unknown, rulerVersion?: 1 | 2, beatStepsHint?: number): unknown {
  if (!entry || typeof entry !== "object") return entry;
  const item = entry as Partial<SoundSlot>;
  const steps = Array.isArray(item.pattern) && item.pattern.length > 0
    ? item.pattern.length
    : beatStepsHint ?? 0;
  if (rulerVersion === 2) return entry;
  if (rulerVersion === 1) {
    const known = steps > 0
      ? steps
      : (Array.isArray(item.timbauEvents) ? Math.floor(item.timbauEvents.length / 3) : 0)
        || (Array.isArray(item.guiraEvents) ? Math.floor(item.guiraEvents.length / 3) : 0);
    if (!known) return entry;
    return {
      ...item,
      ...(item.guiraEvents ? { guiraEvents: expandTickEventsToRulerV2(item.guiraEvents, known) } : {}),
      ...(item.guiraDurations ? { guiraDurations: expandTickEventsToRulerV2(item.guiraDurations, known) } : {}),
      ...(item.timbauEvents ? { timbauEvents: expandTickEventsToRulerV2(item.timbauEvents, known) } : {}),
      ...(item.timbauDurations ? { timbauDurations: expandTickEventsToRulerV2(item.timbauDurations, known) } : {}),
    };
  }
  return {
    ...item,
    ...(item.guiraEvents ? { guiraEvents: expandTickEventsToRulerV2(item.guiraEvents, steps) } : {}),
    ...(item.guiraDurations ? { guiraDurations: expandTickEventsToRulerV2(item.guiraDurations, steps) } : {}),
    ...(item.timbauEvents ? { timbauEvents: expandTickEventsToRulerV2(item.timbauEvents, steps) } : {}),
    ...(item.timbauDurations ? { timbauDurations: expandTickEventsToRulerV2(item.timbauDurations, steps) } : {}),
  };
}

export function normalizeComposition(value: unknown, columns?: 16 | 32): InstrumentComposition {
  const data = value && typeof value === "object" ? value as Partial<InstrumentComposition> : {};
  // Colunas da pauta (16 ou 32): 32 quando o dado já tem arrays de
  // 32 entradas; quem chama pode forçar. Acordes, base de guitarra
  // e voicings ficam sempre em 16 (um por semicolcheia).
  const columnCount = columns ?? compositionColumns(value);
  // Régua v1 (48 ticks/compasso) sem marcador migra ×2 na leitura;
  // com `rulerVersion: 2`, os ticks já estão na régua nova.
  const inputRulerVersion = data.rulerVersion === 2 ? 2 : 1;
  const timbauStaffInput = inputRulerVersion === 2
    ? data.timbauStaff
    : migrateTimbauStaffToRulerV2(data.timbauStaff);
  const notationMarksInput = inputRulerVersion === 2
    ? data.notationMarks
    : migrateNotationMarksToRulerV2(data.notationMarks);
  const strings = (input: unknown, fallback: string[], maxLength = 12) => Array.isArray(input)
    ? Array.from({ length: columnCount }, (_, i) => typeof input[i] === "string" ? input[i].slice(0, maxLength) : "")
    : Array.from({ length: columnCount }, (_, i) => fallback[i] ?? "");
  const techniques = (input: unknown): NoteTechnique[] => Array.isArray(input)
    ? Array.from({ length: columnCount }, (_, i) => NOTE_TECHNIQUES.includes(input[i] as NoteTechnique) ? input[i] as NoteTechnique : "none" as const)
    : Array(columnCount).fill("none" as const);
  const numbers = (input: unknown, fallback: number, min: number, max: number) => Array.isArray(input)
    ? Array.from({ length: columnCount }, (_, i) => typeof input[i] === "number" && Number.isFinite(input[i]) ? Math.min(max, Math.max(min, input[i])) : fallback)
    : Array(columnCount).fill(fallback);
  const booleans = (input: unknown) => Array.isArray(input)
    ? Array.from({ length: columnCount }, (_, i) => input[i] === true)
    : Array(columnCount).fill(false);
  const keySignature = typeof data.keySignature === "string"
    && /^[A-G][#b]?m?$/.test(data.keySignature.trim())
    ? data.keySignature.trim()
    : "C";
  const clef = (value: unknown, fallback: StaffClef): StaffClef =>
    value === "treble" || value === "bass" || value === "alto" || value === "tenor" || value === "percussion" ? value : fallback;
  const timeSignature = isValidTimeSignature(data.timeSignature)
    ? data.timeSignature.trim()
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
    durations: numbers(data.durations, 1, 1, columnCount).map(Math.round),
    bassDurations: numbers(data.bassDurations, 1, 1, columnCount).map(Math.round),
    ties: booleans(data.ties),
    bassTies: booleans(data.bassTies),
    dynamics: numbers(data.dynamics, 3, 1, 5).map(Math.round),
    bassDynamics: numbers(data.bassDynamics, 3, 1, 5).map(Math.round),
    // Cifras: 1 por semicolcheia, 16 por compasso, nos dois modos
    // (o helper `strings` usa columnCount e esticaria para 32).
    chords: Array.isArray(data.chords)
      ? Array.from({ length: 16 }, (_, i) => typeof data.chords?.[i] === "string" ? (data.chords[i] as string).slice(0, 24) : "")
      : [...EMPTY_COMPOSITION.chords],
    guitarBase: Array.isArray(data.guitarBase)
      ? Array.from({ length: 16 }, (_, i) => data.guitarBase?.[i] === 1 || data.guitarBase?.[i] === 2 ? data.guitarBase[i] : 0)
      : [...EMPTY_COMPOSITION.guitarBase],
    keySignature,
    chordVoicings,
    trebleClef: clef(data.trebleClef, "treble"),
    bassClef: clef(data.bassClef, "bass"),
    timeSignature,
    pickupSteps: typeof data.pickupSteps === "number" && Number.isFinite(data.pickupSteps)
      ? Math.min((stepsPerBarFor(timeSignature) * columnCount) / 16 - 1, Math.max(0, Math.round(data.pickupSteps)))
      : 0,
    timbauStaff: normalizeTimbauStaff(timbauStaffInput),
    timbauStaffBars: timbauStaffBars({
      timbauStaff: normalizeTimbauStaff(timbauStaffInput),
      timbauStaffBars: typeof data.timbauStaffBars === "number" ? data.timbauStaffBars : 1,
    }),
    notationMarks: normalizeNotationMarks(notationMarksInput),
    rulerVersion: 2,
  };
}

export function normalizeSoundSlots(value: unknown, instrument: Instrument, beatStepsInput?: BeatSteps, rulerVersion?: 1 | 2, subdivisionInput?: Subdivision): SoundSlot[] {
  // A subdivisão decide o tamanho dos arrays de eventos (6 ticks por
  // célula em 16, 3 em 32) e se a migração v1→v2 se aplica: dados em
  // 32 já são v2 — a migração confundiria células de fusa com passos
  // v1, que também têm 3 ticks por passo. Eventos em ticks migram da
  // régua v1 para a v2 antes de qualquer leitura — ver
  // `migrateSlotEventsToRulerV2`. Sem marcador, só migra o array
  // que casa com `pattern.length * 3` (evidência positiva de v1).
  const rawSlots = Array.isArray(value) ? value : [];
  const derivedSubdivision = (rawSlots[0] as Partial<SoundSlot> | undefined)?.subdivision === 32 ? 32
    : rulerVersion === 2 ? subdivisionFromSlots(rawSlots)
    : 16;
  const subdivision = subdivisionInput === 32 ? 32 : subdivisionInput === 16 ? 16 : derivedSubdivision;
  const ticksPerCell = ticksPerCellFor(subdivision);
  const effectiveRulerVersion = subdivision === 32 ? 2 : rulerVersion;
  const incoming = rawSlots.slice(0, 10)
    .map((entry) => migrateSlotEventsToRulerV2(entry, effectiveRulerVersion, beatStepsInput));
  // Tamanho do editor de batidas desta trilha (16/32/64): vem do
  // pedido explícito (troca de tamanho) ou é inferido do maior
  // padrão/evento salvo, para um trecho de 32/64 nunca encolher
  // sozinho ao salvar, publicar ou recarregar.
  const inferredLength = incoming.reduce<number>((max, entry) => {
    if (!entry || typeof entry !== "object") return max;
    const item = entry as Partial<SoundSlot>;
    return Math.max(
      max,
      Array.isArray(item.pattern) ? item.pattern.length : 0,
      Array.isArray(item.scrapeSteps) ? item.scrapeSteps.length : 0,
      Array.isArray(item.timbauEvents) ? Math.floor(item.timbauEvents.length / ticksPerCell) : 0,
      Array.isArray(item.guiraEvents) ? Math.floor(item.guiraEvents.length / ticksPerCell) : 0,
    );
  }, 16);
  const beatSteps = beatStepsInput ?? beatStepsForLength(inferredLength);
  const eventTicks = beatSteps * ticksPerCell;
  const normalized: SoundSlot[] = incoming.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Partial<SoundSlot>;
    const synth: Partial<SoundSlot["synth"]> = item.synth && typeof item.synth === "object" ? item.synth : {};
    const samplePlayback: Partial<SoundSlot["samplePlayback"]> = item.samplePlayback && typeof item.samplePlayback === "object" ? item.samplePlayback : {};
    const waveform = synth.waveform === "triangle" || synth.waveform === "sawtooth" || synth.waveform === "square" ? synth.waveform : "sine";
    return [{
      id: typeof item.id === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(item.id) ? item.id : `sound-${index + 1}`,
      name: typeof item.name === "string" ? item.name.slice(0, 36) : `Som ${index + 1}`,
      pattern: Array.from({ length: beatSteps }, (_, i) => {
        const v = Array.isArray(item.pattern) ? item.pattern[i] : 0;
        if (instrument.id === "timbau") return isValidTimbauEvent(v as number) ? v as number : 0;
        return v === 1 || v === 2 ? v : 0;
      }),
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
        ? Array.from({ length: beatSteps }, (_, i) => {
            const steps = item.scrapeSteps?.[i];
            return typeof steps === "number" && Number.isFinite(steps) ? Math.min(64, Math.max(0, Math.round(steps))) : 0;
          })
        : Array(beatSteps).fill(0),
      // Marcador de transporte: em 32 os arrays de eventos têm 3
      // ticks por célula; sem ele, a leitura confundiria com v1.
      ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
      ...(typeof item.sampleRootMidi === "number" && Number.isFinite(item.sampleRootMidi)
        ? { sampleRootMidi: Math.min(127, Math.max(0, Math.round(item.sampleRootMidi))) }
        : {}),
      ...(instrument.id === "timbau" ? {
        timbauEvents: Array.isArray(item.timbauEvents)
          ? Array.from({ length: eventTicks }, (_, i) => {
              const event = item.timbauEvents?.[i] ?? 0;
              return isValidTimbauEvent(event) ? event : 0;
            })
          : Array(eventTicks).fill(0),
        // Duração NÃO é configurável no Timbau: simples = 1 passo
        // (0,25 tempo de compasso), tercina = 2 passos (0,5) e
        // duplo = 4 passos, um tempo inteiro (1).
        timbauDurations: Array.from({ length: eventTicks }, (_, i) => {
          const event = item.timbauEvents?.[i] ?? 0;
          return timbauEventDurationBeats(event);
        }),
      } : {}),
      ...(instrument.id === "guira" ? {
        guiraEvents: Array.isArray(item.guiraEvents)
          ? Array.from({ length: eventTicks }, (_, i) => item.guiraEvents?.[i] === 1 || item.guiraEvents?.[i] === 2 || item.guiraEvents?.[i] === 3 ? item.guiraEvents[i] as number : 0)
          : Array(eventTicks).fill(0),
        // Duração NÃO é configurável na Guira: seco = 1 célula
        // (0,25 tempo de compasso em 16; 0,125 em 32) e
        // arrasto/tercina = 2 células em 16 e 4 em 32 (0,5 tempo de
        // compasso). Qualquer duração salva antes (ex.: arrasto de 2
        // tempos de compasso = 8 passos) é ignorada.
        guiraDurations: Array.from({ length: eventTicks }, (_, i) => item.guiraEvents?.[i] === 2 || item.guiraEvents?.[i] === 3 ? 0.5 : item.guiraEvents?.[i] === 1 ? ticksPerCell / 24 : 0),
        guiraSubdivision: "straight" as const,
      } : {}),
    }];
  });

  if (instrument.id !== "guira") {
    // Slot base embarcado (surdos, timbau): a gravação real do
    // repositório é a fonte, com duração original — qualquer slot
    // antigo salvo no banco (textura CC0, duração cortada) é
    // substituído aqui, sem precisar mexer no banco publicado.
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
    if (instrument.id === "surdo" || instrument.id === "surdo2") {
      // Um só som por surdo: a gravação real do Felipe. O "Tan-tan ·
      // surdo de colo" (som CC0 antigo, pré-gravação) não soa mais por
      // padrão — qualquer slot extra salvo no banco é descartado aqui,
      // para nenhum dado antigo voltar a dobrar o toque (dois sons por
      // tempo). Os surdos não têm tercina: as células só alternam
      // silêncio → toque → acento.
      const base = normalized.find((slot) => slot.id === "sound-1") ?? createDefaultSoundSlot(instrument, 0);
      return [forceBundled({ ...base, id: "sound-1" })];
    }
    if (instrument.id === "timbau") {
      // Modelo único (dez/2026): 1 grade (16/32/64 passos) com 27 tipos
      // (open/slap/grave × simples, duplo e 7 figuras de tercina). Os 3 slots
      // continuam existindo como fontes dos samples (sound-1 open,
      // sound-2 slap, sound-3 grave), mas só o mestre (sound-1)
      // carrega o padrão — os outros dois têm pattern zerado e nunca
      // tocam por conta própria. Padrões antigos (um por slot) são
      // mesclados aqui, sem precisar migrar o banco.
      const open = normalized.find((slot) => slot.id === "sound-1") ?? createDefaultSoundSlot(instrument, 0);
      const slap = normalized.find((slot) => slot.id === "sound-2") ?? createDefaultSoundSlot(instrument, 1);
      const grave = normalized.find((slot) => slot.id === "sound-3") ?? createDefaultSoundSlot(instrument, 2);
      const extras = normalized.filter((slot) => slot.id !== "sound-1" && slot.id !== "sound-2" && slot.id !== "sound-3");
      const rawItems = incoming as Partial<SoundSlot>[];
      const rawMaster = rawItems.find((slot) => slot?.id === "sound-1") ?? rawItems[0];
      const hasAdvancedEvents = Array.isArray(rawMaster?.timbauEvents) && rawMaster.timbauEvents.length >= TICKS_PER_BAR;
      const hasCodedPattern = Array.isArray(rawMaster?.pattern) && rawMaster.pattern.some((v) => typeof v === "number" && v > 2);
      const rawCells = hasAdvancedEvents
        ? Array.from({ length: beatSteps }, (_, i) => rawMaster.timbauEvents?.[i * ticksPerCell] ?? 0)
        : hasCodedPattern
          ? Array.from({ length: beatSteps }, (_, i) => rawMaster.pattern?.[i] ?? 0)
          : timbauCellsFromSlots(open, slap, grave, beatSteps);
      // Em 32 a tercina degrada para o simples do mesmo som (a pauta
      // guarda a tercina original); em 16 nada muda.
      const cells = normalizeTimbauCells(rawCells, subdivision);
      const { timbauEvents, timbauDurations } = timbauEventsFromCells(cells, subdivision);
      const master: SoundSlot = {
        ...open,
        id: "sound-1",
        name: "Timbau · grade única",
        source: "sample",
        pattern: [...cells],
        scrapeSteps: cells.map((event) => isTimbauTripletEvent(event) ? 3 : 0),
        samplePlayback: { ...open.samplePlayback, durationSeconds: 0 },
        timbauEvents,
        timbauDurations,
      };
      const silentSource = (slot: SoundSlot): SoundSlot => ({
        ...slot,
        source: "sample",
        pattern: Array(beatSteps).fill(0),
        scrapeSteps: Array(beatSteps).fill(0),
        samplePlayback: { ...slot.samplePlayback, durationSeconds: 0 },
        timbauEvents: Array(eventTicks).fill(0),
        timbauDurations: Array(eventTicks).fill(0),
      });
      return [master, forceBundled(silentSource(slap)), forceBundled(silentSource(grave)), ...extras.map(forceBundled)].slice(0, 10);
    }
    if (!Array.isArray(value) && instrument.id !== "voz") return [forceBundled(createDefaultSoundSlot(instrument))];
    return normalized.map(forceBundled);
  }

  const existingDry = normalized.find((slot) => slot.id === "sound-1") ?? normalized[0] ?? createDefaultSoundSlot(instrument, 0);
  const existingDrag = normalized.find((slot) => slot.id === "sound-2") ?? createDefaultSoundSlot(instrument, 1);
  const rawItems = incoming as Partial<SoundSlot>[];
  const rawDry = rawItems.find((slot) => slot?.id === existingDry.id) ?? rawItems[0];
  const hasAdvancedEvents = Array.isArray(rawDry?.guiraEvents) && rawDry.guiraEvents.length >= TICKS_PER_BAR;
  // Modelo único da Guira: painel de 16/32/64 passos em 16 e
  // 32/64/128 células em 32, 3 toques (seco, arrasto, tercina).
  // 1 = seco (ocupa 1 célula), 2 = arrasto e 3 = tercina (ocupam 2
  // células em 16 e 4 em 32). A tercina (evento 3) é preservada
  // aqui — ela já se perdeu uma vez ao carregar o público e virava
  // arrasto.
  const cells = Array(beatSteps).fill(0);
  if (hasAdvancedEvents) {
    const savedEvents = existingDry.guiraEvents ?? Array(eventTicks).fill(0);
    for (let tick = 0; tick < eventTicks; tick++) {
      const event = savedEvents[tick];
      if (event !== 1 && event !== 2 && event !== 3) continue;
      const cell = Math.min(beatSteps - 1, Math.round(tick / ticksPerCell));
      if (!cells[cell] || event !== 1) cells[cell] = event;
    }
  } else {
    for (let index = 0; index < beatSteps; index++) {
      if (!(existingDry.pattern[index] ?? 0)) continue;
      const scrape = existingDry.scrapeSteps[index] ?? 0;
      cells[index] = scrape === 3 ? 3 : scrape > 0 ? 2 : 1;
    }
  }
  // Arrasto e tercina ocupam o passo e o seguinte em 16 (2 células)
  // e 4 células em 32: as células seguintes são continuação, sem som
  // próprio — igual à grade.
  const spanCells = ticksPerCell === 3 ? 4 : 2;
  for (let index = 0; index < beatSteps; index++) {
    if (index > 0) {
      for (let back = 1; back < spanCells && index - back >= 0; back++) {
        if (cells[index - back] > 1) { cells[index] = 0; break; }
      }
    }
    if (index === beatSteps - 1 && cells[index] > 1) cells[index] = 1; // arrasto/tercina não cabem no último passo
  }
  const events = Array(eventTicks).fill(0);
  const durations = Array(eventTicks).fill(0);
  cells.forEach((event, index) => {
    if (!event) return;
    events[index * ticksPerCell] = event;
    durations[index * ticksPerCell] = event === 1 ? ticksPerCell / 24 : 0.5;
  });
  const legacyPattern = [...cells];
  // scrapeSteps em passos do painel: seco = 0, arrasto = 2, tercina = 3.
  const legacyScrapeSteps = cells.map((event) => event === 3 ? 3 : event === 2 ? 2 : 0);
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
    pattern: Array(beatSteps).fill(0),
    scrapeSteps: Array(beatSteps).fill(0),
    guiraEvents: Array(eventTicks).fill(0),
    guiraDurations: Array(eventTicks).fill(0),
    guiraSubdivision: "straight",
  };
  const extras = normalized
    .filter((slot) => slot.id !== "sound-1" && slot.id !== "sound-2")
    .map((slot) => ({ ...slot, scrapeSteps: slot.scrapeSteps.map((steps) => steps === 3 ? 3 : steps > 0 ? 2 : 0) }));
  return [dry, drag, ...extras].slice(0, 10);
}


/**
 * Uma trilha da partitura. `voice` é o instrumento (timbau, caixa…);
 * `id` é a instância: a primeira usa o próprio id da voz ("timbau")
 * e as repetidas ganham sufixo ("timbau#2", "timbau#3"), para poder
 * ter dois timbaus — cada um com pauta, trecho, mixer e exportação
 * próprios — sem quebrar arranjos antigos, que só têm a primeira.
 * `beatSteps` é o tamanho do editor de batidas desta trilha
 * (16/32/64 em 16; 32/64/128 em 32); a pauta continua sendo a
 * música inteira da parte.
 */
export type SongTrack = {
  id: string;
  voice: Voice;
  label?: string;
  beatSteps: BeatSteps;
  /** Subdivisão do editor de batidas e da pauta deste naipe (16 =
   *  semicolcheia, 32 = fusa). Ausência = 16; naipes em 16 não
   *  mudam nada. */
  subdivision?: Subdivision;
  soundSlots: SoundSlot[];
  composition: InstrumentComposition;
  /** Pauta oculta na partitura (continua tocando; não é mute). */
  hidden?: boolean;
};

export type SongSection = {
  id: string;
  name: string;
  bars: number;
  tracks: Record<string, SongTrack>;
};

export type TrackMixer = { volume: number; pan: number; mute: boolean; solo: boolean; reverb: number };
export type SongMixer = { masterVolume: number; tracks: Record<string, TrackMixer> };
export const DEFAULT_TRACK_MIXER: TrackMixer = { volume: 0.85, pan: 0, mute: false, solo: false, reverb: 0 };
export const DEFAULT_SONG_MIXER: SongMixer = { masterVolume: 0.9, tracks: {} };

/** Número da instância num id de trilha ("timbau" = 1, "timbau#2" = 2). */
export function trackInstanceNumber(trackId: string): number {
  const match = /#(\d+)$/.exec(trackId);
  return match ? Math.max(1, Number(match[1])) : 1;
}

/** Voz (instrumento) de um id de trilha, aceitando o nome antigo. */
export function voiceFromTrackId(trackId: unknown): Voice | null {
  if (typeof trackId !== "string") return null;
  return resolveVoiceId(trackId.replace(/#\d+$/, ""));
}

/** Id canônico da instância `instance` de uma voz. */
export function trackIdForInstance(voice: Voice, instance = 1): string {
  return instance <= 1 ? voice : `${voice}#${instance}`;
}

/** Id canônico de uma trilha salva (resolve "timbal"/"timbal#2"). */
export function canonicalTrackId(trackId: string): string | null {
  const voice = voiceFromTrackId(trackId);
  if (!voice) return null;
  return trackIdForInstance(voice, trackInstanceNumber(trackId));
}

export type SongTrackEntry = {
  id: string;
  voice: Voice;
  instance: number;
  track: SongTrack;
  /** Nome de exibição: "Timbau" sozinho, "Timbau 1"/"Timbau 2" quando há repetidos. */
  label: string;
};

function trackSortKey(entry: { voice: Voice; instance: number }): number {
  const order = INSTRUMENTS.findIndex((item) => item.id === entry.voice);
  return (order < 0 ? 99 : order) * 100 + entry.instance;
}

/** Nome de exibição de uma trilha, numerando quando há repetidas. */
export function songTrackLabel(track: SongTrack, siblings: readonly SongTrack[] = []): string {
  if (track.label?.trim()) return track.label.trim();
  const name = INSTRUMENTS.find((item) => item.id === track.voice)?.name ?? track.voice;
  const sameVoice = siblings.filter((item) => item.voice === track.voice);
  if (sameVoice.length <= 1 && trackInstanceNumber(track.id) <= 1) return name;
  return `${name} ${trackInstanceNumber(track.id)}`;
}

/** Trilhas de uma parte, na ordem da partitura (instrumento, instância). */
export function sectionTrackEntries(section: SongSection | null | undefined): SongTrackEntry[] {
  if (!section) return [];
  const tracks = Object.values(section.tracks ?? {}).filter(Boolean) as SongTrack[];
  return tracks
    .map((track) => ({
      id: track.id,
      voice: track.voice,
      instance: trackInstanceNumber(track.id),
      track,
      label: songTrackLabel(track, tracks),
    }))
    .sort((a, b) => trackSortKey(a) - trackSortKey(b));
}

/** Instâncias presentes em qualquer parte da música (lanes/mixer/ouvir). */
export function arrangementTrackEntries(arrangement: SongArrangement): SongTrackEntry[] {
  const byId = new Map<string, SongTrack>();
  for (const section of arrangement.sections) {
    for (const track of Object.values(section.tracks ?? {})) {
      if (track && !byId.has(track.id)) byId.set(track.id, track);
    }
  }
  const tracks = [...byId.values()];
  return tracks
    .map((track) => ({
      id: track.id,
      voice: track.voice,
      instance: trackInstanceNumber(track.id),
      track,
      label: songTrackLabel(track, tracks),
    }))
    .sort((a, b) => trackSortKey(a) - trackSortKey(b));
}

/** Próximo id livre para outro instrumento igual (Timbau 2, 3…). */
export function nextDuplicateTrackId(arrangement: SongArrangement, voice: Voice): string {
  const used = new Set(arrangementTrackEntries(arrangement).map((entry) => entry.id));
  let instance = 2;
  while (used.has(trackIdForInstance(voice, instance))) instance++;
  return trackIdForInstance(voice, instance);
}

/** Monta uma trilha a partir de uma configuração (pública/privada). */
export function songTrackFromConfig(
  trackId: string,
  soundSlots: SoundSlot[],
  composition: InstrumentComposition,
  label?: string,
  subdivisionInput?: Subdivision,
): SongTrack {
  const voice = voiceFromTrackId(trackId) ?? "surdo";
  const instrument = INSTRUMENTS.find((item) => item.id === voice)!;
  const rulerVersion = composition?.rulerVersion === 2 ? 2 : 1;
  const slots = normalizeSoundSlots(soundSlots, instrument, undefined, rulerVersion, subdivisionInput);
  const subdivision = trackSubdivision({ soundSlots: slots, composition }, rulerVersion);
  return {
    id: canonicalTrackId(trackId) ?? voice,
    voice,
    ...(label?.trim() ? { label: label.trim().slice(0, 48) } : {}),
    beatSteps: beatStepsForLength(slots[0]?.pattern.length ?? 16),
    ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
    soundSlots: slots,
    composition: normalizeComposition(composition),
  };
}

export function normalizeSongMixer(value: unknown): SongMixer {
  const data = value && typeof value === "object" ? value as Partial<SongMixer> : {};
  const rawTracks = data.tracks && typeof data.tracks === "object" ? data.tracks as Record<string, unknown> : {};
  const tracks: Record<string, TrackMixer> = {};
  for (const [rawId, raw] of Object.entries(rawTracks).slice(0, 64)) {
    // Compat: mixers salvos antes do rename guardam o timbau como "timbal".
    const id = canonicalTrackId(rawId);
    if (!id || !raw || typeof raw !== "object" || tracks[id]) continue;
    const item = raw as Partial<TrackMixer>;
    tracks[id] = {
      volume: typeof item.volume === "number" && Number.isFinite(item.volume) ? Math.min(1.5, Math.max(0, item.volume)) : DEFAULT_TRACK_MIXER.volume,
      pan: typeof item.pan === "number" && Number.isFinite(item.pan) ? Math.min(1, Math.max(-1, item.pan)) : 0,
      mute: item.mute === true,
      solo: item.solo === true,
      reverb: typeof item.reverb === "number" && Number.isFinite(item.reverb)
        ? Math.min(1, Math.max(0, item.reverb)) : 0,
    };
  }
  return {
    masterVolume: typeof data.masterVolume === "number" && Number.isFinite(data.masterVolume)
      ? Math.min(1.5, Math.max(0, data.masterVolume)) : DEFAULT_SONG_MIXER.masterVolume,
    tracks,
  };
}

export function mixerAudible(mixer: SongMixer, trackId: string): boolean {
  const anySolo = Object.values(mixer.tracks).some((track) => track?.solo);
  const own = mixer.tracks[trackId] ?? DEFAULT_TRACK_MIXER;
  return !own.mute && (!anySolo || own.solo);
}

export type SongArrangement = { sections: SongSection[]; mixer: SongMixer; rulerVersion?: number };

export function normalizeSongArrangement(value: unknown): SongArrangement {
  const data = value && typeof value === "object" ? value as Partial<SongArrangement> : {};
  const sourceSections = Array.isArray(data.sections) ? data.sections.slice(0, 32) : [];
  const sections = sourceSections.flatMap((raw, sectionIndex) => {
    if (!raw || typeof raw !== "object") return [];
    const section = raw as Partial<SongSection>;
    const rawTracks = section.tracks && typeof section.tracks === "object"
      ? section.tracks as Record<string, unknown>
      : {};
    const tracks: Record<string, SongTrack> = {};
    const perVoice = new Map<Voice, number>();
    for (const [rawKey, rawTrack] of Object.entries(rawTracks)) {
      if (!rawTrack || typeof rawTrack !== "object") continue;
      const track = rawTrack as Partial<SongTrack>;
      // A voz vem da trilha ou da chave; a chave antiga ("timbal")
      // e as instâncias ("timbau#2") são canonizadas sem perder nada.
      const voice = resolveVoiceId(track.voice) ?? voiceFromTrackId(rawKey) ?? voiceFromTrackId(track.id);
      if (!voice) continue;
      const rawId = typeof track.id === "string" && voiceFromTrackId(track.id) === voice ? track.id : rawKey;
      let id = canonicalTrackId(rawId) ?? voice;
      if (tracks[id]) {
        // Chave duplicada depois de canonizar (ex.: "timbal" e
        // "timbau" juntos): a segunda vira a próxima instância livre
        // em vez de sobrescrever a primeira.
        let instance = 2;
        while (tracks[trackIdForInstance(voice, instance)]) instance++;
        id = trackIdForInstance(voice, instance);
      }
      if ((perVoice.get(voice) ?? 0) >= 8 || Object.keys(tracks).length >= 32) continue;
      perVoice.set(voice, (perVoice.get(voice) ?? 0) + 1);
      // A versão da régua vem da composição da trilha (ausência = v1);
      // ela decide se os eventos dos slots migram ×2.
      const trackRulerVersion = (track.composition as Partial<InstrumentComposition> | undefined)?.rulerVersion === 2 ? 2 as const : 1 as const;
      const instrument = INSTRUMENTS.find((item) => item.id === voice)!;
      const beatSteps = normalizeBeatSteps(
        track.beatSteps,
        beatStepsForLength(
          Array.isArray(track.soundSlots)
            ? Math.max(16, ...track.soundSlots.map((slot) => Array.isArray((slot as Partial<SoundSlot>)?.pattern) ? (slot as Partial<SoundSlot>).pattern!.length : 16))
            : 16,
        ),
      );
      // A subdivisão vem do campo guardado, do marcador nos slots ou
      // da derivação (só para dados v2); naipes em 16 não mudam nada.
      const subdivision = trackSubdivision(track, trackRulerVersion);
      tracks[id] = {
        id,
        voice,
        ...(typeof track.label === "string" && track.label.trim() ? { label: track.label.trim().slice(0, 48) } : {}),
        beatSteps,
        ...(subdivision === 32 ? { subdivision: 32 as const } : {}),
        soundSlots: normalizeSoundSlots(track.soundSlots, instrument, beatSteps, trackRulerVersion, subdivision),
        composition: normalizeComposition(track.composition),
        ...(track.hidden === true ? { hidden: true } : {}),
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
  return { sections: boundedSections.length ? boundedSections : [{ id: "section-1", name: "Introdução", bars: 2, tracks: {} }], mixer: normalizeSongMixer(data.mixer), rulerVersion: 2 };
}
