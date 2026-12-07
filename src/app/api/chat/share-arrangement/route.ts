import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { parsePositiveInt, shareArrangementToPerson } from "@/lib/communications";

export const dynamic = "force-dynamic";

/** Envia o estudo atual do estúdio para uma pessoa escolhida. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para enviar o estudo." }, 401);
  const body = await readBody(req);
  const recipientId = parsePositiveInt(body.recipientId);
  if (!recipientId) return json({ error: "Escolha quem vai receber o estudo." }, 400);
  const result = await shareArrangementToPerson({
    sender: user,
    recipientId,
    title: body.title,
    bpm: body.bpm,
    arrangement: body.arrangement,
    note: body.note ?? null,
    encryptedNote: typeof body.encryptedNote === "string" ? body.encryptedNote : null,
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  return json(
    { ok: true, conversationId: result.conversationId, message: result.message },
    201,
  );
}
