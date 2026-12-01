import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { musicInstrumentSettings, musicSoundSamples } from "@/db/schema";
import {
  EMPTY_COMPOSITION,
  INSTRUMENTS,
  createDefaultSoundSlot,
  normalizeComposition,
  normalizeSoundSlots,
  type Voice,
} from "@/lib/music";
import {
  CC0_SAMPLE_MISSING_VOICES,
  CC0_SAMPLE_PREFIX,
  PUBLIC_CC0_SAMPLES,
  type PublicCc0Sample,
} from "@/lib/music-sample-library";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(["cdn.freesound.org"]);
const KIT_LABEL = (sample: PublicCc0Sample) => `${CC0_SAMPLE_PREFIX}${sample.key} · ${sample.title} (${sample.creator})`;
const EMPTY_PATTERN = () => Array(16).fill(0) as number[];

async function downloadSample(sample: PublicCc0Sample) {
  const target = new URL(sample.audioUrl);
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    throw new Error("Origem de áudio não autorizada.");
  }

  const response = await fetch(target, {
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: "audio/mpeg,audio/*;q=0.9,*/*;q=0.1" },
  });
  if (!response.ok) throw new Error(`A origem respondeu ${response.status}.`);
  const finalUrl = new URL(response.url || sample.audioUrl);
  if (finalUrl.protocol !== "https:" || !ALLOWED_HOSTS.has(finalUrl.hostname)) {
    throw new Error("A origem redirecionou para um domínio não autorizado.");
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_AUDIO_BYTES) throw new Error("O arquivo excede o limite de 5 MB.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) {
    throw new Error("O áudio está vazio ou excede o limite de 5 MB.");
  }

  const responseMime = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (responseMime && !responseMime.startsWith("audio/") && responseMime !== "application/octet-stream") {
    throw new Error("A origem não devolveu um arquivo de áudio.");
  }
  return { bytes, mime: responseMime.startsWith("audio/") ? responseMime : "audio/mpeg" };
}

