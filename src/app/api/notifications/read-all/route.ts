import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { markAllNotificationsRead } from "@/lib/communications";

export const dynamic = "force-dynamic";

/** Marca todas as notificações da pessoa logada como lidas. */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as notificações." }, 401);
  const updated = await markAllNotificationsRead(user.id);
  return json({ ok: true, updated });
}
