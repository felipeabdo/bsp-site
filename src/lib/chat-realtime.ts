// Push em tempo real do chat via Ably (2026-12-21).
//
// HOTFIX 2026-12-22 — push DESLIGADO (kill-switch CHAT_REALTIME_DISABLED):
// com ABLY_API_KEY configurada na Vercel, o deploy d2fdef6 derruba o
// renderer do Chrome poucos segundos após abrir /conversas (a aba cai na
// página "This page couldn't load"; o painel Ably mostra 0 conexões — o
// cliente nem chega a conectar). Causa ainda não isolada. Até o
// diagnóstico, ensureChatRealtime() vira no-op: o cliente nunca sonda
// /api/ably/token, nunca importa o pacote "ably" e nunca abre WebSocket —
// o chat volta ao polling adaptativo, que funcionava. Para religar: trocar
// CHAT_REALTIME_DISABLED para false (e conferir no painel Ably). Nada do
// código do Ably foi apagado; a rota /api/ably/token e a publicação do
// servidor (src/lib/chat-realtime-server.ts) continuam como estão.
//
// Desenho (ver ~/workspace/verificacao-chat-consumo-reduzido/push-pesquisa.md):
// - A chave raiz (ABLY_API_KEY) vive SÓ no servidor. O navegador recebe um
//   token temporário da rota /api/ably/token, válido só para assinar canais
//   `chat:*` e presença — o cliente NÃO publica (o servidor publica, com a
//   chave raiz, depois de persistir a mensagem).
// - O relay NÃO vê conteúdo: o evento carrega só {type, conversationId,
//   messageId, senderId}. O cliente busca a mensagem cifrada pelo GET normal
//   (o mesmo caminho do polling) e decifra no aparelho, como sempre. Nem o
//   ciphertext passa pelo relay — só um aviso de "tem coisa nova".
// - Sem chave configurada no servidor, a sonda /api/ably/token?check=1
//   devolve 503 e nada disto liga: o chat segue só com o polling
//   adaptativo, exatamente como hoje (degradação graciosa, sem erro).
// - Se a conexão cair, o estado "desconectado" é anunciado e o polling
//   adaptativo volta ao ritmo rápido/parado sozinho; ao reconectar, o
//   polling volta a ser só rede de segurança (60 s).
// - Presença: o cliente entra no canal da conversa aberta; digitação vai
//   como dado de presença (typing: true/false). Não há indicador de
//   "online" na interface hoje — a presença existe para a digitação e para
//   uso futuro; nada dela é exibido além do "digitando…" da conversa aberta.
//
// Os eventos chegam como CustomEvents na window para ChatPanel e ChatPopups
// ouvirem sem acoplamento entre eles:
// - "bsp:chat-realtime" {type, conversationId, messageId?, senderId?}
// - "bsp:chat-typing" {conversationId, userIds: number[]}
// - "bsp:chat-realtime-state" {connected: boolean}

import { markChatActivity } from "@/lib/chat-poll";

export type ChatRealtimeEvent = {
  type:
    | "message"
    | "delete"
    | "reaction"
    | "read"
    // Troca de chaves E2E (só ids — o envelope em si nunca passa pelo relay;
    // quem recebe busca o envelope pelo GET normal, como no polling).
    | "key-request"
    | "key-envelope";
  conversationId: number;
  messageId?: number;
  senderId?: number;
  at?: string;
};

export const CHAT_REALTIME_EVENT = "bsp:chat-realtime";
export const CHAT_REALTIME_TYPING = "bsp:chat-typing";
export const CHAT_REALTIME_STATE = "bsp:chat-realtime-state";

type AblyClient = {
  auth: { clientId?: string };
  channels: {
    get: (name: string) => {
      subscribe: (event: string, cb: (message: { data?: unknown }) => void) => void;
      unsubscribe: () => void;
      detach: () => void;
      presence: {
        enter: (data?: unknown) => Promise<void>;
        leave: () => Promise<void>;
        update: (data?: unknown) => Promise<void>;
        get: () => Promise<{ clientId: string; data?: { typing?: boolean } }[]>;
        subscribe: (...args: unknown[]) => void;
        unsubscribe: () => void;
      };
    };
  };
  connection: {
    on: (event: string | string[], cb: () => void) => void;
  };
};

let startedForUserId: number | null = null;
let startAttempted = false;
let client: AblyClient | null = null;
let ownClientId = "";
let connected = false;
/** Dono -> ids de conversa (ChatPanel e ChatPopups somam os canais). */
const channelOwners = new Map<string, Set<number>>();
const channels = new Map<number, ReturnType<AblyClient["channels"]["get"]>>();
let openConversationId: number | null = null;
let typing = false;
let typingTimer: ReturnType<typeof setTimeout> | null = null;

function setConnected(value: boolean): void {
  if (connected === value) return;
  connected = value;
  window.dispatchEvent(
    new CustomEvent(CHAT_REALTIME_STATE, { detail: { connected } }),
  );
}

export function isRealtimeConnected(): boolean {
  return connected;
}

/**
 * Kill-switch do push (HOTFIX 2026-12-22 — ver o cabeçalho do arquivo).
 * true = push desligado: ensureChatRealtime() não faz nada, mesmo com
 * ABLY_API_KEY configurada no servidor. false = comportamento normal.
 */
const CHAT_REALTIME_DISABLED = true;

