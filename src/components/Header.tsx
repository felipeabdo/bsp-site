"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { notifyPendingToastLoggedOut } from "@/components/PendingDataToast";
import { useEffect, useRef, useState } from "react";
import { LogoMark, Spiral, Wordmark } from "@/components/art";
import NotificationBell from "@/components/NotificationBell";
import ThemeToggle from "@/components/ThemeToggle";
import MemberRail from "@/components/MemberRail";
import { isMemberRoute } from "@/lib/member-shell";
import { MemberImage } from "@/components/silhouettes";
import { NAV, SITE } from "@/lib/site";
import {
  fetchChatUnread,
  getConversationsSnapshotAgeMs,
  getUnreadTotal,
  isTabVisible,
  subscribeUnreadTotal,
} from "@/lib/chat-poll";

export type HeaderUser = {
  memberId: string;
  firstName: string;
  stageName: string | null;
  instrument: string | null;
  silhouette: string;
  hasBody: boolean;
  hasPortrait: boolean;
  photoVersion: number;
  bodyPhotoType: string;
} | null;

export default function Header({ user }: { user: HeaderUser }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (open) {
      wasOpenRef.current = true;
      closeRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      openerRef.current?.focus({ preventScroll: true });
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // Ao navegar, fecha o menu e o submenu do integrante.
  useEffect(() => {
    setOpen(false);
    setMenu(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setMenu(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) setOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  // Na área do integrante o site vira app shell (Fase 3): o rail lateral
  // assume a navegação e o cabeçalho fica fino, sem pílulas nem dropdown.
  const memberMode = Boolean(user) && isMemberRoute(pathname);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    notifyPendingToastLoggedOut();
    setMenu(false);
    setOpen(false);
    router.push("/");
    router.refresh();
  }

  const name = user ? user.stageName?.split(" ")[0] || user.firstName : "";
  const currentPageLabel = (() => {
    if (pathname.startsWith("/area-integrante")) return "Minha área";
    if (pathname.startsWith("/conversas")) return "Conversas";
    if (pathname.startsWith("/notificacoes")) return "Notificações";
    if (pathname.startsWith("/configuracoes")) return "Configurações";
    if (pathname.startsWith("/estudio")) return "Estúdio";
    if (pathname.startsWith("/eventos/leitor")) return "Leitor de eventos";
    if (pathname === "/entrar") return "Acesso";
    if (pathname === "/cadastro") return "Cadastro";
    if (pathname.startsWith("/verificar/")) return "Verificação";
    if (pathname.startsWith("/q/")) return "Carteirinha";
    const activeItem = NAV.find((item) => isActive(item.href));
    if (!activeItem) return "Bloco Santo Pecado";
    if (activeItem.href === "/inspiracoes") return "Inspirações";
    if (activeItem.href === "/oficina") return "Oficina";
    return activeItem.label;
  })();

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b-2 border-transparent transition-all ${
          scrolled ? "border-[#0E2E3E] bg-creme/92 shadow-[0_6px_30px_-12px_rgba(14,46,62,0.28)] backdrop-blur-md" : "bg-creme"
        }`}
      >
        <div className="header-bar container-bsp flex min-w-0 h-[4.5rem] items-center justify-between gap-2 px-3 sm:h-20 sm:gap-4 sm:px-8">
          <Link href="/" className="group flex shrink-0 items-center gap-2 sm:gap-3" aria-label={`${SITE.name} — início`}>
            <LogoMark className="header-logo-mark h-11 w-11 text-sol transition-transform duration-300 group-hover:scale-105" />
            <Wordmark className="header-logo-wordmark h-12 w-[78px] text-lago sm:h-14 sm:w-[92px]" />
          </Link>

          <div className="mobile-current-page min-[1024px]:hidden" aria-label={`Página atual: ${currentPageLabel}`}>
            <span className="mobile-current-page__dot" aria-hidden="true" />
            <span key={pathname} className="mobile-current-page__label">{currentPageLabel}</span>
          </div>

          <nav className="header-nav hidden min-w-0 flex-1 items-center justify-center gap-1 min-[1024px]:flex" aria-label="Principal">
            {user && !memberMode ? (
              <>
                <Link href="/area-integrante" aria-current={isActive("/area-integrante") ? "page" : undefined} className="header-nav-link relative shrink-0 whitespace-nowrap rounded-full bg-lago font-extrabold text-creme">
                  Área do Integrante
                </Link>
                <Link href="/estudio" aria-current={isActive("/estudio") ? "page" : undefined} className="header-nav-link relative shrink-0 whitespace-nowrap rounded-full bg-sol font-extrabold text-creme">
                  Estúdio
                </Link>
                <ChatNavLink active={isActive("/conversas")} />
              </>
            ) : !user ? (
              NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`header-nav-link relative shrink-0 whitespace-nowrap rounded-full font-extrabold transition-colors ${
                    isActive(item.href) ? "bg-lago text-creme" : "text-tinta hover:bg-sol-100 hover:text-sol-700"
                  }`}
                >
                  {item.label}
                </Link>
              ))
            ) : null}
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Na área do integrante o ícone fica sempre visível: no celular
                a gaveta do rail não tem seletor de tema e o menu mobile com
                o segmentado só existe fora da área logada. */}
            <span className={memberMode ? "inline-flex" : "hidden min-[640px]:inline-flex"}><ThemeToggle variant="icon" /></span>
            {user && <NotificationBell />}
            {user ? (
              memberMode ? (
                <Link
                  href="/configuracoes?aba=perfil"
                  className="header-user-trigger rounded-full border border-[#0E2E3E]/10 bg-white font-extrabold shadow-[0_8px_20px_rgba(14,46,62,0.12)] transition hover:-translate-y-0.5"
                  aria-label="Configurações"
                >
                  <span className="header-user-avatar relative overflow-hidden rounded-full border border-[#0E2E3E]/15 bg-lago-100">
                    <MemberImage member={user} kind="portrait" bust className="block h-full w-full" />
                  </span>
                  <span className="header-user-name hidden text-sm min-[768px]:block">{name}</span>
                </Link>
              ) : (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenu((v) => !v)}
                  className="header-user-trigger rounded-full border border-[#0E2E3E]/10 bg-white font-extrabold shadow-[0_8px_20px_rgba(14,46,62,0.12)] transition hover:-translate-y-0.5"
                  aria-haspopup="menu"
                  aria-expanded={menu}
                >
                  <span className="header-user-avatar relative overflow-hidden rounded-full border border-[#0E2E3E]/15 bg-lago-100">
                    <MemberImage member={user} kind="portrait" bust className="block h-full w-full" />
                  </span>
                  <span className="header-user-name hidden text-sm min-[768px]:block">{name}</span>
                </button>
                {menu && (
                  <div
                    role="menu"
                    className="header-user-menu absolute right-0 mt-3 w-64 animate-fade overflow-hidden rounded-3xl border border-[#0E2E3E]/10 bg-white p-2 shadow-[0_16px_40px_rgba(14,46,62,0.12)]"
                  >
                    <div className="mb-1 rounded-2xl bg-lago px-4 py-3 text-creme">
                      <p className="text-xs uppercase tracking-widest opacity-80">Integrante</p>
                      <p className="font-display text-2xl">{user.memberId}</p>
                    </div>
                    <MenuLink href="/conversas" label="Conversas" />
                    <MenuLink href="/notificacoes" label="Notificações" />
                    <MenuLink href="/estudio" label="Estúdio musical" />
                    <MenuLink href="/configuracoes?aba=perfil" label="Configurações" />
                    <MenuLink href="/configuracoes?aba=fotos" label="Minhas fotos" />
                    <MenuLink href="/configuracoes?aba=carteirinha" label="Minha carteirinha" />
                    <button
                      onClick={logout}
                      className="w-full rounded-2xl px-4 py-2.5 text-left text-sm font-extrabold text-sol-700 hover:bg-sol-100"
                    >
                      Sair
                    </button>
                  </div>
                )}
              </div>
              )
            ) : (
              <Link href="/entrar" className="header-entry-btn hidden shrink-0 whitespace-nowrap min-[1024px]:inline-flex" aria-label="Área do Integrante">
                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[1.15em] w-[1.15em]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
                </svg>
                Área do Integrante
              </Link>
            )}

            <button
              ref={openerRef}
              onClick={() => setOpen(true)}
              className="header-burger min-[1024px]:hidden"
              aria-label="Abrir menu"
              aria-expanded={open}
              aria-controls={memberMode ? "member-rail-drawer" : "mobile-navigation-menu"}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h10" />
              </svg>
            </button>
          </div>
        </div>

        {/* No celular a pill da fileira principal não cabe entre logo, sino,
            avatar e menu; a página atual vira uma faixa própria abaixo do
            header, com o nome inteiro legível. */}
        <div className="mobile-page-strip" aria-label={`Página atual: ${currentPageLabel}`}>
          <span className="mobile-page-strip__dot" aria-hidden="true" />
          <span className="mobile-page-strip__prefix">Você está em</span>
          <strong key={pathname} className="mobile-page-strip__label">{currentPageLabel}</strong>
        </div>
      </header>

      {memberMode ? (
        <MemberRail variant="drawer" open={open} onClose={() => setOpen(false)} closeButtonRef={closeRef} />
      ) : (
        <>
          {/* Menu mobile de tela cheia, com abertura circular inspirada na referência. */}
      <div
        id="mobile-navigation-menu"
        className={`mobile-menu-panel fixed inset-0 z-50 overflow-y-auto bg-lago text-creme min-[1024px]:hidden ${open ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-label="Menu principal"
      >
        <Spiral className="pointer-events-none absolute -right-24 top-24 h-[28rem] w-[28rem] animate-spin-slower text-sol/20" stroke={7} />
        <Spiral className="pointer-events-none absolute -bottom-28 -left-24 h-80 w-80 animate-spin-slow text-creme/15" stroke={9} />

        <div className="relative flex min-h-full flex-col px-6 pb-8 pt-4 sm:px-10">
          <div className="flex h-[4.5rem] items-center justify-between sm:h-20">
            <Link href="/" className="flex items-center gap-3" aria-label="Bloco Santo Pecado — início" onClick={() => setOpen(false)}>
              <LogoMark className="h-11 w-11 text-sol" />
              <Wordmark className="h-12 w-[78px] text-creme sm:h-14 sm:w-[92px]" />
            </Link>
            <button
              ref={closeRef}
              onClick={() => setOpen(false)}
              className="mobile-menu-close"
              aria-label="Fechar menu"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <ul className="my-7 flex flex-1 flex-col justify-center px-0 sm:my-10">
            {(user
              ? [
                  { href: "/area-integrante", label: "Área do Integrante" },
                  { href: "/conversas", label: "Conversas" },
                  { href: "/notificacoes", label: "Notificações" },
                  { href: "/estudio", label: "Estúdio musical" },
                ]
              : NAV
            ).map((item, i) => (
              <li
                key={item.href}
                style={{ transitionDelay: open ? `${250 + i * 60}ms` : "0ms" }}
                className="mobile-menu-item overflow-hidden border-b border-creme/20"
              >
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`mobile-menu-link flex items-center justify-between py-3 ${isActive(item.href) ? "text-sol" : "text-creme"}`}
                >
                  <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="relative mb-5">
            <p className="mb-2 text-center text-xs font-extrabold uppercase tracking-[0.14em] text-creme/70">Tema do site</p>
            <ThemeToggle variant="segmented" />
          </div>

          <div className="mobile-menu-footer flex flex-col gap-3 sm:flex-row">
            {user ? (
              <button onClick={logout} className="mobile-menu-action mobile-menu-action--ghost flex-1">
                Sair
              </button>
            ) : (
              <Link href="/entrar" className="mobile-menu-action mobile-menu-action--cream flex-1" onClick={() => setOpen(false)}>
                Área do Integrante
              </Link>
            )}
          </div>
        </div>
      </div>
        </>
      )}
    </>
  );
}

function MenuLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} role="menuitem" className="block rounded-2xl px-4 py-2.5 text-sm font-extrabold hover:bg-sol-100">
      {label}
    </Link>
  );
}

