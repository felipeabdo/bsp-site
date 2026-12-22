import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json } from "@/lib/api";
import { deleteChatMessage, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; messageId: string }> };

/**
 * Apaga a própria mensagem, para os dois lados da conversa.
 * Só quem enviou pode apagar: o outro participante recebe 403, mesmo
 * adivinhando o id. A mensagem some e vira um aviso discreto; o
 * conteúdo, a mídia, o arranjo e as reações não voltam a aparecer.
 */
export async function DELETE(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para apagar a mensagem." }, 401);
  const params = await context.params;
  const conversationId = parsePositiveInt(params.id);
  const messageId = parsePositiveInt(params.messageId);
  if (!conversationId || !messageId) {
    return json({ error: "Mensagem não encontrada." }, 404);
  }
  const result = await deleteChatMessage(conversationId, messageId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  after(() => {
    void publishChatEvent({
      type: "delete",
      conversationId,
      messageId,
      senderId: user.id,
    });
  });
  return json({ message: result.message, alreadyDeleted: result.alreadyDeleted });
}