/**
 * Liga o push para este usuário (idempotente; sem chave no servidor, não
 * faz nada). Pode ser chamado pelo ChatPanel e pelo ChatPopups — só a
 * primeira chamada cria o cliente.
 * HOTFIX 2026-12-22: com CHAT_REALTIME_DISABLED, vira no-op e o chat
 * segue só com o polling adaptativo.
 */
export function ensureChatRealtime(userId: number): void {
  if (typeof window === "undefined") return;
  // HOTFIX 2026-12-22: push desligado — sem sonda, sem import do "ably",
  // sem WebSocket. O polling adaptativo assume sozinho (como antes).
  if (CHAT_REALTIME_DISABLED) return;
  if (startedForUserId === userId && startAttempted) return;
  startedForUserId = userId;
  startAttempted = true;
  void startRealtime(userId).catch(() => undefined);
}

async function startRealtime(userId: number): Promise<void> {
  // Sonda leve: só diz se o push está configurado, sem gastar token.
  const probe = await fetch("/api/ably/token?check=1", { cache: "no-store" });
  if (!probe.ok) return;
  // A sonda responde 200 com {ablyEnabled:false} sem chave (para nao
  // sujar o console com 503): so liga o push quando o corpo confirma.
  const probeData = (await probe.json().catch(() => ({}))) as {
    ablyEnabled?: boolean;
  };
  if (!probeData.ablyEnabled) return;
  const Ably = await import("ably");
  ownClientId = String(userId);
  const realtime = new Ably.Realtime({
    authUrl: "/api/ably/token",
    clientId: ownClientId,
    echoMessages: false,
  }) as unknown as AblyClient;
  client = realtime;
  realtime.connection.on("connected", () => {
    setConnected(true);
    // Reconexão: garante a presença na conversa aberta.
    if (openConversationId !== null) void enterPresence(openConversationId);
  });
  realtime.connection.on(["disconnected", "suspended", "failed"], () => {
    setConnected(false);
  });
  // Canais pedidos antes do cliente existir.
  syncChannels();
}

/** Assina os canais da união de todos os donos; desassina os que sobraram. */
function syncChannels(): void {
  if (!client) return;
  const wanted = new Set<number>();
  for (const ids of channelOwners.values()) {
    for (const id of ids) wanted.add(id);
  }
  for (const id of wanted) {
    if (channels.has(id)) continue;
    const channel = client.channels.get(`chat:${id}`);
    channel.subscribe("chat-event", (message) => {
      const data = message?.data as ChatRealtimeEvent | undefined;
      if (!data || typeof data.conversationId !== "number") return;
      markChatActivity();
      window.dispatchEvent(
        new CustomEvent(CHAT_REALTIME_EVENT, { detail: data }),
      );
    });
    channel.presence.subscribe("enter", "leave", "update", () => {
      void refreshTyping(id);
    });
    channels.set(id, channel);
  }
  for (const [id, channel] of [...channels]) {
    if (wanted.has(id)) continue;
    try {
      channel.unsubscribe();
      channel.presence.unsubscribe();
      channel.detach();
    } catch {
      // Canal já fora: nada a fazer.
    }
    channels.delete(id);
  }
}

/** Canais que este dono quer ouvir (a união de todos os donos é assinada). */
export function syncRealtimeChannels(owner: string, ids: number[]): void {
  channelOwners.set(owner, new Set(ids));
  syncChannels();
}

async function refreshTyping(conversationId: number): Promise<void> {
  const channel = channels.get(conversationId);
  if (!channel) return;
  try {
    const members = await channel.presence.get();
    const typingIds = members
      .filter(
        (member) =>
          member?.data?.typing === true && String(member.clientId) !== ownClientId,
      )
      .map((member) => Number(member.clientId))
      .filter((id) => Number.isFinite(id));
    window.dispatchEvent(
      new CustomEvent(CHAT_REALTIME_TYPING, {
        detail: { conversationId, userIds: typingIds },
      }),
    );
  } catch {
    // Presença indisponível no momento: o próximo evento atualiza.
  }
}

async function enterPresence(conversationId: number): Promise<void> {
  const channel = channels.get(conversationId);
  if (!channel) return;
  try {
    await channel.presence.enter({ typing: false });
  } catch {
    // Sem presença agora (canal ainda ligando): tenta de novo ao trocar
    // de conversa ou reconectar.
  }
}

async function leavePresence(conversationId: number): Promise<void> {
  const channel = channels.get(conversationId);
  if (!channel) return;
  try {
    await channel.presence.leave();
  } catch {
    // Já fora: nada a fazer.
  }
}

/** Conversa aberta: entra com presença nela e sai da anterior. */
export function setRealtimeOpenConversation(conversationId: number | null): void {
  const previous = openConversationId;
  openConversationId = conversationId;
  if (previous !== null && previous !== conversationId) {
    void leavePresence(previous);
  }
  if (conversationId !== null) void enterPresence(conversationId);
  if (typing) setRealtimeTyping(false);
}

/**
 * Avisa (via presença) se estou digitando na conversa aberta. Sem tecla
 * por 5 s, o "digitando" some sozinho.
 */
export function setRealtimeTyping(isTyping: boolean): void {
  if (typing === isTyping) return;
  typing = isTyping;
  if (typingTimer !== null) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }
  if (openConversationId === null) return;
  const channel = channels.get(openConversationId);
  if (!channel) return;
  void channel.presence.update({ typing }).catch(() => undefined);
  if (isTyping) {
    typingTimer = setTimeout(() => {
      typing = false;
      void channel.presence.update({ typing: false }).catch(() => undefined);
    }, 5000);
  }
}
