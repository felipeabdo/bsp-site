import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getArrangementShareForParticipant, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Abre o estudo enviado somente para remetente e destinatário. */
export async function GET(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para abrir o estudo." }, 401);
  const shareId = parsePositiveInt((await context.params).id);
  if (!shareId) return json({ error: "Estudo não encontrado." }, 404);
  const result = await getArrangementShareForParticipant(shareId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ share: result.share });
}
