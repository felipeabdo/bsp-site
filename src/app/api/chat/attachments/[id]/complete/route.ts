import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { completeChatAttachment, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Conclui o envio e publica a foto/vídeo na conversa. */
export async function POST(_req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para enviar arquivos." }, 401);
  const attachmentId = parsePositiveInt((await context.params).id);
  if (!attachmentId) return json({ error: "Anexo não encontrado." }, 404);
  const result = await completeChatAttachment(attachmentId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ message: result.message }, 201);
}
