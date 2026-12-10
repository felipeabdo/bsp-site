"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  BrushIcon,
  CloseIcon,
  CursorIcon,
  EraserIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
} from "@/components/BspIcons";
import { personalStickerNameFromFile, validateStickerFile } from "@/lib/personal-stickers";
import {
  maskTo512,
  segmentAtPoints,
  type SegPoint,
} from "@/lib/interactive-segmentation";

/**
 * Criador de figurinhas estilo WhatsApp, 100% no aparelho.
 *
 * Nada é enviado para serviço externo: a foto é lida com FileReader/
 * canvas no próprio navegador e a remoção de fundo é um algoritmo local
 * (cor de fundo amostrada nos cantos + tolerância + suavização), com
 * pincel de apagar/restaurar para corrigir as bordas. A figurinha
 * criada é estática (512×512, WebP com transparência): um GIF/WebP
 * animado vira só o primeiro quadro aqui — para manter a animação, use
 * "Importar" no painel de figurinhas, que envia o arquivo original.
 *
 * Seleção por clique (principal): o usuário toca num elemento da foto
 * e o MediaPipe InteractiveSegmenter (modelo MagicTouch, local, sem
 * rede externa — ver src/lib/interactive-segmentation.ts) identifica
 * só aquele elemento; "Isolar elemento" deixa só ele na figurinha.
 * O "Remover fundo" por cor dos cantos continua como alternativa
 * rápida para fundo de cor parecida.
 *
 * Ordem de uso: recorte/zoom/rotação primeiro; depois selecione o
 * elemento (ou "Remover fundo" por cor). O recorte trava enquanto
 * houver máscara aplicada, porque a máscara é calculada sobre a
 * imagem já recortada; "Refazer fundo" destrava.
 */

const SIZE = 512;
const EMOJI_CHOICES = ["😂", "❤️", "🔱", "🎉", "😍", "👏", "🔥", "🥁"];
const DRAW_COLORS = ["#FFFFFF", "#F9834E", "#28799F", "#F9F9EA", "#1B2A33", "#FFD23F"];

type TextItem = { id: string; text: string; x: number; y: number; size: number; color: string };
type Stroke = { color: string; width: number; points: { x: number; y: number }[] };
type BrushMode = "erase" | "restore" | null;
type DragMode =
  | { kind: "pan"; startX: number; startY: number; baseX: number; baseY: number }
  | { kind: "brush" }
  | { kind: "draw" }
  | { kind: "text"; id: string; grabX: number; grabY: number }
  | null;

const CHECKER_STYLE: CSSProperties = {
  backgroundImage:
    "conic-gradient(#cbd5e1 25%, #ffffff 0 50%, #cbd5e1 0 75%, #ffffff 0)",
  backgroundSize: "22px 22px",
};

function colorDistance(a: number, b: number, c: number, r: number, g: number, bl: number): number {
  const dr = a - r;
  const dg = b - g;
  const db = c - bl;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

// Suavização da máscara (borra para a borda não ficar serrilhada).
// Usada tanto pelo "Remover fundo" por cor quanto por "Isolar elemento".
function blurMask(mask: Uint8Array, radius: number): void {
  if (radius <= 0) return;
  const blurred = new Uint8Array(mask);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        let sum = 0;
        let count = 0;
        for (let d = -radius; d <= radius; d += 1) {
          const xx = x + d;
          if (xx < 0 || xx >= SIZE) continue;
          sum += mask[y * SIZE + xx];
          count += 1;
        }
        blurred[y * SIZE + x] = Math.round(sum / count);
      }
    }
    mask.set(blurred);
    for (let x = 0; x < SIZE; x += 1) {
      for (let y = 0; y < SIZE; y += 1) {
        let sum = 0;
        let count = 0;
        for (let d = -radius; d <= radius; d += 1) {
          const yy = y + d;
          if (yy < 0 || yy >= SIZE) continue;
          sum += mask[yy * SIZE + x];
          count += 1;
        }
        blurred[y * SIZE + x] = Math.round(sum / count);
      }
    }
    mask.set(blurred);
  }
}

// A galeria do Android às vezes devolve a foto sem tipo MIME: aceita
// pela extensão e deixa o decodificador confirmar se abre ou não.
function isProbablyImageFile(f: File): boolean {
  if (f.type.startsWith("image/")) return true;
  if (f.type === "" && /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(f.name)) return true;
  return false;
}

