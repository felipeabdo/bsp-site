import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { isAdmin, parseAudience, resolveAudience } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Prévia da audiência (somente admin): quantas pessoas receberiam e como a
 * audiência será descrita, sem enviar nada.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para enviar notificações." }, 401);
  if (!isAdmin(user)) {
    return json(
      { error: "Somente a administração autorizada pode enviar notificações." },
      403,
    );
  }

  const body = await readBody(req);
  const audience = parseAudience(body.audience);
  if (!audience) return json({ error: "Audiência inválida." }, 400);

  const resolved = await resolveAudience(user.id, audience);
  if (!resolved.ok) return json({ error: resolved.error }, 400);
  return json({
    recipientCount: resolved.recipientIds.length,
    audienceLabel: resolved.label,
  });
}
