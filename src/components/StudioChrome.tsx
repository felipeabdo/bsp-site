"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, CompassIcon } from "@/components/BspIcons";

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
    return <span className="studio-top-btn studio-top-btn-static" aria-label={`Destino: ${meta.label}`} title={`Destino: ${meta.label}`}>
      <CompassIcon className="h-5 w-5" />
      <span className="studio-top-btn-label">{meta.shortLabel}</span>
    </span>;
  }

  return <div ref={ref} className="studio-menu-wrap">
    <button
      type="button"
      className="studio-top-btn"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={`Destino: ${meta.label}. Trocar destino`}
      title={`Destino: ${meta.label}`}
      onClick={() => setOpen((current) => !current)}
    >
      <span className="relative">
        <CompassIcon className="h-5 w-5" />
        <ChevronDownIcon className="absolute -right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 opacity-70" />
      </span>
      <span className="studio-top-btn-label">{meta.shortLabel}</span>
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

/** Menu azul agrupado: ícone com nome pequeno; os controles
 *  secundários ficam guardados até abrir. */
export function StudioMenu({ label, icon, children, align = "left" }: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return <div ref={ref} className="studio-menu-wrap">
    <button
      type="button"
      className="studio-top-btn"
      aria-haspopup="true"
      aria-expanded={open}
      title={`Menu ${label}`}
      onClick={() => setOpen((current) => !current)}
    >
      <span className="relative">
        {icon}
        <ChevronDownIcon className="absolute -right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 opacity-70" />
      </span>
      <span className="studio-top-btn-label">{label}</span>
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

/** Painel aberto em cada lado do estúdio (layout deitado, referência
 *  Flat.io adaptada): esquerda = ferramentas de escrita e som; direita =
 *  ações de arquivo e detalhes. */
export type StudioLeftPanel = "notas" | "simbolos" | "instrumentos" | "audio";
export type StudioRightPanel = "exportar" | "detalhes";

/** Painéis laterais retráteis do estúdio, com a preferência guardada no
 *  aparelho. No celular (toque + até 1024px) os dois nascem recolhidos;
 *  no desktop o da esquerda nasce aberto em Notas e o da direita
 *  recolhido — a pauta manda, as barras só aparecem quando chamadas. */
export function useStudioPanels() {
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [leftPanel, setLeftPanel] = useState<StudioLeftPanel>("notas");
  const [rightPanel, setRightPanel] = useState<StudioRightPanel | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const phone = window.matchMedia("(max-width: 1023.98px) and (pointer: coarse)").matches;
    let nextLeft = !phone;
    let nextRight = false;
    let nextLeftPanel: StudioLeftPanel = "notas";
    let nextRightPanel: StudioRightPanel | null = null;
    try {
      const saved = JSON.parse(window.localStorage.getItem(PANELS_KEY) ?? "null") as { left?: unknown; right?: unknown; leftPanel?: unknown; rightPanel?: unknown } | null;
      if (typeof saved?.left === "boolean") nextLeft = saved.left;
      if (typeof saved?.right === "boolean") nextRight = saved.right;
      if (saved?.leftPanel === "notas" || saved?.leftPanel === "simbolos" || saved?.leftPanel === "instrumentos" || saved?.leftPanel === "audio") nextLeftPanel = saved.leftPanel;
      if (saved?.rightPanel === "exportar" || saved?.rightPanel === "detalhes") nextRightPanel = saved.rightPanel;
      else if (nextRight && nextRightPanel === null) nextRightPanel = "detalhes";
    } catch { /* preferência é opcional */ }
    setLeftOpen(nextLeft);
    setRightOpen(nextRight);
    setLeftPanel(nextLeftPanel);
    setRightPanel(nextRightPanel);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(PANELS_KEY, JSON.stringify({ left: leftOpen, right: rightOpen, leftPanel, rightPanel })); } catch { /* sem persistência, sem quebrar */ }
  }, [leftOpen, rightOpen, leftPanel, rightPanel, ready]);

  return {
    leftOpen,
    rightOpen,
    leftPanel,
    rightPanel,
    setLeftOpen,
    setRightOpen,
    setLeftPanel,
    setRightPanel,
    toggleLeft: () => setLeftOpen((current) => !current),
    toggleRight: () => setRightOpen((current) => !current),
    openRight: () => setRightOpen(true),
  };
}

const MAXIMIZED_KEY = "bsp:studio-maximized:v1";

/** Tela cheia do estúdio (Fase 2 do redesign, relatório §4.6): guardada
 *  na sessão, não na URL, para não poluir o link. Decisão conservadora:
 *  no modo maximizado a navbar some por completo (só o overlay com o
 *  botão de restaurar) — pendente de confirmação do Felipe. */
