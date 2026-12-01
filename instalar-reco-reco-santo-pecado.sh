#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(pwd)"
if [[ ! -f "$ROOT/package.json" || ! -d "$ROOT/src" || ! -d "$ROOT/.git" ]]; then
  echo "[reco-reco] Execute este script na raiz do projeto site-bsp."
  exit 1
fi

BACKUP="$HOME/.local/backups/site-bsp-reco-reco-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
export BSP_ROOT="$ROOT"
export BSP_BACKUP="$BACKUP"

FILES=(
  "src/lib/music.ts"
  "src/lib/music-preview.ts"
  "src/lib/music-sample-library.ts"
  "src/app/api/music/import-cc0-kit/route.ts"
  "src/components/MusicStudioAdmin.tsx"
  "docs/AMOSTRAS-PERCUSSAO-CC0.md"
)
if [[ -f "$ROOT/src/components/MusicCompositionStudio.tsx" ]]; then
  FILES+=("src/components/MusicCompositionStudio.tsx")
fi

for file in "${FILES[@]}"; do
  if [[ ! -f "$ROOT/$file" ]]; then
    echo "[reco-reco] Arquivo obrigatório ausente: $file"
    exit 1
  fi
  mkdir -p "$BACKUP/$(dirname "$file")"
  cp -a "$ROOT/$file" "$BACKUP/$file"
done

restore() {
  local file
  for file in "${FILES[@]}"; do
    if [[ -f "$BACKUP/$file" ]]; then
      mkdir -p "$ROOT/$(dirname "$file")"
      cp -a "$BACKUP/$file" "$ROOT/$file"
    fi
  done
}

rollback=0
on_error() {
  local code=$?
  if [[ "$rollback" -eq 0 ]]; then
    echo
    echo "[reco-reco] Falha detectada. Restaurando os arquivos tocados..."
    restore
    rollback=1
    echo "[reco-reco] Rollback concluído. Backup: $BACKUP"
  fi
  exit "$code"
}
trap on_error ERR

python3 <<'PY'
from pathlib import Path
import os

root = Path(os.environ["BSP_ROOT"])


def read(rel):
    return (root / rel).read_text(encoding="utf-8")


def write(rel, value):
    (root / rel).write_text(value, encoding="utf-8")


def replace_once(text, old, new, label):
    count = text.count(old)
    if count != 1:
        raise RuntimeError(f"{label}: esperado 1 trecho, encontrado {count}")
    return text.replace(old, new, 1)


def replace_between(text, start, end, new, label):
    a = text.find(start)
    if a < 0:
        raise RuntimeError(f"{label}: início não encontrado")
    b = text.find(end, a + len(start))
    if b < 0:
        raise RuntimeError(f"{label}: fim não encontrado")
    return text[:a] + new + text[b:]

# ---------------------------------------------------------------------------
# 1) Modelo dos instrumentos: mantém a chave `guira` para compatibilidade com
#    configurações antigas, mas a identifica na interface como Reco-reco.
# ---------------------------------------------------------------------------
p = "src/lib/music.ts"
s = read(p)
s = replace_once(
    s,
    '''    name: "Guira / Ganzá",
    family: "Percussão · chocalho",
    role: "A textura e o brilho",
    detail:
      "Chocalho raspado ou sacudido que desenha a subdivisão do tempo em alta frequência. É o “brilho” do arranjo, deixando a levada mais leve e dançante.",''',
    '''    name: "Reco-reco",
    family: "Percussão · raspagem",
    role: "A textura e o arrasto",
    detail:
      "Instrumento raspador que alterna ataques secos e fricções contínuas. O arrasto pode atravessar subdivisões e compassos, sustentando a textura até o movimento terminar.",''',
    "nome do instrumento guira",
)
s = replace_once(
    s,
    '''  samplePlayback: {
    pitchSemitones: number;
    durationSeconds: number; // 0 = duração original da gravação
  };
};''',
    '''  samplePlayback: {
    pitchSemitones: number;
    durationSeconds: number; // 0 = duração original da gravação
  };
  scrapeSteps: number[]; // reco-reco: 0 = toque seco; 1-64 = duração do arrasto em semicolcheias
};''',
    "tipo SoundSlot.scrapeSteps",
)
s = replace_once(
    s,
    '''    samplePlayback: { pitchSemitones: 0, durationSeconds: 0 },
  };
}''',
    '''    samplePlayback: { pitchSemitones: 0, durationSeconds: 0 },
    scrapeSteps: Array(16).fill(0),
  };
}''',
    "scrapeSteps padrão",
)
s = replace_once(
    s,
    '''      samplePlayback: {
        pitchSemitones: typeof samplePlayback.pitchSemitones === "number" ? Math.min(24, Math.max(-24, samplePlayback.pitchSemitones)) : 0,
        durationSeconds: typeof samplePlayback.durationSeconds === "number" ? Math.min(8, Math.max(0, samplePlayback.durationSeconds)) : 0,
      },''',
    '''      samplePlayback: {
        pitchSemitones: typeof samplePlayback.pitchSemitones === "number" ? Math.min(24, Math.max(-24, samplePlayback.pitchSemitones)) : 0,
        durationSeconds: typeof samplePlayback.durationSeconds === "number" ? Math.min(8, Math.max(0, samplePlayback.durationSeconds)) : 0,
      },
      scrapeSteps: Array.isArray(item.scrapeSteps)
        ? Array.from({ length: 16 }, (_, i) => {
            const steps = item.scrapeSteps?.[i];
            return typeof steps === "number" && Number.isFinite(steps) ? Math.min(64, Math.max(0, Math.round(steps))) : 0;
          })
        : Array(16).fill(0),''',
    "normalização de scrapeSteps",
)
write(p, s)

