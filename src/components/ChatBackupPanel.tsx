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

import { useRef, useState } from "react";
import {
  buildChatBackupFile,
  parseChatBackupFile,
  restoreChatBackup,
} from "@/lib/chat-backup";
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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
            ✕
          </button>
        </div>

        <div className="mt-3 rounded-2xl bg-creme/70 p-3 text-sm font-semibold">
          <p>
            {identityReady
              ? "🔒 Este aparelho tem identidade criptográfica: as mensagens novas são cifradas aqui e só decifradas no aparelho de quem recebe."
              : "🔓 A identidade deste aparelho ainda não foi criada. Abra uma conversa para ativar a criptografia."}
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
          <p className="font-extrabold">⚠️ Trocar de aparelho sem backup perde o histórico</p>
          <p className="mt-1">
            As mensagens ficam cifradas no seu aparelho — o servidor não guarda cópia legível
            para devolver. Antes de trocar de celular ou limpar o navegador, faça o backup
            abaixo (com senha) e restaure no aparelho novo.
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
            {busy === "export" ? "Gerando…" : "⬇ Baixar backup"}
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
            {busy === "import" ? "Restaurando…" : "⬆ Escolher arquivo de backup"}
          </button>
        </div>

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
                    {busy === "drive-upload" ? "Enviando…" : "☁ Enviar backup para o Drive"}
                  </button>
                  {driveChecked && driveBackup && (
                    <button
                      type="button"
                      onClick={() => void handleDriveDownload()}
                      disabled={busy !== null}
                      className="rounded-full border border-lago px-4 py-2.5 text-sm font-extrabold text-lago disabled:opacity-50"
                    >
                      {busy === "drive-download" ? "Baixando…" : "☁ Restaurar do Drive"}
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
