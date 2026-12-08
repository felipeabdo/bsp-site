/**
 * Chamadas de vídeo nas conversas (Jitsi Meet gratuito, fairmeeting.net).
 *
 * O servidor é o fairmeeting.net, da fundação Fairkom (Jitsi aberto, sem
 * conta e sem login): o meet.jit.si passou a exigir que um moderador entre
 * com Google ou GitHub para criar a sala, então a chamada anônima embutida
 * não entrava lá de jeito nenhum.
 *
 * O áudio e o vídeo nunca passam pelo servidor do bloco: a sala fica no
 * Jitsi, que faz o papel de central, e o nosso servidor guarda só os
 * metadados da chamada (qual conversa, qual sala, quem começou, quem está
 * dentro, quando acabou). Por isso a chamada não gasta a banda do site nem
 * ocupa o banco com mídia.
 *
 * O convite é uma mensagem de texto comum da conversa (cifrada de ponta a
 * ponta como as outras): o corpo é um JSON `{"kind":"video-call", ...}` que
 * só o aparelho decifra. Ele nunca aparece cru na tela — a lista, a busca,
 * a janelinha e a bolha mostram "Chamada de vídeo" no lugar — e o botão
 * "Entrar" só fica ativo enquanto o servidor diz que aquela chamada existe
 * (o convite de uma chamada já encerrada mostra "Chamada encerrada").
 *
 * A sala é `bsp-<id da conversa>-<24 hex aleatórios>`: o sufixo é sorteado
 * no servidor quando a chamada começa e só é devolvido a quem participa da
 * conversa — sem ele, o nome da sala não é adivinhável. O cliente nunca
 * inventa o nome da sala.
 */

/** Servidor Jitsi das chamadas (Jitsi aberto, sem conta e sem login). */
export const JITSI_DOMAIN = "fairmeeting.net";

/** Script da API externa do Jitsi (carregado sob demanda, só na chamada). */
export const JITSI_SCRIPT_URL = "https://fairmeeting.net/external_api.js";

/** Rótulo que aparece na lista, na busca e na janelinha no lugar do convite. */
export const VIDEO_CALL_LABEL = "Chamada de vídeo";

/** A cada quanto tempo quem está na chamada avisa o servidor ("estou aqui"). */
export const VIDEO_CALL_HEARTBEAT_MS = 30_000;

export type VideoCallInvite = {
  callId: number;
  room: string;
  startedAt: string;
};

export type ActiveVideoCall = {
  id: number;
  conversationId: number;
  room: string;
  startedByUserId: number;
  startedAt: string;
  participantUserIds: number[];
};

/** Corpo (claro, antes de cifrar) da mensagem-convite da chamada. */
export function buildVideoCallInviteBody(call: {
  id: number;
  room: string;
  startedAt: string;
}): string {
  return JSON.stringify({
    kind: "video-call",
    callId: call.id,
    room: call.room,
    startedAt: call.startedAt,
  });
}

/**
 * Lê o convite de chamada no corpo (já decifrado) de uma mensagem de texto.
 * Devolve null para qualquer outro texto — inclusive JSON parecido, sem o
 * formato exato da sala (`bsp-<conversa>-<hex>`), que não é um convite.
 */
export function parseVideoCallInvite(body: string | null | undefined): VideoCallInvite | null {
  if (!body) return null;
  const trimmed = body.trim();
  if (!trimmed.startsWith("{") || !trimmed.includes("video-call")) return null;
  try {
    const data = JSON.parse(trimmed) as {
      kind?: unknown;
      callId?: unknown;
      room?: unknown;
      startedAt?: unknown;
    };
    if (data.kind !== "video-call") return null;
    if (typeof data.callId !== "number" || !Number.isFinite(data.callId)) return null;
    if (typeof data.room !== "string" || !/^bsp-\d+-[0-9a-f]{16,}$/.test(data.room)) return null;
    if (typeof data.startedAt !== "string" || !data.startedAt) return null;
    return { callId: data.callId, room: data.room, startedAt: data.startedAt };
  } catch {
    return null;
  }
}

/** Texto para lista, busca e janelinha: o convite vira o rótulo, o resto passa direto. */
export function displayPreviewText(body: string): string {
  return parseVideoCallInvite(body) ? VIDEO_CALL_LABEL : body;
}

/** Link direto da sala (só como saída de emergência quando o embutido falha). */
export function videoCallRoomUrl(room: string): string {
  return `https://${JITSI_DOMAIN}/${encodeURIComponent(room)}`;
}