# ---------------------------------------------------------------------------
# 2) Biblioteca: substitui os três sons de ganzá/chocalho por uma gravação
#    real de reco-reco, publicada em CC0 no Freesound.
# ---------------------------------------------------------------------------
p = "src/lib/music-sample-library.ts"
s = read(p)
s = replace_between(
    s,
    "  // GUIRA / GANZÁ: a real rice ganzá plus forward/back chocalho strokes.\n",
    "  // AGOGÔ: real high and low bell strikes from an acoustic agogo sample set.\n",
    '''  // RECO-RECO: textura real CC0 de raspagem. O ataque seco usa um recorte
  // curto da gravação; o arrasto sustenta/repete a mesma textura pelo tempo
  // escolhido no sequenciador.
  {
    key: "reco-reco-texture-andrescompovigo",
    voice: "guira",
    title: "Reco-reco · raspagem real",
    creator: "andrescompovigo",
    sourceUrl: "https://freesound.org/people/andrescompovigo/sounds/219634/",
    audioUrl: "https://cdn.freesound.org/samples/andrescompovigo/3172b105021b09a480c2a340b7330673f330c2c6.wav",
    durationSeconds: 0.22,
  },

''',
    "substituição ganzá/chocalho por reco-reco",
)
write(p, s)

# ---------------------------------------------------------------------------
# 3) Importação CC0: remove somente os três registros antigos do kit oficial
#    de ganzá/chocalho, sem tocar em arquivos enviados manualmente.
# ---------------------------------------------------------------------------
p = "src/app/api/music/import-cc0-kit/route.ts"
s = read(p)
s = replace_once(
    s,
    'import { db } from "@/db";\n',
    'import { and, eq } from "drizzle-orm";\nimport { db } from "@/db";\n',
    "import Drizzle and/eq",
)
s = replace_once(
    s,
    '''  const settingsRows = await db.select().from(musicInstrumentSettings);
  const sampleRows = await db.select({ voice: musicSoundSamples.voice, slotId: musicSoundSamples.slotId, sampleName: musicSoundSamples.sampleName }).from(musicSoundSamples);''',
    '''  // Retira apenas os sons antigos do próprio kit oficial. Gravações enviadas
  // manualmente (ou com outros nomes) permanecem intactas.
  const retiredRecoRecoKeys = [
    "ganza-arroz-ilson-junior",
    "chocalho-back-camtarn",
    "chocalho-forward-camtarn",
  ];
  const oldGuiraRows = await db.select({
    voice: musicSoundSamples.voice,
    slotId: musicSoundSamples.slotId,
    sampleName: musicSoundSamples.sampleName,
  }).from(musicSoundSamples).where(eq(musicSoundSamples.voice, "guira"));
  for (const oldRow of oldGuiraRows) {
    const belongsToRetiredKit = retiredRecoRecoKeys.some((key) =>
      oldRow.sampleName?.startsWith(`${CC0_SAMPLE_PREFIX}${key} ·`),
    );
    if (!belongsToRetiredKit) continue;

    await db.delete(musicSoundSamples).where(and(
      eq(musicSoundSamples.voice, "guira"),
      eq(musicSoundSamples.slotId, oldRow.slotId),
    ));

    const [oldSettings] = await db.select().from(musicInstrumentSettings)
      .where(eq(musicInstrumentSettings.voice, "guira")).limit(1);
    const guiraInstrument = INSTRUMENTS.find((entry) => entry.id === "guira");
    if (oldSettings && guiraInstrument) {
      const remainingSlots = normalizeSoundSlots(oldSettings.soundSlots, guiraInstrument)
        // Se o kit antigo ocupava o slot principal, preservamos seu padrão;
        // o novo sample CC0 será gravado nele logo abaixo.
        .filter((slot) => slot.id === "sound-1" || slot.id !== oldRow.slotId);
      const remainingPattern = remainingSlots[0]?.pattern ?? [...guiraInstrument.pattern];
      await db.update(musicInstrumentSettings).set({
        soundSlots: remainingSlots,
        pattern: remainingPattern,
        updatedAt: new Date(),
      }).where(eq(musicInstrumentSettings.voice, "guira"));
    }
  }

  const settingsRows = await db.select().from(musicInstrumentSettings);
  const sampleRows = await db.select({ voice: musicSoundSamples.voice, slotId: musicSoundSamples.slotId, sampleName: musicSoundSamples.sampleName }).from(musicSoundSamples);''',
    "limpeza segura dos antigos sons guira do kit",
)
write(p, s)

