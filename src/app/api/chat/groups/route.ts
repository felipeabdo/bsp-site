import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  canManageGroup,
  createChatGroup,
  getConversationForParticipant,
  isAdmin,
  listGroupMembers,
  parsePositiveInt,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Grupos de conversa: criar (só administradores do site) e ver os
 * membros de um grupo. A chave de ponta a ponta do grupo é criada no
 * aparelho de quem cria e entregue por envelopes a cada membro — quem
 * entra depois só lê o que chega depois de entrar.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para criar um grupo." }, 401);

  const body = await readBody(req);
  const result = await createChatGroup(
    user,
    body.name,
    body.memberIds,
    body.photoData ?? null,
  );
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ conversationId: result.conversationId }, 201);
}

/** Membros de um grupo (?conversationId=) — ou se posso criar grupos. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver os grupos." }, 401);

  const url = new URL(req.url);
  const conversationId = parsePositiveInt(url.searchParams.get("conversationId") ?? undefined);
  if (!conversationId) return json({ canCreate: isAdmin(user) });

  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);
  if (access.kind !== "group") {
    return json({ error: "Isto não é um grupo." }, 400);
  }
  const members = await listGroupMembers(conversationId);
  return json({
    members,
    isGroupAdmin: access.isGroupAdmin,
    canManage: await canManageGroup(conversationId, user),
  });
}
