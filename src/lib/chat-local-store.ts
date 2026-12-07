/**
 * Armazenamento local do chat — o histórico principal vive no aparelho.
 *
 * Como no WhatsApp: as mensagens decifradas, as chaves das conversas e a
 * identidade do aparelho ficam no IndexedDB do navegador/celular, e o
 * servidor vira só um correio temporário. Isso faz duas coisas ao mesmo
 * tempo:
 * 1. Privacidade: o conteúdo legível nunca sai do aparelho (só o cifrado
 *    viaja), e o servidor não guarda cópia legível de nada.
 * 2. Rapidez: ao abrir uma conversa, o conteúdo já pintado vem daqui —
 *    texto, figurinhas do bloco, figurinhas pessoais e fotos/vídeos já
 *    baixados uma vez — sem esperar a rede; a rede só traz o que é novo.
 *
 * Só cliente (nunca importado pelo servidor). Segue o mesmo padrão de
 * IndexedDB de src/lib/personal-stickers.ts (sem dependências).
 *
 * Limites: no máximo 200 mensagens guardadas por conversa e anexos
 * decifrados de no máximo 15 MB cada (o teto de envio de vídeo). O
 * navegador pode pedir confirmação para guardar muito conteúdo; se o
 * armazenamento encher ou for bloqueado, o chat segue funcionando pela
 * rede, só sem o histórico instantâneo.
 */

import type { ChatKeyEnvelope, DeviceIdentityKeys } from "@/lib/chat-crypto";

const DB_NAME = "bsp-chat";
const DB_VERSION = 1;
const META_STORE = "meta";
const KEYS_STORE = "convKeys";
const THREADS_STORE = "threads";
const ATTACHMENTS_STORE = "attachments";

/** No máximo 200 mensagens por conversa no cache do aparelho. */
export const CHAT_LOCAL_THREAD_LIMIT = 200;

export type StoredChatMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  kind?: "text" | "photo" | "video" | "arrangement" | "sticker" | "audio";
  stickerId?: string | null;
  attachment?: {
    id: number;
    kind: "photo" | "video" | "sticker" | "audio";
    mimeType: string;
    fileName: string;
    sizeBytes: number;
    url: string;
    encrypted?: boolean;
  } | null;
  arrangement?: {
    shareId: number;
    title: string;
    bpm: number;
    sectionCount: number;
    voices: string[];
  } | null;
  reactions?: {
    emoji: string;
    count: number;
    userIds: number[];
    reactedByMe: boolean;
  }[];
  createdAt: string;
  readAt: string | null;
  deliveryStatus: "sent" | "delivered" | "read";
  deliveredAt: string | null;
  deletedAt?: string | null;
  /** Quem já leu (só em grupos: o "Visto por"). */
  readByUserIds?: number[];
  /** Quem foi mencionado com @ nesta mensagem (só em grupos). */
  mentions?: number[];
  /** Veio cifrada do servidor (e já foi decifrada aqui, no aparelho). */
  encrypted?: boolean;
  /** Cifrada, mas este aparelho não tem a chave (ainda). */
  decryptionFailed?: boolean;
  /** Só local: otimista / falha / id temporário. */
  pending?: boolean;
  failed?: boolean;
  clientId?: string;
};

export type StoredDeviceIdentity = DeviceIdentityKeys & { deviceId: string };

export type StoredConversationKey = {
  conversationId: number;
  /** base64 da chave AES-GCM (32 bytes). */
  keyBase64: string;
  createdAtMs: number;
};

export type StoredAttachment = {
  attachmentId: number;
  mimeType: string;
  fileName: string;
  blob: Blob;
};

export type ChatLocalBackupData = {
  version: 1;
  exportedAtMs: number;
  userId: number;
  identity: StoredDeviceIdentity | null;
  conversationKeys: StoredConversationKey[];
  threads: { conversationId: number; messages: StoredChatMessage[] }[];
  attachments: {
    attachmentId: number;
    mimeType: string;
    fileName: string;
    /** base64 dos bytes decifrados (só dentro do backup cifrado). */
    data: string;
  }[];
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(KEYS_STORE)) {
        db.createObjectStore(KEYS_STORE, { keyPath: "conversationId" });
      }
      if (!db.objectStoreNames.contains(THREADS_STORE)) {
        db.createObjectStore(THREADS_STORE, { keyPath: "conversationId" });
      }
      if (!db.objectStoreNames.contains(ATTACHMENTS_STORE)) {
        db.createObjectStore(ATTACHMENTS_STORE, { keyPath: "attachmentId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ??
          new Error("Não foi possível abrir o armazenamento do aparelho."),
      );
  });
}

function runInStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const request = run(tx.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(
            request.error ??
              new Error("Falha ao acessar o armazenamento do aparelho."),
          );
        tx.oncomplete = () => db.close();
        tx.onerror = () =>
          reject(
            tx.error ??
              new Error("Falha ao acessar o armazenamento do aparelho."),
          );
      }),
  );
}

function runAllStores<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  return openDb().then(async (db) => {
    try {
      return await run(db);
    } finally {
      db.close();
    }
  });
}

function getAllFrom<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const request = tx.objectStore(storeName).getAll();
    request.onsuccess = () => resolve((request.result ?? []) as T[]);
    request.onerror = () => reject(request.error ?? new Error("Falha de leitura local."));
  });
}

function putIn(db: IDBDatabase, storeName: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const request = tx.objectStore(storeName).put(value);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Falha de escrita local."));
  });
}

// ---------------------------------------------------------------------------
// Identidade do aparelho
// ---------------------------------------------------------------------------

export async function getStoredDeviceIdentity(): Promise<StoredDeviceIdentity | null> {
  try {
    const row = await runInStore(
      META_STORE,
      "readonly",
      (store) => store.get("deviceIdentity"),
    );
    const value = row as { value?: StoredDeviceIdentity } | undefined;
    return value?.value ?? null;
  } catch {
    return null;
  }
}

export async function saveStoredDeviceIdentity(
  identity: StoredDeviceIdentity,
): Promise<void> {
  await runInStore(META_STORE, "readwrite", (store) =>
    store.put({ key: "deviceIdentity", value: identity }),
  );
}

// ---------------------------------------------------------------------------
// Chaves das conversas
// ---------------------------------------------------------------------------

