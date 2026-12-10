import { eq } from "drizzle-orm";
import { db } from "@/db";
import { musicCompositions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json, readBody, str } from "@/lib/api";
import { normalizeSongArrangement } from "@/lib/music";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para editar composições." }, 401);
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId < 1) return json({ error: "Composição não encontrada." }, 404);
  const [existing] = await db.select({ createdBy: musicCompositions.createdBy }).from(musicCompositions).where(eq(musicCompositions.id, numericId));
  if (!existing) return json({ error: "Composição não encontrada." }, 404);
  if (!isMusicAdmin(user) && existing.createdBy !== user.memberId) return json({ error: "Esta composição não é sua." }, 403);
  const body = await readBody(req);
  const title = str(body.title, 100);
  const bpm = typeof body.bpm === "number" ? Math.round(body.bpm) : 92;
  const rawArrangement = body.arrangement;
  if (!title) return json({ error: "Dê um nome para a composição." }, 400);
  if (bpm < 40 || bpm > 220) return json({ error: "O andamento deve estar entre 40 e 220 BPM." }, 400);
  if (!rawArrangement || typeof rawArrangement !== "object" || !Array.isArray((rawArrangement as { sections?: unknown }).sections)) {
    return json({ error: "A composição precisa conter ao menos uma parte." }, 400);
  }
  const sections = (rawArrangement as { sections: unknown[] }).sections;
  if (sections.length < 1 || sections.length > 32) return json({ error: "A composição deve ter entre 1 e 32 partes." }, 400);
  const arrangement = normalizeSongArrangement(rawArrangement);
  const [updated] = await db.update(musicCompositions).set({
    title,
    bpm,
    arrangement,
    updatedAt: new Date(),
  }).where(eq(musicCompositions.id, numericId)).returning({ id: musicCompositions.id });
  if (!updated) return json({ error: "Composição não encontrada." }, 404);
  return json({ ok: true, id: updated.id });
}

export async function DELETE(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para excluir composições." }, 401);
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId < 1) return json({ error: "Composição não encontrada." }, 404);
  const [existing] = await db.select({ createdBy: musicCompositions.createdBy }).from(musicCompositions).where(eq(musicCompositions.id, numericId));
  if (!existing) return json({ error: "Composição não encontrada." }, 404);
  if (!isMusicAdmin(user) && existing.createdBy !== user.memberId) return json({ error: "Esta composição não é sua." }, 403);
  const [deleted] = await db.delete(musicCompositions).where(eq(musicCompositions.id, numericId)).returning({ id: musicCompositions.id });
  if (!deleted) return json({ error: "Composição não encontrada." }, 404);
  return json({ ok: true });
}
