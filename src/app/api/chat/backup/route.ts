import { getCurrentUser } from "@/lib/auth";
import { json, readBody } from "@/lib/api";
import {
  deleteAccountBackup,
  getAccountBackupContent,
  getAccountBackupMeta,
  saveAccountBackup,
} from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Backup cifrado do chat, sincronizado pela conta do usuário.
 *
 * O servidor é só um cofre opaco: guarda UM arquivo cifrado por usuário
 * (o mesmo formato do backup local) e devolve para os aparelhos da
 * mesma conta. Ele nunca vê a senha nem o conteúdo — sem a senha, o
 * arquivo não abre. Só o dono da conta lê, escreve e apaga o próprio
 * backup; outro usuário recebe 404 (como se não existisse).
 *
 * Limites: 20 MB por arquivo (mesmo teto da sincronização de
 * figurinhas) e uma versão só — cada envio substitui a anterior.
 */
const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

function isValidBackupFile(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as {
      format?: unknown;
      version?: unknown;
      salt?: unknown;
      iv?: unknown;
      data?: unknown;
    };
    return (
      parsed?.format === "bsp-chat-backup" &&
      parsed?.version === 1 &&
      typeof parsed.salt === "string" &&
      typeof parsed.iv === "string" &&
      typeof parsed.data === "string"
    );
  } catch {
    return false;
  }
}

/** Metadados do backup da conta (ou o conteúdo, com ?content=1). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const url = new URL(req.url);
  const meta = await getAccountBackupMeta(user.id);
  if (url.searchParams.get("content") !== "1") {
    return json(meta);
  }
  if (!meta.exists) return json({ error: "Não há backup nesta conta." }, 404);
  const content = await getAccountBackupContent(user.id);
  if (content === null) return json({ error: "Não há backup nesta conta." }, 404);
  return json({ ...meta, content });
}

/** Sobe (ou substitui) o backup cifrado desta conta. */
export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  const body = await readBody(req);
  const content = typeof body.content === "string" ? body.content : "";
  if (content.length === 0) {
    return json({ error: "Envie o conteúdo do backup." }, 400);
  }
  if (content.length > MAX_BACKUP_BYTES) {
    return json(
      { error: "O backup passa de 20 MB. Faça o backup local (arquivo) em vez de sincronizar pela conta." },
      413,
    );
  }
  if (!isValidBackupFile(content)) {
    return json({ error: "Esse arquivo não é um backup de conversas válido." }, 400);
  }
  const saved = await saveAccountBackup(user.id, content);
  return json({ ok: true, exists: true, ...saved });
}

/** Apaga o backup desta conta (a cópia local dos aparelhos não muda). */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para conversar." }, 401);
  await deleteAccountBackup(user.id);
  return json({ ok: true });
}
