import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_TITLE_MAX,
  cleanText,
  createNotification,
  isAdmin,
  listMyNotifications,
  parseAudience,
  parsePositiveInt,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Notificações da pessoa logada (somente as dela) + contador de não lidas.
 * Polling leve: ?since=<ISO> devolve só as mais novas que o instante dado.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as notificações." }, 401);

  const url = new URL(req.url);
  const sinceRaw = url.searchParams.get("since");
  const since = sinceRaw ? new Date(sinceRaw) : null;
  if (sinceRaw && (!since || Number.isNaN(since.getTime()))) {
    return json({ error: "Parâmetro since inválido." }, 400);
  }
  const limit = parsePositiveInt(url.searchParams.get("limit") ?? undefined) ?? undefined;

  const result = await listMyNotifications(user.id, { limit, since });
  return json({ ...result, isAdmin: isAdmin(user) });
}

/** Cria e envia uma notificação. Somente administração autorizada. */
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
  const title = cleanText(body.title, NOTIFICATION_TITLE_MAX);
  const text = cleanText(body.body, NOTIFICATION_BODY_MAX);
  if (!title || !text) {
    return json(
      {
        error: `Informe um título (1 a ${NOTIFICATION_TITLE_MAX} caracteres) e uma mensagem (1 a ${NOTIFICATION_BODY_MAX} caracteres).`,
      },
      400,
    );
  }
  const audience = parseAudience(body.audience);
  if (!audience) {
    return json(
      {
        error:
          "Audiência inválida: escolha todas as pessoas, uma categoria, um naipe ou pessoas selecionadas.",
      },
      400,
    );
  }

  const result = await createNotification(user, title, text, audience);
  if (!result.ok) return json({ error: result.error }, 400);
  return json(
    {
      ok: true,
      id: result.id,
      recipientCount: result.recipientCount,
      audienceLabel: result.audienceLabel,
    },
    201,
  );
}
