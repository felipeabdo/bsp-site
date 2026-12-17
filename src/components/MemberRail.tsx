"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import type { ComponentType, RefObject } from "react";
import { LogoMark } from "@/components/art";
import {
  BookIcon,
  ChatBubbleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CoinIcon,
  CloseIcon,
  GroupIcon,
  HomeIcon,
  ListIcon,
  LogoutIcon,
  MegaphoneIcon,
  MusicNoteIcon,
  SlidersIcon,
  TridentHaloIcon,
} from "@/components/BspIcons";

type RailSection = "visao" | "mural" | "compromissos" | "estudos" | "oficina" | "financeiro" | "diretorio";
type RailTarget = { kind: "section"; section: RailSection } | { kind: "route"; href: string };
type IconComponent = ComponentType<{ className?: string }>;
type RailItem = {
  key: string;
  label: string;
  icon: IconComponent;
  target: RailTarget;
  badge?: "unread";
};

const RAIL_STORAGE_KEY = "bsp-rail-expandido";

/** Rail lateral da área do integrante (redesign Fase 3, relatório §4.3):
 *  64px recolhido (só ícones, legenda em tooltip no hover), 216px
 *  expandido (ícone + nome). Expandir só mostra o nome — o rail nunca
 *  passa de 216px. Um clique por destino, sem submenu. No celular o
 *  mesmo rail vira gaveta (variant="drawer"), aberta pelo botão do
 *  cabeçalho. */
