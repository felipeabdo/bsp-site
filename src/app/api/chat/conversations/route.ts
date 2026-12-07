import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  getOrCreateConversation,
  getPerson,
  isAdmin,
  listConversations,
  parsePositiveInt,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/** Conversas da pessoa logada, com última mensagem e não lidas. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const conversations = await listConversations(user.id);
  const unreadTotal = conversations.reduce((sum, item) => sum + item.unreadCount, 0);
  // isAdmin: só administradores do site podem criar grupos.
  return json({ conversations, unreadTotal, isAdmin: isAdmin(user) });
}

/** Abre (ou reaproveita) a conversa direta com outra pessoa cadastrada. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);

  const body = await readBody(req);
  const otherId = parsePositiveInt(body.userId);
  if (!otherId) return json({ error: "Escolha uma pessoa para conversar." }, 400);
  if (otherId === user.id) {
    return json({ error: "Você não pode conversar consigo mesmo." }, 400);
  }
  const other = await getPerson(otherId);
  if (!other) return json({ error: "Pessoa não encontrada." }, 404);

  const conversation = await getOrCreateConversation(user.id, otherId);
  return json({ conversationId: conversation.id, other }, 201);
}
