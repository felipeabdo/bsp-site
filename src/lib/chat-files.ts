/**
 * Utilidades de arquivo do chat, compartilhadas pela conversa completa e
 * pela janelinha: o tipo base do MIME e a conferência da assinatura do
 * arquivo (o servidor não vê o arquivo cifrado, então a conferência é
 * feita no aparelho, antes de subir).
 */

/**
 * Tira parâmetros do MIME ("audio/webm;codecs=opus" → "audio/webm"):
 * o MediaRecorder devolve o tipo com os codecs, e é o tipo base que as
 * listas aceitam e o servidor guarda.
 */
export function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

/** Confere a assinatura do arquivo (o servidor não vê o arquivo cifrado). */
export async function checkFileMagic(file: File): Promise<boolean> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const ascii = (start: number, length: number) =>
      new TextDecoder("ascii").decode(head.subarray(start, start + length));
    // O MIME pode vir com parâmetros ("audio/webm;codecs=opus"): vale o tipo base.
    switch (baseMimeType(file.type)) {
      case "image/jpeg":
        return head[0] === 0xff && head[1] === 0xd8;
      case "image/png":
        return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
          (byte, i) => head[i] === byte,
        );
      case "image/webp":
        return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
      case "image/gif":
        return ascii(0, 4) === "GIF8";
      case "video/webm":
      case "video/x-matroska":
        return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
      case "video/mp4":
      case "video/quicktime":
      case "video/3gpp":
        return ascii(4, 4) === "ftyp";
      case "audio/webm":
        return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
      case "audio/mp4":
      case "audio/3gpp":
      case "audio/3gpp2":
      case "audio/x-m4a":
        return ascii(4, 4) === "ftyp";
      case "audio/ogg":
        return ascii(0, 4) === "OggS";
      case "audio/wav":
      case "audio/x-wav":
        return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE";
      case "audio/mpeg":
        // MP3: ID3 ou sincronia de quadro (bits de "layer" != 00, que é
        // reservado no MP3 — é o que distingue do quadro ADTS do AAC).
        return (
          ascii(0, 3) === "ID3" ||
          (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0x00)
        );
      case "audio/flac":
        return ascii(0, 4) === "fLaC";
      case "audio/aac":
        return head[0] === 0xff && (head[1] & 0xf6) === 0xf0;
      default:
        return false;
    }
  } catch {
    return false;
  }
}
