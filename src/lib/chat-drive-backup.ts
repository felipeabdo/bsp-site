/**
 * Backup no Google Drive da pessoa (pasta de dados do app, appDataFolder).
 *
 * Como no WhatsApp: o arquivo de backup (já cifrado com a senha da
 * pessoa — ver src/lib/chat-backup.ts) pode ficar no Google Drive DELA,
 * sem passar pelo servidor do bloco. O servidor nunca vê o arquivo, a
 * senha, nem o conteúdo: o navegador fala direto com o Google.
 *
 * Autenticação: Google Identity Services (GIS), só com o Client ID
 * (OAuth 2.0, sem segredo no código). Para ligar, o Felipe precisa criar
 * um cliente OAuth no Google Cloud (tipo "Aplicativo da Web"), autorizar
 * a origem do site, e colocar o Client ID em
 * NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID. Sem o Client ID, as funções
 * abaixo recusam com uma mensagem explicando o que falta — o backup
 * local continua funcionando normalmente.
 *
 * Só cliente. Nada aqui vai para o servidor do bloco.
 */

export const CHAT_DRIVE_FILE_NAME = "backup-conversas-bloco-santo-pecado.json";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";

export function getDriveClientId(): string | null {
  const id = process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID?.trim();
  return id ? id : null;
}

export function isDriveConfigured(): boolean {
  return getDriveClientId() !== null;
}

export const DRIVE_SETUP_STEPS = [
  "1. No Google Cloud Console (console.cloud.google.com), crie um projeto e ative a API do Google Drive.",
  "2. Em APIs e serviços > Credenciais, crie um ID do cliente OAuth do tipo Aplicativo da Web.",
  "3. Em Origens JavaScript autorizadas, adicione a origem do site (por exemplo, https://seu-site.vercel.app).",
  "4. Copie o ID do cliente e coloque em NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID no ambiente do site (não é segredo: ele vai para o navegador).",
  "5. Publique o site de novo. O botão Conectar com o Google passa a funcionar.",
] as const;

type GisTokenClient = {
  requestAccessToken: (options?: { prompt?: string }) => void;
};

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string }) => void;
          }) => GisTokenClient;
        };
      };
    };
  }
}

let gisLoadPromise: Promise<void> | null = null;

function loadGis(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("O Google Drive só funciona no navegador."));
  }
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Não consegui carregar o login do Google. Verifique a conexão."));
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

/** Pede à pessoa acesso ao Drive dela (só à pasta do app, appDataFolder). */
export async function requestDriveAccessToken(): Promise<string> {
  const clientId = getDriveClientId();
  if (!clientId) {
    throw new Error(
      "O backup no Google Drive ainda não foi configurado. Siga os passos de configuração abaixo.",
    );
  }
  await loadGis();
  const google = window.google;
  if (!google?.accounts?.oauth2) {
    throw new Error("Não consegui carregar o login do Google. Tente de novo.");
  }
  return new Promise<string>((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.access_token) resolve(response.access_token);
        else
          reject(
            new Error(
              response.error === "access_denied"
                ? "Acesso ao Google Drive negado. O backup local continua disponível."
                : "Não consegui conectar ao Google Drive. Tente de novo.",
            ),
          );
      },
    });
    client.requestAccessToken({ prompt: "" });
  });
}

async function driveFetch(
  token: string,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });
  if (response.status === 401) {
    throw new Error(
      "A conexão com o Google Drive expirou. Conecte de novo para continuar.",
    );
  }
  return response;
}

export type DriveBackupInfo = {
  id: string;
  name: string;
  size: number;
  modifiedTime: string;
};

/** Procura o backup na pasta do app no Drive da pessoa. */
export async function findDriveBackup(token: string): Promise<DriveBackupInfo | null> {
  const query = encodeURIComponent(
    `name = '${CHAT_DRIVE_FILE_NAME}' and 'appDataFolder' in parents and trashed = false`,
  );
  const response = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=appDataFolder&fields=files(id,name,size,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`,
  );
  if (!response.ok) {
    throw new Error("Não consegui procurar o backup no Google Drive.");
  }
  const data = (await response.json()) as { files?: DriveBackupInfo[] };
  return data.files?.[0] ?? null;
}

/** Envia o arquivo de backup (já cifrado) para o Drive da pessoa. */
export async function uploadBackupToDrive(
  token: string,
  content: string,
): Promise<DriveBackupInfo> {
  const existing = await findDriveBackup(token);
  const metadata = {
    name: CHAT_DRIVE_FILE_NAME,
    parents: existing ? undefined : ["appDataFolder"],
    mimeType: "application/json",
  };
  const boundary = `bsp-chat-backup-${Date.now()}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;
  const url = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
  const response = await driveFetch(token, url, {
    method: existing ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!response.ok) {
    throw new Error("Não consegui enviar o backup para o Google Drive.");
  }
  const data = (await response.json()) as DriveBackupInfo;
  return data;
}

/** Baixa o arquivo de backup do Drive da pessoa (ainda cifrado). */
export async function downloadBackupFromDrive(token: string): Promise<string> {
  const found = await findDriveBackup(token);
  if (!found) throw new Error("Não há backup no Google Drive desta conta.");
  const response = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${found.id}?alt=media`,
  );
  if (!response.ok) {
    throw new Error("Não consegui baixar o backup do Google Drive.");
  }
  return response.text();
}
