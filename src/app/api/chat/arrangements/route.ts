import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { chatArrangementShares, chatMessages, musicCompositions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { ensureCommunicationsSchema, getPerson } from "@/lib/communications";
import { normalizeSongArrangement, sectionTrackEntries } from "@/lib/music";

export const dynamic = "force-dynamic";

/**
 * Estudos recebidos na conversa (coleção do estúdio): os
 * compartilhamentos de arranjo cujo destinatário é quem pede, mais
 * recentes primeiro. Só leitura: nada aqui altera o estudo. O
 * compartilhamento cuja mensagem foi apagada não volta à lista
 * (a mesma defesa de GET /api/chat/arrangements/[id]).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para ver seus estudos." }, 401);
  await ensureCommunicationsSchema();
  const rows = await db
    .select({
      id: chatArrangementShares.id,
      conversationId: chatArrangementShares.conversationId,
      senderId: chatArrangementShares.senderId,
      sourceCompositionId: chatArrangementShares.sourceCompositionId,
      title: chatArrangementShares.title,
      bpm: chatArrangementShares.bpm,
      arrangement: chatArrangementShares.arrangement,
      createdAt: chatArrangementShares.createdAt,
    })
    .from(chatArrangementShares)
    .where(eq(chatArrangementShares.recipientId, user.id))
    .orderBy(desc(chatArrangementShares.createdAt))
    .limit(100);
  const ids = rows.map((row) => row.id);
  const deletedIds = new Set<number>();
  if (ids.length) {
    const deleted = await db
      .select({ shareId: chatMessages.arrangementShareId })
      .from(chatMessages)
      .where(and(inArray(chatMessages.arrangementShareId, ids), isNotNull(chatMessages.deletedAt)));
    for (const row of deleted) if (row.shareId) deletedIds.add(row.shareId);
  }
  const visible = rows.filter((row) => !deletedIds.has(row.id));
  const sourceIds = [
    ...new Set(visible.map((row) => row.sourceCompositionId).filter((id): id is number => typeof id === "number")),
  ];
  const sourceTitles = new Map<number, string>();
  if (sourceIds.length) {
    const sources = await db
      .select({ id: musicCompositions.id, title: musicCompositions.title })
      .from(musicCompositions)
      .where(inArray(musicCompositions.id, sourceIds));
    for (const source of sources) sourceTitles.set(source.id, source.title);
  }
  const shares = [];
  for (const row of visible) {
    const sender = await getPerson(row.senderId);
    const arrangement = normalizeSongArrangement(row.arrangement);
    const voices = [
      ...new Set(arrangement.sections.flatMap((section) => sectionTrackEntries(section).map((entry) => entry.label))),
    ];
    shares.push({
      shareId: row.id,
      conversationId: row.conversationId,
      title: row.title,
      bpm: row.bpm,
      senderName: sender?.displayName ?? null,
      createdAt: row.createdAt.toISOString(),
      sections: arrangement.sections.length,
      voices,
      sourceTitle: row.sourceCompositionId ? (sourceTitles.get(row.sourceCompositionId) ?? null) : null,
    });
  }
  return json({ shares });
}
