import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { downloadStickerSyncPackage } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Baixa o pacote esperando na caixa de correio (só o dono). Não apaga:
 * o pacote só some quando o aparelho confirma que guardou tudo
 * (POST /confirm) ou quando expira.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para sincronizar figurinhas." }, 401);
  const result = await downloadStickerSyncPackage(user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json(result.package);
}
