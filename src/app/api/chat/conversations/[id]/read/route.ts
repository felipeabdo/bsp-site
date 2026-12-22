import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json } from "@/lib/api";
import {
  getConversationForParticipant,
  markConversationRead,
  parsePositiveInt,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Marca como lidas as mensagens recebidas nesta conversa (participante). */
export async function POST(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);

  await markConversationRead(conversationId, user.id);
  after(() => {
    void publishChatEvent({
      type: "read",
      conversationId,
      senderId: user.id,
    });
  });
  return json({ ok: true });
}