export async function getStoredConversationKey(
  conversationId: number,
): Promise<StoredConversationKey | null> {
  try {
    const row = await runInStore(KEYS_STORE, "readonly", (store) =>
      store.get(conversationId),
    );
    return (row as StoredConversationKey | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function saveStoredConversationKey(
  key: StoredConversationKey,
): Promise<void> {
  await runInStore(KEYS_STORE, "readwrite", (store) => store.put(key));
}

export async function listStoredConversationKeys(): Promise<StoredConversationKey[]> {
  try {
    return await runAllStores((db) => getAllFrom<StoredConversationKey>(db, KEYS_STORE));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Histórico local (pintura instantânea ao abrir a conversa)
// ---------------------------------------------------------------------------

/** Histórico decifrado da conversa, do mais antigo ao mais recente. */
export async function readCachedThread(
  conversationId: number,
): Promise<StoredChatMessage[] | null> {
  try {
    const row = await runInStore(THREADS_STORE, "readonly", (store) =>
      store.get(conversationId),
    );
    const value = row as
      | { messages?: StoredChatMessage[]; updatedAtMs?: number }
      | undefined;
    if (!value || !Array.isArray(value.messages)) return null;
    return value.messages.filter((item) => item && typeof item.id === "number");
  } catch {
    return null;
  }
}

/** Guarda o histórico decifrado (só mensagens confirmadas, sem otimistas). */
export async function writeCachedThread(
  conversationId: number,
  messages: StoredChatMessage[],
): Promise<void> {
  const confirmed = messages
    .filter((item) => item && item.id > 0 && !item.pending && !item.failed)
    .slice(-CHAT_LOCAL_THREAD_LIMIT);
  try {
    await runInStore(THREADS_STORE, "readwrite", (store) =>
      store.put({ conversationId, messages: confirmed, updatedAtMs: Date.now() }),
    );
  } catch {
    // Armazenamento cheio ou bloqueado: o chat segue pela rede.
  }
}

// ---------------------------------------------------------------------------
// Lista de conversas e pessoas (pintura instantânea ao abrir Conversas)
// ---------------------------------------------------------------------------

/**
 * A lista de conversas e a lista de pessoas, como estavam na última
 * visita — guardadas no IndexedDB do aparelho (não no sessionStorage,
 * que morre ao fechar a aba). No celular quase toda visita é uma aba
 * nova: sem isto, a lista só pintava depois da rede responder — e com
 * o servidor frio, isso levava segundos de "Carregando conversas…".
 * É só um atalho de exibição: a rede atualiza em segundo plano a cada
 * abertura (e o polling de 5 s corrige o resto), então um dado velho
 * aqui dura no máximo alguns segundos na tela.
 */
export type StoredChatLists = {
  people: unknown[];
  conversations: unknown[];
  updatedAtMs: number;
};

function listsMetaKey(userId: number) {
  return `lists:${userId}`;
}

export async function readCachedLists(
  userId: number,
): Promise<StoredChatLists | null> {
  try {
    const row = await runInStore(META_STORE, "readonly", (store) =>
      store.get(listsMetaKey(userId)),
    );
    const value = row as { value?: StoredChatLists } | undefined;
    if (
      !value?.value ||
      !Array.isArray(value.value.people) ||
      !Array.isArray(value.value.conversations)
    ) {
      return null;
    }
    return value.value;
  } catch {
    return null;
  }
}

export async function writeCachedLists(
  userId: number,
  lists: { people: unknown[]; conversations: unknown[] },
): Promise<void> {
  try {
    await runInStore(META_STORE, "readwrite", (store) =>
      store.put({
        key: listsMetaKey(userId),
        value: { ...lists, updatedAtMs: Date.now() },
      }),
    );
  } catch {
    // Armazenamento cheio ou bloqueado: o chat segue pela rede.
  }
}

// ---------------------------------------------------------------------------
// Anexos decifrados (foto/vídeo/figurinha pessoal já baixados uma vez)
// ---------------------------------------------------------------------------

export async function getCachedAttachmentBlob(
  attachmentId: number,
): Promise<StoredAttachment | null> {
  try {
    const row = await runInStore(ATTACHMENTS_STORE, "readonly", (store) =>
      store.get(attachmentId),
    );
    const value = row as StoredAttachment | undefined;
    return value?.blob ? value : null;
  } catch {
    return null;
  }
}

export async function putCachedAttachmentBlob(
  attachment: StoredAttachment,
): Promise<void> {
  try {
    await runInStore(ATTACHMENTS_STORE, "readwrite", (store) => store.put(attachment));
  } catch {
    // Sem espaço: o anexo volta a ser baixado e decifrado na próxima vez.
  }
}

// ---------------------------------------------------------------------------
// Backup: junta tudo que só existe neste aparelho
// ---------------------------------------------------------------------------

function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
    let binary = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(binary);
  });
}

export function base64ToBlob(data: string, mimeType: string): Blob {
  if (typeof Buffer !== "undefined") {
    return new Blob([new Uint8Array(Buffer.from(data, "base64"))], { type: mimeType });
  }
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

export async function exportLocalBackupData(userId: number): Promise<ChatLocalBackupData> {
  const [identity, conversationKeys, threads, attachments] = await runAllStores(
    async (db) => {
      const [metaRows, keyRows, threadRows, attachmentRows] = await Promise.all([
        getAllFrom<{ key: string; value: StoredDeviceIdentity }>(db, META_STORE),
        getAllFrom<StoredConversationKey>(db, KEYS_STORE),
        getAllFrom<{ conversationId: number; messages: StoredChatMessage[] }>(
          db,
          THREADS_STORE,
        ),
        getAllFrom<StoredAttachment>(db, ATTACHMENTS_STORE),
      ]);
      return [metaRows, keyRows, threadRows, attachmentRows] as const;
    },
  );
  const identityRow = identity.find((row) => row.key === "deviceIdentity");
  const attachmentData = await Promise.all(
    attachments.map(async (item) => ({
      attachmentId: item.attachmentId,
      mimeType: item.mimeType,
      fileName: item.fileName,
      data: await blobToBase64(item.blob),
    })),
  );
  return {
    version: 1,
    exportedAtMs: Date.now(),
    userId,
    identity: identityRow?.value ?? null,
    conversationKeys,
    threads: threads.map((row) => ({
      conversationId: row.conversationId,
      messages: row.messages ?? [],
    })),
    attachments: attachmentData,
  };
}

/** Restaura um backup neste aparelho (substitui identidade, chaves e histórico). */
export async function importLocalBackupData(data: ChatLocalBackupData): Promise<void> {
  if (!data || data.version !== 1 || !Array.isArray(data.threads)) {
    throw new Error("Backup inválido.");
  }
  await runAllStores(async (db) => {
    if (data.identity) {
      await putIn(db, META_STORE, { key: "deviceIdentity", value: data.identity });
    }
    for (const key of data.conversationKeys ?? []) {
      if (typeof key?.conversationId === "number" && typeof key.keyBase64 === "string") {
        await putIn(db, KEYS_STORE, key);
      }
    }
    for (const thread of data.threads) {
      if (typeof thread?.conversationId !== "number" || !Array.isArray(thread.messages)) {
        continue;
      }
      await putIn(db, THREADS_STORE, {
        conversationId: thread.conversationId,
        messages: thread.messages.slice(-CHAT_LOCAL_THREAD_LIMIT),
        updatedAtMs: Date.now(),
      });
    }
    for (const item of data.attachments ?? []) {
      if (typeof item?.attachmentId !== "number" || typeof item.data !== "string") {
        continue;
      }
      await putIn(db, ATTACHMENTS_STORE, {
        attachmentId: item.attachmentId,
        mimeType: item.mimeType || "application/octet-stream",
        fileName: item.fileName || "arquivo",
        blob: base64ToBlob(item.data, item.mimeType || "application/octet-stream"),
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Sincronização do backup na conta (o backup sobe cifrado e desce num
// aparelho novo ao logar). A chave derivada da senha fica guardada NESTE
// aparelho, no mesmo IndexedDB onde já vive a chave privada da
// identidade: quem tem acesso ao aparelho já tem tudo — a senha em si
// nunca é guardada. O salt não é segredo e viaja junto com o arquivo.
// ---------------------------------------------------------------------------

export type BackupSyncSettings = {
  enabled: boolean;
  /** base64 do salt fixo do PBKDF2 (16 bytes). */
  salt: string;
  /** base64 da chave derivada da senha (32 bytes). */
  keyBase64: string;
  /** Quando a sincronização foi ativada neste aparelho. */
  enabledAtMs: number;
  /** Último envio para a conta (ms) ou null. */
  lastUploadMs: number | null;
  /** Tamanho do último envio (bytes) ou null. */
  lastUploadBytes: number | null;
};

const BACKUP_SYNC_META_KEY = "backupSync";

export async function getBackupSyncSettings(): Promise<BackupSyncSettings | null> {
  try {
    const row = await runInStore(
      META_STORE,
      "readonly",
      (store) => store.get(BACKUP_SYNC_META_KEY),
    );
    const value = row as { value?: BackupSyncSettings } | undefined;
    const settings = value?.value;
    if (
      !settings ||
      settings.enabled !== true ||
      typeof settings.salt !== "string" ||
      typeof settings.keyBase64 !== "string"
    ) {
      return null;
    }
    return settings;
  } catch {
    return null;
  }
}

export async function saveBackupSyncSettings(
  settings: BackupSyncSettings,
): Promise<void> {
  await runInStore(META_STORE, "readwrite", (store) =>
    store.put({ key: BACKUP_SYNC_META_KEY, value: settings }),
  );
}

export async function clearBackupSyncSettings(): Promise<void> {
  try {
    await runInStore(META_STORE, "readwrite", (store) =>
      store.delete(BACKUP_SYNC_META_KEY),
    );
  } catch {
    // Sem armazenamento: nada para limpar.
  }
}

/** Tem alguma coisa neste aparelho para sincronizar (identidade, chaves ou histórico)? */
export async function countLocalChatData(): Promise<{
  threads: number;
  keys: number;
  attachments: number;
  hasIdentity: boolean;
}> {
  try {
    const [threads, keys, attachments, identity] = await runAllStores(async (db) => {
      const [threadRows, keyRows, attachmentRows, metaRows] = await Promise.all([
        getAllFrom<{ conversationId: number; messages: StoredChatMessage[] }>(
          db,
          THREADS_STORE,
        ),
        getAllFrom<StoredConversationKey>(db, KEYS_STORE),
        getAllFrom<StoredAttachment>(db, ATTACHMENTS_STORE),
        getAllFrom<{ key: string; value: StoredDeviceIdentity }>(db, META_STORE),
      ]);
      return [threadRows, keyRows, attachmentRows, metaRows] as const;
    });
    const withMessages = threads.filter(
      (row) => Array.isArray(row.messages) && row.messages.length > 0,
    ).length;
    return {
      threads: withMessages,
      keys: keys.length,
      attachments: attachments.length,
      hasIdentity: identity.some((row) => row.key === "deviceIdentity"),
    };
  } catch {
    return { threads: 0, keys: 0, attachments: 0, hasIdentity: false };
  }
}

export type { ChatKeyEnvelope };
