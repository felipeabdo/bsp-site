"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "claro" | "escuro" | "sistema";

const STORAGE_KEY = "bsp-theme";
const CHANGE_EVENT = "bsp:theme-changed";

const CHOICES: ThemeChoice[] = ["claro", "escuro", "sistema"];

const LABELS: Record<ThemeChoice, string> = {
  claro: "Claro",
  escuro: "Escuro",
  sistema: "Sistema",
};

function prefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readChoice(): ThemeChoice {
  if (typeof window === "undefined") return "sistema";
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === "claro" || stored === "escuro" || stored === "sistema") return stored;
  return "sistema";
}

/** Aplica a escolha ao <html>: classe .dark, color-scheme e cor do navegador. */
export function applyTheme(choice: ThemeChoice): void {
  if (typeof document === "undefined") return;
  const dark = choice === "escuro" || (choice === "sistema" && prefersDark());
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0A1F2D" : "#F9834E");
}

export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>("sistema");

  useEffect(() => {
    const sync = () => setChoice(readChoice());
    sync();
    applyTheme(readChoice());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMedia = () => {
      if (readChoice() === "sistema") applyTheme("sistema");
    };
    media.addEventListener("change", onMedia);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
      media.removeEventListener("change", onMedia);
    };
  }, []);

  const set = useCallback((next: ThemeChoice) => {
    window.localStorage.setItem(STORAGE_KEY, next);
    applyTheme(next);
    setChoice(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [choice, set];
}

function ThemeIcon({ choice }: { choice: ThemeChoice }) {
  if (choice === "escuro") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
      </svg>
    );
  }
  if (choice === "claro") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 18v3" />
      <path d="M12 8.5a2.5 2.5 0 0 0-2.5 2.5c0 1.5 1 2.5 2.5 2.5" />
    </svg>
  );
}

/**
 * Seletor de tema do site.
 * - variant="icon": botão redondo (cabeçalho); o toque alterna Claro → Escuro → Sistema.
 * - variant="segmented": três opções lado a lado (menu mobile).
 * A escolha fica em localStorage ("bsp-theme"); sem escolha, segue o sistema.
 */
export default function ThemeToggle({
  variant = "icon",
  className = "",
}: {
  variant?: "icon" | "segmented";
  className?: string;
}) {
  const [choice, setChoice] = useThemeChoice();

  if (variant === "segmented") {
    return (
      <div className={`theme-segmented ${className}`} role="group" aria-label="Tema do site">
        {CHOICES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={choice === option}
            onClick={() => setChoice(option)}
          >
            {LABELS[option]}
          </button>
        ))}
      </div>
    );
  }

  const next = CHOICES[(CHOICES.indexOf(choice) + 1) % CHOICES.length];
  return (
    <button
      type="button"
      className={`theme-toggle-icon ${className}`}
      aria-label={`Tema atual: ${LABELS[choice].toLowerCase()}. Toque para mudar para ${LABELS[next].toLowerCase()}.`}
      title={`Tema: ${LABELS[choice]} — toque para ${LABELS[next].toLowerCase()}`}
      onClick={() => setChoice(next)}
    >
      <ThemeIcon choice={choice} />
    </button>
  );
}
