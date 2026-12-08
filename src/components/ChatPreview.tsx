/**
 * Rótulo de prévia de mensagem (lista de conversas, janelinha, busca):
 * o ícone do bloco + o texto, sem emoji.
 *
 * O texto da prévia continua sendo string pura no estado (a busca por
 * texto e o destaque de menção trabalham com string), e só na hora de
 * pintar o ícone entra junto, em linha. Mensagens antigas guardadas com
 * o rótulo com emoji (câmera + "Foto", claquete + "Vídeo", microfone +
 * "Áudio", tridente + "Figurinha", partitura + "Estudo: …", cadeado +
 * "Mensagem criptografada") continuam reconhecidas: o emoji é tirado na
 * hora de exibir, e o ícone é decidido pelo tipo da mensagem e pelo
 * texto limpo — nunca pelo emoji.
 *
 * Conteúdo do usuário nunca ganha ícone aqui: texto livre, legenda de
 * foto/vídeo e recado de estudo aparecem sem ícone.
 */

import type { ComponentType } from "react";
import {
  CameraIcon,
  LockIcon,
  MicIcon,
  MusicNoteIcon,
  TridentIcon,
  VideoIcon,
  VideoRecordIcon,
} from "@/components/BspIcons";
import { parseVideoCallInvite } from "@/lib/chat-video-calls";

type PreviewIconKind =
  | "photo"
  | "video"
  | "audio"
  | "sticker"
  | "arrangement"
  | "video-call"
  | "locked";

/** Emoji que começava os rótulos antigos (com o seletor de variação do microfone). */
const OLD_LABEL_EMOJI =
  /^(?:\u{1F4F9}|\u{1F4F7}|\u{1F3AC}|\u{1F399}\uFE0F|\u{1F531}|\u{1F3BC}|\u{1F512})\s*/u;

/** Tira o emoji do começo de um rótulo antigo. O texto continua o mesmo. */
export function stripPreviewEmoji(text: string): string {
  return text.replace(OLD_LABEL_EMOJI, "");
}

/**
 * Qual ícone acompanha esta prévia, ou null quando é texto comum.
 * `kind` é o tipo da mensagem; sem ele, só o texto decide (rótulo exato).
 */
export function previewIconKind(text: string, kind?: string | null): PreviewIconKind | null {
  // Convite de chamada: o corpo é JSON — o rótulo já vem pronto de
  // displayPreviewText, mas um JSON cru aqui também vira o ícone.
  if (parseVideoCallInvite(text)) return "video-call";
  const clean = stripPreviewEmoji(text);
  if (clean === "Chamada de vídeo") return "video-call";
  if (clean === "Mensagem criptografada") return "locked";
  if (kind === "sticker") return "sticker";
  if (kind === "arrangement" && (clean === "Estudo" || clean.startsWith("Estudo:"))) {
    return "arrangement";
  }
  if (kind === "photo" && clean === "Foto") return "photo";
  if (kind === "video" && clean === "Vídeo") return "video";
  if (kind === "audio" && (clean === "Áudio" || clean === "Mensagem de áudio")) return "audio";
  return null;
}

const PREVIEW_ICONS: Record<PreviewIconKind, ComponentType<{ className?: string }>> = {
  photo: CameraIcon,
  video: VideoIcon,
  audio: MicIcon,
  sticker: TridentIcon,
  arrangement: MusicNoteIcon,
  "video-call": VideoRecordIcon,
  locked: LockIcon,
};

/**
 * Ícone do bloco + texto da prévia, em linha (cabe no `truncate` da
 * lista). Sem ícone conhecido, devolve só o texto.
 */
export function PreviewLabel({
  text,
  kind,
  className = "mr-1 inline h-4 w-4 align-[-2px]",
}: {
  text: string;
  kind?: string | null;
  className?: string;
}) {
  const iconKind = previewIconKind(text, kind);
  if (!iconKind) return <>{text}</>;
  const Icon = PREVIEW_ICONS[iconKind];
  const clean = parseVideoCallInvite(text) ? "Chamada de vídeo" : stripPreviewEmoji(text);
  return (
    <>
      <Icon className={className} />
      {clean}
    </>
  );
}

/**
 * O corpo é só o rótulo genérico (sem legenda do usuário)? Aceita o
 * rótulo antigo com emoji e o novo sem emoji. Usado para decidir se a
 * bolha mostra legenda embaixo da mídia.
 */
export function isMediaLabel(body: string, kind: "photo" | "video" | "arrangement"): boolean {
  const clean = stripPreviewEmoji(body);
  if (kind === "photo") return clean === "Foto";
  if (kind === "video") return clean === "Vídeo";
  return clean === "Estudo" || clean.startsWith("Estudo:");
}
