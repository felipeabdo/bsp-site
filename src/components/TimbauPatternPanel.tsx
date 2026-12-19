"use client";

import { useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  TIMBAU_PATTERNS,
  TIMBAU_SOUNDS,
  timbauEventFor,
  timbauEventLabel,
  timbauEventPattern,
  timbauEventSoundIndex,
  type Subdivision,
} from "@/lib/music";

function NoteHead({ x, y = 31 }: { x: number; y?: number }) {
  return (
    <g>
      <ellipse cx={x} cy={y} rx="5.4" ry="3.8" fill="currentColor" transform={`rotate(-18 ${x} ${y})`} />
      <path d={`M${x + 4.7} ${y - 1} V13`} fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
    </g>
  );
}

function EighthRest({ x }: { x: number }) {
  return (
    <g fill="none" stroke="currentColor" strokeLinecap="round">
      <circle cx={x - 2.4} cy="24.5" r="3.1" fill="currentColor" stroke="none" />
      <path d={`M${x + 3.2} 19.5 C${x - 3.8} 26.5 ${x + 4.2} 30.5 ${x - 2.2} 38`} strokeWidth="3.1" />
    </g>
  );
}

/**
 * Desenho de referência da figura do Timbau: o mesmo SVG aparece no
 * painel de escolha e dentro da célula da grade, para a associação
 * visual com a notação. O duplo são duas colcheias espaçadas ligadas
 * por uma barra só, preenchendo um tempo inteiro; tercinas mostram
 * as 3 posições (nota ou pausa de colcheia), a barra ligando as
 * hastes e o "3".
 */
