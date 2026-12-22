import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json, readBody } from "@/lib/api";
import {
  createKeyRequest,
  deleteKeyRequest,
  listKeyRequestsForUser,
  parsePositiveInt,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Pedidos de chave de conversa.
 *
 * Um aparelho que recebeu mensagens cifradas sem ter a chave pede aqui;
 * um aparelho com a chave responde criando o envelope e apagando o
 * pedido. Só participantes da conversa participam — e os pedidos dos
 * meus outros aparelhos (mesma conta) aparecem aqui também: é o
 * resgate automático, que dispensa restaurar o backup. Quem não
 * participa da conversa não vê nem cria pedidos.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const requests = await listKeyRequestsForUser(user.id);
  return json({ requests });
}

/** Pede a chave de uma conversa para este aparelho. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const body = await readBody(req);
  const conversationId = parsePositiveInt(body.conversationId);
  if (!conversationId) return json({ error: "Conversa inválida." }, 400);
  const result = await createKeyRequest({
    requesterId: user.id,
    conversationId,
    requesterDeviceId: typeof body.deviceId === "string" ? body.deviceId : "",
    requesterPublicKeyJwk:
      typeof body.publicKeyJwk === "string" ? body.publicKeyJwk : "",
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  // Push: quem tem a chave responde na hora, sem esperar o polling.
  after(() => {
    void publishChatEvent({
      type: "key-request",
      conversationId,
      senderId: user.id,
    });
  });
  return json({ ok: true }, 201);
}

/** Apaga o pedido (depois de responder com o envelope). */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const url = new URL(req.url);
  const requestId = parsePositiveInt(url.searchParams.get("id") ?? undefined);
  if (!requestId) return json({ error: "Pedido inválido." }, 400);
  const result = await deleteKeyRequest(user.id, requestId);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
}
