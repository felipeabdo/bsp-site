import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { parsePositiveInt, updateChatGroup } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Renomeia o grupo e/ou troca a foto (admin do grupo ou do site). */
export async function PATCH(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para mudar o grupo." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Grupo não encontrado." }, 404);
  const body = await readBody(req);
  const result = await updateChatGroup(conversationId, user, {
    name: body.name,
    photoData: body.photoData,
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
}
