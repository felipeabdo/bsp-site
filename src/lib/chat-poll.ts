// Polling adaptativo + dedupe de GETs do chat (redução de consumo, 2026-12-21).
//
// O problema (medido em ~/workspace/verificacao-chat-consumo-reduzido/medicao.md):
// ~90 req/min por usuário parado, quase tudo polling a cada 5 s que volta
// vazio. As peças aqui são o remédio sem serviço novo:
//
// - Intervalo adaptativo: 5 s com atividade recente (enviou, recebeu ou está
//   digitando), 30 s parado, 60 s de rede de segurança enquanto o push Ably
//   está ligado (o push entrega na hora; o poll só cobre evento perdido).
// - Aba oculta: nada de poll — ao voltar, um ciclo imediato com recarga
//   completa cobre o que chegou enquanto estava fora.
// - Dedupe: GETs iguais em janelas curtas viram uma só requisição (a lista
//   de conversas era buscada 2x a cada 5 s: ChatPanel + ChatPopups).

/** Rápido: atividade recente (envio, recebimento ou digitação). */
export const CHAT_POLL_FAST_MS = 5000;
/** Lento: parado, sem atividade há mais de CHAT_ACTIVITY_WINDOW_MS. */
export const CHAT_POLL_IDLE_MS = 30000;
/** Rede de segurança: push Ably ligado — o poll só cobre evento perdido.
 * 5 min, não 60 s: com o push, tudo que importa chega por evento (mensagem,
 * reação, apagar, lida e também pedido/envelope de chave — ver
 * chat-realtime.ts); o poll lento é só para o caso de um evento se perder.
 * A 5 min, a rede custa ~1 req/min somando os polls do ciclo. */
export const CHAT_POLL_SLOW_MS = 300000;
/** Janela em que o usuário conta como "ativo" após a última atividade. */
export const CHAT_ACTIVITY_WINDOW_MS = 60000;
/** Recarga completa das mensagens, no máximo, a cada 10 min (antes: 60 s). */
export const CHAT_FULL_RELOAD_MIN_MS = 10 * 60 * 1000;

export function isTabVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

// ---------------------------------------------------------------------------
// Atividade do chat (compartilhada entre ChatPanel e ChatPopups, mesma aba).
// ---------------------------------------------------------------------------

let lastActivityMs = 0;

/** Marca atividade: envio, recebimento ou digitação. */
export function markChatActivity(): void {
  lastActivityMs = Date.now();
}

/** Verdadeiro se houve atividade nos últimos CHAT_ACTIVITY_WINDOW_MS. */
export function isChatActive(now = Date.now()): boolean {
  return now - lastActivityMs < CHAT_ACTIVITY_WINDOW_MS;
}

// ---------------------------------------------------------------------------
// Dedupe de GETs: chamadas iguais dentro da janela compartilham uma só
// requisição (e o resultado fresco). Só sucessos entram no cache; erro
// limpa a entrada para a próxima tentativa.
// ---------------------------------------------------------------------------

type DedupedEntry = { at: number; promise: Promise<unknown> };
const dedupedGets = new Map<string, DedupedEntry>();