# Atualiza a documentação de origem/licença para refletir a troca por reco-reco.
p = "docs/AMOSTRAS-PERCUSSAO-CC0.md"
s = read(p)
s = replace_once(
    s,
    "A importação usa os arquivos MP3 de pré-escuta públicos do Freesound, que são menores que os arquivos WAV originais. São gravações de instrumentos reais, mas a pré-escuta é comprimida. Para uma versão de maior fidelidade, substitua os arquivos por downloads WAV originais somente quando a licença individual permitir esse tipo de redistribuição.",
    "A biblioteca usa os arquivos públicos de áudio do Freesound. A maior parte dos itens é MP3 de pré-escuta; o reco-reco usa o WAV completo de 15 segundos (1,3 MB) disponibilizado publicamente pelo próprio Freesound. A gravação do reco-reco é descrita pelo autor como uma textura suave e pode conter ruído de fundo; os dois gestos do estúdio são recortes/alongamentos da mesma gravação, não duas gravações independentes.",
    "documentação sobre formatos da biblioteca",
)
s = replace_between(
    s,
    "| Guira / Ganzá | Ganzá de arroz | Ilson_Junior |",
    "| Agogô | Sino grave 1 | BlueCircleSounds |",
    """| Reco-reco | Textura raspada (base para toque seco e arrasto) | andrescompovigo | https://freesound.org/people/andrescompovigo/sounds/219634/ | CC0 |
""",
    "tabela de fontes: substituição do ganzá/chocalho pelo reco-reco",
)
s = replace_once(
    s,
    "## Por que o timbal baiano não foi substituído",
    """## Articulações e duração do reco-reco

- **Seco:** reproduz um recorte curto (aprox. 0,22 s) da gravação real.
- **Arrasto:** usa a textura contínua do mesmo WAV; a duração é ajustável de 1 a 64 semicolcheias (até quatro compassos).
- Durante o arrasto, novos ataques do mesmo slot são ignorados até o gesto terminar. A gravação é repetida suavemente quando a duração selecionada ultrapassa os 15 segundos disponíveis.
- O vídeo de referência enviado mostra uma güira metálica LP Merengue LP305; foi usado como referência gestual para a raspagem contínua, enquanto o timbre incorporado é a gravação identificada como reco-reco na página de origem.

## Por que o timbal baiano não foi substituído""",
    "documentação das articulações do reco-reco",
)
write(p, s)

