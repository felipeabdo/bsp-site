// Publicação de eventos do chat no Ably (só servidor, 2026-12-21).
//
// O relay NÃO vê conteúdo: o evento carrega só {type, conversationId,
// messageId, senderId} — nem o ciphertext passa por ele. O cliente, ao
// receber o aviso, busca a mensagem cifrada pelo GET normal e decifra no
// aparelho, como no polling. Sem ABLY_API_KEY configurada, isto é um no-op
// e o chat segue só com polling adaptativo.
//
// A publicação nunca pode quebrar o envio: erro some em silêncio (o
// polling continua entregando) e o cliente é recriado no próximo evento.

import type { ChatRealtimeEvent } from "@/lib/chat-realtime";

type AblyRest = {
  channels: {
    get: (name: string) => {
      publish: (event: string, data: unknown) => Promise<void>;
    };
  };
};

let restClient: AblyRest | null = null;

export async function publishChatEvent(event: ChatRealtimeEvent): Promise<void> {
  const apiKey = process.env.ABLY_API_KEY;
  if (!apiKey) return;
  try {
    if (!restClient) {
      const Ably = await import("ably");
      restClient = new Ably.Rest({ key: apiKey }) as unknown as AblyRest;
    }
    const channel = restClient.channels.get(`chat:${event.conversationId}`);
    // Corrida com teto: um Ably lento nunca pode travar o envio.
    await Promise.race([
      channel.publish("chat-event", event),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch {
    // Push falhou: o polling entrega. Recria o cliente no próximo evento.
    restClient = null;
  }
}
