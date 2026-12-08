/**
 * Painel "Backup e privacidade" das Conversas.
 *
 * O que a pessoa vê e controla aqui:
 * - se as mensagens estão cifradas de ponta a ponta neste aparelho;
 * - o aviso (como no WhatsApp) de que trocar de aparelho sem backup
 *   perde o histórico — o servidor não tem cópia legível para devolver;
 * - exportar o backup local (arquivo cifrado com a senha que ela escolhe);
 * - importar um backup neste aparelho (com a senha);
 * - guardar/baixar o backup no Google Drive DELA (só quando o Client ID
 *   do Google estiver configurado; senão, mostra os passos).
 *
 * Só cliente: o arquivo de backup nunca passa pelo servidor do bloco.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import {
  CloseIcon,
  CloudDownloadIcon,
  CloudUploadIcon,
  DownloadIcon,
  LockIcon,
  RefreshIcon,
  UnlockIcon,
  UploadIcon,
  WarningIcon,
} from "@/components/BspIcons";
import {
  buildChatBackupFile,
  parseChatBackupFile,
  restoreChatBackup,
} from "@/lib/chat-backup";
import {
  deleteAccountBackup,
  disableAccountBackupSync,
  enableAccountBackupSync,
  getAccountBackupStatus,
  restoreAccountBackup,
  uploadAccountBackup,
  type AccountBackupStatus,
} from "@/lib/chat-account-backup";
import { getBackupSyncSettings } from "@/lib/chat-local-store";
import {
  DRIVE_SETUP_STEPS,
  downloadBackupFromDrive,
  findDriveBackup,
  getDriveClientId,
  isDriveConfigured,
  requestDriveAccessToken,
  uploadBackupToDrive,
  type DriveBackupInfo,
} from "@/lib/chat-drive-backup";

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function downloadTextFile(fileName: string, content: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function ChatBackupPanel({
  userId,
  open,
  onClose,
  onRestored,
  identityReady,
  encryptedConversations,
  totalConversations,
  lastPaintMs,
}: {
  userId: number;
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
  identityReady: boolean;
  encryptedConversations: number;
  totalConversations: number;
  /** ms até a última conversa pintar do armazenamento local. */
  lastPaintMs: number | null;
}) {
  const [password, setPassword] = useState("");
  const [importPassword, setImportPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveBackup, setDriveBackup] = useState<DriveBackupInfo | null>(null);
  const [driveChecked, setDriveChecked] = useState(false);
  const [accountStatus, setAccountStatus] = useState<AccountBackupStatus | null>(null);
  const [accountChecked, setAccountChecked] = useState(false);
  const [accountEnabled, setAccountEnabled] = useState(false);
  const [accountLastUpload, setAccountLastUpload] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Ao abrir o painel: verifica se há backup cifrado nesta conta e se a
  // sincronização está ativa neste aparelho.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const [status, settings] = await Promise.all([
          getAccountBackupStatus(),
          getBackupSyncSettings(),
        ]);
        if (cancelled) return;
        setAccountStatus(status);
        setAccountChecked(true);
        setAccountEnabled(settings !== null);
        setAccountLastUpload(
          settings?.lastUploadMs
            ? new Date(settings.lastUploadMs).toISOString()
            : null,
        );
      } catch {
        if (!cancelled) setAccountChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  function fail(error: unknown) {
    setError(error instanceof Error ? error.message : "Algo deu errado. Tente de novo.");
  }

  async function handleExport() {
    setError(null);
    setMessage(null);
    if (password.length < 4) {
      setError("Escolha uma senha de backup com pelo menos 4 caracteres. Guarde-a: sem ela o backup não abre.");
      return;
    }
    setBusy("export");
    try {
      const file = await buildChatBackupFile(password, userId);
      downloadTextFile(file.fileName, file.content);
      setMessage(
        "Backup baixado. Guarde o arquivo e a senha: sem a senha, nem você consegue abrir o backup.",
      );
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setMessage(null);
    if (importPassword.length < 4) {
      setError("Digite a senha do backup para restaurar.");
      return;
    }
    setBusy("import");
    try {
      const content = await file.text();
      const data = await parseChatBackupFile(importPassword, content);
      if (data.userId !== userId) {
        throw new Error("Esse backup é de outra conta. Restaure com a conta certa.");
      }
      await restoreChatBackup(data);
      setMessage(
        "Backup restaurado neste aparelho: identidade, chaves e histórico voltaram. As conversas vão pintar do aparelho.",
      );
      onRestored();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function refreshAccountStatus() {
    try {
      setAccountStatus(await getAccountBackupStatus());
    } catch {
      // Sem rede: mantém o último estado conhecido.
    }
  }

  async function handleAccountEnable() {
    setError(null);
    setMessage(null);
    if (password.length < 4) {
      setError("Digite a senha do backup antes de ativar a sincronização. Guarde-a: sem ela o backup não abre em nenhum aparelho.");
      return;
    }
    setBusy("account-enable");
    try {
      const status = await enableAccountBackupSync(password, userId);
      setAccountEnabled(true);
      setAccountStatus(status);
      setAccountLastUpload(
        status.updatedAtMs ? new Date(status.updatedAtMs).toISOString() : null,
      );
      setMessage(
        "Sincronização ativa: o backup cifrado subiu para a sua conta. Quando você logar num aparelho novo, ele vai puxar esse backup — é só digitar a senha.",
      );
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleAccountUploadNow() {
    setError(null);
    setMessage(null);
    setBusy("account-upload");
    try {
      const status = await uploadAccountBackup(userId);
      setAccountStatus(status);
      setAccountLastUpload(
        status.updatedAtMs ? new Date(status.updatedAtMs).toISOString() : null,
      );
      setMessage("Backup enviado para a sua conta.");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleAccountRestore() {
    setError(null);
    setMessage(null);
    if (importPassword.length < 4) {
      setError("Digite a senha do backup para restaurar da conta.");
      return;
    }
    setBusy("account-restore");
    try {
      await restoreAccountBackup(importPassword, userId);
      setMessage(
        "Backup da conta restaurado neste aparelho: identidade, chaves e histórico voltaram. A página vai recarregar para usar a identidade restaurada.",
      );
      onRestored();
      window.setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleAccountDisable() {
    setError(null);
    setMessage(null);
    setBusy("account-disable");
    try {
      await disableAccountBackupSync();
      setAccountEnabled(false);
      setAccountLastUpload(null);
      await refreshAccountStatus();
      setMessage(
        "Sincronização desativada neste aparelho. O backup que já está na sua conta continua lá — dá para restaurar depois.",
      );
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleAccountDelete() {
    setError(null);
    setMessage(null);
    setBusy("account-delete");
    try {
      await deleteAccountBackup();
      await refreshAccountStatus();
      setMessage("Backup da conta apagado. As cópias locais dos aparelhos não mudam.");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleDriveConnect() {
    setError(null);
    setMessage(null);
    setBusy("drive-connect");
    try {
      const token = await requestDriveAccessToken();
      setDriveToken(token);
      const found = await findDriveBackup(token);
      setDriveBackup(found);
      setDriveChecked(true);
      setMessage(
        found
          ? `Conectado ao Google Drive. Há um backup lá (${formatBytes(found.size)}, ${formatWhen(found.modifiedTime)}).`
          : "Conectado ao Google Drive. Ainda não há backup lá.",
      );
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleDriveUpload() {
    if (!driveToken) return;
    setError(null);
    setMessage(null);
    if (password.length < 4) {
      setError("Digite a senha do backup antes de enviar para o Drive.");
      return;
    }
    setBusy("drive-upload");
    try {
      const file = await buildChatBackupFile(password, userId);
      const saved = await uploadBackupToDrive(driveToken, file.content);
      setDriveBackup(saved);
      setMessage("Backup enviado para o seu Google Drive (cifrado com a sua senha).");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleDriveDownload() {
    if (!driveToken) return;
    setError(null);
    setMessage(null);
    if (importPassword.length < 4) {
      setError("Digite a senha do backup para restaurar do Drive.");
      return;
    }
    setBusy("drive-download");
    try {
      const content = await downloadBackupFromDrive(driveToken);
      const data = await parseChatBackupFile(importPassword, content);
      if (data.userId !== userId) {
        throw new Error("Esse backup é de outra conta. Restaure com a conta certa.");
      }
      await restoreChatBackup(data);
      setMessage("Backup do Google Drive restaurado neste aparelho.");
      onRestored();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Backup e privacidade das conversas"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 text-tinta shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-2xl text-lago">Backup e privacidade</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#0E2E3E]/20 px-3 py-1.5 text-sm font-extrabold"
            aria-label="Fechar"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 rounded-2xl bg-creme/70 p-3 text-sm font-semibold">
          <p>
            {identityReady ? (
              <>
                <LockIcon className="mr-1 inline h-4 w-4 align-[-2px] text-lago" />
                Este aparelho tem identidade criptográfica: as mensagens novas
                são cifradas aqui e só decifradas no aparelho de quem recebe.
              </>
            ) : (
              <>
                <UnlockIcon className="mr-1 inline h-4 w-4 align-[-2px] text-lago" />
                A identidade deste aparelho ainda não foi criada. Abra uma
                conversa para ativar a criptografia.
              </>
            )}
          </p>
          <p className="mt-1">
            {totalConversations === 0
              ? "Você ainda não tem conversas."
              : `${encryptedConversations} de ${totalConversations} conversa(s) com chave de criptografia neste aparelho.`}
          </p>
          {lastPaintMs !== null && (
            <p className="mt-1 text-tinta/70">
              Última conversa aberta em {lastPaintMs} ms, direto do aparelho (sem esperar a rede).
            </p>
          )}
        </div>

        <div className="mt-3 rounded-2xl border border-dashed border-[#0E2E3E]/25 p-3 text-sm font-semibold">
          <p className="font-extrabold"><WarningIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Trocar de aparelho sem backup perde o histórico</p>
          <p className="mt-1">
            As mensagens ficam cifradas no seu aparelho — o servidor não guarda cópia legível
            para devolver. Ative a sincronização na conta abaixo (ou faça o backup local) e,
            no aparelho novo, é só logar com o mesmo ID e digitar a senha: o histórico
            volta. Se a senha for esquecida, não há como recuperar o backup.
          </p>
        </div>

        <h3 className="mt-5 font-display text-lg text-lago">Backup local (arquivo)</h3>
        <p className="mt-1 text-sm font-semibold text-tinta/75">
          O arquivo sai cifrado com a senha que você escolher. Sem a senha, ninguém abre — nem
          o Google, nem o servidor do bloco.
        </p>
        <label className="mt-3 block text-sm font-extrabold" htmlFor="bsp-backup-password">
          Senha do backup
        </label>
        <input
          id="bsp-backup-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Escolha uma senha e guarde-a"
          autoComplete="new-password"
          className="mt-1 w-full rounded-2xl border border-[#0E2E3E]/25 px-3 py-2.5 text-sm font-semibold"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={busy !== null}
            className="rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
          >
            {busy === "export" ? "Gerando…" : (<><DownloadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Baixar backup</>)}
          </button>
        </div>

        <h3 className="mt-5 font-display text-lg text-lago">Restaurar backup</h3>
        <label className="mt-1 block text-sm font-extrabold" htmlFor="bsp-backup-restore-password">
          Senha do backup a restaurar
        </label>
        <input
          id="bsp-backup-restore-password"
          type="password"
          value={importPassword}
          onChange={(event) => setImportPassword(event.target.value)}
          placeholder="Senha do arquivo de backup"
          autoComplete="current-password"
          className="mt-1 w-full rounded-2xl border border-[#0E2E3E]/25 px-3 py-2.5 text-sm font-semibold"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void handleImportFile(file);
          }}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
            className="rounded-full border border-lago px-4 py-2.5 text-sm font-extrabold text-lago disabled:opacity-50"
          >
            {busy === "import" ? "Restaurando…" : (<><UploadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Escolher arquivo de backup</>)}
          </button>
        </div>

        <h3 className="mt-5 font-display text-lg text-lago">Sincronizar na conta</h3>
        <p className="mt-1 text-sm font-semibold text-tinta/75">
          O backup cifrado sobe para a sua conta e desce sozinho quando você logar num
          aparelho novo com o mesmo ID — celular roubado, celular novo ou computador. O
          servidor guarda só o arquivo cifrado (nunca a senha nem o conteúdo) e só a
          versão mais recente, até 20 MB. Quando chegam mensagens novas, o backup sobe
          sozinho depois de alguns segundos, sem você lembrar de nada.
        </p>
        {accountChecked && accountStatus?.exists && (
          <p className="mt-2 text-sm font-semibold text-tinta/70">
            Backup na conta: {accountStatus.sizeBytes !== null ? formatBytes(accountStatus.sizeBytes) : "?"} ·{" "}
            {accountStatus.updatedAtMs !== null
              ? formatWhen(new Date(accountStatus.updatedAtMs).toISOString())
              : "data desconhecida"}
          </p>
        )}
        {accountChecked && !accountStatus?.exists && (
          <p className="mt-2 text-sm font-semibold text-tinta/70">
            Nenhum backup nesta conta ainda.
          </p>
        )}
        {accountEnabled && accountLastUpload && (
          <p className="mt-1 text-sm font-semibold text-tinta/70">
            Último envio deste aparelho: {formatWhen(accountLastUpload)}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {!accountEnabled ? (
            <button
              type="button"
              onClick={() => void handleAccountEnable()}
              disabled={busy !== null}
              className="rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
            >
              {busy === "account-enable" ? "Ativando…" : (<><RefreshIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Ativar sincronização na conta</>)}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleAccountUploadNow()}
                disabled={busy !== null}
                className="rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
              >
                {busy === "account-upload" ? "Enviando…" : (<><UploadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Enviar backup agora</>)}
              </button>
              <button
                type="button"
                onClick={() => void handleAccountDisable()}
                disabled={busy !== null}
                className="rounded-full border border-lago px-4 py-2.5 text-sm font-extrabold text-lago disabled:opacity-50"
              >
                {busy === "account-disable" ? "Desativando…" : "Desativar neste aparelho"}
              </button>
            </>
          )}
          {accountChecked && accountStatus?.exists && (
            <>
              <button
                type="button"
                onClick={() => void handleAccountRestore()}
                disabled={busy !== null}
                className="rounded-full border border-lago px-4 py-2.5 text-sm font-extrabold text-lago disabled:opacity-50"
              >
                {busy === "account-restore" ? "Restaurando…" : (<><DownloadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Restaurar backup da conta</>)}
              </button>
              <button
                type="button"
                onClick={() => void handleAccountDelete()}
                disabled={busy !== null}
                className="rounded-full border border-[#8C2B1B]/40 px-4 py-2.5 text-sm font-extrabold text-[#8C2B1B] disabled:opacity-50"
              >
                {busy === "account-delete" ? "Apagando…" : "Apagar backup da conta"}
              </button>
            </>
          )}
        </div>
        <p className="mt-2 text-sm font-semibold text-tinta/70">
          Use a mesma senha do backup local acima. Sem ela, o backup da conta não abre em
          nenhum aparelho — e ninguém consegue recuperar a senha por você.
        </p>

        <h3 className="mt-5 font-display text-lg text-lago">Google Drive</h3>
        {isDriveConfigured() ? (
          <>
            <p className="mt-1 text-sm font-semibold text-tinta/75">
              O backup vai para o Google Drive da sua conta (pasta do app, invisível no Drive
              comum), já cifrado com a sua senha. O servidor do bloco nunca vê o arquivo.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {!driveToken ? (
                <button
                  type="button"
                  onClick={() => void handleDriveConnect()}
                  disabled={busy !== null}
                  className="rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
                >
                  {busy === "drive-connect" ? "Conectando…" : "Conectar com o Google"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDriveUpload()}
                    disabled={busy !== null}
                    className="rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50"
                  >
                    {busy === "drive-upload" ? "Enviando…" : (<><CloudUploadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Enviar backup para o Drive</>)}
                  </button>
                  {driveChecked && driveBackup && (
                    <button
                      type="button"
                      onClick={() => void handleDriveDownload()}
                      disabled={busy !== null}
                      className="rounded-full border border-lago px-4 py-2.5 text-sm font-extrabold text-lago disabled:opacity-50"
                    >
                      {busy === "drive-download" ? "Baixando…" : (<><CloudDownloadIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Restaurar do Drive</>)}
                    </button>
                  )}
                </>
              )}
            </div>
            {driveChecked && driveBackup && (
              <p className="mt-2 text-sm font-semibold text-tinta/70">
                Backup no Drive: {formatBytes(driveBackup.size)} ·{" "}
                {formatWhen(driveBackup.modifiedTime)}
              </p>
            )}
            {driveChecked && !driveBackup && (
              <p className="mt-2 text-sm font-semibold text-tinta/70">
                Nenhum backup no Drive desta conta ainda.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-1 text-sm font-semibold text-tinta/75">
              O backup no Google Drive ainda não foi configurado neste site (falta o ID do
              cliente Google). O backup local acima já funciona. Configuração (para o Felipe):
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm font-semibold text-tinta/75">
              {DRIVE_SETUP_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="mt-2 text-sm font-semibold text-tinta/70">
              Client ID atual: {getDriveClientId() ?? "não configurado"}.
            </p>
          </>
        )}

        {message && (
          <p className="mt-4 rounded-2xl bg-[#E7F2E4] p-3 text-sm font-bold text-[#1F5C2E]">
            {message}
          </p>
        )}
        {error && (
          <p className="mt-4 rounded-2xl bg-[#FBE9E4] p-3 text-sm font-bold text-[#8C2B1B]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