/** Link "Conversas" com contador de mensagens não lidas (polling leve). */
function ChatNavLink({ active }: { active: boolean }) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // O selo deriva da lista de conversas (o ChatPopups busca sempre que
    // há sessão): zero requisição extra. Sem lista ainda, uma busca única.
    // Rede: se a lista ficar velha (popups parados, rede fora), uma busca
    // avulsa recupera o selo — no uso normal, isto nunca dispara.
    const initial = getUnreadTotal();
    if (initial !== null) {
      setUnread(initial);
    } else {
      void fetchChatUnread().then((count) => {
        if (!cancelled && count !== null) setUnread(count);
      });
    }
    const unsubscribe = subscribeUnreadTotal((total) => {
      if (!cancelled) setUnread(total);
    });
    const timer = window.setInterval(() => {
      if (cancelled || !isTabVisible()) return;
      if (getConversationsSnapshotAgeMs() > 120000) {
        void fetchChatUnread().then((count) => {
          if (!cancelled && count !== null) setUnread(count);
        });
      }
    }, 120000);
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, []);

  return (
    <Link
      href="/conversas"
      aria-current={active ? "page" : undefined}
      aria-label={unread > 0 ? `Conversas, ${unread} mensagens não lidas` : "Conversas"}
      className={`header-nav-link relative shrink-0 whitespace-nowrap rounded-full font-extrabold transition-colors ${
        active ? "bg-lago text-creme" : "text-tinta hover:bg-sol-100 hover:text-sol-700"
      }`}
    >
      Conversas
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-creme bg-sol px-1 text-[0.65rem] font-extrabold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
