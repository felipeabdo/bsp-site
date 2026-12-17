import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json } from "@/lib/api";

/** GET /api/me/admin — diz se quem está logado é admin do site.
 *  O rail da área do integrante usa para mostrar a aba "Financeiro"
 *  (só admin) sem precisar carregar os dados do portal. Sem sessão, 401. */
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await getCurrentUser();
  if (!me) return json({ error: "Faça login para continuar." }, 401);
  return json({ isAdmin: isMusicAdmin(me) });
}