# ---------------------------------------------------------------------------
# 4) Engine de áudio: ataque seco de 0,22 s e raspagem sustentada, com loop
#    quando o gesto ultrapassa os 15 s da textura. As células seguintes do
#    mesmo reco-reco ficam bloqueadas até o arrasto terminar.
# ---------------------------------------------------------------------------
p = "src/lib/music-preview.ts"
s = read(p)
s = replace_once(
    s,
    '''  sourceMode?: "synth" | "real";
  onStep?: (step: number) => void;''',
    '''  sourceMode?: "synth" | "real";
  playbackLengthSteps?: number;
  onStep?: (step: number) => void;''',
    "opção playbackLengthSteps",
)
s = replace_between(
    s,
    "function triggerSampleVoice(\n",
    "\nfunction triggerSynthVoice(\n",
    '''function triggerSampleVoice(
  ctx: AudioContext,
  when: number,
  buffer: AudioBuffer,
  slot: SoundSlot,
  velocity: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  durationOverrideSeconds?: number,
  loopForDuration = false,
) {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  const playbackRate = Math.pow(2, slot.samplePlayback.pitchSemitones / 12);
  const duration = durationOverrideSeconds ?? slot.samplePlayback.durationSeconds;
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(playbackRate, when);
  source.loop = loopForDuration;
  gain.gain.setValueAtTime(velocity === 2 ? 0.92 : 0.62, when);
  if (loopForDuration && duration > 0) {
    const fade = Math.min(0.045, duration * 0.15);
    gain.gain.setValueAtTime(velocity === 2 ? 0.92 : 0.62, when + Math.max(0, duration - fade));
    gain.gain.linearRampToValueAtTime(0.0001, when + duration);
  }
  source.connect(gain);
  gain.connect(ctx.destination);
  registerActiveSource(source, activeSources);
  source.start(when);
  if (duration > 0) source.stop(when + duration);
}''',
    "reprodução sample com duração de arrasto",
)
s = replace_once(
    s,
    '''  durationOverride?: number,
  activeSources?: Set<AudioScheduledSourceNode>,
) {''',
    '''  durationOverride?: number,
  activeSources?: Set<AudioScheduledSourceNode>,
  sustain = false,
) {''',
    "parâmetro sustain do sintetizador",
)
s = replace_once(
    s,
    '''    oscGain.gain.setValueAtTime(0.0001, when);
    oscGain.gain.linearRampToValueAtTime(gainLevel * toneMix, when + 0.006);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);''',
    '''    oscGain.gain.setValueAtTime(0.0001, when);
    oscGain.gain.linearRampToValueAtTime(gainLevel * toneMix, when + 0.006);
    if (sustain) {
      const fade = Math.min(0.045, decay * 0.15);
      oscGain.gain.setValueAtTime(gainLevel * toneMix, when + Math.max(0.007, decay - fade));
      oscGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    } else {
      oscGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    }''',
    "envelope do oscilador sustentado",
)
s = replace_once(
    s,
    '''    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);

    const noiseFilter = ctx.createBiquadFilter();''',
    '''    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = sustain;

    const noiseFilter = ctx.createBiquadFilter();''',
    "loop do ruído sintetizado",
)
s = replace_once(
    s,
    '''    noiseGain.gain.setValueAtTime(0.0001, when);
    noiseGain.gain.linearRampToValueAtTime(gainLevel * noiseMix * 0.85, when + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.05, decay * 0.85));''',
    '''    noiseGain.gain.setValueAtTime(0.0001, when);
    noiseGain.gain.linearRampToValueAtTime(gainLevel * noiseMix * 0.85, when + 0.004);
    if (sustain) {
      const fade = Math.min(0.045, decay * 0.15);
      noiseGain.gain.setValueAtTime(gainLevel * noiseMix * 0.85, when + Math.max(0.005, decay - fade));
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    } else {
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.05, decay * 0.85));
    }''',
    "envelope do ruído sustentado",
)
s = replace_once(
    s,
    '''  const loop = options.loop ?? true;
  const sourceMode = options.sourceMode ?? "synth";''',
    '''  const loop = options.loop ?? true;
  const playbackLengthSteps = Math.min(256, Math.max(16, Math.round(options.playbackLengthSteps ?? 16)));
  const sourceMode = options.sourceMode ?? "synth";''',
    "limite da prévia curta",
)
s = replace_once(
    s,
    '''  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  let currentStep = 0;''',
    '''  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let currentStep = 0;''',
    "controle de arrasto na prévia de instrumento",
)
s = replace_once(
    s,
    '''    slots.forEach((slot, slotIdx) => {
      const pattern =
        slotIdx === 0 && options.patternOverride ? options.patternOverride : slot.pattern;
      const velocity = pattern[step] ?? 0;
      if (velocity > 0) {
        const sample = sourceMode === "real" ? sampleBuffers.get(slot.id) : null;
        if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources);
        else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, undefined, activeSources);
      }
    });''',
    '''    slots.forEach((slot, slotIdx) => {
      const pattern =
        slotIdx === 0 && options.patternOverride ? options.patternOverride : slot.pattern;
      const velocity = pattern[step] ?? 0;
      const scrapeSteps = options.voice === "guira" ? (slot.scrapeSteps?.[step] ?? 0) : 0;
      const activeUntil = activeUntilBySlot.get(slot.id) ?? -1;
      if (when < activeUntil || velocity <= 0) return;

      const isScrape = scrapeSteps > 0;
      const scrapeDuration = isScrape ? stepSeconds * scrapeSteps : undefined;
      if (isScrape && scrapeDuration) activeUntilBySlot.set(slot.id, when + scrapeDuration);
      const sample = sourceMode === "real" ? sampleBuffers.get(slot.id) : null;
      if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources, scrapeDuration, isScrape);
      else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, scrapeDuration, activeSources, isScrape);
    });''',
    "scheduler do reco-reco na prévia de instrumento",
)
s = replace_once(
    s,
    '''      if (!loop && currentStep >= 16) {''',
    '''      if (!loop && currentStep >= playbackLengthSteps) {''',
    "duração extra da prévia de arrasto",
)
# O segundo sequenciador é o compositor de músicas completas.
s = replace_once(
    s,
    '''  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  let cursor = 0;''',
    '''  let stopped = false;
  const activeSources = new Set<AudioScheduledSourceNode>();
  const activeUntilBySlot = new Map<string, number>();
  let cursor = 0;''',
    "controle de arrasto em música completa",
)
s = replace_once(
    s,
    '''      for (const slot of slots) {
        const velocity = slot.pattern[position.step] ?? 0;
        if (!velocity) continue;
        const sample = options.sourceMode === "real" ? buffers.get(`${voice}:${slot.id}`) : null;
        if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources);
        else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, undefined, activeSources);
      }''',
    '''      for (const slot of slots) {
        const velocity = slot.pattern[position.step] ?? 0;
        const scrapeSteps = voice === "guira" ? (slot.scrapeSteps?.[position.step] ?? 0) : 0;
        const scrapeKey = `${voice}:${slot.id}`;
        const activeUntil = activeUntilBySlot.get(scrapeKey) ?? -1;
        if (!velocity || when < activeUntil) continue;
        const isScrape = scrapeSteps > 0;
        const scrapeDuration = isScrape ? stepSeconds * scrapeSteps : undefined;
        if (isScrape && scrapeDuration) activeUntilBySlot.set(scrapeKey, when + scrapeDuration);
        const sample = options.sourceMode === "real" ? buffers.get(scrapeKey) : null;
        if (sample) triggerSampleVoice(ctx, when, sample, slot, velocity, activeSources, scrapeDuration, isScrape);
        else triggerSynthVoice(ctx, when, slot.synth, velocity, undefined, undefined, scrapeDuration, activeSources, isScrape);
      }''',
    "scheduler do reco-reco na composição multipista",
)
write(p, s)

