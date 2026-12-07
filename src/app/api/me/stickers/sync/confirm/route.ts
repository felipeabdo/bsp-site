import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { confirmStickerSyncPackage } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Confirma que o aparelho baixou e guardou o pacote: a caixa de correio
 * é esvaziada na hora, sem deixar cópia da coleção no servidor.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para sincronizar figurinhas." }, 401);
  const body = await readBody(req);
  const packageId = typeof body.packageId === "string" ? body.packageId : "";
  if (!packageId) return json({ error: "Pacote não informado." }, 400);
  const result = await confirmStickerSyncPackage(user.id, packageId);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
}