export async function fetchJsonDeduped<T>(url: string, maxAgeMs: number): Promise<T> {
  const now = Date.now();
  const cached = dedupedGets.get(url);
  if (cached && now - cached.at < maxAgeMs) return cached.promise as Promise<T>;
  const promise = (async (): Promise<T> => {
    const response = await fetch(url, { cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) {
      throw new Error(data.error || "Algo deu errado. Tente de novo.");
    }
    return data;
  })();
  dedupedGets.set(url, { at: now, promise });
  promise.catch(() => {
    if (dedupedGets.get(url)?.promise === promise) dedupedGets.delete(url);
  });
  return promise;
}

/** Contador de não lidas, compartilhado (Header + MemberRail batiam 2x). */
export async function fetchChatUnread(): Promise<number | null> {
  try {
    const data = await fetchJsonDeduped<{ unread?: number }>("/api/chat/unread", 10000);
    return typeof data.unread === "number" ? data.unread : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Poller adaptativo: cadeia de setTimeout (o atraso pode mudar a cada ciclo),
// sem rodar com a aba oculta e com recarga completa ao voltar a ficar visível.
// ---------------------------------------------------------------------------

export type AdaptivePoller = {
  start: () => void;
  stop: () => void;
  /** Roda um ciclo agora, fora da cadência; forceFull pede recarga completa. */
  kick: (forceFull?: boolean) => void;
};

export function createAdaptivePoller(options: {
  tick: (forceFull: boolean) => Promise<void> | void;
  getDelayMs: () => number;
}): AdaptivePoller {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let stopped = true;
  let queued = false;
  let queuedForceFull = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = () => {
    if (stopped) return;
    clearTimer();
    // Aba oculta: pausa — o visibilitychange retoma com kick(true).
    if (!isTabVisible()) return;
    timer = setTimeout(() => {
      timer = null;
      void run(false);
    }, options.getDelayMs());
  };

  const run = async (forceFull: boolean): Promise<void> => {
    if (stopped || running) return;
    running = true;
    try {
      await options.tick(forceFull);
    } catch {
      // O tick engole os próprios erros; isto é só para a cadência nunca morrer.
    } finally {
      running = false;
      if (stopped) return;
      if (queued) {
        queued = false;
        const full = queuedForceFull;
        queuedForceFull = false;
        void run(full);
        return;
      }
      schedule();
    }
  };

  const kick = (forceFull = false): void => {
    if (stopped) return;
    clearTimer();
    if (running) {
      queued = true;
      queuedForceFull = queuedForceFull || forceFull;
      return;
    }
    void run(forceFull);
  };

  const onVisibility = (): void => {
    if (isTabVisible()) kick(true);
    else clearTimer();
  };

  return {
    start: () => {
      if (!stopped) return;
      stopped = false;
      document.addEventListener("visibilitychange", onVisibility);
      schedule();
    },
    stop: () => {
      stopped = true;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    },
    kick,
  };
}

// ---------------------------------------------------------------------------
// Lista de conversas compartilhada (o selo de não lidas deriva daqui).
// O ChatPanel e o ChatPopups já buscam a lista; o cabeçalho e o rail somam
// os unreadCount dela em vez de bater em /api/chat/unread a cada 30 s —
// o selo passa a custar zero requisição extra. Só avisa os ouvintes quando
// o total MUDA (a lista é buscada a cada ciclo, o total quase nunca).
// ---------------------------------------------------------------------------

export type ConversationUnreadEntry = { id: number; unreadCount?: number };

let lastSnapshot: { id: number; unreadCount: number }[] | null = null;
let lastSnapshotAt = 0;
const unreadListeners = new Set<(total: number) => void>();

function unreadTotalOf(list: { unreadCount: number }[]): number {
  return list.reduce((acc, item) => acc + (item.unreadCount || 0), 0);
}

export function setConversationsSnapshot(list: ConversationUnreadEntry[]): void {
  const previous = lastSnapshot === null ? null : unreadTotalOf(lastSnapshot);
  lastSnapshot = list.map((item) => ({
    id: item.id,
    unreadCount: item.unreadCount || 0,
  }));
  lastSnapshotAt = Date.now();
  const total = unreadTotalOf(lastSnapshot);
  if (previous === total) return;
  for (const listener of [...unreadListeners]) listener(total);
}

/** Total de não lidas da última lista conhecida (null = nenhuma ainda). */
export function getUnreadTotal(): number | null {
  return lastSnapshot === null ? null : unreadTotalOf(lastSnapshot);
}

/** Há quanto tempo a lista foi atualizada (infinito = nunca). */
export function getConversationsSnapshotAgeMs(now = Date.now()): number {
  return lastSnapshot === null ? Number.POSITIVE_INFINITY : now - lastSnapshotAt;
}

export function subscribeUnreadTotal(listener: (total: number) => void): () => void {
  unreadListeners.add(listener);
  return () => {
    unreadListeners.delete(listener);
  };
}
