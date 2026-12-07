/**
 * Criptografia de ponta a ponta do chat (só no aparelho — nunca no servidor).
 *
 * Modelo, como no WhatsApp:
 * - Cada aparelho tem uma identidade (par de chaves ECDH P-256). A chave
 *   pública vai para o servidor; a privada NUNCA sai do aparelho (só viaja
 *   dentro do backup, cifrada com a senha que a pessoa escolhe).
 * - Cada conversa tem uma chave simétrica própria (AES-GCM 256), criada no
 *   aparelho de quem escreve primeiro. Ela viaja para o outro lado dentro
 *   de "envelopes": cifrada com um segredo derivado por ECDH entre a
 *   identidade de quem envia e a identidade do aparelho de destino. O
 *   servidor guarda o envelope opaco — não consegue abrir nem a chave da
 *   conversa nem as mensagens.
 * - Texto e mídia são cifrados no aparelho de quem envia (AES-GCM) e só
 *   decifrados no aparelho de quem recebe. O servidor só vê base64 opaco.
 * - Backup: o arquivo inteiro é cifrado com uma chave derivada da senha
 *   (PBKDF2, 200 mil iterações). Sem a senha, o backup não abre — nem no
 *   Google Drive da pessoa, nem em nenhum outro lugar.
 *
 * Este módulo não toca em `window`, `document` nem IndexedDB: usa só
 * WebCrypto (presente no navegador e no Node 22), então os testes
 * automatizados conseguem importar e exercitar as mesmas funções que o
 * navegador usa. O armazenamento das chaves vive em
 * src/lib/chat-local-store.ts.
 */

export const CHAT_CRYPTO_VERSION = 2;
/** Rótulo do segredo derivado por ECDH (envelopes de chave de conversa). */
const ENVELOPE_INFO = "bsp-chat-envelope-v1";
const BACKUP_INFO = "bsp-chat-backup-v1";
/** Custo do PBKDF2 do backup (senha -> chave). */
const BACKUP_PBKDF2_ITERATIONS = 200_000;

export type ChatKeyEnvelope = {
  v: 1;
  senderDeviceId: string;
  senderPublicJwk: JsonWebKey;
  /** base64 do salt do HKDF. */
  salt: string;
  /** base64 do IV do AES-GCM. */
  iv: string;
  /** base64 da chave da conversa (32 bytes) cifrada. */
  data: string;
};

export type DeviceIdentityKeys = {
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
};

function subtle(): SubtleCrypto {
  const cryptoObject =
    typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (!cryptoObject?.subtle) {
    throw new Error(
      "Este navegador/aparelho não oferece criptografia (WebCrypto). Atualize o navegador ou use outro aparelho.",
    );
  }
  return cryptoObject.subtle;
}

function randomBytes(length: number): Uint8Array {
  const cryptoObject = globalThis.crypto;
  const bytes = new Uint8Array(length);
  cryptoObject.getRandomValues(bytes);
  return bytes;
}

/** Uint8Array -> base64 (funciona no navegador e no Node). */
export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/** base64 -> Uint8Array (ou null se não for base64 válido). */
export function base64ToBytes(value: string): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  try {
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(value, "base64"));
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Parece um texto cifrado nosso (base64, com IV de 12 bytes + conteúdo)? */
export function isCiphertextPayload(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = base64ToBytes(value);
  // 12 (IV) + 16 (tag GCM) + pelo menos 1 byte de conteúdo.
  return bytes !== null && bytes.length >= 29;
}

// ---------------------------------------------------------------------------
// Identidade do aparelho (ECDH P-256)
// ---------------------------------------------------------------------------

/** Cria a identidade deste aparelho. A privada é exportável de propósito:
 * sem isso não haveria como incluí-la no backup cifrado com senha. Ela
 * só sai do aparelho dentro desse backup — nunca em texto claro e nunca
 * para o servidor. */
export async function generateDeviceIdentity(): Promise<DeviceIdentityKeys> {
  const pair = await subtle().generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const [publicJwk, privateJwk] = await Promise.all([
    subtle().exportKey("jwk", pair.publicKey),
    subtle().exportKey("jwk", pair.privateKey),
  ]);
  return { publicJwk, privateJwk };
}

export async function importDevicePublicKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return subtle().importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, []);
}

export async function importDevicePrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return subtle().importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
}

