import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { markNotificationRead, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * Marca uma notificação como lida. Só funciona para quem é destinatário;
 * para os demais responde 404, sem revelar que a notificação existe.
 */
export async function POST(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as notificações." }, 401);

  const notificationId = parsePositiveInt((await context.params).id);
  if (!notificationId) return json({ error: "Notificação não encontrada." }, 404);

  const ok = await markNotificationRead(user.id, notificationId);
  if (!ok) return json({ error: "Notificação não encontrada." }, 404);
  return json({ ok: true });
}
