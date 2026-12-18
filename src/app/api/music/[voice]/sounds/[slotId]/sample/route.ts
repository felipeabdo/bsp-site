import { and, eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { db } from "@/db";
import { musicInstrumentSettings, musicSoundSamples } from "@/db/schema";
import { INSTRUMENTS, resolveVoiceId, type Voice } from "@/lib/music";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "audio/wav", "audio/wave", "audio/x-wav", "audio/mpeg", "audio/mp3",
  "audio/ogg", "audio/webm", "audio/mp4", "audio/aac", "audio/flac",
  "audio/x-flac", "audio/aiff", "audio/x-aiff", "audio/m4a", "audio/x-m4a",
]);
type Ctx = { params: Promise<{ voice: string; slotId: string }> };
async function resolve(ctx: Ctx) {
  const { voice, slotId } = await ctx.params;
  const resolved = resolveVoiceId(voice);
  if (!resolved || !/^sound-[1-9]$|^sound-10$/.test(slotId)) return null;
  return { voice: resolved, slotId };
}
async function adminError() {
  const user = await getCurrentUser();
  return isMusicAdmin(user) ? null : json({ error: "Apenas administradores autorizados podem gerenciar gravações." }, user ? 403 : 401);
}
// Sons base embarcados no repositório (Guira, surdos e dobra): a gravação
// real do Felipe, com prioridade sobre qualquer sample antigo
// guardado no banco publicado (era a textura antiga do kit CC0).
const BUNDLED_BASE_FILES: Partial<Record<Voice, { dir: string; files: Record<string, { file: string; mime: string }> }>> = {
  guira: { dir: "guira", files: { "sound-1": { file: "1 tempo curto seco.wav", mime: "audio/wav" }, "sound-2": { file: "2 tempos arrastado.wav", mime: "audio/wav" } } },
  surdo: { dir: "surdo", files: { "sound-1": { file: "surdo-1-grave-v2.mp3", mime: "audio/mpeg" } } },
  surdo2: { dir: "surdo", files: { "sound-1": { file: "surdo-2-agudo-v2.mp3", mime: "audio/mpeg" } } },
  dobra: { dir: "surdo", files: { "sound-1": { file: "dobra-v2.mp3", mime: "audio/mpeg" } } },
};

function bundledBaseFile(target: { voice: Voice; slotId: string }): { dir: string; file: string; mime: string } | null {
  const entry = BUNDLED_BASE_FILES[target.voice]?.files[target.slotId];
  return entry ? { dir: BUNDLED_BASE_FILES[target.voice]!.dir, ...entry } : null;
}

export async function GET(_req: Request, ctx: Ctx) {
  const target = await resolve(ctx);
  if (!target) return json({ error: "Som não encontrado." }, 404);
  // Sons base embarcados no repositório (Guira, surdos e dobra): têm
  // prioridade sobre qualquer sample antigo guardado no banco
  // publicado (era a textura antiga do kit CC0 que soava lá).
  const bundled = bundledBaseFile(target);
  if (bundled) {
    const bytes = await readFile(join(process.cwd(), "public", "audio", bundled.dir, bundled.file));
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": bundled.mime, "Content-Length": String(bytes.byteLength), "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" } });
  }
  const [row] = await db.select({ data: musicSoundSamples.sampleData, mime: musicSoundSamples.sampleMime, name: musicSoundSamples.sampleName })
    .from(musicSoundSamples).where(and(eq(musicSoundSamples.voice, target.voice), eq(musicSoundSamples.slotId, target.slotId))).limit(1);
  if (row) {
    const bytes = Buffer.from(row.data, "base64");
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": row.mime, "Content-Length": String(bytes.byteLength), "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" } });
  }
  // Compatibility: the old single upload remains available as the first sound of an instrument.
  if (target.slotId === "sound-1") {
    const [legacy] = await db.select({ data: musicInstrumentSettings.sampleData, mime: musicInstrumentSettings.sampleMime })
      .from(musicInstrumentSettings).where(eq(musicInstrumentSettings.voice, target.voice)).limit(1);
    if (legacy?.data) {
      const bytes = Buffer.from(legacy.data, "base64");
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": legacy.mime ?? "audio/wav", "Content-Length": String(bytes.byteLength), "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" } });
    }
  }
  return json({ error: "Este tipo de som ainda não tem gravação." }, 404);
}
export async function POST(req: Request, ctx: Ctx) {
  const denied = await adminError();
  if (denied) return denied;
  const target = await resolve(ctx);
  if (!target) return json({ error: "Som não encontrado." }, 404);
  if (bundledBaseFile(target)) return json({ error: "Este som é fixo e embarcado no site; não pode ser trocado pelo editor." }, 409);
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: "Envie um arquivo de áudio válido." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Selecione um arquivo de áudio." }, 400);
  if (file.size < 1 || file.size > MAX_AUDIO_BYTES) return json({ error: "O áudio deve ter até 5 MB." }, 400);
  if (!ALLOWED_MIME.has(file.type)) return json({ error: "Formato não suportado. Use WAV, MP3, OGG, WebM, M4A/AAC, FLAC ou AIFF." }, 400);
  const sampleData = Buffer.from(await file.arrayBuffer()).toString("base64");
  await db.insert(musicSoundSamples).values({ voice: target.voice, slotId: target.slotId, sampleData, sampleMime: file.type, sampleName: file.name.slice(0, 180) })
    .onConflictDoUpdate({ target: [musicSoundSamples.voice, musicSoundSamples.slotId], set: { sampleData, sampleMime: file.type, sampleName: file.name.slice(0, 180), updatedAt: new Date() } });
  if (target.slotId === "sound-1") await db.update(musicInstrumentSettings)
    .set({ sampleData: null, sampleMime: null, sampleName: null, updatedAt: new Date() })
    .where(eq(musicInstrumentSettings.voice, target.voice));
  return json({ ok: true, name: file.name });
}
export async function DELETE(_req: Request, ctx: Ctx) {
  const denied = await adminError();
  if (denied) return denied;
  const target = await resolve(ctx);
  if (!target) return json({ error: "Som não encontrado." }, 404);
  if (bundledBaseFile(target)) return json({ error: "Este som é fixo e embarcado no site; não pode ser removido pelo editor." }, 409);
  await db.delete(musicSoundSamples).where(and(eq(musicSoundSamples.voice, target.voice), eq(musicSoundSamples.slotId, target.slotId)));
  if (target.slotId === "sound-1") await db.update(musicInstrumentSettings)
    .set({ sampleData: null, sampleMime: null, sampleName: null, updatedAt: new Date() })
    .where(eq(musicInstrumentSettings.voice, target.voice));
  return json({ ok: true });
}
