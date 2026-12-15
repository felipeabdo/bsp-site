"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import MemberRail from "@/components/MemberRail";
import ThemeToggle from "@/components/ThemeToggle";
import { isMemberRoute } from "@/lib/member-shell";

/** App shell da área do integrante (redesign Fase 3, relatório §4.4):
 *  header fino + rail lateral + um painel por vez, cabendo em 100dvh.
 *  O conteúdo da aba rola *dentro* do painel, nunca a página.
 *  Fora da área logada, o layout é exatamente o de antes (header, main,
 *  footer). */
export default function MemberShell({
  children,
  header,
  footer,
}: {
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
}) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement | null>(null);
  const member = isMemberRoute(pathname);

  // Troca de destino dentro do shell: o <main> é o mesmo nó entre as
  // rotas, então o scroll interno precisa voltar ao topo a cada navegação.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  if (!member) {
    return (
      <>
        {header}
        <main id="conteudo">{children}</main>
        {footer}
      </>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {header}
      <div className="flex min-h-0 flex-1">
        <div className="member-shell-rail hidden shrink-0 flex-col bg-white lg:flex">
          <MemberRail variant="desktop" />
          <div className="flex shrink-0 justify-center border-r border-t border-tinta/10 bg-white py-3">
            <ThemeToggle variant="icon" />
          </div>
        </div>
        <main ref={mainRef} id="conteudo" className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
