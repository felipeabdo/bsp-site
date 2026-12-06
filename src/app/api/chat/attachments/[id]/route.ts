import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getChatAttachmentForParticipant, parsePositiveInt } from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Foto/vídeo somente para os dois participantes, com suporte a Range. */
export async function GET(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver o arquivo." }, 401);
  const attachmentId = parsePositiveInt((await context.params).id);
  if (!attachmentId) return json({ error: "Arquivo não encontrado." }, 404);
  const result = await getChatAttachmentForParticipant(attachmentId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);

  const total = result.bytes.length;
  const headers: Record<string, string> = {
    "Content-Type": result.mimeType,
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
  };
  const range = req.headers.get("range");
  const match = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
    let end = match[1] && match[2] ? Number(match[2]) : total - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= total) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
    end = Math.min(end, total - 1);
    const slice = result.bytes.subarray(start, end + 1);
    return new Response(new Uint8Array(slice), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(slice.length),
      },
    });
  }
  return new Response(new Uint8Array(result.bytes), {
    headers: { ...headers, "Content-Length": String(total) },
  });
}
