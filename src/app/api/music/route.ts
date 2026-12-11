import { db } from "@/db";
import { musicInstrumentSettings, musicSoundSamples } from "@/db/schema";
import {
  INSTRUMENTS,
  EMPTY_COMPOSITION,
  beatStepsForLength,
  canonicalTrackId,
  legacyVoiceId,
  normalizeBeatSteps,
  normalizeComposition,
  normalizeSoundSlots,
  trackInstanceNumber,
  voiceFromTrackId,
  type BeatSteps,
  type Instrument,
  type Voice,
  type SoundSlot,
} from "@/lib/music";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json, readBody } from "@/lib/api";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const NO_CACHE = { "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate", Pragma: "no-cache", Expires: "0", "Content-Type": "application/json; charset=utf-8" };
const VOICES = new Set<Voice>(INSTRUMENTS.map((instrument) => instrument.id));

type SettingsRow = {
  voice: string;
  pattern: number[] | null;
  sampleMime: string | null;
  sampleName: string | null;
  soundSlots: unknown;
  composition: unknown;
};

type InstrumentConfig = {
  /** Id da instância ("timbau", "timbau#2"…). */
  trackId: string;
  /** Voz base do instrumento. */
  voice: Voice;
  beatSteps: BeatSteps;
  soundSlots: SoundSlot[];
  composition: ReturnType<typeof normalizeComposition>;
};

/**
 * Monta a configuração pública de uma instância a partir da linha
 * salva. A coluna `voice` é texto (chave primária), então guarda o
 * id da instância ("timbau#2") sem migração; a normalização usa
 * sempre o instrumento da voz base e preserva o tamanho do editor
 * de batidas (16/32/64) e a pauta de vários compassos.
 */
function buildConfig(
  instrument: Instrument,
  trackId: string,
  row: SettingsRow | undefined,
  samples: Map<string, string>,
): InstrumentConfig {
  const legacyBeatSteps = !row?.soundSlots && Array.isArray(row?.pattern)
    ? beatStepsForLength(row.pattern.length)
    : undefined;
  let slots = normalizeSoundSlots(row?.soundSlots, instrument, legacyBeatSteps);
  // Keep older installations working: lift the previous instrument-wide pattern into slot 1.
  if (!row?.soundSlots && Array.isArray(row?.pattern) && [16, 32, 64].includes(row.pattern.length) && slots[0]) {
    const totalSteps = row.pattern.length;
    const legacyPattern = row.pattern.map((v) => v === 1 || v === 2 ? v : 0);
    if (instrument.id === "guira") {
      const guiraEvents = Array(totalSteps * 3).fill(0);
      const guiraDurations = Array(totalSteps * 3).fill(0);
      legacyPattern.forEach((velocity, index) => {
        if (velocity > 0) { guiraEvents[index * 3] = 1; guiraDurations[index * 3] = 0.25; } // seco fixo: 1 passo
      });
      slots[0] = { ...slots[0], pattern: legacyPattern, guiraEvents, guiraDurations };
    } else if (instrument.id === "timbau") {
      // Padrão antigo (1 passo) vira open simples; a migração dos 3
      // slots já aconteceu em normalizeSoundSlots, mas este
      // levantamento só vê o padrão único da linha antiga.
      const timbauEvents = Array(totalSteps * 3).fill(0);
      const timbauDurations = Array(totalSteps * 3).fill(0);
      legacyPattern.forEach((velocity, index) => {
        if (velocity > 0) { timbauEvents[index * 3] = 1; timbauDurations[index * 3] = 0.25; } // open simples
      });
      slots[0] = { ...slots[0], pattern: legacyPattern, timbauEvents, timbauDurations };
    } else { slots[0] = { ...slots[0], pattern: legacyPattern }; }
  }
  if (!row?.soundSlots && row?.sampleMime && slots[0]) slots[0] = { ...slots[0], source: "sample" };
  // As gravações são da voz base: instâncias repetidas compartilham
  // os samples da primária (só padrão/pauta são próprios).
  if (!row?.soundSlots && slots[0] && samples.has(`${instrument.id}:${slots[0].id}`)) {
    slots[0] = { ...slots[0], source: "sample" };
  }
  return {
    trackId,
    voice: instrument.id,
    beatSteps: beatStepsForLength(slots[0]?.pattern.length ?? 16),
    soundSlots: slots,
    composition: normalizeComposition(row?.composition ?? EMPTY_COMPOSITION),
  };
}