/** Segredo compartilhado ECDH -> chave AES-GCM (HKDF-SHA-256). */
async function deriveEnvelopeKey(
  ownPrivateKey: CryptoKey,
  otherPublicJwk: JsonWebKey,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const otherPublic = await importDevicePublicKey(otherPublicJwk);
  const sharedBits = await subtle().deriveBits(
    { name: "ECDH", public: otherPublic },
    ownPrivateKey,
    256,
  );
  const baseKey = await subtle().importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt as BufferSource,
      info: new TextEncoder().encode(ENVELOPE_INFO),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// ---------------------------------------------------------------------------
// Chave da conversa (AES-GCM 256)
// ---------------------------------------------------------------------------

export async function generateConversationKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
}

export async function exportConversationKey(key: CryptoKey): Promise<string> {
  const raw = await subtle().exportKey("raw", key);
  return bytesToBase64(new Uint8Array(raw));
}

export async function importConversationKey(base64: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64);
  if (!raw || raw.length !== 32) throw new Error("Chave de conversa inválida.");
  return subtle().importKey("raw", raw as BufferSource, "AES-GCM", true, [
    "encrypt",
    "decrypt",
  ]);
}

/**
 * Embala a chave da conversa para um aparelho de destino: só quem tem a
 * privada daquele aparelho (e a pública de quem enviou) consegue abrir.
 */
export async function wrapConversationKey(input: {
  conversationKeyBase64: string;
  senderPrivateKey: CryptoKey;
  senderDeviceId: string;
  senderPublicJwk: JsonWebKey;
  recipientPublicJwk: JsonWebKey;
}): Promise<ChatKeyEnvelope> {
  const raw = base64ToBytes(input.conversationKeyBase64);
  if (!raw || raw.length !== 32) throw new Error("Chave de conversa inválida.");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveEnvelopeKey(input.senderPrivateKey, input.recipientPublicJwk, salt);
  const sealed = await subtle().encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    kek,
    raw as BufferSource,
  );
  return {
    v: 1,
    senderDeviceId: input.senderDeviceId,
    senderPublicJwk: input.senderPublicJwk,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(sealed)),
  };
}

/** Abre um envelope endereçado a este aparelho. */
export async function unwrapConversationKey(input: {
  envelope: ChatKeyEnvelope;
  recipientPrivateKey: CryptoKey;
}): Promise<string> {
  const { envelope } = input;
  if (envelope?.v !== 1 || !envelope.senderPublicJwk) {
    throw new Error("Envelope de chave desconhecido.");
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const data = base64ToBytes(envelope.data);
  if (!salt || !iv || !data) throw new Error("Envelope de chave inválido.");
  const kek = await deriveEnvelopeKey(
    input.recipientPrivateKey,
    envelope.senderPublicJwk,
    salt,
  );
  const raw = await subtle().decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    kek,
    data as BufferSource,
  );
  return bytesToBase64(new Uint8Array(raw));
}

// ---------------------------------------------------------------------------
// Texto e arquivos (AES-GCM; fio = base64 de IV(12) || cifrado)
// ---------------------------------------------------------------------------

export async function encryptText(key: CryptoKey, plaintext: string): Promise<string> {
  const iv = randomBytes(12);
  const sealed = await subtle().encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  const out = new Uint8Array(12 + sealed.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(sealed), 12);
  return bytesToBase64(out);
}

export async function decryptText(key: CryptoKey, payload: string): Promise<string> {
  const bytes = base64ToBytes(payload);
  if (!bytes || bytes.length < 29) throw new Error("Mensagem cifrada inválida.");
  const plain = await subtle().decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12) as BufferSource },
    key,
    bytes.slice(12) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

/** Arquivo inteiro: devolve IV(12) || cifrado (o tamanho cresce ~28 bytes). */
export async function encryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = randomBytes(12);
  const sealed = await subtle().encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    data as BufferSource,
  );
  const out = new Uint8Array(12 + sealed.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(sealed), 12);
  return out;
}

export async function decryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  if (data.length < 29) throw new Error("Arquivo cifrado inválido.");
  const plain = await subtle().decrypt(
    { name: "AES-GCM", iv: data.slice(0, 12) as BufferSource },
    key,
    data.slice(12) as BufferSource,
  );
  return new Uint8Array(plain);
}

// ---------------------------------------------------------------------------
// Backup com senha (PBKDF2 -> AES-GCM; o arquivo inteiro fica opaco)
// ---------------------------------------------------------------------------

