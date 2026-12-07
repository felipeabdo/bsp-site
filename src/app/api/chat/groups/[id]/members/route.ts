import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  addGroupMembers,
  parsePositiveInt,
  removeGroupMember,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Adiciona pessoas ao grupo (admin do grupo ou do site). */
export async function POST(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para mudar o grupo." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Grupo não encontrado." }, 404);
  const body = await readBody(req);
  const result = await addGroupMembers(conversationId, user, body.memberIds);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ added: result.added }, 201);
}

/** Remove uma pessoa do grupo (?userId=) — ou sai do grupo. */
export async function DELETE(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para mudar o grupo." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Grupo não encontrado." }, 404);
  const url = new URL(req.url);
  const memberId = parsePositiveInt(url.searchParams.get("userId") ?? undefined);
  if (!memberId) return json({ error: "Escolha quem sai do grupo." }, 400);
  const result = await removeGroupMember(conversationId, user, memberId);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
}
