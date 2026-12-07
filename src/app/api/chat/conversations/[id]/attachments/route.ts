import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import { initChatAttachment, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Começa o envio de foto/vídeo/figurinha em pedaços (somente participantes). */
export async function POST(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para enviar arquivos." }, 401);
  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const body = await readBody(req);
  const result = await initChatAttachment(conversationId, user.id, {
    fileName: typeof body.fileName === "string" ? body.fileName : "",
    mimeType: typeof body.mimeType === "string" ? body.mimeType : "",
    sizeBytes: typeof body.sizeBytes === "number" ? body.sizeBytes : 0,
    caption: typeof body.caption === "string" && body.caption.trim() ? body.caption : null,
    // "sticker": figurinha pessoal/importada (GIF/PNG/JPG/WebP, até 3 MB).
    purpose: body.purpose === "sticker" ? "sticker" : "media",
    // true = pedaços já cifrados no aparelho (o servidor guarda opaco).
    encrypted: body.encrypted === true,
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  return json(result, 201);
}