export type EncryptedBackupFile = {
  format: "bsp-chat-backup";
  version: 1;
  /** base64 do salt do PBKDF2. */
  salt: string;
  /** base64 do IV do AES-GCM. */
  iv: string;
  /** base64 do JSON do backup cifrado. */
  data: string;
};

async function deriveBackupKey(
  password: string,
  salt: Uint8Array,
  extractable = false,
): Promise<CryptoKey> {
  const base = await subtle().importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle().deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations: BACKUP_PBKDF2_ITERATIONS,
    },
    base,
    { name: "AES-GCM", length: 256 },
    extractable,
    ["encrypt", "decrypt"],
  );
}

/**
 * Deriva a chave do backup a partir da senha e de um salt fixo (base64),
 * e devolve a chave crua em base64. Serve para a sincronização do backup
 * na conta: a chave derivada fica guardada NESTE aparelho (no mesmo
 * IndexedDB onde já vive a chave privada da identidade — mesmo nível de
 * confiança: quem tem acesso ao aparelho já tem tudo), para o backup
 * subir sozinho quando chegam mensagens novas, sem pedir a senha toda
 * hora. A senha em si nunca é guardada. O salt não é segredo e viaja
 * junto com o arquivo cifrado.
 */
export async function deriveBackupKeyBytes(
  password: string,
  saltBase64: string,
): Promise<string> {
  const salt = base64ToBytes(saltBase64);
  if (!salt || salt.length !== 16) throw new Error("Salt do backup inválido.");
  const key = await deriveBackupKey(password, salt, true);
  const raw = await subtle().exportKey("raw", key);
  return bytesToBase64(new Uint8Array(raw));
}

/** Gera um salt novo (16 bytes, base64) para a sincronização na conta. */
export function generateBackupSalt(): string {
  return bytesToBase64(randomBytes(16));
}

/** Importa uma chave de backup crua (base64, 32 bytes). */
export async function importBackupKey(keyBase64: string): Promise<CryptoKey> {
  const raw = base64ToBytes(keyBase64);
  if (!raw || raw.length !== 32) throw new Error("Chave de backup inválida.");
  return subtle().importKey("raw", raw as BufferSource, "AES-GCM", true, [
    "encrypt",
    "decrypt",
  ]);
}

/** Cifra o JSON do backup com uma chave já derivada e um salt fixo. */
export async function encryptBackupPayloadWithKey(
  key: CryptoKey,
  payloadJson: string,
  saltBase64: string,
): Promise<EncryptedBackupFile> {
  const iv = randomBytes(12);
  const sealed = await subtle().encrypt(
    {
      name: "AES-GCM",
      iv: iv as BufferSource,
      additionalData: new TextEncoder().encode(BACKUP_INFO),
    },
    key,
    new TextEncoder().encode(payloadJson),
  );
  return {
    format: "bsp-chat-backup",
    version: 1,
    salt: saltBase64,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(sealed)),
  };
}

/** Cifra o JSON do backup com a senha. Sem a senha, o arquivo não abre. */
export async function encryptBackupPayload(
  password: string,
  payloadJson: string,
): Promise<EncryptedBackupFile> {
  if (password.length < 4) {
    throw new Error("Escolha uma senha de backup com pelo menos 4 caracteres.");
  }
  const salt = randomBytes(16);
  const key = await deriveBackupKey(password, salt);
  return encryptBackupPayloadWithKey(key, payloadJson, bytesToBase64(salt));
}

/** Abre um arquivo de backup com a senha (erro se a senha estiver errada). */
export async function decryptBackupPayload(
  password: string,
  file: EncryptedBackupFile,
): Promise<string> {
  if (file?.format !== "bsp-chat-backup" || file?.version !== 1) {
    throw new Error("Esse arquivo não é um backup de conversas do Bloco Santo Pecado.");
  }
  const salt = base64ToBytes(file.salt);
  const iv = base64ToBytes(file.iv);
  const data = base64ToBytes(file.data);
  if (!salt || !iv || !data) throw new Error("Arquivo de backup inválido.");
  const key = await deriveBackupKey(password, salt);
  try {
    const plain = await subtle().decrypt(
      {
        name: "AES-GCM",
        iv: iv as BufferSource,
        additionalData: new TextEncoder().encode(BACKUP_INFO),
      },
      key,
      data as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error("Senha do backup incorreta ou arquivo danificado.");
  }
}
