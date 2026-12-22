import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json, readBody } from "@/lib/api";
import {
  listEnvelopesForDevice,
  parsePositiveInt,
  upsertKeyEnvelope,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Envelopes da chave de conversa (conteúdo opaco para o servidor).
 *
 * Quem envia cifra a chave da conversa para o aparelho de destino; quem
 * recebe baixa o envelope endereçado a ele e abre com a própria chave
 * privada. O servidor nunca consegue abrir o envelope.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const url = new URL(req.url);
  const deviceId = url.searchParams.get("deviceId") ?? "";
  const conversationId =
    parsePositiveInt(url.searchParams.get("conversationId") ?? undefined) ?? null;
  const envelopes = await listEnvelopesForDevice(user.id, deviceId, conversationId);
  return json({ envelopes });
}

/** Guarda o envelope da chave de uma conversa para um aparelho. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const body = await readBody(req);
  const conversationId = parsePositiveInt(body.conversationId);
  const recipientUserId = parsePositiveInt(body.recipientUserId);
  if (!conversationId || !recipientUserId) {
    return json({ error: "Conversa ou destinatário inválido." }, 400);
  }
  const result = await upsertKeyEnvelope({
    senderId: user.id,
    conversationId,
    recipientUserId,
    recipientDeviceId: typeof body.recipientDeviceId === "string" ? body.recipientDeviceId : "",
    envelope: typeof body.envelope === "string" ? body.envelope : "",
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  // Push: o aparelho de destino busca o envelope na hora.
  after(() => {
    void publishChatEvent({
      type: "key-envelope",
      conversationId,
      senderId: user.id,
    });
  });
  return json({ ok: true }, 201);
}
