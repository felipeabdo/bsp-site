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

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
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
    blob: input.blob,
  };
  await txDone((store) => store.put(sticker));
  return sticker;
}

/** Biblioteca inteira do aparelho, da mais recente para a mais antiga. */
export async function listPersonalStickers(): Promise<PersonalSticker[]> {
  const all = await txDone((store) => store.getAll());
  const items = (all ?? []) as PersonalSticker[];
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPersonalStickerBlob(id: string): Promise<Blob | null> {
  const item = (await txDone((store) => store.get(id))) as PersonalSticker | undefined;
  return item?.blob ?? null;
}

export async function deletePersonalSticker(id: string): Promise<void> {
  await txDone((store) => store.delete(id));
}
