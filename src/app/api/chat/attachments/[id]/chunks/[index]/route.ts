import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { parsePositiveInt, uploadChatAttachmentChunk } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; index: string }> };

/** Recebe um pedaço bruto do arquivo (somente quem está enviando). */
export async function PUT(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para enviar arquivos." }, 401);
  const params = await context.params;
  const attachmentId = parsePositiveInt(params.id);
  const chunkIndex = /^\d+$/.test(params.index) ? Number(params.index) : -1;
  if (!attachmentId || chunkIndex < 0) return json({ error: "Anexo não encontrado." }, 404);
  const bytes = Buffer.from(await req.arrayBuffer());
  const result = await uploadChatAttachmentChunk(attachmentId, user.id, chunkIndex, bytes);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true });
}
