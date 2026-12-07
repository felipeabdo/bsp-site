/**
 * Seleção de elemento por clique — segmentação real no aparelho.
 *
 * Tecnologia: MediaPipe InteractiveSegmenter, modelo MagicTouch, via
 * `@mediapipe/tasks-vision` (Apache-2.0). Nada é enviado para serviço
 * externo: o modelo e o runtime Wasm vivem no próprio projeto e a foto
 * nunca sai do navegador.
 *
 * Modelo: `public/models/interactive_segmentation.task`
 * - Origem: https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/latest/interactive_segmentation.task
 *   (modelo oficial "MagicTouch" da documentação do MediaPipe
 *   Interactive Segmenter; também espelhado no Hugging Face como
 *   litert-community/MediaPipe-InteractiveSegmenter-MagicTouch).
 * - Licença: Apache-2.0 (MediaPipe).
 * - Tamanho: 30.525.312 bytes (~29 MiB), baixado uma vez e cacheado
 *   pelo navegador; nas próximas vezes abre direto.
 * - Runtime Wasm: `public/mediapipe-wasm/` (4 arquivos, ~30 MB, do
 *   pacote `@mediapipe/tasks-vision@1.3.0`, Apache-2.0).
 *
 * Como funciona: `setImage()` roda o codificador uma vez por foto;
 * cada `segment()` roda só o decodificador leve com os pontos que o
 * usuário clicou (positivo = incluir, negativo = excluir) e devolve
 * uma máscara de confiança 0–1 na resolução da imagem.
 *
 * Limites medidos (teste real em Chromium, dez/2026, com o modelo e
 * a biblioteca exatos do projeto — ver docs/selecao-por-clique.md):
 * - Pessoa e animal com fundo bagunçado: contorno justo, muito acima
 *   do "Remover fundo" por cor dos cantos.
 * - Objeto fino/vazado (ex.: bicicleta): o modelo preenche o vão do
 *   quadro e pode deixar de fora partes finas (raios) — corrige-se com
 *   os pontos de refino (negativo tira o vão, positivo inclui o que
 *   faltou) e com o pincel apagar/restaurar.
 * - Objeto segurado junto ao corpo (ex.: tigela na mão) pode vir
 *   fundido à pessoa num único elemento.
 * - Delegado GPU foi testado e rejeitado: no ambiente de teste a 1ª
 *   chamada levou 151 s e as seguintes devolveram máscara repetida;
 *   por isso o código usa sempre CPU (XNNPACK). Cada clique leva
 *   alguns segundos no celular (no teste, ~10 s por clique num CPU
 *   lento de VM; num celular moderno é bem menos, e o progresso é
 *   mostrado na tela).
 */

export type SegPoint = { x: number; y: number; positive: boolean };

export type SegMask = {
  /** Confiança 0–1 por pixel, em linha (largura × altura). */
  data: Float32Array;
  width: number;
  height: number;
};

/** Valores de BrushMode do MediaPipe (o bundle 1.3.0 não o exporta em runtime). */
const BRUSH_POSITIVE = 1;
const BRUSH_NEGATIVE = 2;

type SegmenterInstance = {
  setImage: (image: CanvasImageSource) => void;
  segment: (strokes: { brushMode: number; point: { x: number; y: number }[]; isCompleted: boolean }[]) => {
    width: number;
    height: number;
    getAsFloat32Array: () => Float32Array;
    close: () => void;
  };
  close: () => void;
};

let segmenterPromise: Promise<SegmenterInstance> | null = null;
let segmenter: SegmenterInstance | null = null;

async function loadSegmenter(): Promise<SegmenterInstance> {
  if (segmenter) return segmenter;
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      // Import dinâmico: o MediaPipe só entra no pacote quando o usuário
      // abre a seleção por clique, não no carregamento da página.
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks("/mediapipe-wasm");
      const instance = (await vision.InteractiveSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: "/models/interactive_segmentation.task",
          delegate: "CPU",
        },
      })) as unknown as SegmenterInstance;
      segmenter = instance;
      return instance;
    })().catch((error: unknown) => {
      segmenterPromise = null;
      throw error;
    });
  }
  return segmenterPromise;
}

/**
 * Carrega o modelo (só na 1ª vez) e segmenta a imagem do canvas
 * com os pontos clicados. `points` em coordenadas normalizadas 0–1
 * da imagem. Devolve a máscara de confiança na resolução da imagem.
 */
export async function segmentAtPoints(
  image: HTMLCanvasElement,
  points: SegPoint[],
): Promise<SegMask> {
  if (points.length === 0) throw new Error("Toque num elemento da foto para selecionar.");
  const instance = await loadSegmenter();
  instance.setImage(image);
  const strokes = points.map((point) => ({
    brushMode: point.positive ? BRUSH_POSITIVE : BRUSH_NEGATIVE,
    point: [{ x: point.x, y: point.y }],
    isCompleted: true,
  }));
  const mask = instance.segment(strokes);
  try {
    const data = mask.getAsFloat32Array();
    // Copia: o buffer do Wasm pode ser liberado ao fechar a máscara.
    return { data: new Float32Array(data), width: mask.width, height: mask.height };
  } finally {
    mask.close();
  }
}

/** Valor da máscara num ponto normalizado (0–1). Útil para decidir se um novo clique troca de elemento. */
export function maskValueAt(mask: SegMask, x: number, y: number): number {
  const mx = Math.max(0, Math.min(mask.width - 1, Math.floor(x * mask.width)));
  const my = Math.max(0, Math.min(mask.height - 1, Math.floor(y * mask.height)));
  return mask.data[my * mask.width + mx] ?? 0;
}

/** Redimensiona a máscara de confiança para 512×512 (vizinho mais próximo). */
export function maskTo512(mask: SegMask, size = 512): Float32Array {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const my = Math.min(mask.height - 1, Math.floor((y / size) * mask.height));
    for (let x = 0; x < size; x += 1) {
      const mx = Math.min(mask.width - 1, Math.floor((x / size) * mask.width));
      out[y * size + x] = mask.data[my * mask.width + mx] ?? 0;
    }
  }
  return out;
}