export async function GET() {
  const [rows, sampleRows] = await Promise.all([
    db.select({
      voice: musicInstrumentSettings.voice,
      pattern: musicInstrumentSettings.pattern,
      sampleMime: musicInstrumentSettings.sampleMime,
      sampleName: musicInstrumentSettings.sampleName,
      soundSlots: musicInstrumentSettings.soundSlots,
      composition: musicInstrumentSettings.composition,
    }).from(musicInstrumentSettings),
    db.select({ voice: musicSoundSamples.voice, slotId: musicSoundSamples.slotId, name: musicSoundSamples.sampleName }).from(musicSoundSamples),
  ]);
  const overrides = new Map(rows.map((row) => [row.voice, row as SettingsRow]));
  const samples = new Map(sampleRows.map((row) => [`${row.voice}:${row.slotId}`, row.name]));
  // Guira: seco/arrastado são arquivos embarcados no repositório;
  // o nome exibido é o deles, não o de um sample antigo do banco.
  samples.set("guira:sound-1", "Guira · 1 tempo curto seco");
  samples.set("guira:sound-2", "Guira · 2 tempos arrastado");
  samples.set("surdo:sound-1", "Surdo 1 · grave — gravação real do bloco");
  samples.set("surdo2:sound-1", "Surdo 2 · agudo — gravação real do bloco");
  const instruments: Record<string, InstrumentConfig> = {};
  const patterns: Record<string, number[]> = {};
  const legacySamples: { voice: string; name: string }[] = [];

  for (const instrument of INSTRUMENTS) {
    // Compat: configurações salvas antes do rename guardam o timbau como "timbal".
    const legacyId = legacyVoiceId(instrument.id);
    const row = overrides.get(instrument.id) ?? (legacyId ? overrides.get(legacyId) : undefined);
    const config = buildConfig(instrument, instrument.id, row, samples);
    instruments[instrument.id] = config;
    patterns[instrument.id] = config.soundSlots[0]?.pattern ?? instrument.pattern;
    if (row?.sampleMime) legacySamples.push({ voice: instrument.id, name: row.sampleName ?? "Gravação antiga" });
  }
  // Instâncias repetidas salvas (ex.: "timbau#2", "timbal#2" antigo):
  // entram ao lado das vozes base, cada uma com padrão/pauta próprios.
  for (const row of rows) {
    const trackId = canonicalTrackId(row.voice);
    if (!trackId || trackInstanceNumber(trackId) <= 1 || instruments[trackId]) continue;
    const voice = voiceFromTrackId(trackId);
    const instrument = voice ? INSTRUMENTS.find((item) => item.id === voice) : undefined;
    if (!instrument) continue;
    const config = buildConfig(instrument, trackId, row as SettingsRow, samples);
    instruments[trackId] = config;
    patterns[trackId] = config.soundSlots[0]?.pattern ?? instrument.pattern;
  }
  return new Response(JSON.stringify({ instruments, samples: Array.from(samples, ([key, name]) => {
    const [voice, slotId] = key.split(":");
    return { voice, slotId, name };
  }), legacySamples, patterns }), {
    headers: NO_CACHE,
  });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!isMusicAdmin(user)) return json({ error: "Apenas administradores autorizados podem editar o estúdio." }, user ? 403 : 401);

  const body = await readBody(req);
  // Aceita a voz base ("timbau") ou a instância ("timbau#2"), em
  // `trackId` (novo) ou `voice` (compatível). A normalização usa o
  // instrumento da voz base; a linha salva guarda o id da instância
  // na coluna de texto `voice`, sem migração.
  const rawTrackId = typeof body.trackId === "string" ? body.trackId : typeof body.voice === "string" ? body.voice : null;
  const trackId = rawTrackId ? canonicalTrackId(rawTrackId) : null;
  const voice = trackId ? voiceFromTrackId(trackId) : null;
  if (!trackId || !voice || !VOICES.has(voice)) return json({ error: "Instrumento não encontrado." }, 400);
  if (typeof body.voice === "string" && voiceFromTrackId(body.voice) !== voice) {
    return json({ error: "A voz não corresponde à instância enviada." }, 400);
  }
  const instrument = INSTRUMENTS.find((item) => item.id === voice)!;

  if (!Array.isArray(body.soundSlots) || body.soundSlots.length > 10) {
    return json({ error: "Cada instrumento pode ter no máximo 10 tipos de som." }, 400);
  }
  // beatSteps explícito (troca de tamanho 16/32/64) manda; sem ele, o
  // tamanho é inferido dos padrões/eventos enviados.
  const beatSteps = body.beatSteps === 16 || body.beatSteps === 32 || body.beatSteps === 64
    ? normalizeBeatSteps(body.beatSteps)
    : undefined;
  const slots = normalizeSoundSlots(body.soundSlots, instrument, beatSteps);
  if (slots.some((slot) => !slot.name.trim() || ![16, 32, 64].includes(slot.pattern.length))) {
    return json({ error: "Cada som precisa de um nome e 16, 32 ou 64 células." }, 400);
  }
  const composition = normalizeComposition(body.composition);
  const legacyPattern = slots[0]?.pattern ?? Array(beatSteps ?? 16).fill(0);

  await db.insert(musicInstrumentSettings)
    .values({ voice: trackId, pattern: legacyPattern, soundSlots: slots, composition })
    .onConflictDoUpdate({
      target: musicInstrumentSettings.voice,
      set: { pattern: legacyPattern, soundSlots: slots, composition, updatedAt: new Date() },
    });
  return new Response(JSON.stringify({
    ok: true,
    soundCount: slots.length,
    trackId,
    voice,
    beatSteps: beatStepsForLength(slots[0]?.pattern.length ?? 16),
  }), {
    headers: NO_CACHE,
  });
}