function firstFreeSlotId(slots: { id: string }[], usedSampleIds: Set<string>) {
  const usedSlots = new Set(slots.map((slot) => slot.id));
  for (let index = 1; index <= 10; index++) {
    const candidate = `sound-${index}`;
    if (!usedSlots.has(candidate) && !usedSampleIds.has(candidate)) return candidate;
  }
  return null;
}

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para importar a biblioteca de sons." }, 401);
  if (!isMusicAdmin(user)) return json({ error: "Apenas administradores autorizados podem importar a biblioteca de sons." }, 403);

  // Download and validate the allowlisted files before writing anything to the database.
  const downloads = await Promise.all(PUBLIC_CC0_SAMPLES.map(async (sample) => {
    try {
      return { sample, downloaded: await downloadSample(sample), error: null as string | null };
    } catch (error) {
      return { sample, downloaded: null, error: error instanceof Error ? error.message : "Falha ao baixar o áudio." };
    }
  }));

  const successful: { sample: PublicCc0Sample; downloaded: Awaited<ReturnType<typeof downloadSample>> }[] = [];
  for (const item of downloads) {
    if (item.downloaded) successful.push({ sample: item.sample, downloaded: item.downloaded });
  }
  if (!successful.length) {
    return json({
      error: "Não foi possível obter as gravações CC0. Nenhuma amostra foi gravada no banco.",
      failures: downloads.filter((item) => item.error).map((item) => ({ sample: item.sample.title, error: item.error })),
    }, 502);
  }

  // Retira apenas os sons antigos do próprio kit oficial. Gravações enviadas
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
  const sampleRows = await db.select({ voice: musicSoundSamples.voice, slotId: musicSoundSamples.slotId, sampleName: musicSoundSamples.sampleName }).from(musicSoundSamples);
  const settingsByVoice = new Map(settingsRows.map((row) => [row.voice as Voice, row]));
  const currentSampleRows = [...sampleRows];
  const samplesByVoice = new Map<Voice, typeof currentSampleRows>();
  for (const row of currentSampleRows) {
    const voice = row.voice as Voice;
    const group = samplesByVoice.get(voice) ?? [];
    group.push(row);
    samplesByVoice.set(voice, group);
  }

  const importsByVoice = new Map<Voice, number>();
  const failures = downloads.filter((item) => item.error).map((item) => ({ sample: item.sample.title, error: item.error }));
  const importedSources: { voice: Voice; slotId: string; name: string; sourceUrl: string }[] = [];

  for (const item of successful) {
    const { sample, downloaded } = item;
    const instrument = INSTRUMENTS.find((entry) => entry.id === sample.voice);
    if (!instrument) continue;

    const settingsRow = settingsByVoice.get(sample.voice);
    const slots = normalizeSoundSlots(settingsRow?.soundSlots, instrument);
    const samplesForVoice = samplesByVoice.get(sample.voice) ?? [];
    const ownLabel = KIT_LABEL(sample);
    const previousOwnSample = samplesForVoice.find((entry) => entry.sampleName === ownLabel);

    let slotId = previousOwnSample?.slotId ?? null;
    let slot = slotId ? slots.find((entry) => entry.id === slotId) ?? null : null;

    if (!slotId) {
      const firstSlot = slots.find((entry) => entry.id === "sound-1");
      const hasLegacySample = Boolean(settingsRow?.sampleData);
      const firstSlotHasManualSample = samplesForVoice.some((entry) => entry.slotId === "sound-1" && !entry.sampleName.startsWith(CC0_SAMPLE_PREFIX));
      if (firstSlot && !hasLegacySample && !firstSlotHasManualSample && !samplesForVoice.some((entry) => entry.slotId === "sound-1")) {
        slotId = "sound-1";
        slot = firstSlot;
      } else if (!firstSlot && !hasLegacySample && !firstSlotHasManualSample && !samplesForVoice.some((entry) => entry.slotId === "sound-1")) {
        slotId = "sound-1";
      } else {
        slotId = firstFreeSlotId(slots, new Set(samplesForVoice.map((entry) => entry.slotId)));
      }
    }

    if (!slotId) {
      failures.push({ sample: sample.title, error: `O instrumento ${instrument.name} já usa os 10 tipos de som; nenhum foi sobrescrito.` });
      continue;
    }

    if (!slot) {
      const existingIndex = slots.findIndex((entry) => entry.id === slotId);
      if (existingIndex >= 0) slot = slots[existingIndex];
      else {
        const numericId = Number(slotId.replace("sound-", ""));
        const fresh = createDefaultSoundSlot(instrument, numericId - 1);
        slot = { ...fresh, id: slotId, pattern: sample.pattern ? [...sample.pattern] : (slots.length ? EMPTY_PATTERN() : [...instrument.pattern]) };
        slots.push(slot);
      }
    }

    slot.name = sample.title.slice(0, 36);
    slot.source = "sample";
    slot.samplePlayback = {
      pitchSemitones: sample.pitchSemitones ?? 0,
      durationSeconds: sample.durationSeconds,
    };

    const existingIndex = slots.findIndex((entry) => entry.id === slotId);
    if (existingIndex >= 0) slots[existingIndex] = slot;
    else slots.push(slot);

    await db.insert(musicSoundSamples).values({
      voice: sample.voice,
      slotId,
      sampleData: downloaded.bytes.toString("base64"),
      sampleMime: downloaded.mime,
      sampleName: ownLabel,
    }).onConflictDoUpdate({
      target: [musicSoundSamples.voice, musicSoundSamples.slotId],
      set: {
        sampleData: downloaded.bytes.toString("base64"),
        sampleMime: downloaded.mime,
        sampleName: ownLabel,
        updatedAt: new Date(),
      },
    });

    const composition = normalizeComposition(settingsRow?.composition ?? EMPTY_COMPOSITION);
    const legacyPattern = slots[0]?.pattern ?? [...instrument.pattern];
    await db.insert(musicInstrumentSettings).values({
      voice: sample.voice,
      pattern: legacyPattern,
      sampleData: null,
      sampleMime: null,
      sampleName: null,
      soundSlots: slots,
      composition,
    }).onConflictDoUpdate({
      target: musicInstrumentSettings.voice,
      set: {
        pattern: legacyPattern,
        soundSlots: slots,
        composition,
        updatedAt: new Date(),
      },
    });

    const refreshedSettings = { ...settingsRow, voice: sample.voice, pattern: legacyPattern, soundSlots: slots, composition };
    settingsByVoice.set(sample.voice, refreshedSettings as typeof settingsRows[number]);
    const voiceSamples = samplesByVoice.get(sample.voice) ?? [];
    const existingSample = voiceSamples.find((entry) => entry.slotId === slotId);
    if (existingSample) existingSample.sampleName = ownLabel;
    else voiceSamples.push({ voice: sample.voice, slotId, sampleName: ownLabel });
    samplesByVoice.set(sample.voice, voiceSamples);
    importsByVoice.set(sample.voice, (importsByVoice.get(sample.voice) ?? 0) + 1);
    importedSources.push({ voice: sample.voice, slotId, name: sample.title, sourceUrl: sample.sourceUrl });
  }

  const importedCount = importedSources.length;
  return json({
    ok: importedCount > 0,
    importedCount,
    importedVoices: Array.from(importsByVoice.entries()).map(([voice, count]) => ({ voice, count })),
    missingVoices: CC0_SAMPLE_MISSING_VOICES,
    note: "O timbal baiano permanece em síntese: as gravações gratuitas encontradas eram de timbales cubanos, de bateria eletrônica ou não tinham licença compatível com redistribuição em sampler.",
    sources: importedSources,
    failures,
  }, importedCount ? 200 : 502);
}