export function useStudioMaximized() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    try { setMaximized(window.sessionStorage.getItem(MAXIMIZED_KEY) === "1"); } catch { /* sessão é opcional */ }
  }, []);

  const toggleMaximized = () => setMaximized((current) => {
    const next = !current;
    try { window.sessionStorage.setItem(MAXIMIZED_KEY, next ? "1" : "0"); } catch { /* sessão é opcional */ }
    return next;
  });

  return { maximized, toggleMaximized };
}

const ROTATE_DISMISS_KEY = "bsp:studio-rotate-dismissed:v1";

// A lib DOM deste projeto não tipa ScreenOrientation.lock/unlock
// (API de orientação de tela, nem todo navegador tem).
type ScreenOrientationWithLock = ScreenOrientation & {
  lock?: (orientation: "landscape") => Promise<void>;
  unlock?: () => void;
};
function studioScreenOrientation(): ScreenOrientationWithLock | undefined {
  return typeof window === "undefined" ? undefined : window.screen?.orientation as ScreenOrientationWithLock | undefined;
}

/** Estúdio no celular: sempre deitado (rodada 2, frente 6).
 *  Detecta aparelho de toque pequeno em retrato e mostra a tela de
 *  "vire o celular". O travamento em paisagem depende do aparelho e
 *  do navegador (a API de orientação de tela nem sempre deixa travar
 *  fora de tela cheia); quando ela recusa, o usuário vira na mão e a
 *  tela some sozinha ao girar. "Continuar em retrato" dispensa a tela
 *  só nesta sessão. No desktop (sem toque) nunca aparece. */
export function useStudioLandscape() {
  const [isPhone, setIsPhone] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [lockFailed, setLockFailed] = useState(false);
  const lockSupported = typeof studioScreenOrientation()?.lock === "function";

  useEffect(() => {
    // "Aparelho de toque" usa a mesma régua da barra mínima do celular
    // (até 1024px + toque): o celular deitado tem 780–915px de largura
    // e não pode ficar de fora — com 768px o convite de tela cheia e o
    // gate sumiam justo em paisagem, onde mais fazem falta.
    const phoneQuery = window.matchMedia("(max-width: 1023.98px) and (pointer: coarse)");
    const portraitQuery = window.matchMedia("(orientation: portrait)");
    const update = () => {
      setIsPhone(phoneQuery.matches);
      setIsPortrait(portraitQuery.matches);
    };
    update();
    phoneQuery.addEventListener("change", update);
    portraitQuery.addEventListener("change", update);
    try { setDismissed(window.sessionStorage.getItem(ROTATE_DISMISS_KEY) === "1"); } catch { /* sessão é opcional */ }
    return () => {
      phoneQuery.removeEventListener("change", update);
      portraitQuery.removeEventListener("change", update);
    };
  }, []);

  // Desfaz o travamento ao sair do estúdio.
  useEffect(() => () => {
    try { studioScreenOrientation()?.unlock?.(); } catch { /* sem travamento, sem quebrar */ }
  }, []);

  const dismiss = () => {
    setDismissed(true);
    try { window.sessionStorage.setItem(ROTATE_DISMISS_KEY, "1"); } catch { /* sessão é opcional */ }
  };

  const tryLockLandscape = async () => {
    try {
      await studioScreenOrientation()?.lock?.("landscape");
      setLockFailed(false);
    } catch {
      setLockFailed(true);
    }
  };

  return {
    isPhone,
    isPortrait,
    showRotateGate: isPhone && isPortrait && !dismissed,
    dismiss,
    tryLockLandscape,
    lockSupported,
    lockFailed,
  };
}

const FULLSCREEN_INVITE_DISMISSED_KEY = "bsp:studio-fullscreen-invite-dismissed:v1";

// A lib DOM deste projeto não tipa a opção navigationUI do
// requestFullscreen (nem todo navegador a aceita).
type FullscreenElementWithOptions = HTMLElement & {
  requestFullscreen?: (options?: { navigationUI?: "auto" | "hide" | "show" }) => Promise<void>;
  webkitRequestFullscreen?: () => Promise<void>;
};

/** Tela cheia de verdade no estúdio (celular em paisagem).
 *  Entra em fullscreen no elemento do estúdio — header do site, rail
 *  e faixa "Você está em" ficam fora dele e somem sozinhos — com
 *  `navigationUI: 'hide'` (esconde a barra de navegação do Android
 *  no Chrome) e trava a orientação em paisagem (o lock só vale
 *  depois do fullscreen). A entrada exige gesto do usuário (o
 *  requestFullscreen recusa sem gesto); sem gesto não dá para
 *  forçar — nesse caso o estúdio mostra o convite "Tela cheia".
 *  A saída por qualquer caminho (gesto do sistema, botão voltar,
 *  botão de sair) dispara `fullscreenchange`, que destrava a
 *  orientação e devolve o site ao normal. No iPhone não há
 *  fullscreen em elemento genérico: `fullscreenSupported` é false
 *  e o estúdio usa o overlay maximizado de antes. */
