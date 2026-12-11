"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon } from "@/components/BspIcons";

export type StudioDestination = "composition" | "public" | "private";

export const STUDIO_DESTINATIONS: {
  value: StudioDestination;
  label: string;
  shortLabel: string;
  description: string;
  actionLabel: string;
  titleLabel: string;
}[] = [
  {
    value: "composition",
    label: "Compor música inteira",
    shortLabel: "Compor",
    description: "Partitura completa salva na sua conta.",
    actionLabel: "Salvar composição",
    titleLabel: "Nome da composição",
  },
  {
    value: "public",
    label: "Instrumentos públicos · exemplo",
    shortLabel: "Públicos",
    description: "Exemplo que aparece para todo mundo.",
    actionLabel: "Publicar exemplo",
    titleLabel: "Nome do exemplo",
  },
  {
    value: "private",
    label: "Enviar estudo privado",
    shortLabel: "Estudo privado",
    description: "Estudo só para as pessoas escolhidas.",
    actionLabel: "Enviar estudo privado",
    titleLabel: "Nome do estudo",
  },
];

export function studioDestinationMeta(destination: StudioDestination) {
  return STUDIO_DESTINATIONS.find((item) => item.value === destination) ?? STUDIO_DESTINATIONS[0];
}

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);
  return ref;
}

/** Destino do compositor: substitui as antigas abas dos três modos. */
export function StudioDestinationSelect({ value, onChange, canUseAdminDestinations }: {
  value: StudioDestination;
  onChange: (destination: StudioDestination) => void;
  canUseAdminDestinations: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const meta = studioDestinationMeta(value);
  const options = STUDIO_DESTINATIONS.filter((item) => canUseAdminDestinations || item.value === "composition");

  if (!canUseAdminDestinations) {
    return <span className="inline-flex min-h-11 items-center rounded-full bg-creme/15 px-4 py-2 text-sm font-extrabold text-creme" aria-label={`Destino: ${meta.label}`}>
      Destino · {meta.label}
    </span>;
  }

  return <div ref={ref} className="studio-menu-wrap">
    <button
      type="button"
      className="btn btn-creme studio-destination-button"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={`Destino: ${meta.label}. Trocar destino`}
      onClick={() => setOpen((current) => !current)}
    >
      <span className="min-w-0 text-left">
        <span className="block text-[10px] font-black uppercase tracking-[0.12em] opacity-60">Destino</span>
        <span className="block truncate">{meta.label}</span>
      </span>
      <ChevronDownIcon className="ml-2 h-4 w-4 shrink-0" />
    </button>
    {open && <div className="studio-menu-panel studio-destination-panel" role="listbox" aria-label="Escolher destino do compositor">
      {options.map((option) => <button
        key={option.value}
        type="button"
        role="option"
        aria-selected={option.value === value}
        className={`studio-menu-option ${option.value === value ? "studio-menu-option-selected" : ""}`}
        onClick={() => { onChange(option.value); setOpen(false); }}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">{option.label}</span>
          <span className="mt-0.5 block text-xs font-semibold opacity-70">{option.description}</span>
        </span>
        {option.value === value && <CheckIcon className="h-5 w-5 shrink-0" />}
      </button>)}
    </div>}
  </div>;
}

/** Menu azul agrupado: controles secundários ficam guardados até abrir. */
export function StudioMenu({ label, children, align = "left" }: {
  label: string;
  children: ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return <div ref={ref} className="studio-menu-wrap">
    <button
      type="button"
      className="btn btn-creme studio-menu-button"
      aria-haspopup="true"
      aria-expanded={open}
      onClick={() => setOpen((current) => !current)}
    >
      {label}<ChevronDownIcon className="ml-1.5 h-4 w-4" />
    </button>
    {open && <div
      className={`studio-menu-panel ${align === "right" ? "studio-menu-panel-right" : ""}`}
      aria-label={`Menu ${label}`}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("[data-studio-menu-close]")) setOpen(false);
      }}
    >
      {children}
    </div>}
  </div>;
}

const PANELS_KEY = "bsp:studio-panels:v1";

/** Painéis laterais recolhíveis, com a preferência guardada no aparelho. */
export function useStudioPanels() {
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let nextLeft = !window.matchMedia("(max-width: 639.98px)").matches;
    let nextRight = nextLeft;
    try {
      const saved = JSON.parse(window.localStorage.getItem(PANELS_KEY) ?? "null") as { left?: unknown; right?: unknown } | null;
      if (typeof saved?.left === "boolean") nextLeft = saved.left;
      if (typeof saved?.right === "boolean") nextRight = saved.right;
    } catch { /* preferência é opcional */ }
    setLeftOpen(nextLeft);
    setRightOpen(nextRight);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(PANELS_KEY, JSON.stringify({ left: leftOpen, right: rightOpen })); } catch { /* sem persistência, sem quebrar */ }
  }, [leftOpen, rightOpen, ready]);

  return {
    leftOpen,
    rightOpen,
    toggleLeft: () => setLeftOpen((current) => !current),
    toggleRight: () => setRightOpen((current) => !current),
    openRight: () => setRightOpen(true),
  };
}