# ---------------------------------------------------------------------------
# 5) Estúdio administrativo: ciclo silêncio -> seco -> arrasto -> seco forte,
#    controle de duração e pré-escuta usando exatamente o mesmo motor do estúdio.
# ---------------------------------------------------------------------------
p = "src/components/MusicStudioAdmin.tsx"
s = read(p)
s = replace_once(
    s,
    '''  const [previewMode, setPreviewMode] = useState<"synth" | "real">("synth");
  const [privateVoice, setPrivateVoice] = useState<Voice>("surdo");''',
    '''  const [previewMode, setPreviewMode] = useState<"synth" | "real">("synth");
  const [scrapeLengthSteps, setScrapeLengthSteps] = useState(8);
  const [privateVoice, setPrivateVoice] = useState<Voice>("surdo");''',
    "controle de duração do reco-reco no painel",
)
s = replace_once(
    s,
    '''        soundSlots: Array.isArray(config?.soundSlots) ? config!.soundSlots.map((slot) => ({ ...slot, pattern: normalizePattern(slot.pattern), synth: { ...slot.synth } })) : fallback.soundSlots,''',
    '''        soundSlots: Array.isArray(config?.soundSlots) ? config!.soundSlots.map((slot) => ({
          ...slot,
          pattern: normalizePattern(slot.pattern),
          scrapeSteps: Array.from({ length: 16 }, (_, index) => {
            const steps = slot.scrapeSteps?.[index] ?? 0;
            return Number.isFinite(steps) ? Math.min(64, Math.max(0, Math.round(steps))) : 0;
          }),
          synth: { ...slot.synth },
          samplePlayback: { ...slot.samplePlayback },
        })) : fallback.soundSlots,''',
    "normalização de scrapeSteps no painel",
)
s = replace_once(
    s,
    '''  function updateSlotCell(index: number) {
    const next = ((currentSlot?.pattern[index] ?? 0) + 1) % 3;
    updateSlot((slot) => ({ ...slot, pattern: slot.pattern.map((value, cell) => cell === index ? next : value) }));
    // Célula da percussão é também um pad de pré-escuta: tocar imediatamente o som escolhido.
    if (next > 0) void previewCurrentSound(next as 1 | 2);
  }''',
    '''  function updateSlotCell(index: number) {
    if (!currentSlot) return;
    const value = currentSlot.pattern[index] ?? 0;
    const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
    let next = 0;
    let nextScrape = 0;

    if (selected === "guira") {
      if (value === 0) next = 1; // primeiro toque: seco
      else if (value === 1 && scrape === 0) { next = 1; nextScrape = scrapeLengthSteps; } // segundo: arrasto
      else if (value === 1 && scrape > 0) next = 2; // terceiro: seco acentuado
      else next = 0;
      updateSlot((slot) => ({
        ...slot,
        pattern: slot.pattern.map((old, cell) => cell === index ? next : old),
        scrapeSteps: Array.from({ length: 16 }, (_, cell) => cell === index ? nextScrape : (slot.scrapeSteps?.[cell] ?? 0)),
      }));
    } else {
      next = (value + 1) % 3;
      updateSlot((slot) => ({ ...slot, pattern: slot.pattern.map((old, cell) => cell === index ? next : old) }));
    }

    if (next > 0) void previewCurrentSound(next as 1 | 2, nextScrape);
  }''',
    "ciclo de gestos do reco-reco",
)
# Pad preview now goes through the common scheduler, so the drag preview has
# the same source mode, loop, cutoff and stop behaviour as the full pattern.
s = replace_between(
    s,
    "  async function previewCurrentSound(velocity: 1 | 2 = 1) {\n",
    "\n\n  async function uploadSample(file?: File) {",
    '''  async function previewCurrentSound(velocity: 1 | 2 = 1, scrapeSteps = 0) {
    if (!currentSlot) return;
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
  }''',
    "pré-escuta do timbre pelo engine compartilhado",
)
# Replace the public grid map so drag cells are visible and explained.
s = replace_once(
    s,
    '''                    {currentSlot.pattern.map((value, index) => <button key={index} type="button" onClick={() => updateSlotCell(index)} aria-label={`Passo ${index + 1}: ${value === 0 ? "silêncio" : value === 1 ? "toque normal" : "acento"}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${previewStep === index ? "step-pad-playing" : ""} ${index % 4 === 0 ? "step-pad-beat" : ""}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>)}''',
    '''                    {currentSlot.pattern.map((value, index) => {
                      const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
                      const gesture = selected === "guira" && scrape > 0 ? `arrasto de ${scrape} semicolcheias` : value === 0 ? "silêncio" : selected === "guira" ? (value === 2 ? "toque seco acentuado" : "toque seco") : (value === 2 ? "acento" : "toque normal");
                      return <button key={index} type="button" onClick={() => updateSlotCell(index)} aria-label={`Passo ${index + 1}: ${gesture}`} aria-pressed={value !== 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${scrape > 0 ? "ring-2 ring-sol" : ""} ${previewStep === index ? "step-pad-playing" : ""} ${index % 4 === 0 ? "step-pad-beat" : ""}`}><span className="step-pad-count">{scrape > 0 ? `${index + 1} ↗` : index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>;
                    })}''',
    "visualização das articulações do reco-reco",
)
s = replace_once(
    s,
    '''                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span>□ Silêncio</span><span className="text-lago">■ Toque normal</span><span className="text-sol-700">■ Acento</span><span className="text-tinta/45">Toque em uma célula para ouvir o timbre.</span></div>''',
    '''                  {selected === "guira" ? <div className="mt-4 rounded-xl bg-white/80 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="reco-reco-drag-length" className="text-xs font-extrabold text-lago">Duração dos próximos arrastos</label><span className="rounded-full bg-sol/15 px-3 py-1 text-xs font-black text-sol-700">{scrapeLengthSteps} semicolcheias</span></div>
                    <input id="reco-reco-drag-length" aria-label="Duração do arrasto do reco-reco em semicolcheias" className="mt-3 w-full accent-[#E77948]" type="range" min="1" max="64" step="1" value={scrapeLengthSteps} onChange={(event) => setScrapeLengthSteps(Number(event.target.value))} />
                    <div className="mt-1 flex justify-between text-[10px] font-semibold text-tinta/50"><span>1 · toque curto</span><span>16 · 1 compasso</span><span>64 · 4 compassos</span></div>
                    <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Toque na célula para alternar: silêncio → raspagem seca → arrasto ↗ → raspagem seca acentuada → silêncio. O arrasto atravessa os tempos e compassos; o próximo ataque do reco-reco só acontece quando ele termina.</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-semibold text-tinta/65"><span>□ Silêncio</span><span className="text-lago">■ Seco</span><span className="text-sol-700">↗ Arrasto contínuo</span><span className="text-tinta/50">■ Seco acentuado</span></div>
                  </div> : <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-tinta/65"><span>□ Silêncio</span><span className="text-lago">■ Toque normal</span><span className="text-sol-700">■ Acento</span><span className="text-tinta/45">Toque em uma célula para ouvir o timbre.</span></div>}''',
    "controle de arrasto e legenda do reco-reco",
)
write(p, s)

