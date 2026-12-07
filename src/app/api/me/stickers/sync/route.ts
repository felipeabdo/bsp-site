import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  cancelStickerSyncPackage,
  getStickerSyncStatus,
  uploadStickerSyncPackage,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Caixa de correio temporária das figurinhas pessoais (só o próprio
 * usuário, com a sessão dele): o pacote fica no servidor no máximo 7
 * dias, até outro aparelho baixar e confirmar — depois é apagado.
 * A coleção em si nunca fica no servidor.
 */

/** Estado da caixa de correio deste usuário. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para sincronizar figurinhas." }, 401);
  const deviceId = new URL(req.url).searchParams.get("deviceId") ?? "";
  const status = await getStickerSyncStatus(user.id, deviceId);
  return json(status);
}

/** Envia a coleção deste aparelho para a caixa de correio (expira em 7 dias). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para sincronizar figurinhas." }, 401);
  const body = await readBody(req);
  const result = await uploadStickerSyncPackage(user.id, {
    sourceDeviceId: typeof body.sourceDeviceId === "string" ? body.sourceDeviceId : "",
    items: body.items,
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  return json(result, 201);
}

/** Cancela o envio: apaga o pacote antes de qualquer aparelho baixar. */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para sincronizar figurinhas." }, 401);
  const result = await cancelStickerSyncPackage(user.id);
  return json(result);
}
