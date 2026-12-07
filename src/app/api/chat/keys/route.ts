import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  listDeviceKeysForUser,
  parsePositiveInt,
  registerDeviceKey,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Chaves públicas de identidade dos aparelhos (ECDH P-256).
 *
 * Só a chave PÚBLICA viaja: a privada fica no IndexedDB de cada
 * aparelho e nunca vem para o servidor. A pública de outra pessoa só é
 * entregue para quem já tem uma conversa com ela.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const url = new URL(req.url);
  const userId = parsePositiveInt(url.searchParams.get("userId") ?? undefined) ?? user.id;
  const keys = await listDeviceKeysForUser(user.id, userId);
  return json({ userId, keys });
}

/** Registra a chave pública deste aparelho (a privada fica no aparelho). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const body = await readBody(req);
  const result = await registerDeviceKey(
    user.id,
    typeof body.deviceId === "string" ? body.deviceId : "",
    typeof body.publicKeyJwk === "string" ? body.publicKeyJwk : "",
  );
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true }, 201);
}