# ---------------------------------------------------------------------------
# 6) Compositor multipista (quando presente): duração independente por seção,
#    com arrastos que podem atravessar compassos e até a próxima seção.
# ---------------------------------------------------------------------------
p = "src/components/MusicCompositionStudio.tsx"
if ( (root / p).exists() ):
    s = read(p)
    s = replace_once(
        s,
        '''      pattern: [...slot.pattern],
      synth: { ...slot.synth },''',
        '''      pattern: [...slot.pattern],
      scrapeSteps: [...(slot.scrapeSteps ?? Array(16).fill(0))],
      synth: { ...slot.synth },''',
        "clone de track com scrapeSteps",
    )
    s = replace_once(
        s,
        '''    ? instrument.soundSlots.map((slot) => ({ ...slot, pattern: [...slot.pattern], synth: { ...slot.synth }, samplePlayback: { ...slot.samplePlayback } }))''',
        '''    ? instrument.soundSlots.map((slot) => ({ ...slot, pattern: [...slot.pattern], scrapeSteps: [...(slot.scrapeSteps ?? Array(16).fill(0))], synth: { ...slot.synth }, samplePlayback: { ...slot.samplePlayback } }))''',
        "cópia da configuração pública com scrapeSteps",
    )
    s = replace_once(
        s,
        '''  const [sourceMode, setSourceMode] = useState<"synth" | "real">("real");''',
        '''  const [sourceMode, setSourceMode] = useState<"synth" | "real">("real");
  const [scrapeLengthSteps, setScrapeLengthSteps] = useState(8);''',
        "controle de duração no compositor",
    )
    s = replace_once(
        s,
        '''  function updateCell(index: number) {
    if (!currentSlot) return;
    updateTrack((track) => ({
      ...track,
      soundSlots: track.soundSlots.map((slot) => slot.id === currentSlot.id
        ? { ...slot, pattern: slot.pattern.map((value, cell) => cell === index ? ((value + 1) % 3) : value) }
        : slot),
    }));
  }''',
        '''  function updateCell(index: number) {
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
  }''',
        "ciclo de gestos no compositor de música",
    )
    s = replace_once(
        s,
        '''{currentSlot.pattern.map((value, index) => <button key={index} type="button" onClick={() => updateCell(index)} aria-label={`Passo ${index + 1}`} aria-pressed={value > 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"}`}><span className="step-pad-count">{index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>)}''',
        '''{currentSlot.pattern.map((value, index) => {
            const scrape = currentSlot.scrapeSteps?.[index] ?? 0;
            const gesture = selectedVoice === "guira" && scrape > 0 ? `arrasto de ${scrape} semicolcheias` : value === 0 ? "silêncio" : selectedVoice === "guira" ? (value === 2 ? "toque seco acentuado" : "toque seco") : (value === 2 ? "acento" : "toque normal");
            return <button key={index} type="button" onClick={() => updateCell(index)} aria-label={`Passo ${index + 1}: ${gesture}`} aria-pressed={value > 0} className={`step-pad ${value === 2 ? "step-pad-accent" : value === 1 ? "step-pad-on" : "step-pad-off"} ${scrape > 0 ? "ring-2 ring-sol" : ""}`}><span className="step-pad-count">{scrape > 0 ? `${index + 1} ↗` : index + 1}</span><span className="step-pad-subdivision">{STEP_NAMES[index]}</span><span className="step-pad-state" aria-hidden="true" /></button>;
          })}''',
        "visualização dos gestos no compositor",
    )
    s = replace_once(
        s,
        '''<p className="mt-2 text-[11px] text-tinta/50">Clique para alternar entre silêncio, toque normal e acento.</p></>''',
        '''{selectedVoice === "guira" ? <div className="mt-4 rounded-xl bg-areia p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="composition-reco-reco-length" className="text-xs font-extrabold text-lago">Duração dos próximos arrastos</label><span className="text-xs font-black text-sol-700">{scrapeLengthSteps} semicolcheias</span></div>
              <input id="composition-reco-reco-length" className="mt-2 w-full accent-[#E77948]" type="range" min="1" max="64" step="1" value={scrapeLengthSteps} onChange={(event) => setScrapeLengthSteps(Number(event.target.value))} />
              <div className="flex justify-between text-[10px] font-semibold text-tinta/50"><span>1 · curto</span><span>16 · 1 compasso</span><span>64 · 4 compassos</span></div>
              <p className="mt-2 text-[11px] leading-relaxed text-tinta/60">Silêncio → seco → arrasto ↗ → seco acentuado → silêncio. O arrasto continua entre compassos e se mantém durante a reprodução da música inteira.</p>
            </div> : <p className="mt-2 text-[11px] text-tinta/50">Clique para alternar entre silêncio, toque normal e acento.</p>}</>''',
        "slider de duração na composição",
    )
    write(p, s)
