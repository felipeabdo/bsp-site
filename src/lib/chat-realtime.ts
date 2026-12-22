// Push em tempo real do chat via Ably (2026-12-21).
//
// CORREÇÃO 2026-12-22 (diagnóstico: ~/workspace/verificacao-chat-ably-crash/diagnostico.md):
// o deploy d2fdef6 derrubava a página segundos após abrir /conversas por
// dois defeitos provados: (1) `channel.presence.subscribe("enter", "leave",
// "update", cb)` não existe no ably-js v2 — lança ErrorInfo 40025 dentro
// de um useEffect do ChatPanel, sem error boundary; (2) o CSP não listava
// nenhum host Ably, então a troca do TokenRequest por TokenDetails era
// bloqueada e o push nunca conectaria (painel Ably em 0). Corrigidos:
// forma array no subscribe, hosts Ably no connect-src de next.config.ts,
// e defesa em profundidade (syncChannels nunca lança; error.tsx no
// segmento /conversas). O kill-switch CHAT_REALTIME_DISABLED segue true
// até o teste ao vivo com o Felipe: com ele, ensureChatRealtime() vira
// no-op — o cliente nunca sonda /api/ably/token, nunca importa o pacote
// "ably" e nunca abre WebSocket — e o chat segue só com o polling
// adaptativo, que funcionava. Para religar: trocar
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
//   polling volta a ser só rede de segurança (5 min).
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
    // Entregue: o destinatário buscou o histórico e as mensagens do
    // remetente passaram de sent para delivered (só ids, como os
    // demais — o cliente recarrega e o tique vira dois cinza).
    | "delivered"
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
      // No ably-js v2 o subscribe é assíncrono (retorna promise do attach).
      // Tipar como void escondia a rejeição do tsc - o mesmo erro de tipo
      // que escondeu o 40025. Quem chama precisa tratar a promise.
      subscribe: (event: string, cb: (message: { data?: unknown }) => void) => Promise<unknown>;
      unsubscribe: () => void;
      detach: () => void;
      presence: {
        enter: (data?: unknown) => Promise<void>;
        leave: () => Promise<void>;
        update: (data?: unknown) => Promise<void>;
        get: () => Promise<{ clientId: string; data?: { typing?: boolean } }[]>;
        // Assinatura v2 (ably 2.30.0): subscribe(listener) ou
        // subscribe(action | action[], listener). A forma multi-argumento
        // ("enter", "leave", "update", cb) NÃO existe e lança 40025 — foi
        // ela que derrubou /conversas em 2026-12-22. Tipar certo aqui faz
        // o tsc acusar se alguém reintroduzir a forma inválida.
        subscribe: (
          actionOrListener:
            | "enter"
            | "leave"
            | "update"
            | Array<"enter" | "leave" | "update">
            | (() => void),
          listener?: () => void,
        ) => Promise<unknown>; // v2: async (attach); ver comentário acima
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
const CHAT_REALTIME_DISABLED = false;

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
    try {
      channel.subscribe("chat-event", (message) => {
        const data = message?.data as ChatRealtimeEvent | undefined;
        if (!data || typeof data.conversationId !== "number") return;
        markChatActivity();
        window.dispatchEvent(
          new CustomEvent(CHAT_REALTIME_EVENT, { detail: data }),
        );
      }).catch((error) => {
        // O try/catch acima só pega throw síncrono; no v2 o subscribe
        // devolve uma promise que rejeita quando o attach falha (ex.:
        // conexão suspensa com chave inválida - "Connection to server
        // unavailable"). Sem este catch, vira "Uncaught (in promise)" no
        // console. O listener já está registrado: ao reconectar, o Ably
        // reanexa o canal sozinho; o polling segue entregando as mensagens.
        console.error("[chat-realtime] falha ao assinar canal", id, error);
      });
      channel.presence.subscribe(["enter", "leave", "update"], () => {
        void refreshTyping(id);
      }).catch((error) => {
        console.error("[chat-realtime] falha ao assinar presença", id, error);
      });
    } catch (error) {
      // Um canal com problema não pode derrubar o chat inteiro: em
      // 2026-12-22 o throw do subscribe subiu pelo useEffect do ChatPanel
      // e o Next desmontou a página. O polling adaptativo continua
      // entregando as mensagens; a próxima sincronização tenta de novo.
      console.error("[chat-realtime] falha ao assinar canal", id, error);
      try {
        channel.unsubscribe();
        channel.presence.unsubscribe();
        channel.detach();
      } catch {
        // Canal já fora: nada a fazer.
      }
      continue;
    }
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
  try {
    channelOwners.set(owner, new Set(ids));
    syncChannels();
  } catch (error) {
    // Nunca deixar um erro do realtime subir para um efeito React: sem
    // error boundary, o Next desmonta a página inteira (incidente
    // 2026-12-22). O polling adaptativo segue entregando as mensagens.
    console.error("[chat-realtime] syncRealtimeChannels falhou", error);
  }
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
  try {
    void channel.presence.update({ typing }).catch(() => undefined);
  } catch {
    // Presença indisponível no momento: o polling continua entregando.
  }
  if (isTyping) {
    typingTimer = setTimeout(() => {
      typing = false;
      try {
        void channel.presence.update({ typing: false }).catch(() => undefined);
      } catch {
        // Presença indisponível no momento: nada a fazer.
      }
    }, 5000);
  }
}
