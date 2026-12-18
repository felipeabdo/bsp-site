"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { MissingItem } from "@/lib/id-card-export";

/**
 * Toast de cobrança de dados pendentes: aparece a cada login enquanto
 * houver algo faltando para fechar o cadastro (a mesma lista que trava
 * a exportação da carteirinha), leva para a tela de completar e nunca
 * bloqueia o uso do site. O "X" dispensa só nesta sessão — no próximo
 * login o toast volta, se ainda houver pendência. O login limpa a
 * dispensa (ver LoginForm), para o toast aparecer mesmo no mesmo
 * navegador. A checagem roda de novo a cada mudança de rota: o login
 * navega client-side (sem remontar o layout), então sem isso o efeito
 * rodava só em /entrar ainda deslogado e o toast nunca aparecia.
 *
 * O toast vive no layout raiz e NUNCA remonta na navegação client-side:
 * por isso o efeito sempre sincroniza o estado com o que a API devolve
 * — lista vazia (deslogado ou cadastro completo) LIMPA o aviso, em vez
 * de deixar o estado da sessão anterior na tela. E o logout avisa por
 * evento (notifyPendingToastLoggedOut): quando se sai sem trocar de rota
 * (ex.: Sair estando na home), o efeito nem rodaria, então o evento
 * esconde o aviso na hora.
 */
const DISMISSED_KEY = "bsp-dismiss-pending";
const LOGGED_OUT_EVENT = "bsp:logged-out";

/** Avisa o toast de que houve logout: esconde o aviso na hora, sem
 *  esperar a próxima troca de rota. Chamado pelos pontos de logout
 *  (MemberRail, Header, SettingsClient). */
export function notifyPendingToastLoggedOut() {
  try {
    window.dispatchEvent(new Event(LOGGED_OUT_EVENT));
  } catch {
    // Sem window (SSR), nada a avisar.
  }
}

export function clearPendingDismissal() {
  try {
    sessionStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Sem sessionStorage (navegação privada restrita), o toast só aparece.
  }
}

export function PendingDataToast() {
  const [missing, setMissing] = useState<MissingItem[] | null>(null);
  const pathname = usePathname();

  // Logout sem troca de rota não dispara o efeito abaixo: o evento esconde.
  useEffect(() => {
    const onLoggedOut = () => setMissing(null);
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    return () => window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
  }, []);

  useEffect(() => {
    let alive = true;
    try {
      if (sessionStorage.getItem(DISMISSED_KEY) === "1") return;
    } catch {
      // Sem sessionStorage, mostra mesmo assim.
    }
    fetch("/api/me/profile-status")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const list = (j?.missing ?? []) as MissingItem[];
        // Sempre sincroniza: lista vazia (deslogado ou cadastro completo)
        // LIMPA o aviso — antes só preenchia, e o estado da sessão
        // anterior ficava na tela depois do logout.
        setMissing(list.length > 0 ? list : null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  if (!missing) return null;
  const first = missing[0];
  const shown = missing.slice(0, 3);
  const rest = missing.length - shown.length;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg rounded-3xl bg-lago p-4 text-creme shadow-2xl ring-1 ring-creme/20 sm:bottom-6 sm:left-auto sm:right-6 sm:w-[26rem]"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl leading-tight">Falta completar seu cadastro</p>
          <p className="mt-1 text-sm text-creme/85">
            {shown.map((m) => m.label).join(" · ")}
            {rest > 0 ? ` e mais ${rest}.` : "."}
          </p>
          <Link
            href={first.href}
            className="mt-3 inline-flex rounded-full bg-sol px-5 py-2.5 text-sm font-bold text-creme transition hover:bg-sol-600"
          >
            Completar cadastro
          </Link>
        </div>
        <button
          type="button"
          aria-label="Dispensar por agora"
          onClick={() => {
            try {
              sessionStorage.setItem(DISMISSED_KEY, "1");
            } catch {
              // Sem sessionStorage, só esconde nesta tela.
            }
            setMissing(null);
          }}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-creme/15 text-lg font-bold text-creme transition hover:bg-creme/30"
        >
          ×
        </button>
      </div>
    </div>
  );
}
