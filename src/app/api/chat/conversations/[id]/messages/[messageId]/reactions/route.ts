import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json, readBody } from "@/lib/api";
import {
  cleanReactionEmoji,
  parsePositiveInt,
  toggleMessageReaction,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; messageId: string }> };

/** Alterna a reação com emoji da pessoa logada (somente participantes). */
export async function POST(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para reagir." }, 401);
  const params = await context.params;
  const conversationId = parsePositiveInt(params.id);
  const messageId = parsePositiveInt(params.messageId);
  if (!conversationId || !messageId) return json({ error: "Mensagem não encontrada." }, 404);
  const body = await readBody(req);
  const emoji = cleanReactionEmoji(body.emoji);
  if (!emoji) return json({ error: "Escolha um emoji válido para reagir." }, 400);
  const result = await toggleMessageReaction(conversationId, messageId, user.id, emoji);
  if (!result.ok) return json({ error: result.error }, result.status);
  after(() => {
    void publishChatEvent({
      type: "reaction",
      conversationId,
      messageId,
      senderId: user.id,
    });
  });
  return json({ reactions: result.reactions, reacted: result.reacted });
}