else:
    print("[reco-reco] MusicCompositionStudio.tsx não está presente; o compositor multipista não recebeu o controle nesta instalação.")

print("Patch de reco-reco aplicado aos arquivos disponíveis.")
PY

# Atualizações de código foram escritas; primeiro valide o diff e os testes.
echo
echo "[reco-reco] Conferindo espaços e conflitos..."
git diff --check

echo
echo "[reco-reco] TypeScript..."
npm run typecheck

echo
echo "[reco-reco] ESLint dos arquivos alterados..."
ESLINT_FILES=(
  "src/lib/music.ts"
  "src/lib/music-preview.ts"
  "src/lib/music-sample-library.ts"
  "src/app/api/music/import-cc0-kit/route.ts"
  "src/components/MusicStudioAdmin.tsx"
  "docs/AMOSTRAS-PERCUSSAO-CC0.md"
)
if [[ -f "$ROOT/src/components/MusicCompositionStudio.tsx" ]]; then
  ESLINT_FILES+=("src/components/MusicCompositionStudio.tsx")
fi
npx eslint "${ESLINT_FILES[@]}"

echo
echo "[reco-reco] Build de produção..."
npm run build

trap - ERR

echo
echo "[reco-reco] Instalação concluída."
echo "Backup: $BACKUP"
echo
echo "Arquivos alterados:"
for file in "${FILES[@]}"; do echo "  - $file"; done

echo
echo "Nenhum commit ou push foi feito automaticamente. Revise o diff e publique apenas os arquivos acima."
