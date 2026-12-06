import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { countUnreadChatMessages } from "@/lib/communications";

export const dynamic = "force-dynamic";

/** Contador leve para o selo de "Conversas" no cabeçalho (polling). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const unread = await countUnreadChatMessages(user.id);
  return json({ unread });
}
