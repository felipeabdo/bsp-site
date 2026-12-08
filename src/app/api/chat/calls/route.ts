import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  getActiveVideoCall,
  getPerson,
  heartbeatVideoCall,
  leaveVideoCall,
  parsePositiveInt,
  startOrJoinVideoCall,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Chamadas de vídeo da conversa (Jitsi Meet gratuito).
 *
 * Só participantes entram: cada ação verifica a participação na conversa
 * antes de devolver qualquer coisa. O servidor nunca vê nem guarda áudio
 * ou vídeo — só os metadados da chamada (qual conversa, qual sala, quem
 * começou, quem está dentro, quando acabou). A sala em si fica no Jitsi.
 *
 * - GET ?conversationId=<id> → { call } (null quando não há chamada ativa).
 * - POST { conversationId, action: "start" } → entra na chamada ativa ou
 *   cria uma (sala nova, com sufixo aleatório) e avisa se foi criada.
 * - POST { conversationId, action: "heartbeat" } → "estou aqui" (mantém
 *   a chamada viva; sem ele por 2 minutos, a chamada acaba sozinha).
 * - POST { conversationId, action: "leave" } → sai; quando o último sai,
 *   a chamada acaba.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const conversationId = parsePositiveInt(
    new URL(req.url).searchParams.get("conversationId") ?? undefined,
  );
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const result = await getActiveVideoCall(conversationId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ call: result.call });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const body = await readBody(req);
  const conversationId = parsePositiveInt(body.conversationId);
  if (!conversationId) return json({ error: "Conversa não encontrada." }, 404);
  const action =
    body.action === "heartbeat" || body.action === "leave" ? body.action : "start";
  const result =
    action === "heartbeat"
      ? await heartbeatVideoCall(conversationId, user.id)
      : action === "leave"
        ? await leaveVideoCall(conversationId, user.id)
        : await startOrJoinVideoCall(conversationId, user.id);
  if (!result.ok) return json({ error: result.error }, result.status);
  // Nome de quem está entrando, para o Jitsi mostrar na tela da chamada.
  const me = await getPerson(user.id);
  return json({ ...result, myDisplayName: me?.displayName ?? "Você" });
}