export default function MemberRail({
  variant,
  open = false,
  onClose,
  closeButtonRef,
}: {
  variant: "desktop" | "drawer";
  open?: boolean;
  onClose?: () => void;
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [showOficina, setShowOficina] = useState(false);
  const [showFinanceiro, setShowFinanceiro] = useState(false);
  const [hash, setHash] = useState("");

  // Preferência de expandir/recolher guardada no aparelho, como os
  // painéis do estúdio. Começa recolhido; a leitura é em efeito para
  // não divergir da renderização do servidor.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(RAIL_STORAGE_KEY) === "1") setExpanded(true);
    } catch {
      // Sem armazenamento: vale só a sessão.
    }
  }, []);

  // Selo de não lidas em Conversas (mesmo polling leve do link do
  // cabeçalho: 30 s + evento de mudança do chat).
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await fetch("/api/chat/unread", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { unread?: number };
        if (!cancelled) setUnread(typeof data.unread === "number" ? data.unread : 0);
      } catch {
        // Sem selo se a API falhar.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    window.addEventListener("bsp:chat-changed", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("bsp:chat-changed", refresh);
    };
  }, []);

  // "Financeiro" só aparece para admin (portal financeiro do bloco).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/me/admin", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { isAdmin?: boolean };
        if (!cancelled) setShowFinanceiro(data.isAdmin === true);
      } catch {
        // Sem o item Financeiro se a consulta falhar.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // "Oficina" só aparece para quem tem matrícula ou é admin.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/me/oficina", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { showOficina?: boolean };
        if (!cancelled) setShowOficina(data.showOficina === true);
      } catch {
        // Sem o item Oficina se a consulta falhar.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Seção atual da Minha área (a #hash da URL, como o painel).
  useEffect(() => {
    const read = () => setHash(window.location.hash.replace("#", ""));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [pathname]);

  function toggleExpanded() {
    setExpanded((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Sem armazenamento: vale só a sessão.
      }
      return next;
    });
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Sai mesmo se a rede falhar.
    }
    onClose?.();
    router.push("/");
    router.refresh();
  }

  function scrollPanelToTop() {
    document.getElementById("conteudo")?.scrollTo({ top: 0 });
  }

  function goSection(section: RailSection) {
    if (pathname === "/area-integrante") {
      // Atribuição nativa: dispara hashchange e o painel troca de seção.
      if (window.location.hash.replace("#", "") !== section) window.location.hash = section;
    } else {
      router.push(`/area-integrante#${section}`);
    }
    scrollPanelToTop();
    onClose?.();
  }

  const financeiroItem: RailItem = {
    key: "financeiro",
    label: "Financeiro",
    icon: CoinIcon,
    target: { kind: "section", section: "financeiro" },
  };
  const oficinaItem: RailItem = {
    key: "oficina",
    label: "Oficina",
    icon: TridentHaloIcon,
    target: { kind: "section", section: "oficina" },
  };
  const items: RailItem[] = [
    { key: "visao", label: "Minha área", icon: HomeIcon, target: { kind: "section", section: "visao" } },
    { key: "conversas", label: "Conversas", icon: ChatBubbleIcon, target: { kind: "route", href: "/conversas" }, badge: "unread" },
    { key: "estudio", label: "Estúdio", icon: MusicNoteIcon, target: { kind: "route", href: "/estudio" } },
    { key: "mural", label: "Mural", icon: MegaphoneIcon, target: { kind: "section", section: "mural" } },
    { key: "compromissos", label: "Compromissos", icon: ListIcon, target: { kind: "section", section: "compromissos" } },
    { key: "estudos", label: "Estudos", icon: BookIcon, target: { kind: "section", section: "estudos" } },
    ...(showOficina ? [oficinaItem] : []),
    ...(showFinanceiro ? [financeiroItem] : []),
    { key: "diretorio", label: "Diretório", icon: GroupIcon, target: { kind: "section", section: "diretorio" } },
    { key: "configuracoes", label: "Configurações", icon: SlidersIcon, target: { kind: "route", href: "/configuracoes" } },
  ];

  function isActive(item: RailItem) {
    if (item.target.kind === "route") {
      return pathname === item.target.href || pathname.startsWith(`${item.target.href}/`);
    }
    // Sem #hash a Minha área abre na Visão geral.
    return pathname === "/area-integrante" && (hash || "visao") === item.target.section;
  }

  function railControl(props: {
    label: string;
    icon: IconComponent;
    active?: boolean;
    badge?: string | null;
    href?: string;
    onClick?: () => void;
    ariaLabel?: string;
    ariaExpanded?: boolean;
    isExpanded: boolean;
  }) {
    const { label, icon: Icon, active, badge, href, onClick, ariaLabel, ariaExpanded, isExpanded } = props;
    const classes = `group relative flex shrink-0 items-center gap-3 rounded-full font-extrabold transition-colors ${
      isExpanded ? "h-11 w-full px-3 text-sm" : "h-11 w-11 justify-center"
    } ${active ? "bg-sol text-creme shadow-[0_8px_20px_rgba(249,131,78,0.35)]" : "text-lago-800 hover:bg-sol-100"}`;
    const content = (
      <>
        <Icon className="h-6 w-6 shrink-0" />
        {isExpanded && <span className="min-w-0 flex-1 truncate text-left">{label}</span>}
        {badge &&
          (isExpanded ? (
            <span
              className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[0.65rem] font-extrabold ${
                active ? "bg-lago text-creme" : "bg-sol text-creme"
              }`}
            >
              {badge}
            </span>
          ) : (
            <span
              className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[0.65rem] font-extrabold ring-2 ring-white ${
                active ? "bg-lago text-creme" : "bg-sol text-creme"
              }`}
            >
              {badge}
            </span>
          ))}
        {!isExpanded && (
          <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-lago px-3 py-1.5 text-xs font-extrabold text-creme opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
            {label}
          </span>
        )}
      </>
    );
    if (href) {
      return (
        <Link
          href={href}
          aria-label={ariaLabel ?? label}
          aria-current={active ? "page" : undefined}
          onClick={() => onClick?.()}
          className={classes}
        >
          {content}
        </Link>
      );
    }
    return (
      <button
        type="button"
        aria-label={ariaLabel ?? label}
        aria-current={active ? "page" : undefined}
        aria-expanded={ariaExpanded}
        onClick={() => onClick?.()}
        className={classes}
      >
        {content}
      </button>
    );
  }

  function renderItem(item: RailItem, isExpanded: boolean) {
    const badge = item.badge === "unread" && unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null;
    const ariaLabel = badge ? `${item.label}, ${badge} mensagens não lidas` : item.label;
    if (item.target.kind === "route") {
      return (
        <Fragment key={item.key}>
          {railControl({
            label: item.label,
            icon: item.icon,
            active: isActive(item),
            badge,
            href: item.target.href,
            ariaLabel,
            isExpanded,
            onClick: () => onClose?.(),
          })}
        </Fragment>
      );
    }
    // Captura local: o estreitamento de item.target não sobrevive
    // dentro do onClick (fechamento), então a seção vai para um const.
    const section = item.target.section;
    return (
      <Fragment key={item.key}>
        {railControl({
          label: item.label,
          icon: item.icon,
          active: isActive(item),
          badge,
          ariaLabel,
          isExpanded,
          onClick: () => goSection(section),
        })}
      </Fragment>
    );
  }

  if (variant === "drawer") {
    if (!open) return null;
    return (
      <>
        <div
          className="fixed inset-0 z-[60] animate-fade bg-[#0E2E3E]/50 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
        <div
          id="member-rail-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu da área do integrante"
          className="fixed inset-y-0 left-0 z-[65] flex w-[272px] max-w-[85vw] animate-fade flex-col bg-white shadow-2xl lg:hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-tinta/10 px-4 py-3">
            <span className="flex min-w-0 items-center gap-2 font-extrabold text-lago-800">
              <LogoMark className="h-8 w-8 shrink-0 text-sol" />
              <span className="truncate">Bloco Santo Pecado</span>
            </span>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Fechar menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-tinta transition hover:bg-sol-100"
            >
              <CloseIcon className="h-6 w-6" />
            </button>
          </div>
          <nav aria-label="Área do integrante" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
            {items.map((item) => renderItem(item, true))}
          </nav>
          <div className="border-t border-tinta/10 px-3 py-3">
            {railControl({ label: "Sair", icon: LogoutIcon, isExpanded: true, onClick: () => void logout() })}
          </div>
        </div>
      </>
    );
  }

  return (
    <nav
      aria-label="Área do integrante"
      className={`relative z-30 hidden shrink-0 flex-col border-r border-tinta/10 bg-white py-3 transition-[width] duration-200 ease-out lg:flex ${
        expanded ? "w-[216px]" : "w-16"
      }`}
    >
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-2.5">
        {items.map((item) => renderItem(item, expanded))}
      </div>
      <div className="mt-2 flex flex-col items-center gap-1 border-t border-tinta/10 px-2.5 pt-2">
        {railControl({
          label: expanded ? "Recolher" : "Expandir menu",
          icon: expanded ? ChevronLeftIcon : ChevronRightIcon,
          ariaLabel: expanded ? "Recolher menu lateral" : "Expandir menu lateral",
          ariaExpanded: expanded,
          isExpanded: expanded,
          onClick: toggleExpanded,
        })}
        {railControl({ label: "Sair", icon: LogoutIcon, isExpanded: expanded, onClick: () => void logout() })}
      </div>
    </nav>
  );
}
