/**
 * Biblioteca pessoal de figurinhas — guardada SÓ no aparelho da pessoa.
 *
 * Decisão do Felipe (2026-12-06): como no WhatsApp, as figurinhas
 * importadas e criadas ficam no armazenamento do dispositivo de quem
 * criou/importou (IndexedDB do navegador/celular) e NÃO numa tabela do
 * servidor, para não ocupar espaço do servidor. Apagar a figurinha no
 * aparelho (ou limpar os dados do navegador) tira ela da biblioteca,
 * mas NÃO apaga as mensagens já enviadas — o envio atravessa o servidor
 * como anexo da conversa (o mesmo caminho de foto/vídeo), porque é o
 * único jeito de a figurinha chegar ao outro lado; lá ela vive como
 * anexo da mensagem, visível só aos dois participantes.
 *
 * Este módulo é só cliente (nunca importado pelo servidor). Não há
 * nenhuma rota de biblioteca pessoal: o servidor nunca vê a coleção.
 *
 * Sincronização entre aparelhos (2026-12-06): a coleção continua só no
 * aparelho, mas o usuário pode "puxar" as figurinhas de um aparelho para
 * o outro: o aparelho de origem manda o pacote para uma caixa de correio
 * temporária no servidor (no máximo 7 dias), o outro aparelho baixa e
 * confirma — e o pacote é apagado. Cada figurinha tem um `syncKey`
 * (SHA-256 dos bytes): é a identidade dela na sincronização, para a
 * mesclagem não duplicar o que já existe no aparelho de destino.
 */

export const PERSONAL_STICKER_MAX_BYTES = 3 * 1024 * 1024;

export const PERSONAL_STICKER_TYPES = [
  "image/gif",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type PersonalStickerMime = (typeof PERSONAL_STICKER_TYPES)[number];

export type PersonalStickerSource = "importada" | "criada";

export type PersonalSticker = {
  /** Id local (nunca viaja ao servidor; o envio usa o anexo da mensagem). */
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  source: PersonalStickerSource;
  createdAt: number;
  /** GIF é animado por definição; WebP pode ser animado (tem quadro ANMF). */
  animated: boolean;
  /** SHA-256 dos bytes: identidade estável para sincronizar sem duplicar. */
  syncKey: string;
  blob: Blob;
};

export type PersonalStickerMeta = Omit<PersonalSticker, "blob">;

export const PERSONAL_STICKER_LIMIT_LABEL = "no máximo 3 MB";

export function isPersonalStickerMime(value: string): value is PersonalStickerMime {
  return (PERSONAL_STICKER_TYPES as readonly string[]).includes(value);
}

/** Validação no aparelho, antes de qualquer envio (o servidor valida de novo). */
export function validateStickerFile(file: {
  type: string;
  size: number;
}): { ok: true } | { ok: false; error: string } {
  if (!isPersonalStickerMime(file.type)) {
    return {
      ok: false,
      error: "Formato não aceito. Use GIF, PNG, JPG ou WebP (animado ou não).",
    };
  }
  if (!Number.isSafeInteger(file.size) || file.size < 1) {
    return { ok: false, error: "Esse arquivo parece vazio. Escolha outro." };
  }
  if (file.size > PERSONAL_STICKER_MAX_BYTES) {
    return {
      ok: false,
      error: "A figurinha pode ter no máximo 3 MB. Escolha uma menor ou comprima o GIF.",
    };
  }
  return { ok: true };
}

/** Nome legível a partir do nome do arquivo ("minha-fig.gif" -> "minha-fig"). */
export function personalStickerNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return base.slice(0, 60) || "Minha figurinha";
}

/** Detecta animação sem decodificar tudo: GIF é animado; WebP animado tem "ANMF". */
export async function detectAnimatedSticker(blob: Blob): Promise<boolean> {
  if (blob.type === "image/gif") return true;
  if (blob.type !== "image/webp") return false;
  try {
    const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
    const text = new TextDecoder("ascii").decode(head);
    return text.includes("ANMF");
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// IndexedDB ("bsp-personal-stickers" / "stickers", chave = id local)
// ---------------------------------------------------------------------------

const DB_NAME = "bsp-personal-stickers";
const STORE_NAME = "stickers";
const DEVICE_ID_KEY = "bsp-sticker-device-id";
const SYNCED_KEYS_KEY = "bsp-sticker-synced-keys";

/** Identidade deste aparelho (criada uma vez, guardada no navegador). */
export function getStickerDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return "device-desconhecido";
  }
}

/** SHA-256 dos bytes, em hexadecimal: a identidade da figurinha no sync. */
export async function computeStickerSyncKey(blob: Blob): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    // Sem WebCrypto: hash simples e determinístico (mesmo arquivo = mesma chave).
    const bytes = new Uint8Array(await blob.slice(0, 1024 * 1024).arrayBuffer());
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < bytes.length; i += 1) {
      h1 = Math.imul(h1 ^ bytes[i], 2654435761);
      h2 = Math.imul(h2 ^ bytes[i], 1597334677);
    }
    const base = `${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}${blob.size.toString(16)}`;
    return base.repeat(8).slice(0, 64);
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(binary);
  });
}

