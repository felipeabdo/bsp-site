/**
 * Figurinhas do Bloco Santo Pecado para as Conversas.
 *
 * Lista oficial (allowlist): só estes ids podem ser enviados como figurinha
 * ou usados como reação personalizada. O servidor valida contra esta lista
 * e nunca aceita caminho arbitrário nem URL externa — o arquivo vem sempre
 * de /stickers/<arquivo> dentro do próprio projeto.
 *
 * Origem no manual de identidade visual (BSP_2026):
 * - tridente / tridente-creme: símbolo oficial — tridente com auréola e
 *   asas, extraído do vetor oficial (public/brand/vectors/
 *   symbol-winged-trident-mask.svg). Laranja sobre fundo claro, creme
 *   sobre fundo escuro (modo escuro).
 * - estrela-bsp: selo medalhão "avisa lá BSP que eu vou!" (seal-medallion).
 * - espiral: faixa de espirais creme sobre laranja (ornament-row-mask).
 * - surdo: surdo azul-petróleo/laranja com tridente branco (manual, p. 3-4).
 * - eu-curto: lema "EU CURTO BLOCO DE RUA!" (motto-eu-curto).
 * - emblema-2013: emblema circular "Bloco Santo Pecado desde 2013"
 *   (seal-round).
 * - escudo-bsp: escudo/brasão azul com borda laranja, BSB 2013 (seal-crest).
 * - carnaval-2026: "Carnaval 2026", 17 FEV, Orla da Terceira Ponte.
 */

export type BspSticker = {
  /** Slug estável: é o que viaja no banco (mensagem e reação). */
  id: string;
  /** Nome mostrado ao passar o dedo/mouse e lido pelo leitor de tela. */
  name: string;
  /** Arquivo em public/stickers, servido pelo próprio site. */
  file: string;
  /** Variante para fundo escuro (modo escuro), quando existe. */
  darkFile?: string;
  /** De onde veio no manual, para referência. */
  source: string;
};

export const BSP_STICKERS: BspSticker[] = [
  {
    id: "tridente",
    name: "Tridente com auréola",
    file: "/stickers/tridente.svg",
    darkFile: "/stickers/tridente-creme.svg",
    source: "Símbolo oficial do manual (tridente com auréola e asas)",
  },
  {
    id: "tridente-creme",
    name: "Tridente creme",
    file: "/stickers/tridente-creme.svg",
    source: "Símbolo oficial em creme, para fundo escuro",
  },
  {
    id: "estrela-bsp",
    name: "Avisa lá BSP que eu vou!",
    file: "/stickers/estrela-bsp.svg",
    source: "Estrela laranja do manual: avisa lá BSP que eu vou!",
  },
  {
    id: "espiral",
    name: "Espiral do bloco",
    file: "/stickers/espiral.svg",
    source: "Faixa de espirais creme sobre laranja do manual",
  },
  {
    id: "surdo",
    name: "Surdo do bloco",
    file: "/stickers/surdo.svg",
    source: "Surdo azul-petróleo e laranja com tridente branco do manual",
  },
  {
    id: "eu-curto",
    name: "Eu curto bloco de rua!",
    file: "/stickers/eu-curto.svg",
    source: "Lema do manual: EU CURTO BLOCO DE RUA!",
  },
  {
    id: "emblema-2013",
    name: "Emblema desde 2013",
    file: "/stickers/emblema-2013.svg",
    source: "Emblema circular do manual: Bloco Santo Pecado desde 2013",
  },
  {
    id: "escudo-bsp",
    name: "Escudo do bloco",
    file: "/stickers/escudo-bsp.svg",
    source: "Escudo azul com borda laranja do manual, BSB 2013",
  },
  {
    id: "carnaval-2026",
    name: "Carnaval 2026",
    file: "/stickers/carnaval-2026.svg",
    source: "Carnaval 2026, 17 FEV, Orla da Terceira Ponte",
  },
];

const BY_ID = new Map(BSP_STICKERS.map((sticker) => [sticker.id, sticker]));

/** A lista oficial aceita este id? (allowlist — nada fora dela passa.) */
export function isBspStickerId(value: unknown): value is string {
  return typeof value === "string" && BY_ID.has(value);
}

export function bspStickerById(id: string): BspSticker | undefined {
  return BY_ID.get(id);
}

/** Texto que fica guardado na mensagem, para a prévia da lista de conversas. */
export function stickerDisplayText(sticker: BspSticker): string {
  return `Figurinha do bloco: ${sticker.name}`;
}

/**
 * Reação personalizada: guardada na coluna de emoji como "sticker:<id>".
 * Assim a reação do tridente usa a mesma tabela das reações unicode, com
 * a mesma regra de "tocar de novo tira", sem coluna nova.
 */
export const BSP_TRIDENT_REACTION = "sticker:tridente";

export function stickerReactionValue(stickerId: string): string {
  return `sticker:${stickerId}`;
}

/** "sticker:tridente" -> figurinha do tridente; qualquer outra coisa -> null. */
export function parseStickerReaction(value: string): BspSticker | null {
  if (!value.startsWith("sticker:")) return null;
  const sticker = BY_ID.get(value.slice("sticker:".length));
  return sticker ?? null;
}
