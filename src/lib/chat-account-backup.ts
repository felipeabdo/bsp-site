/**
 * Sincronização do backup cifrado do chat pela conta do usuário.
 *
 * Como no WhatsApp: o backup cifrado com a senha da pessoa sobe para a
 * conta dela e desce num aparelho novo quando ela faz login com o mesmo
 * ID — celular roubado, celular novo, computador — sem ela ter que
 * lembrar de exportar arquivo nenhum.
 *
 * O que o servidor guarda: UM arquivo opaco por usuário (o mesmo formato
 * do backup local: JSON cifrado com PBKDF2 + AES-GCM), o tamanho e a
 * data do último envio. Ele nunca vê a senha nem o conteúdo — sem a
 * senha, o arquivo não abre nem para o servidor, nem para o Google, nem
 * para ninguém. Só a versão mais recente é guardada (nada de histórico
 * de versões enchendo o banco).
 *
 * Como o backup sobe sozinho: ao ativar a sincronização, a pessoa digita
 * a senha uma vez; a chave derivada dela fica guardada NESTE aparelho
 * (no mesmo IndexedDB onde já vive a chave privada da identidade — a
 * senha em si nunca é guardada). Quando chegam mensagens novas, o
 * aparelho cifra o backup de novo com essa chave e sobe, com um atraso
 * de 30 s para não subir a cada mensagem. Num aparelho novo, a pessoa
 * digita a senha e o arquivo abre com ela — a chave guardada no aparelho
 * antigo não é necessária.
 *
 * Proteções: um aparelho vazio (sem identidade, chaves ou histórico)
 * NUNCA sobe por cima de um backup que já existe na conta — senão um
 * celular novo e vazio apagaria o backup do celular antigo. E se a senha
 * for esquecida, não há como recuperar: nem a Ipê, nem o servidor, nem
 * ninguém abre o arquivo sem ela.
 *
 * Só cliente (nunca importado pelo servidor).
 */

import {
  buildChatBackupFileWithKey,
  parseChatBackupFile,
  restoreChatBackup,
} from "@/lib/chat-backup";
import {
  clearBackupSyncSettings,
  countLocalChatData,
  getBackupSyncSettings,
  saveBackupSyncSettings,
  type BackupSyncSettings,
} from "@/lib/chat-local-store";
import {
  deriveBackupKeyBytes,
  generateBackupSalt,
} from "@/lib/chat-crypto";

/** Teto do backup na conta: 20 MB (mesmo teto da sincronização de figurinhas). */
export const ACCOUNT_BACKUP_MAX_BYTES = 20 * 1024 * 1024;

/** Espera após a última mensagem nova antes de subir o backup (30 s). */
const ACCOUNT_BACKUP_DEBOUNCE_MS = 30_000;

export type AccountBackupStatus = {
  exists: boolean;
  sizeBytes: number | null;
  updatedAtMs: number | null;
};

/**
 * No navegador, o caminho relativo basta. Fora dele (testes em Node),
 * a base vem de BSP_TEST_API_BASE — nunca fixa em produção.
 */
function apiBase(): string {
  if (typeof window !== "undefined") return "";
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;
  return env?.BSP_TEST_API_BASE ?? "";
}

/**
 * Headers extras para as requisições (só os testes usam: no Node, o
 * fetch não guarda cookies sozinho, então o harness injeta o cookie da
 * sessão aqui; no navegador o fetch já envia os cookies da origem).
 */
let extraInit: RequestInit = {};