function base64ToBlob(data: string, mimeType: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

export type SyncedStickerItem = {
  syncKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  animated: boolean;
  source: PersonalStickerSource;
  createdAtMs: number;
  data: string;
};

/** Chaves das figurinhas que já foram enviadas (ou puxadas) na sincronização. */
export function getSyncedStickerKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(SYNCED_KEYS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

/** Marca figurinhas como já sincronizadas (enviadas ou puxadas). */
export function markStickersSynced(keys: string[]): void {
  try {
    const next = getSyncedStickerKeys();
    for (const key of keys) next.add(key);
    localStorage.setItem(SYNCED_KEYS_KEY, JSON.stringify([...next]));
  } catch {
    // Sem armazenamento local: a sincronização continua funcionando.
  }
}

/** Monta o pacote de sincronização deste aparelho (bytes intactos). */
export async function exportPersonalStickersForSync(): Promise<{
  deviceId: string;
  items: SyncedStickerItem[];
}> {
  const items = await listPersonalStickers();
  const exported: SyncedStickerItem[] = [];
  for (const item of items) {
    const blob = await getPersonalStickerBlob(item.id);
    if (!blob) continue;
    exported.push({
      syncKey: item.syncKey,
      name: item.name,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      animated: item.animated,
      source: item.source,
      createdAtMs: item.createdAt,
      data: await blobToBase64(blob),
    });
  }
  return { deviceId: getStickerDeviceId(), items: exported };
}

/**
 * Mescla um pacote baixado na biblioteca deste aparelho, sem duplicar e
 * sem apagar nada que só existe aqui: figurinha com o mesmo syncKey já
 * existe e é pulada; nome igual com conteúdo diferente vira "Nome (2)".
 */
export async function mergeSyncedStickers(
  items: SyncedStickerItem[],
): Promise<{ added: number; skipped: number; renamed: number }> {
  const existing = await listPersonalStickers();
  const knownKeys = new Set(existing.map((item) => item.syncKey));
  const usedNames = new Set(existing.map((item) => item.name.toLowerCase()));
  let added = 0;
  let skipped = 0;
  let renamed = 0;
  for (const item of items) {
    if (knownKeys.has(item.syncKey)) {
      skipped += 1;
      continue;
    }
    const check = validateStickerFile({ type: item.mimeType, size: item.sizeBytes });
    if (!check.ok) continue;
    let name = item.name.trim().slice(0, 60) || "Minha figurinha";
    if (usedNames.has(name.toLowerCase())) {
      let n = 2;
      while (usedNames.has(`${name} (${n})`.toLowerCase())) n += 1;
      name = `${name} (${n})`;
      renamed += 1;
    }
    usedNames.add(name.toLowerCase());
    knownKeys.add(item.syncKey);
    const blob = base64ToBlob(item.data, item.mimeType);
    if (blob.size !== item.sizeBytes) continue;
    const sticker: PersonalSticker = {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `local-${Date.now()}-${Math.floor(Math.random() * 1e9)}`,
      name,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      source: item.source,
      createdAt: item.createdAtMs,
      animated: item.animated,
      syncKey: item.syncKey,
      blob,
    };
    await txDone((store) => store.put(sticker));
    added += 1;
  }
  return { added, skipped, renamed };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Não foi possível abrir o armazenamento do aparelho."));
  });
}

function txDone<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const request = run(tx.objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Falha ao acessar as figurinhas do aparelho."));
        tx.oncomplete = () => db.close();
        tx.onerror = () => reject(tx.error ?? new Error("Falha ao acessar as figurinhas do aparelho."));
      }),
  );
}

export async function savePersonalSticker(input: {
  name: string;
  mimeType: string;
  blob: Blob;
  source: PersonalStickerSource;
}): Promise<PersonalSticker> {
  const animated = await detectAnimatedSticker(input.blob);
  const sticker: PersonalSticker = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `local-${Date.now()}-${Math.floor(Math.random() * 1e9)}`,
    name: input.name.trim().slice(0, 60) || "Minha figurinha",
    mimeType: input.mimeType,
    sizeBytes: input.blob.size,
    source: input.source,
    createdAt: Date.now(),
    animated,
    syncKey: await computeStickerSyncKey(input.blob),
    blob: input.blob,
  };
  await txDone((store) => store.put(sticker));
  return sticker;
}

/** Biblioteca inteira do aparelho, da mais recente para a mais antiga. */
export async function listPersonalStickers(): Promise<PersonalSticker[]> {
  const all = await txDone((store) => store.getAll());
  const items = (all ?? []) as PersonalSticker[];
  // Figurinhas salvas antes da sincronização não têm syncKey: calcula e
  // guarda, para elas também poderem viajar para o outro aparelho.
  for (const item of items) {
    if (!item.syncKey && item.blob) {
      item.syncKey = await computeStickerSyncKey(item.blob);
      await txDone((store) => store.put(item));
    }
  }
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPersonalStickerBlob(id: string): Promise<Blob | null> {
  const item = (await txDone((store) => store.get(id))) as PersonalSticker | undefined;
  return item?.blob ?? null;
}

export async function deletePersonalSticker(id: string): Promise<void> {
  await txDone((store) => store.delete(id));
}
