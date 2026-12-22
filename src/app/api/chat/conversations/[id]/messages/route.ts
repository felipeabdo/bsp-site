import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { publishChatEvent } from "@/lib/chat-realtime-server";
import { json, readBody } from "@/lib/api";
import {
  CHAT_BODY_MAX,
  canManageGroup,
  cleanText,
  getConversationForParticipant,
  getPerson,
  listGroupMembers,
  listMessages,
  markConversationDelivered,
  parsePositiveInt,
  sendChatMessage,
  sendChatSticker,
  shareSavedCompositionInConversation,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * Histórico da conversa (somente participantes).
 * Polling leve: ?afterId=<última mensagem> ou ?since=<ISO> devolve só as novas.
 * Buscar o histórico marca as mensagens recebidas como entregues; "lida"
 * só é marcada quando a conversa é aberta/está visível (POST /read),
 * nunca por este GET em segundo plano.
 */
export async function GET(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);

  const url = new URL(req.url);
  const afterId = parsePositiveInt(url.searchParams.get("afterId") ?? undefined);
  const sinceRaw = url.searchParams.get("since");
  const since = sinceRaw ? new Date(sinceRaw) : null;
  if (sinceRaw && (!since || Number.isNaN(since.getTime()))) {
    return json({ error: "Parâmetro since inválido." }, 400);
  }
  const limit = parsePositiveInt(url.searchParams.get("limit") ?? undefined) ?? undefined;

  const messages = await listMessages(conversationId, {
    afterId,
    since,
    limit,
    viewerId: user.id,
  });
  // O destinatário buscou o histórico: as mensagens dele passam a
  // "entregue". "Lida" continua dependendo do POST /read explícito.
  // Sem nada novo para marcar, nem o UPDATE roda (antes: 1 escrita no
  // Neon a cada poll de mensagens, mesmo sem mensagem nova).
  if (
    messages.some(
      (message) =>
        message.senderId !== user.id && message.deliveryStatus === "sent",
    )
  ) {
    await markConversationDelivered(conversationId, user.id);
    // Avisa o remetente: as mensagens dele acabaram de ser entregues.
    // Só publica quando houve marcação nova (o if acima garante);
    // sem Ably, é no-op e o polling cobre, como nos outros eventos.
    after(() => {
      void publishChatEvent({
        type: "delivered",
        conversationId,
        senderId: user.id,
      });
    });
  }
  if (access.kind === "group") {
    const [members, canManage] = await Promise.all([
      listGroupMembers(conversationId),
      canManageGroup(conversationId, user),
    ]);
    return json({
      conversationId,
      group: {
        name: access.conversation.name ?? "Grupo",
        photoData: access.conversation.photoData ?? null,
        members,
        isGroupAdmin: access.isGroupAdmin,
        canManage,
      },
      messages,
    });
  }
  const other = await getPerson(access.otherId);
  return json({ conversationId, other, messages });
}

/** Envia mensagem (somente participantes). */
export async function POST(req: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);

  const conversationId = parsePositiveInt((await context.params).id);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return json({ error: access.error }, access.status);

  const body = await readBody(req);
  if (body.kind === "sticker") {
    // Figurinha do bloco: só id da lista oficial; o servidor valida.
    const result = await sendChatSticker(
      conversationId,
      user.id,
      typeof body.stickerId === "string" ? body.stickerId : "",
    );
    if (!result.ok) return json({ error: result.error }, result.status);
    // Push (só com ABLY_API_KEY; sem chave, é no-op): o evento leva só
    // ids, nunca conteúdo — nem cifrado. O `after` não atrasa a resposta.
    after(() => {
      void publishChatEvent({
        type: "message",
        conversationId,
        messageId: result.message.id,
        senderId: user.id,
      });
    });
    return json({ message: result.message }, 201);
  }
  if (body.kind === "arrangement") {
    const compositionId = parsePositiveInt(body.compositionId);
    if (!compositionId) return json({ error: "Escolha um estudo salvo para enviar." }, 400);
    const result = await shareSavedCompositionInConversation({
      conversationId,
      sender: user,
      compositionId,
      note: body.body ?? null,
      encryptedNote: typeof body.encryptedNote === "string" ? body.encryptedNote : null,
    });
    if (!result.ok) return json({ error: result.error }, result.status);
    after(() => {
      void publishChatEvent({
        type: "message",
        conversationId,
        messageId: result.message.id,
        senderId: user.id,
      });
    });
    return json({ message: result.message }, 201);
  }
  // Texto cifrado no aparelho (base64 opaco): o servidor guarda sem ler.
  // Sem cifra, o texto claro continua com o limite de 2000 caracteres.
  const clientId =
    typeof body.clientId === "string" && body.clientId.length > 0 && body.clientId.length <= 200
      ? body.clientId
      : null;
  // Menções com @ (só em grupos; o servidor valida os ids e ignora quem
  // não é membro). O aparelho extrai do texto antes de enviar.
  const mentionedUserIds = Array.isArray(body.mentionedUserIds)
    ? body.mentionedUserIds
    : undefined;
  if (body.encrypted === true) {
    const ciphertext = typeof body.body === "string" ? body.body : "";
    if (ciphertext.length < 29 || ciphertext.length > 20000) {
      return json({ error: "Mensagem cifrada inválida." }, 400);
    }
    const message = await sendChatMessage(conversationId, user.id, ciphertext, {
      encrypted: true,
      clientId,
      mentionedUserIds,
    });
    after(() => {
      void publishChatEvent({
        type: "message",
        conversationId,
        messageId: message.id,
        senderId: user.id,
      });
    });
    return json({ message }, 201);
  }
  const text = cleanText(body.body, CHAT_BODY_MAX);
  if (!text) {
    return json(
      { error: `Escreva uma mensagem de 1 a ${CHAT_BODY_MAX} caracteres.` },
      400,
    );
  }
  const message = await sendChatMessage(conversationId, user.id, text, { clientId, mentionedUserIds });
  after(() => {
    void publishChatEvent({
      type: "message",
      conversationId,
      messageId: message.id,
      senderId: user.id,
    });
  });
  return json({ message }, 201);
}