export function setAccountBackupRequestInit(init: RequestInit): void {
  extraInit = init;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${url}`, {
    ...extraInit,
    ...init,
    headers: {
      ...((extraInit.headers as Record<string, string> | undefined) ?? {}),
      ...((init?.headers as Record<string, string> | undefined) ?? {}),
    },
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & T;
  if (!response.ok) {
    const message =
      typeof data.error === "string" && data.error.length > 0
        ? data.error
        : "Falha ao falar com o servidor.";
    throw new Error(message);
  }
  return data;
}

/** Há backup desta conta no servidor? (só metadados: tamanho e data). */
export async function getAccountBackupStatus(): Promise<AccountBackupStatus> {
  const data = await fetchJson<{
    exists: boolean;
    sizeBytes: number | null;
    updatedAtMs: number | null;
  }>("/api/chat/backup");
  return {
    exists: data.exists === true,
    sizeBytes: typeof data.sizeBytes === "number" ? data.sizeBytes : null,
    updatedAtMs: typeof data.updatedAtMs === "number" ? data.updatedAtMs : null,
  };
}

/** Baixa o arquivo cifrado da conta (opaco; só abre com a senha). */
export async function downloadAccountBackupContent(): Promise<string> {
  const data = await fetchJson<{ content: string }>("/api/chat/backup?content=1");
  if (typeof data.content !== "string" || data.content.length === 0) {
    throw new Error("Não há backup nesta conta.");
  }
  return data.content;
}

/** Restaura o backup da conta neste aparelho (pede a senha). */
export async function restoreAccountBackup(
  password: string,
  userId: number,
): Promise<void> {
  const content = await downloadAccountBackupContent();
  const data = await parseChatBackupFile(password, content);
  if (data.userId !== userId) {
    throw new Error("Esse backup é de outra conta. Restaure com a conta certa.");
  }
  await restoreChatBackup(data);
}

/** Sobe o arquivo cifrado para a conta (uma versão só: a mais recente). */
async function putAccountBackup(content: string): Promise<AccountBackupStatus> {
  const data = await fetchJson<{
    ok: boolean;
    sizeBytes: number;
    updatedAtMs: number;
  }>("/api/chat/backup", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
  return {
    exists: true,
    sizeBytes: data.sizeBytes,
    updatedAtMs: data.updatedAtMs,
  };
}

/** Apaga o backup da conta (a cópia local deste aparelho não muda). */
export async function deleteAccountBackup(): Promise<void> {
  await fetchJson("/api/chat/backup", { method: "DELETE" });
}

/**
 * Ativa a sincronização na conta: deriva a chave da senha, guarda a chave
 * (nunca a senha) neste aparelho e sobe o backup agora.
 */
export async function enableAccountBackupSync(
  password: string,
  userId: number,
): Promise<AccountBackupStatus> {
  if (password.length < 4) {
    throw new Error(
      "Escolha uma senha de backup com pelo menos 4 caracteres. Guarde-a: sem ela o backup não abre em nenhum aparelho.",
    );
  }
  const salt = generateBackupSalt();
  const keyBase64 = await deriveBackupKeyBytes(password, salt);
  const settings: BackupSyncSettings = {
    enabled: true,
    salt,
    keyBase64,
    enabledAtMs: Date.now(),
    lastUploadMs: null,
    lastUploadBytes: null,
  };
  await saveBackupSyncSettings(settings);
  try {
    const status = await uploadAccountBackup(userId);
    await saveBackupSyncSettings({
      ...settings,
      lastUploadMs: status.updatedAtMs,
      lastUploadBytes: status.sizeBytes,
    });
    return status;
  } catch (error) {
    // Se o envio falhou, a sincronização não fica ligada pela metade.
    await clearBackupSyncSettings();
    throw error;
  }
}

/** Desativa neste aparelho (a cópia da conta continua lá, para restaurar depois). */
export async function disableAccountBackupSync(): Promise<void> {
  await clearBackupSyncSettings();
}

/**
 * Sobe o backup agora, com a chave guardada neste aparelho. Recusa
 * quando não há nada para sincronizar — um aparelho vazio nunca pode
 * apagar o backup que já existe na conta.
 */
export async function uploadAccountBackup(
  userId: number,
): Promise<AccountBackupStatus> {
  const settings = await getBackupSyncSettings();
  if (!settings) {
    throw new Error("A sincronização do backup não está ativa neste aparelho.");
  }
  const local = await countLocalChatData();
  const hasAnything =
    local.hasIdentity || local.keys > 0 || local.threads > 0 || local.attachments > 0;
  if (!hasAnything) {
    throw new Error(
      "Não há nada neste aparelho para sincronizar. Restaure o backup da conta primeiro — senão um aparelho vazio apagaria o backup que já existe.",
    );
  }
  const file = await buildChatBackupFileWithKey(
    settings.keyBase64,
    settings.salt,
    userId,
  );
  if (file.content.length > ACCOUNT_BACKUP_MAX_BYTES) {
    throw new Error(
      `O backup tem ${(file.content.length / (1024 * 1024)).toFixed(1)} MB e o limite da conta é 20 MB. Faça o backup local (arquivo) e apague conversas antigas, ou espere o backup do Google Drive.`,
    );
  }
  const status = await putAccountBackup(file.content);
  await saveBackupSyncSettings({
    ...settings,
    lastUploadMs: status.updatedAtMs,
    lastUploadBytes: status.sizeBytes,
  });
  return status;
}

// --- Envio automático (debounce) ------------------------------------------

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUserId: number | null = null;

/**
 * Agenda o envio do backup para daqui a 30 s (chamado quando chega ou
 * sai mensagem nova). Chamadas seguidas reiniciam o atraso: o backup
 * sobe uma vez, quando o aparelho fica quieto. Silencioso quando a
 * sincronização não está ativa ou quando o envio falha — o chat nunca
 * trava por causa do backup.
 */
export function scheduleAccountBackupUpload(userId: number): void {
  pendingUserId = userId;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    const id = pendingUserId;
    if (id === null) return;
    void uploadAccountBackup(id).catch(() => undefined);
  }, ACCOUNT_BACKUP_DEBOUNCE_MS);
}
