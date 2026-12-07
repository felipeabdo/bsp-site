/**
 * Sincronização de figurinhas pessoais entre aparelhos — só cliente.
 *
 * O servidor é uma caixa de correio temporária (no máximo 7 dias): o
 * aparelho de origem envia o pacote, o outro aparelho baixa e confirma,
 * e o pacote é apagado. A coleção em si nunca fica no servidor.
 */

import type { SyncedStickerItem } from "@/lib/personal-stickers";

export type StickerSyncStatus = {
  hasPackage: boolean;
  packageId: string | null;
  stickerCount: number;
  totalBytes: number;
  createdAt: string | null;
  expiresAt: string | null;
  sourceDeviceId: string | null;
  fromThisDevice: boolean;
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || "A sincronização falhou. Tente de novo.");
  }
  return data as T;
}

export async function getStickerSyncStatus(deviceId: string): Promise<StickerSyncStatus> {
  return fetchJson<StickerSyncStatus>(
    `/api/me/stickers/sync?deviceId=${encodeURIComponent(deviceId)}`,
  );
}

export async function uploadStickerSyncPackage(input: {
  deviceId: string;
  items: SyncedStickerItem[];
}): Promise<{ packageId: string; stickerCount: number; totalBytes: number; expiresAt: string }> {
  return fetchJson("/api/me/stickers/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceDeviceId: input.deviceId, items: input.items }),
  });
}

export async function downloadStickerSyncPackage(): Promise<{
  packageId: string;
  expiresAt: string;
  items: SyncedStickerItem[];
}> {
  return fetchJson("/api/me/stickers/sync/download");
}

export async function confirmStickerSyncPackage(packageId: string): Promise<void> {
  await fetchJson("/api/me/stickers/sync/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packageId }),
  });
}

export async function cancelStickerSyncPackage(): Promise<void> {
  await fetchJson("/api/me/stickers/sync", { method: "DELETE" });
}

export function formatSyncExpiry(expiresAt: string | null): string {
  if (!expiresAt) return "";
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
