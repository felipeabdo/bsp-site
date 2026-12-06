import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { isAdmin, listSentNotifications } from "@/lib/communications";

export const dynamic = "force-dynamic";

/** Histórico de notificações enviadas, com contagens (somente admin). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as notificações." }, 401);
  if (!isAdmin(user)) {
    return json(
      { error: "Somente a administração autorizada pode ver os envios." },
      403,
    );
  }
  const sent = await listSentNotifications(20);
  return json({ sent });
}
