/**
 * Backup do chat — arquivo local cifrado com senha (e base do Drive).
 *
 * O backup junta tudo que só existe neste aparelho (identidade, chaves
 * das conversas, histórico decifrado e anexos decifrados) e cifra o
 * arquivo inteiro com a senha que a pessoa escolhe. O arquivo pode ir
 * para onde a pessoa quiser — download, Google Drive, HD externo — sem
 * que ninguém consiga ler sem a senha. Perder a senha = perder o backup,
 * como no WhatsApp: não há como recuperar.
 *
 * Só cliente. O servidor nunca vê este arquivo.
 */

import {
  decryptBackupPayload,
  encryptBackupPayload,
  encryptBackupPayloadWithKey,
  importBackupKey,
  type EncryptedBackupFile,
} from "@/lib/chat-crypto";
import {
  exportLocalBackupData,
  importLocalBackupData,
  type ChatLocalBackupData,
} from "@/lib/chat-local-store";

export const CHAT_BACKUP_FILE_NAME = "backup-conversas-bloco-santo-pecado.json";

/** Monta o arquivo de backup cifrado com a senha (pronto para baixar). */
export async function buildChatBackupFile(
  password: string,
  userId: number,
): Promise<{ fileName: string; content: string }> {
  const data = await exportLocalBackupData(userId);
  const payloadJson = JSON.stringify(data);
  const encrypted = await encryptBackupPayload(password, payloadJson);
  return {
    fileName: CHAT_BACKUP_FILE_NAME,
    content: JSON.stringify(encrypted, null, 2),
  };
}

/**
 * Monta o arquivo de backup cifrado com uma chave já derivada e um salt
 * fixo (sincronização na conta): o arquivo tem exatamente o mesmo
 * formato do backup local — num aparelho novo, a mesma senha abre o
 * arquivo, sem precisar de nada guardado neste aparelho.
 */
export async function buildChatBackupFileWithKey(
  keyBase64: string,
  saltBase64: string,
  userId: number,
): Promise<{ fileName: string; content: string }> {
  const data = await exportLocalBackupData(userId);
  const payloadJson = JSON.stringify(data);
  const key = await importBackupKey(keyBase64);
  const encrypted = await encryptBackupPayloadWithKey(key, payloadJson, saltBase64);
  return {
    fileName: CHAT_BACKUP_FILE_NAME,
    content: JSON.stringify(encrypted, null, 2),
  };
}

/** Lê e valida um arquivo de backup com a senha. */
export async function parseChatBackupFile(
  password: string,
  content: string,
): Promise<ChatLocalBackupData> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    throw new Error("Esse arquivo não parece um backup de conversas.");
  }
  const payloadJson = await decryptBackupPayload(
    password,
    parsed as EncryptedBackupFile,
  );
  let data: unknown;
  try {
    data = JSON.parse(payloadJson) as unknown;
  } catch {
    throw new Error("O backup está danificado.");
  }
  const typed = data as ChatLocalBackupData;
  if (!typed || typed.version !== 1 || !Array.isArray(typed.threads)) {
    throw new Error("Esse arquivo não é um backup de conversas válido.");
  }
  return typed;
}

/** Restaura o backup neste aparelho (identidade, chaves e histórico). */
export async function restoreChatBackup(data: ChatLocalBackupData): Promise<void> {
  await importLocalBackupData(data);
}

/** Tamanho aproximado do backup (para avisar antes de baixar/enviar). */
export async function estimateChatBackupBytes(userId: number): Promise<number> {
  const data = await exportLocalBackupData(userId);
  return JSON.stringify(data).length;
}