export function useStudioFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [lockFailed, setLockFailed] = useState(false);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  useEffect(() => {
    setFullscreenSupported(
      typeof (document.documentElement as FullscreenElementWithOptions).requestFullscreen === "function"
    );
    try { setInviteDismissed(window.sessionStorage.getItem(FULLSCREEN_INVITE_DISMISSED_KEY) === "1"); } catch { /* sessão é opcional */ }
    const onChange = () => {
      const active = document.fullscreenElement != null;
      setIsFullscreen(active);
      if (!active) {
        // Saída por qualquer caminho: destrava a orientação para o
        // site voltar ao normal.
        try { studioScreenOrientation()?.unlock?.(); } catch { /* sem travamento, sem quebrar */ }
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Desfaz tudo ao sair do estúdio.
  useEffect(() => () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
    } catch { /* já fora da tela cheia */ }
    try { studioScreenOrientation()?.unlock?.(); } catch { /* sem travamento, sem quebrar */ }
  }, []);

  const dismissInvite = () => {
    setInviteDismissed(true);
    try { window.sessionStorage.setItem(FULLSCREEN_INVITE_DISMISSED_KEY, "1"); } catch { /* sessão é opcional */ }
  };

  const enterFullscreen = async (element: HTMLElement | null) => {
    if (!element) return false;
    try {
      const el = element as FullscreenElementWithOptions;
      if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen({ navigationUI: "hide" });
      } else if (typeof el.webkitRequestFullscreen === "function") {
        await el.webkitRequestFullscreen();
      } else {
        return false;
      }
      // O travamento só vale dentro da tela cheia (Chrome).
      try {
        await studioScreenOrientation()?.lock?.("landscape");
        setLockFailed(false);
      } catch {
        setLockFailed(true);
      }
      dismissInvite();
      return true;
    } catch {
      return false;
    }
  };

  const exitFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* já fora da tela cheia */ }
  };

  const toggleFullscreen = async (element: HTMLElement | null) => {
    if (document.fullscreenElement) await exitFullscreen();
    else await enterFullscreen(element);
  };

  return { isFullscreen, fullscreenSupported, lockFailed, inviteDismissed, dismissInvite, enterFullscreen, exitFullscreen, toggleFullscreen };
}

/** Tela de "vire o celular": cobre o estúdio no celular em retrato
 *  (z-85, acima do overlay maximizado e das gavetas). */
export function StudioRotateGate({ onDismiss, onTryLock, lockSupported, lockFailed, fullscreenSupported }: {
  onDismiss: () => void;
  onTryLock: () => void;
  lockSupported: boolean;
  lockFailed: boolean;
  fullscreenSupported: boolean;
}) {
  return <div role="dialog" aria-modal="true" aria-label="Vire o celular para usar o estúdio" className="fixed inset-0 z-[85] flex items-center justify-center bg-lago p-6 text-creme">
    <div className="w-full max-w-sm text-center">
      <svg viewBox="0 0 64 64" className="mx-auto h-16 w-16 text-creme" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="24" y="6" width="16" height="28" rx="3" transform="rotate(90 32 20)" />
        <path d="M52 40a18 18 0 1 1-4.6-11.6" />
        <path d="M51.5 24.5 47.4 28.6 51.8 32.4" />
      </svg>
      <h2 className="font-display mt-4 text-3xl leading-tight">Vire o celular</h2>
      <p className="mt-2 text-sm leading-relaxed text-creme/85">
        O estúdio foi feito para usar deitado: com o aparelho em paisagem, a pauta (ou as batidas) ocupa a tela toda e só o play fica à vista.
      </p>
      {/* Com tela cheia suportada o botão entra em fullscreen e trava
          em paisagem (o lock só vale dentro da tela cheia); sem ela,
          cai no travamento direto de antes. */}
      {(lockSupported || fullscreenSupported) && <button type="button" onClick={onTryLock} className="btn btn-sol mt-5 w-full">Travar em paisagem</button>}
      {lockFailed && <p role="status" className="mt-3 rounded-2xl bg-sol-100 p-3 text-sm font-bold text-sol-700">Não deu para travar a tela neste aparelho — vire o celular na mão.</p>}
      <button type="button" onClick={onDismiss} className="mt-3 w-full rounded-full px-4 py-3 text-sm font-extrabold text-creme/90 underline">Continuar em retrato</button>
      <p className="mt-1 text-xs leading-relaxed text-creme/60">Dá para continuar em retrato, mas a pauta fica apertada.</p>
    </div>
  </div>;
}
