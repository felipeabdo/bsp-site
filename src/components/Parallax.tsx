/**
 * Parallax comedido — só herói da home e História (relatório §4.5).
 *
 * Move o filho com `transform` apenas (nunca reflow), com velocidade
 * própria por camada. Respeita `prefers-reduced-motion`: nesse caso não
 * há movimento nenhum. O cálculo usa rAF e só roda enquanto o elemento
 * está perto da viewport.
 */
"use client";

import { useEffect, useRef, type ReactNode } from "react";

export default function Parallax({
  speed = 0.08,
  className = "",
  children,
}: {
  /** Fração do deslocamento do centro da viewport: 0,08 ≈ 8% — sutil. */
  speed?: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let ticking = false;
    const update = () => {
      ticking = false;
      const rect = el.getBoundingClientRect();
      // Só calcula quando há chance de estar visível.
      if (rect.bottom < -200 || rect.top > window.innerHeight + 200) return;
      const offset = rect.top + rect.height / 2 - window.innerHeight / 2;
      el.style.transform = `translate3d(0, ${(offset * speed).toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [speed]);

  return (
    <div ref={ref} className={`will-change-transform ${className}`}>
      {children}
    </div>
  );
}
