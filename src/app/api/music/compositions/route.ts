import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { musicCompositions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json, readBody, str } from "@/lib/api";
import { normalizeSongArrangement } from "@/lib/music";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para acessar as composições." }, 401);
  // ?minhas=1: so as criacoes de quem pede — a biblioteca propria do
  // estudio nunca mistura composicoes de outras pessoas, nem para o
  // admin (sem o parametro, o admin continua vendo todas, como antes).
  const onlyMine = new URL(req.url).searchParams.get("minhas") === "1";
  // Admin ve todas; integrante ve so as proprias (createdBy = seu memberId).
  const admin = !onlyMine && isMusicAdmin(user);
  const base = db.select({
    id: musicCompositions.id,
    title: musicCompositions.title,
    bpm: musicCompositions.bpm,
    arrangement: musicCompositions.arrangement,
    updatedAt: musicCompositions.updatedAt,
  }).from(musicCompositions);
  const rows = admin
    ? await base.orderBy(desc(musicCompositions.updatedAt)).limit(100)
    : await base.where(eq(musicCompositions.createdBy, user.memberId)).orderBy(desc(musicCompositions.updatedAt)).limit(100);
  return json({ compositions: rows });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para criar composições." }, 401);
  const body = await readBody(req);
  const title = str(body.title, 100);
  const bpm = typeof body.bpm === "number" ? Math.round(body.bpm) : 92;
  const rawArrangement = body.arrangement;
  if (!title) return json({ error: "Dê um nome para a composição." }, 400);
  if (bpm < 40 || bpm > 220) return json({ error: "O andamento deve estar entre 40 e 220 BPM." }, 400);
  if (!rawArrangement || typeof rawArrangement !== "object" || !Array.isArray((rawArrangement as { sections?: unknown }).sections)) {
    return json({ error: "A composição precisa conter ao menos uma parte." }, 400);
  }
  if ((rawArrangement as { sections: unknown[] }).sections.length < 1 || (rawArrangement as { sections: unknown[] }).sections.length > 32) {
    return json({ error: "A composição deve ter entre 1 e 32 partes." }, 400);
  }
  const arrangement = normalizeSongArrangement(rawArrangement);
  const [created] = await db.insert(musicCompositions).values({
    title,
    bpm,
    arrangement,
    createdBy: user.memberId,
  }).returning({ id: musicCompositions.id });
  return json({ ok: true, id: created.id });
}