export default function StickerCreator({
  file,
  onClose,
  onSave,
  onSend,
}: {
  /** Foto escolhida para virar figurinha. */
  file: File;
  onClose: () => void;
  /** Salva a figurinha criada na biblioteca do aparelho. */
  onSave: (blob: Blob, name: string) => Promise<void> | void;
  /** Salva na biblioteca do aparelho e envia na conversa. */
  onSend: (blob: Blob, name: string) => Promise<void> | void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  // A foto de entrada vale para o criador inteiro (não muda depois de
  // montado, salvo por "Escolher outra foto"): validar o tipo aqui, no
  // state inicial, evita setState dentro de efeito.
  const [currentFile, setCurrentFile] = useState(file);
  const [loadError, setLoadError] = useState<string | null>(() =>
    isProbablyImageFile(file)
      ? null
      : "Escolha uma foto para criar a figurinha.",
  );
  // Carregando = sem imagem e sem erro: derivado, sem state extra.
  const loading = img === null && loadError === null;
  const [name, setName] = useState(() => personalStickerNameFromFile(file.name));
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [tolerance, setTolerance] = useState(35);
  const [feather, setFeather] = useState(2);
  const [bgRemoved, setBgRemoved] = useState(false);
  const [outline, setOutline] = useState(true);
  const [outlineWidth, setOutlineWidth] = useState(10);
  const [brushMode, setBrushMode] = useState<BrushMode>(null);
  const [brushSize, setBrushSize] = useState(28);
  const [drawMode, setDrawMode] = useState(false);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[1]);
  const [drawWidth, setDrawWidth] = useState(6);
  const [textInput, setTextInput] = useState("");
  const [textColor, setTextColor] = useState("#FFFFFF");
  const [textSize, setTextSize] = useState(48);
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // --- seleção de elemento por clique (MediaPipe, local) -------------------
  const [selectMode, setSelectMode] = useState(false);
  const [segStatus, setSegStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [segError, setSegError] = useState<string | null>(null);
  const [segBusy, setSegBusy] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [refineMode, setRefineMode] = useState<"add" | "subtract">("add");
  // Máscara da seleção (confiança 0–1, já em 512×512) e pontos clicados.
  const selectionMaskRef = useRef<Float32Array | null>(null);
  const selectPointsRef = useRef<SegPoint[]>([]);

  function clearSelection() {
    selectionMaskRef.current = null;
    selectPointsRef.current = [];
    setHasSelection(false);
  }

  const previewRef = useRef<HTMLCanvasElement>(null);
  const pickAnotherInputRef = useRef<HTMLInputElement>(null);
  const baseRef = useRef<ImageData | null>(null);
  // A máscara vive na escala 0–255 (0 = transparente, 255 = opaco): a
  // composição multiplica o alfa da foto por mask/255. Preencher com 1
  // deixava a foto com alfa 1/255 — invisível. Era esse o bug do canvas
  // vazio: a foto carregava e era desenhada, mas transparente.
  const maskRef = useRef<Uint8Array>(new Uint8Array(SIZE * SIZE).fill(255));
  const composedRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragMode>(null);
  const strokeRef = useRef<Stroke | null>(null);
  const stateRef = useRef({ zoom, rotate, offsetX, offsetY, outline, outlineWidth, texts, strokes });
  // Espelho dos parâmetros para os desenhos imperativos (pincel, prévia).
  useEffect(() => {
    stateRef.current = { zoom, rotate, offsetX, offsetY, outline, outlineWidth, texts, strokes };
  });

  function getComposedCanvas(): HTMLCanvasElement {
    if (!composedRef.current) {
      const canvas = document.createElement("canvas");
      canvas.width = SIZE;
      canvas.height = SIZE;
      composedRef.current = canvas;
    }
    return composedRef.current;
  }

  // --- base: foto com recorte/zoom/rotação, sempre 512×512 -----------------
  const rebuildBase = useCallback((image: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { zoom: z, rotate: r, offsetX: ox, offsetY: oy } = stateRef.current;
    const fit = SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.translate(SIZE / 2 + ox, SIZE / 2 + oy);
    ctx.rotate((r * Math.PI) / 180);
    ctx.scale(fit * z, fit * z);
    ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    ctx.restore();
    baseRef.current = ctx.getImageData(0, 0, SIZE, SIZE);
    // Máscara zerada no sentido de "tudo visível": 255 = opaco.
    maskRef.current = new Uint8Array(SIZE * SIZE).fill(255);
    // A seleção por clique vale para a base anterior: com a base nova
    // ela não vale mais (os manipuladores de recorte também limpam o
    // state; aqui só o ref, porque este helper roda dentro de efeito).
    selectionMaskRef.current = null;
    selectPointsRef.current = [];
    // Não mexe em bgRemoved aqui: este helper roda dentro de efeito e
    // setState em efeito é proibido pelo lint. Quem muda o recorte
    // (sliders/botões) ou troca a foto reseta bgRemoved no manipulador.
  }, []);

  // --- composição: base × máscara + contorno branco -------------------------
  const rebuildComposed = useCallback(() => {
    const base = baseRef.current;
    if (!base) return;
    const composed = getComposedCanvas();
    const ctx = composed.getContext("2d");
    if (!ctx) return;
    const out = new ImageData(SIZE, SIZE);
    const mask = maskRef.current;
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      const p = i * 4;
      out.data[p] = base.data[p];
      out.data[p + 1] = base.data[p + 1];
      out.data[p + 2] = base.data[p + 2];
      out.data[p + 3] = Math.round((base.data[p + 3] * mask[i]) / 255);
    }
    ctx.clearRect(0, 0, SIZE, SIZE);
    const { outline: showOutline, outlineWidth: w } = stateRef.current;
    if (showOutline && w > 0) {
      const silhouette = document.createElement("canvas");
      silhouette.width = SIZE;
      silhouette.height = SIZE;
      const sctx = silhouette.getContext("2d");
      if (sctx) {
        const tmp = document.createElement("canvas");
        tmp.width = SIZE;
        tmp.height = SIZE;
        const tctx = tmp.getContext("2d");
        if (tctx) {
          tctx.putImageData(out, 0, 0);
          sctx.drawImage(tmp, 0, 0);
          sctx.globalCompositeOperation = "source-in";
          sctx.fillStyle = "#FFFFFF";
          sctx.fillRect(0, 0, SIZE, SIZE);
          sctx.globalCompositeOperation = "source-over";
          const step = Math.max(1, Math.round(w / 2));
          for (let dx = -w; dx <= w; dx += step) {
            for (let dy = -w; dy <= w; dy += step) {
              if (dx === 0 && dy === 0) continue;
              ctx.drawImage(silhouette, dx, dy);
            }
          }
        }
      }
    }
    ctx.drawImage(
      (() => {
        const tmp = document.createElement("canvas");
        tmp.width = SIZE;
        tmp.height = SIZE;
        tmp.getContext("2d")?.putImageData(out, 0, 0);
        return tmp;
      })(),
      0,
      0,
    );
  }, []);

  const drawOverlays = useCallback((ctx: CanvasRenderingContext2D) => {
    const { texts: items, strokes: lines } = stateRef.current;
    for (const stroke of lines) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (const point of stroke.points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.stroke();
      ctx.restore();
    }
    for (const item of items) {
      ctx.save();
      ctx.font = `800 ${item.size}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(3, item.size / 10);
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(item.text, item.x, item.y);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, item.x, item.y);
      ctx.restore();
    }
  }, []);

  // Contorno da seleção por clique: elemento selecionado em laranja
  // translúcido + marcadores dos pontos clicados (verde = incluir,
  // vermelho = excluir). Só prévia: não entra na figurinha exportada.
  const drawSelectionOverlay = useCallback((ctx: CanvasRenderingContext2D) => {
    const mask = selectionMaskRef.current;
    if (!mask) return;
    const overlay = ctx.createImageData(SIZE, SIZE);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      if (mask[i] > 0.5) {
        const p = i * 4;
        overlay.data[p] = 249;
        overlay.data[p + 1] = 131;
        overlay.data[p + 2] = 78;
        overlay.data[p + 3] = 110;
      }
    }
    const tmp = document.createElement("canvas");
    tmp.width = SIZE;
    tmp.height = SIZE;
    tmp.getContext("2d")?.putImageData(overlay, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    for (const point of selectPointsRef.current) {
      const x = point.x * SIZE;
      const y = point.y * SIZE;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.fillStyle = point.positive ? "#22C55E" : "#EF4444";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 3;
      ctx.moveTo(x - 6, y);
      ctx.lineTo(x + 6, y);
      if (point.positive) {
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x, y + 6);
      }
      ctx.stroke();
      ctx.restore();
    }
  }, []);

  const renderPreview = useCallback(() => {
    const canvas = previewRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(getComposedCanvas(), 0, 0);
    drawSelectionOverlay(ctx);
    drawOverlays(ctx);
  }, [drawOverlays, drawSelectionOverlay]);

  const refresh = useCallback(() => {
    rebuildComposed();
    renderPreview();
  }, [rebuildComposed, renderPreview]);

  // O canvas de prévia pode montar depois da imagem já ter carregado
  // (por exemplo, ao sair do estado de erro): redesenha ao montar.
  const previewCanvasRef = useCallback(
    (el: HTMLCanvasElement | null) => {
      previewRef.current = el;
      if (el && baseRef.current) refresh();
    },
    [refresh],
  );

  // --- carrega a foto -------------------------------------------------------
  useEffect(() => {
    // O criador aceita qualquer foto (até foto grande da câmera): a saída
    // é sempre 512×512, então o limite de 3 MB da figurinha pronta não
    // se aplica à foto de entrada — só o tipo importa aqui (validado no
    // state inicial de loadError).
    if (!isProbablyImageFile(currentFile)) return;
    const url = URL.createObjectURL(currentFile);
    const image = new Image();
    image.onload = () => {
      // SVG sem dimensões (e arquivos que "abrem" sem tamanho) passavam
      // pelo onload e desenhavam nada: trata como erro claro.
      if (!image.naturalWidth || !image.naturalHeight) {
        setLoadError("Não consegui ler essa imagem. Tente outra foto.");
        return;
      }
      setImg(image);
      setLoadError(null);
      setBgRemoved(false);
      clearSelection();
    };
    image.onerror = () => setLoadError("Não consegui abrir essa imagem. Tente outra foto.");
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [currentFile]);

  function pickAnotherPhoto() {
    pickAnotherInputRef.current?.click();
  }

  function onPickAnotherFile(chosen: File | undefined) {
    if (!chosen) return;
    if (!isProbablyImageFile(chosen)) {
      setLoadError("Escolha uma foto (JPG, PNG, WebP ou GIF).");
      return;
    }
    baseRef.current = null;
    maskRef.current = new Uint8Array(SIZE * SIZE).fill(255);
    setImg(null);
    setLoadError(null);
    setBgRemoved(false);
    clearSelection();
    setName(personalStickerNameFromFile(chosen.name));
    setCurrentFile(chosen);
  }

  // Recorte muda -> redesenha a base (e zera a máscara: remova o fundo depois).
  useEffect(() => {
    if (!img) return;
    rebuildBase(img);
    refresh();
  }, [img, zoom, rotate, offsetX, offsetY, rebuildBase, refresh]);

  useEffect(() => {
    refresh();
  }, [outline, outlineWidth, texts, strokes, refresh]);

  // --- remoção de fundo (tudo local, sem rede) ------------------------------
  function applyRemoveBackground() {
    const base = baseRef.current;
    if (!base) return;
    // Cor do fundo: média dos 4 cantos (só pixels visíveis).
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    const corner = 12;
    const samples: [number, number][] = [];
    for (let y = 0; y < corner; y += 1) {
      for (let x = 0; x < corner; x += 1) {
        samples.push([x, y], [SIZE - 1 - x, y], [x, SIZE - 1 - y], [SIZE - 1 - x, SIZE - 1 - y]);
      }
    }
    for (const [x, y] of samples) {
      const p = (y * SIZE + x) * 4;
      if (base.data[p + 3] > 20) {
        r += base.data[p];
        g += base.data[p + 1];
        b += base.data[p + 2];
        n += 1;
      }
    }
    if (n === 0) {
      setError("Não encontrei um fundo para remover — a foto já é toda transparente ou vazia.");
      return;
    }
    r /= n;
    g /= n;
    b /= n;
    const threshold = 10 + (tolerance / 100) * 180;
    const mask = maskRef.current;
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      const p = i * 4;
      if (base.data[p + 3] <= 10) {
        mask[i] = 0;
        continue;
      }
      mask[i] =
        colorDistance(base.data[p], base.data[p + 1], base.data[p + 2], r, g, b) < threshold ? 0 : 255;
    }
    // Suavização: borra a máscara para a borda não ficar serrilhada.
    blurMask(mask, Math.max(0, Math.round(feather)));
    setBgRemoved(true);
    setError(null);
    refresh();
  }

  function resetBackground() {
    maskRef.current = new Uint8Array(SIZE * SIZE).fill(255);
    setBgRemoved(false);
    clearSelection();
    refresh();
  }

  // --- seleção de elemento por clique (MediaPipe, tudo local) -------------
  function getBaseCanvas(): HTMLCanvasElement | null {
    const base = baseRef.current;
    if (!base) return null;
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    canvas.getContext("2d")?.putImageData(base, 0, 0);
    return canvas;
  }

  // Por que o "Remover fundo" por cor falha numa foto comum: ele só
  // apaga pixels de cor parecida com a dos cantos. Numa foto de pessoa,
  // animal ou objeto com fundo bagunçado, o fundo tem muitas cores e o
  // elemento tem cores parecidas com o fundo — então ou sobra fundo, ou
  // some pedaço do elemento. A seleção por clique não olha cor: o modelo
  // entende o que é o elemento apontado e devolve o contorno dele.
  async function handleSelectClick(nx: number, ny: number) {
    if (segBusy) return;
    const base = getBaseCanvas();
    if (!base) return;
    // Clique dentro da seleção atual = refinar (incluir/excluir);
    // clique fora dela = trocar de elemento e começar outra seleção.
    const current = selectionMaskRef.current;
    const inside =
      current !== null &&
      current[Math.max(0, Math.min(SIZE - 1, Math.floor(ny * SIZE))) * SIZE +
        Math.max(0, Math.min(SIZE - 1, Math.floor(nx * SIZE)))] > 0.5;
    const points: SegPoint[] = inside
      ? [...selectPointsRef.current, { x: nx, y: ny, positive: refineMode === "add" }]
      : [{ x: nx, y: ny, positive: true }];
    if (!inside) setRefineMode("add");
    selectPointsRef.current = points;
    setSegBusy(true);
    setSegError(null);
    if (segStatus !== "ready") setSegStatus("loading");
    try {
      const result = await segmentAtPoints(base, points);
      selectionMaskRef.current = maskTo512(result);
      setHasSelection(true);
      setSegStatus("ready");
      setError(null);
    } catch (caught) {
      // Falha de segmentação não trava o editor: o modo antigo e o
      // pincel continuam disponíveis logo abaixo.
      setSegStatus("error");
      setSegError(
        "Não consegui identificar o elemento. Verifique a conexão com o site e toque de novo — ou use “Remover fundo por cor” e o pincel abaixo.",
      );
      console.error("Falha na seleção por clique:", caught);
    } finally {
      setSegBusy(false);
      refresh();
    }
  }

  function isolateSelection() {
    const selection = selectionMaskRef.current;
    if (!selection) return;
    // Valores suaves (0–255) em vez de corte seco: a borda fica
    // degradê e o "Suavizar borda" do painel refina mais ainda.
    const mask = new Uint8Array(SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      mask[i] = Math.round(Math.max(0, Math.min(1, selection[i])) * 255);
    }
    blurMask(mask, Math.max(0, Math.round(feather)));
    maskRef.current = mask;
    clearSelection();
    setSelectMode(false);
    setBgRemoved(true);
    setError(null);
    refresh();
  }

  // --- pincel / desenho / arrastar na prévia --------------------------------
  function canvasPos(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * SIZE,
      y: ((event.clientY - rect.top) / rect.height) * SIZE,
    };
  }

  function paintMask(x: number, y: number) {
    const mask = maskRef.current;
    const value = brushMode === "erase" ? 0 : 255;
    const radius = brushSize;
    const x0 = Math.max(0, Math.floor(x - radius));
    const x1 = Math.min(SIZE - 1, Math.ceil(x + radius));
    const y0 = Math.max(0, Math.floor(y - radius));
    const y1 = Math.min(SIZE - 1, Math.ceil(y + radius));
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let xx = x0; xx <= x1; xx += 1) {
        if (Math.hypot(xx - x, yy - y) <= radius) mask[yy * SIZE + xx] = value;
      }
    }
    refresh();
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!img) return;
    event.preventDefault();
    previewRef.current?.setPointerCapture(event.pointerId);
    const pos = canvasPos(event);
    if (selectMode) {
      // Toque = selecionar o elemento apontado (ou refinar/trocar).
      void handleSelectClick(pos.x / SIZE, pos.y / SIZE);
      return;
    }
    if (brushMode) {
      dragRef.current = { kind: "brush" };
      paintMask(pos.x, pos.y);
      return;
    }
    if (drawMode) {
      strokeRef.current = { color: drawColor, width: drawWidth, points: [pos] };
      setStrokes((current) => [...current, strokeRef.current as Stroke]);
      dragRef.current = { kind: "draw" };
      return;
    }
    const hit = [...texts].reverse().find((item) => Math.hypot(item.x - pos.x, item.y - pos.y) < Math.max(40, item.size));
    if (hit) {
      setSelectedTextId(hit.id);
      dragRef.current = { kind: "text", id: hit.id, grabX: pos.x - hit.x, grabY: pos.y - hit.y };
      return;
    }
    setSelectedTextId(null);
    dragRef.current = { kind: "pan", startX: pos.x, startY: pos.y, baseX: offsetX, baseY: offsetY };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const pos = canvasPos(event);
    if (drag.kind === "brush") {
      paintMask(pos.x, pos.y);
      return;
    }
    if (drag.kind === "draw" && strokeRef.current) {
      // O traço em andamento vive no ref (o mesmo objeto já está no
      // state); só acrescenta o ponto e redesenha, sem duplicar no state.
      strokeRef.current.points.push(pos);
      renderPreview();
      return;
    }
    if (drag.kind === "text") {
      const x = Math.max(0, Math.min(SIZE, pos.x - drag.grabX));
      const y = Math.max(0, Math.min(SIZE, pos.y - drag.grabY));
      setTexts(texts.map((item) => (item.id === drag.id ? { ...item, x, y } : item)));
      return;
    }
    if (drag.kind === "pan" && !bgRemoved) {
      setOffsetX(drag.baseX + (pos.x - drag.startX));
      setOffsetY(drag.baseY + (pos.y - drag.startY));
    }
  }

  function onPointerUp() {
    const drag = dragRef.current;
    if (drag?.kind === "draw" && strokeRef.current) {
      const finished = strokeRef.current;
      strokeRef.current = null;
      // Traço com 1 ponto só não vira figurinha: tira o rascunho do state.
      if (finished.points.length < 2) {
        setStrokes((current) => current.filter((item) => item !== finished));
      }
    }
    dragRef.current = null;
  }

  function addText(text: string, size: number, color: string) {
    const clean = text.trim();
    if (!clean) return;
    const id = `t-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    setTexts([...texts, { id, text: clean, x: SIZE / 2, y: SIZE - 90, size, color }]);
    setSelectedTextId(id);
    setTextInput("");
  }

  async function exportBlob(): Promise<Blob> {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não consegui montar a figurinha.");
    ctx.drawImage(getComposedCanvas(), 0, 0);
    drawOverlays(ctx);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/webp", 0.92);
    });
    if (blob) return blob;
    const png = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/png");
    });
    if (png) return png;
    throw new Error("Não consegui montar a figurinha.");
  }

  async function finish(send: boolean) {
    if (exporting || !img) return;
    setError(null);
    setExporting(true);
    try {
      const blob = await exportBlob();
      const check = validateStickerFile({ type: blob.type, size: blob.size });
      if (!check.ok) {
        setError(check.error);
        return;
      }
      const label = name.trim() || "Minha figurinha";
      if (send) await onSend(blob, label);
      else await onSave(blob, label);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não consegui criar a figurinha.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-label="Criador de figurinhas"
      onClick={onClose}
    >
      <div
        className="box-border max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 shadow-[0_16px_40px_rgba(14,46,62,0.35)] sm:rounded-3xl sm:p-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-extrabold">Criar figurinha</p>
            <p className="truncate text-xs font-semibold text-tinta/60">
              Tudo no seu aparelho — a foto não sai daqui
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar criador de figurinhas"
            className="shrink-0 rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <input
          ref={pickAnotherInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          aria-label="Escolher outra foto para criar figurinha"
          onChange={(event) => {
            onPickAnotherFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />

        {loadError ? (
          <div className="mt-4">
            <p className="rounded-2xl bg-sol-100 p-3 text-sm font-bold text-sol-700">{loadError}</p>
            <button
              type="button"
              onClick={pickAnotherPhoto}
              className="mt-3 w-full rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme"
            >
              Escolher outra foto
            </button>
          </div>
        ) : (
          <>
            <div className="mt-3 flex justify-center">
              <div className="w-full max-w-[320px] rounded-2xl border border-[#0E2E3E]/15 p-1.5" style={CHECKER_STYLE}>
                <canvas
                  ref={previewCanvasRef}
                  width={SIZE}
                  height={SIZE}
                  aria-label="Prévia da figurinha"
                  className="block h-auto w-full touch-none select-none"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                />
              </div>
            </div>
            {loading && (
              <p className="mt-2 text-center text-sm font-bold text-tinta/70">Carregando foto…</p>
            )}
            <p className="mt-2 text-center text-xs font-semibold text-tinta/60">
              {selectMode
                ? segBusy
                  ? "Identificando o elemento… pode levar alguns segundos."
                  : segStatus === "loading"
                    ? "Carregando o modelo de seleção… só na primeira vez."
                    : hasSelection
                      ? "Elemento selecionado (laranja). Toque noutro elemento para trocar, ou dentro dele para refinar."
                      : "Toque num elemento da foto — pessoa, animal ou objeto — para selecionar só ele."
                : brushMode === "erase"
                  ? "Pincel apagar: passe sobre o que deve sumir."
                  : brushMode === "restore"
                    ? "Pincel restaurar: passe sobre o que deve voltar."
                    : drawMode
                      ? "Desenho: arraste o dedo para desenhar."
                      : selectedTextId
                        ? "Arraste o texto para mover. Toque no fundo para mover a foto."
                        : "Arraste na prévia para mover a foto. Toque num texto para movê-lo."}
            </p>

            <label className="mt-3 block text-xs font-extrabold uppercase tracking-wide text-tinta/70" htmlFor="sticker-name">
              Nome da figurinha
            </label>
            <input
              id="sticker-name"
              type="text"
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 box-border w-full min-w-0 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago"
            />

            <fieldset className="mt-4 rounded-2xl border border-[#0E2E3E]/12 p-3">
              <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-tinta/70">Recorte</legend>
              <label className="flex items-center gap-2 text-sm font-bold">
                <span className="w-16 shrink-0">Zoom</span>
                <input type="range" min={0.5} max={3} step={0.05} value={zoom} disabled={bgRemoved} onChange={(e) => { setZoom(Number(e.target.value)); setBgRemoved(false); clearSelection(); }} className="min-w-0 flex-1" aria-label="Zoom" />
                <span className="w-10 shrink-0 text-right text-xs">{Math.round(zoom * 100)}%</span>
              </label>
              <label className="mt-2 flex items-center gap-2 text-sm font-bold">
                <span className="w-16 shrink-0">Girar</span>
                <input type="range" min={-180} max={180} step={1} value={rotate} disabled={bgRemoved} onChange={(e) => { setRotate(Number(e.target.value)); setBgRemoved(false); clearSelection(); }} className="min-w-0 flex-1" aria-label="Rotação" />
                <span className="w-10 shrink-0 text-right text-xs">{rotate}°</span>
              </label>
              <div className="mt-2 flex gap-2">
                <button type="button" disabled={bgRemoved} onClick={() => { setRotate((v) => (v - 90 + 540) % 360 - 180); setBgRemoved(false); clearSelection(); }} className="rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold disabled:opacity-40">⟲ 90°</button>
                <button type="button" disabled={bgRemoved} onClick={() => { setRotate((v) => (v + 90 + 540) % 360 - 180); setBgRemoved(false); clearSelection(); }} className="rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold disabled:opacity-40">90° ⟳</button>
                <button type="button" onClick={() => { setZoom(1); setRotate(0); setOffsetX(0); setOffsetY(0); setBgRemoved(false); clearSelection(); }} disabled={bgRemoved} className="rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold disabled:opacity-40">Centralizar</button>
              </div>
              {bgRemoved && <p className="mt-2 text-xs font-semibold text-tinta/60">Recorte travado com o fundo removido. Use “Refazer fundo” para ajustar o recorte de novo.</p>}
            </fieldset>

            <fieldset className="mt-3 rounded-2xl border border-[#0E2E3E]/12 p-3">
              <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-tinta/70">Selecionar elemento</legend>
              <p className="text-xs font-semibold text-tinta/60">
                Toque num elemento da foto — pessoa, animal ou objeto — e o criador identifica só ele, mesmo com fundo bagunçado. Tudo no aparelho: a foto não é enviada para lugar nenhum. Na primeira vez, o modelo de seleção (~30 MB) é carregado e fica guardado no aparelho.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={segBusy}
                  onClick={() => {
                    const next = !selectMode;
                    setSelectMode(next);
                    setBrushMode(null);
                    setDrawMode(false);
                    if (!next) clearSelection();
                  }}
                  aria-pressed={selectMode}
                  className={`rounded-full px-4 py-2 text-sm font-extrabold disabled:opacity-50 ${selectMode ? "bg-sol text-white" : "bg-lago text-creme"}`}
                >
                  {selectMode ? (
                    <>
                      <CloseIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Sair da seleção
                    </>
                  ) : (
                    <>
                      <CursorIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Selecionar elemento
                    </>
                  )}
                </button>
                {hasSelection && (
                  <>
                    <button type="button" disabled={segBusy} onClick={isolateSelection} className="rounded-full bg-sol px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50">
                      Isolar elemento
                    </button>
                    <button type="button" onClick={clearSelection} className="rounded-full border border-[#0E2E3E]/20 px-4 py-2 text-sm font-extrabold">
                      Limpar seleção
                    </button>
                  </>
                )}
              </div>
              {selectMode && hasSelection && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-tinta/70">Refinar toque:</span>
                  <button type="button" onClick={() => setRefineMode("add")} aria-pressed={refineMode === "add"} className={`rounded-full px-3 py-2 text-sm font-extrabold ${refineMode === "add" ? "bg-sol text-white" : "border border-[#0E2E3E]/20"}`}><PlusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Incluir</button>
                  <button type="button" onClick={() => setRefineMode("subtract")} aria-pressed={refineMode === "subtract"} className={`rounded-full px-3 py-2 text-sm font-extrabold ${refineMode === "subtract" ? "bg-sol text-white" : "border border-[#0E2E3E]/20"}`}><MinusIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Excluir</button>
                  <span className="text-xs font-semibold text-tinta/60">Toque dentro da seleção para incluir ou tirar um pedaço.</span>
                </div>
              )}
              {selectMode && segStatus === "loading" && (
                <p className="mt-2 text-xs font-bold text-tinta/70">Carregando o modelo de seleção… só na primeira vez.</p>
              )}
              {segBusy && (
                <p className="mt-2 text-xs font-bold text-tinta/70">Identificando o elemento… pode levar alguns segundos.</p>
              )}
              {segError && (
                <p className="mt-2 text-xs font-bold text-sol-700">
                  {segError}
                  <button type="button" onClick={() => { setSegError(null); setSegStatus("idle"); }} className="ml-2 underline">Tentar de novo</button>
                </p>
              )}
              {hasSelection && (
                <p className="mt-2 text-xs font-semibold text-tinta/60">
                  Depois de isolar, a borda pode ser corrigida com o pincel apagar/restaurar abaixo e com o “Suavizar borda”. Recorte, zoom, texto, emoji, desenho e contorno branco continuam funcionando.
                </p>
              )}
            </fieldset>

            <fieldset className="mt-3 rounded-2xl border border-[#0E2E3E]/12 p-3">
              <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-tinta/70">Fundo por cor (rápido)</legend>
              <p className="text-xs font-semibold text-tinta/60">Alternativa rápida para fundo de cor parecida: remove a cor dos cantos da foto, no aparelho. Para fundo bagunçado, use “Selecionar elemento” acima — este aqui só olha a cor, não entende o que é pessoa, animal ou objeto.</p>
              <label className="mt-2 flex items-center gap-2 text-sm font-bold">
                <span className="w-24 shrink-0">Tolerância</span>
                <input type="range" min={0} max={100} step={1} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="min-w-0 flex-1" aria-label="Tolerância da remoção de fundo" />
                <span className="w-10 shrink-0 text-right text-xs">{tolerance}</span>
              </label>
              <label className="mt-2 flex items-center gap-2 text-sm font-bold">
                <span className="w-24 shrink-0">Suavizar borda</span>
                <input type="range" min={0} max={5} step={1} value={feather} onChange={(e) => setFeather(Number(e.target.value))} className="min-w-0 flex-1" aria-label="Suavização da borda" />
                <span className="w-10 shrink-0 text-right text-xs">{feather}</span>
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={applyRemoveBackground} className="rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme">Remover fundo por cor</button>
                {bgRemoved && (
                  <button type="button" onClick={resetBackground} className="rounded-full border border-[#0E2E3E]/20 px-4 py-2 text-sm font-extrabold">Refazer fundo</button>
                )}
              </div>
              <p className="mt-2 text-xs font-semibold text-tinta/60">Depois de remover ou isolar, corrija as bordas com o pincel:</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => { setBrushMode(brushMode === "erase" ? null : "erase"); setDrawMode(false); setSelectMode(false); }} aria-pressed={brushMode === "erase"} className={`rounded-full px-3 py-2 text-sm font-extrabold ${brushMode === "erase" ? "bg-sol text-white" : "border border-[#0E2E3E]/20"}`}><EraserIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Apagar</button>
                <button type="button" onClick={() => { setBrushMode(brushMode === "restore" ? null : "restore"); setDrawMode(false); setSelectMode(false); }} aria-pressed={brushMode === "restore"} className={`rounded-full px-3 py-2 text-sm font-extrabold ${brushMode === "restore" ? "bg-sol text-white" : "border border-[#0E2E3E]/20"}`}><BrushIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Restaurar</button>
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-bold">
                  <span className="shrink-0 text-xs">Tamanho</span>
                  <input type="range" min={6} max={80} step={1} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="min-w-0 flex-1" aria-label="Tamanho do pincel" />
                </label>
              </div>
            </fieldset>

            <fieldset className="mt-3 rounded-2xl border border-[#0E2E3E]/12 p-3">
              <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-tinta/70">Texto, emoji e desenho</legend>
              <div className="flex min-w-0 gap-2">
                <input
                  type="text"
                  value={textInput}
                  maxLength={60}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Escrever na figurinha…"
                  aria-label="Texto da figurinha"
                  className="box-border min-w-0 flex-1 rounded-full border border-[#0E2E3E]/20 bg-creme px-3 py-2 text-base font-semibold outline-none focus:border-lago"
                />
                <button type="button" onClick={() => addText(textInput, textSize, textColor)} className="shrink-0 rounded-full bg-lago px-4 py-2 text-sm font-extrabold text-creme">Adicionar</button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm font-bold">
                  <span className="text-xs">Tamanho</span>
                  <input type="range" min={24} max={110} step={2} value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="w-24" aria-label="Tamanho do texto" />
                </label>
                <label className="flex items-center gap-2 text-sm font-bold">
                  <span className="text-xs">Cor</span>
                  <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} aria-label="Cor do texto" className="h-9 w-10 shrink-0 rounded-full border border-[#0E2E3E]/20 bg-transparent p-0.5" />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Emojis para a figurinha">
                {EMOJI_CHOICES.map((emoji) => (
                  <button key={emoji} type="button" onClick={() => addText(emoji, 72, "#FFFFFF")} aria-label={`Adicionar ${emoji}`} className="rounded-full border border-[#0E2E3E]/15 px-2.5 py-1.5 text-xl leading-none">{emoji}</button>
                ))}
              </div>
              {texts.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {texts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTexts(texts.filter((t) => t.id !== item.id))}
                      aria-label={`Remover texto ${item.text}`}
                      className={`max-w-full truncate rounded-full border px-2.5 py-1 text-xs font-bold ${selectedTextId === item.id ? "border-sol bg-sol-100" : "border-[#0E2E3E]/15"}`}
                    >
                      <CloseIcon className="mr-1 inline h-3 w-3 align-[-1px]" /> {item.text}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#0E2E3E]/10 pt-3">
                <button type="button" onClick={() => { setDrawMode(!drawMode); setBrushMode(null); setSelectMode(false); }} aria-pressed={drawMode} className={`rounded-full px-3 py-2 text-sm font-extrabold ${drawMode ? "bg-sol text-white" : "border border-[#0E2E3E]/20"}`}><PencilIcon className="mr-1 inline h-4 w-4 align-[-2px]" /> Desenhar</button>
                {DRAW_COLORS.map((color) => (
                  <button key={color} type="button" onClick={() => setDrawColor(color)} aria-label={`Cor de desenho ${color}`} style={{ backgroundColor: color }} className={`h-8 w-8 shrink-0 rounded-full border-2 ${drawColor === color ? "border-sol" : "border-[#0E2E3E]/20"}`} />
                ))}
                <label className="flex items-center gap-2 text-sm font-bold">
                  <span className="text-xs">Traço</span>
                  <input type="range" min={2} max={20} step={1} value={drawWidth} onChange={(e) => setDrawWidth(Number(e.target.value))} className="w-20" aria-label="Grossura do traço" />
                </label>
                {strokes.length > 0 && (
                  <button type="button" onClick={() => setStrokes([])} className="rounded-full border border-[#0E2E3E]/20 px-3 py-2 text-sm font-extrabold">Apagar desenho</button>
                )}
              </div>
            </fieldset>

            <fieldset className="mt-3 rounded-2xl border border-[#0E2E3E]/12 p-3">
              <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-tinta/70">Contorno</legend>
              <label className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" checked={outline} onChange={(e) => setOutline(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#28799F]" />
                Contorno branco ao redor da figurinha
              </label>
              {outline && (
                <label className="mt-2 flex items-center gap-2 text-sm font-bold">
                  <span className="w-24 shrink-0">Grossura</span>
                  <input type="range" min={2} max={24} step={1} value={outlineWidth} onChange={(e) => setOutlineWidth(Number(e.target.value))} className="min-w-0 flex-1" aria-label="Grossura do contorno" />
                  <span className="w-10 shrink-0 text-right text-xs">{outlineWidth}px</span>
                </label>
              )}
            </fieldset>

            {error && <p className="mt-3 text-sm font-bold text-sol-700">{error}</p>}
            <p className="mt-3 text-xs font-semibold text-tinta/60">
              A figurinha criada é estática (WebP 512×512). GIF/WebP animado vira só o primeiro quadro no criador — para manter a animação, use “Importar” no painel de figurinhas.
            </p>
          </>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={onClose} className="rounded-full border border-[#0E2E3E]/20 px-4 py-2.5 text-sm font-extrabold">Cancelar</button>
          <button type="button" disabled={!img || exporting || !!loadError} onClick={() => void finish(false)} className="flex-1 rounded-full bg-lago px-4 py-2.5 text-sm font-extrabold text-creme disabled:opacity-50">
            {exporting ? "Criando…" : "Salvar nas minhas figurinhas"}
          </button>
          <button type="button" disabled={!img || exporting || !!loadError} onClick={() => void finish(true)} className="flex-1 rounded-full bg-sol px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50">
            {exporting ? "Criando…" : "Enviar na conversa"}
          </button>
        </div>
      </div>
    </div>
  );
}
