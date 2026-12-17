import type { Worker } from "tesseract.js";

/**
 * OCR de foto de recibo no navegador (Tesseract.js) — client only.
 *
 * A leitura acontece INTEIRA no aparelho do usuário: o motor (WASM),
 * o modelo de português e o worker são servidos pelo próprio site, em
 * /public/tesseract/ (nada de CDN, nada de enviar a foto para um
 * servidor externo — o CSP do site nem permitiria CDN).
 *
 * Lazy load de verdade: o pacote `tesseract.js` só é importado dentro
 * de `lerTextoRecibo` (dynamic import), então ele NUNCA entra no
 * bundle inicial da página — só é baixado quando o admin escolhe uma
 * foto de recibo na aba Recibos. Na primeira vez o navegador baixa
 * ~7 MB (um build do motor WASM + o modelo `por`, ~1 MB gzip); depois
 * fica em cache (headers imutáveis de /tesseract/ + IndexedDB do
 * próprio Tesseract).
 *
 * Nunca joga erro para cima: se o OCR falhar (foto ilegível, WASM
 * bloqueado, sem rede na primeira vez), devolve texto null e o upload
 * do recibo segue normalmente com os campos "a preencher".
 */
export type OcrProgresso = {
  /** "baixando" = baixando o motor/modelo (só na primeira vez); "lendo" = lendo a foto. */
  fase: "baixando" | "lendo";
  /** 0..1 (só faz sentido na fase "lendo"; no download o progresso é por etapa). */
  progresso: number;
};

export type OcrResultado = {
  /** Texto lido da foto, ou null quando não foi possível ler. */
  texto: string | null;
  /** Motivo amigável da falha, ou null quando leu (ou quando não tentou). */
  erro: string | null;
};

const WORKER_PATH = "/tesseract/worker.min.js";
const CORE_PATH = "/tesseract/core";
const LANG_PATH = "/tesseract/lang";

/** Timeout generoso: foto de celular pode levar alguns segundos no aparelho. */
const OCR_TIMEOUT_MS = 60_000;

function mapearProgresso(m: { status?: string; progress?: number }): OcrProgresso | null {
  const status = m.status ?? "";
  const progresso = typeof m.progress === "number" ? m.progress : 0;
  if (status === "recognizing text") return { fase: "lendo", progresso };
  if (
    status.startsWith("loading tesseract core") ||
    status.startsWith("initializing tesseract") ||
    status.startsWith("loading language traineddata") ||
    status.startsWith("initializing api")
  )
    return { fase: "baixando", progresso };
  return null;
}

/**
 * Lê o texto de uma foto de recibo (data URL) com OCR em português.
 * Devolve { texto } quando leu algo aproveitável, ou { texto: null,
 * erro } quando não deu — sem nunca lançar exceção.
 */
export async function lerTextoRecibo(
  dataUrl: string,
  onProgress?: (p: OcrProgresso) => void,
): Promise<OcrResultado> {
  // Caixa mutável (e não variável direta) para o TS não estreitar o
  // worker para `never` no finally — a atribuição acontece num closure.
  const caixa: { worker: Worker | null } = { worker: null };
  try {
    const { createWorker } = await import("tesseract.js");
    const timer = new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error("tempo esgotado")), OCR_TIMEOUT_MS);
    });
    const trabalho = (async () => {
      const w = await createWorker("por", 1, {
        workerPath: WORKER_PATH,
        corePath: CORE_PATH,
        langPath: LANG_PATH,
        logger: (m: { status?: string; progress?: number }) => {
          const p = mapearProgresso(m);
          if (p) onProgress?.(p);
        },
      });
      caixa.worker = w;
      const { data } = await w.recognize(dataUrl);
      return (data?.text ?? "").replace(/\s+/g, " ").trim();
    })();
    const texto = await Promise.race([trabalho, timer]);
    if (!texto || texto.length < 3) return { texto: null, erro: "Não encontrei texto legível nesta foto." };
    // Um recibo sempre tem números (valor, data). Texto sem nenhum
    // dígito é ruído do OCR numa foto ilegível — trata como não lido,
    // para a tela mostrar "não consegui ler" em vez de "foto lida".
    if (!/\d/.test(texto)) return { texto: null, erro: "Não encontrei texto legível nesta foto." };
    return { texto: texto.slice(0, 20_000), erro: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "tempo esgotado") return { texto: null, erro: "A leitura demorou demais e foi cancelada." };
    return { texto: null, erro: "Não consegui ler esta foto." };
  } finally {
    try {
      await caixa.worker?.terminate();
    } catch {
      // Terminar o worker nunca pode quebrar o fluxo do recibo.
    }
  }
}