export function TimbauPatternIcon({ event, className = "" }: { event: number; className?: string }) {
  if (event <= 0) {
    return (
      <svg viewBox="0 0 64 44" aria-hidden="true" className={className} focusable="false">
        <path d="M17 31 L39 12 a4 4 0 0 1 5.7 0 l4.6 4.6 a4 4 0 0 1 0 5.7 L34 37 H22 Z" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path d="M25 37 L40 22 M14 40 H50" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  const pattern = timbauEventPattern(event);
  if (pattern.kind === "simple") {
    return (
      <svg viewBox="0 0 64 44" aria-hidden="true" className={className} focusable="false">
        <NoteHead x={28} />
        <path d="M32.7 13 C39.5 15 41 19.5 35.5 24 M32.7 19 C39.5 21 41 25.5 35.5 30" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (pattern.kind === "fusa") {
    // Fusa: cabeça com duas bandeirolas (1 célula em fusa).
    return (
      <svg viewBox="0 0 64 44" aria-hidden="true" className={className} focusable="false">
        <NoteHead x={28} />
        <path d="M32.7 13 L41 17 M32.7 19 L41 23" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (pattern.kind === "double") {
    // Duas colcheias espaçadas, uma barra só: os dois toques
    // preenchem um tempo inteiro (4 passos).
    return (
      <svg viewBox="0 0 64 44" aria-hidden="true" className={className} focusable="false">
        <NoteHead x={18} />
        <NoteHead x={46} />
        <rect x="22.7" y="10.5" width="28" height="4.6" rx="2.3" fill="currentColor" />
      </svg>
    );
  }
  const positions = [15, 32, 49];
  return (
    <svg viewBox="0 0 64 44" aria-hidden="true" className={className} focusable="false">
      <text x="32" y="9" textAnchor="middle" fontSize="10" fontWeight="900" fill="currentColor">3</text>
      <rect x="19.7" y="11" width="34" height="4.2" rx="2.1" fill="currentColor" />
      {positions.map((x, index) => pattern.positions[index]
        ? <NoteHead key={x} x={x} />
        : <EighthRest key={x} x={x} />)}
    </svg>
  );
}

type TimbauPatternPanelProps = {
  /** Identifica a grade de destino dos arrastos por toque. */
  gridId: string;
  /** Subdivisão do naipe: em 32, a fusa entra e as tercinas saem. */
  subdivision?: Subdivision;
  selectedEvent: number | null;
  onSelectEvent: (event: number | null) => void;
  onPlaceEvent: (event: number, index: number) => void;
  onDragHover?: (index: number | null) => void;
};

/**
 * Painel de tipos de som do Timbau: 27 figuras (open, slap e grave ×
 * simples, duplo e 7 tercinas) + borracha — 30 em fusa (a fusa entra
 * e as tercinas saem, pois não alinham com as células de 3 ticks). No desktop as 3 fileiras
 * ficam visíveis; no celular, abas por som mostram 9 figuras por vez
 * (3×3), para o painel não dominar a tela. Cada figura pode ser
 * arrastada para um tempo da grade (mouse ou toque) ou tocada para
 * virar pincel e pintar os tempos.
 */
export default function TimbauPatternPanel({
  gridId,
  subdivision = 16,
  selectedEvent,
  onSelectEvent,
  onPlaceEvent,
  onDragHover,
}: TimbauPatternPanelProps) {
  const [activeSound, setActiveSound] = useState(0);
  const [ghost, setGhost] = useState<{ event: number; x: number; y: number } | null>(null);
  const pointerRef = useRef<{ event: number; startX: number; startY: number; dragging: boolean } | null>(null);
  const suppressClickRef = useRef(0);

  function dropIndexAt(x: number, y: number): number | null {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>(
      `[data-timbau-grid="${gridId}"] [data-timbau-step]`,
    );
    if (!target) return null;
    const index = Number(target.dataset.timbauStep);
    return Number.isInteger(index) && index >= 0 && index < (subdivision === 32 ? 128 : 64) ? index : null;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>, timbauEvent: number) {
    // Mouse usa o drag-and-drop nativo (draggable); toque/caneta usa
    // o arrasto por pointer events, com fantasma seguindo o dedo.
    if (event.pointerType === "mouse") return;
    pointerRef.current = { event: timbauEvent, startX: event.clientX, startY: event.clientY, dragging: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ponteiro já liberado */ }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const pointer = pointerRef.current;
    if (!pointer || event.pointerType === "mouse") return;
    if (!pointer.dragging && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 9) return;
    pointer.dragging = true;
    setGhost({ event: pointer.event, x: event.clientX, y: event.clientY });
    onDragHover?.(dropIndexAt(event.clientX, event.clientY));
  }

  function finishPointer(event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const pointer = pointerRef.current;
    pointerRef.current = null;
    setGhost(null);
    onDragHover?.(null);
    if (!pointer?.dragging) return;
    suppressClickRef.current = Date.now();
    if (cancelled) return;
    const index = dropIndexAt(event.clientX, event.clientY);
    if (index !== null) {
      onSelectEvent(pointer.event);
      onPlaceEvent(pointer.event, index);
    }
  }

  function handleClick(timbauEvent: number) {
    if (Date.now() - suppressClickRef.current < 350) return;
    onSelectEvent(selectedEvent === timbauEvent ? null : timbauEvent);
    if (timbauEvent > 0) setActiveSound(timbauEventSoundIndex(timbauEvent));
  }

  function handleDragStart(event: ReactDragEvent<HTMLButtonElement>, timbauEvent: number) {
    event.dataTransfer.setData("application/x-bsp-timbau-event", String(timbauEvent));
    event.dataTransfer.setData("text/plain", String(timbauEvent));
    event.dataTransfer.effectAllowed = "copy";
    onSelectEvent(timbauEvent);
  }

  const itemProps = (timbauEvent: number) => ({
    type: "button" as const,
    draggable: true,
    "aria-pressed": selectedEvent === timbauEvent,
    onClick: () => handleClick(timbauEvent),
    onDragStart: (event: ReactDragEvent<HTMLButtonElement>) => handleDragStart(event, timbauEvent),
    onDragEnd: () => onDragHover?.(null),
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => handlePointerDown(event, timbauEvent),
    onPointerMove: handlePointerMove,
    onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => finishPointer(event, false),
    onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => finishPointer(event, true),
  });

  return (
    <div className="timbau-palette" aria-label="Tipos de som do Timbau">
      <div className="timbau-palette-header">
        <div className="min-w-0">
          <p className="timbau-palette-title">Tipos de som</p>
          <p className="timbau-palette-hint" aria-live="polite">
            {selectedEvent === null
              ? subdivision === 32
                ? "Arraste uma figura para uma célula, ou toque nela e depois nas células."
                : "Arraste uma figura para um tempo, ou toque nela e depois nos tempos."
              : selectedEvent === 0
                ? subdivision === 32
                  ? "Borracha selecionada — toque numa célula para apagar."
                  : "Borracha selecionada — toque num tempo para apagar."
                : `Pincel: ${timbauEventLabel(selectedEvent)} — toque ${subdivision === 32 ? "nas células" : "nos tempos"} para pintar.`}
          </p>
        </div>
        <button
          {...itemProps(0)}
          aria-label={subdivision === 32 ? "Borracha: apagar a célula" : "Borracha: apagar o tempo"}
          title={subdivision === 32 ? "Borracha — arraste para uma célula ou toque e depois toque nas células" : "Borracha — arraste para um tempo ou toque e depois toque nos tempos"}
          className={`timbau-palette-eraser ${selectedEvent === 0 ? "is-selected" : ""}`}
        >
          <TimbauPatternIcon event={0} className="timbau-palette-icon" />
          <span>Borracha</span>
        </button>
      </div>

      <div className="timbau-palette-tabs" role="tablist" aria-label="Som do Timbau">
        {TIMBAU_SOUNDS.map((sound, soundIndex) => (
          <button
            key={sound.id}
            type="button"
            role="tab"
            aria-selected={activeSound === soundIndex}
            onClick={() => setActiveSound(soundIndex)}
            className={`timbau-palette-tab timbau-sound-${sound.id} ${activeSound === soundIndex ? "is-active" : ""}`}
          >
            {sound.label}
          </button>
        ))}
      </div>

      {TIMBAU_SOUNDS.map((sound, soundIndex) => (
        <div
          key={sound.id}
          className={`timbau-palette-row timbau-sound-${sound.id} ${activeSound === soundIndex ? "is-active" : ""}`}
          role="group"
          aria-label={`Figuras de ${sound.label.toLowerCase()}`}
        >
          <span className="timbau-palette-sound">{sound.label}</span>
          <div className="timbau-palette-items">
            {TIMBAU_PATTERNS.filter((pattern) => subdivision !== 32 || pattern.kind === "simple" || pattern.kind === "double" || pattern.kind === "fusa").map((pattern) => {
              const timbauEvent = timbauEventFor(soundIndex, pattern.kind);
              return (
                <button
                  key={pattern.kind}
                  {...itemProps(timbauEvent)}
                  aria-label={`${timbauEventLabel(timbauEvent)}: arrastar para ${subdivision === 32 ? "uma célula" : "um tempo"} ou selecionar como pincel`}
                  title={`${timbauEventLabel(timbauEvent)} — arraste para ${subdivision === 32 ? "uma célula" : "um tempo"} ou toque para pintar`}
                  className={`timbau-palette-item ${selectedEvent === timbauEvent ? "is-selected" : ""}`}
                >
                  <TimbauPatternIcon event={timbauEvent} className="timbau-palette-icon" />
                  <span>{pattern.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {ghost && (
        <div
          className={`timbau-drag-ghost ${ghost.event > 0 ? `timbau-sound-${TIMBAU_SOUNDS[timbauEventSoundIndex(ghost.event)].id}` : ""}`}
          style={{ left: ghost.x, top: ghost.y }}
          aria-hidden="true"
        >
          <TimbauPatternIcon event={ghost.event} className="timbau-palette-icon" />
          <span>{ghost.event === 0 ? "Borracha" : timbauEventLabel(ghost.event)}</span>
        </div>
      )}
    </div>
  );
}
