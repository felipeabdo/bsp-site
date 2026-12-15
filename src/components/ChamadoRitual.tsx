/**
 * O chamado — o canto do bloco como ritual, não como texto para ler.
 *
 * O canto ("Quem manda na mata é Oxóssi, no Bloco quem manda sou eu!
 * Sou eu Santo Pecado, sou eu!") é cantado em roda para concentrar
 * antes de tocar e para comemorar ao fim do show: um chama, o bloco
 * responde. Aqui ele não aparece escrito num bloco — ele acontece:
 *
 * 1. `CantoMarquee` — a faixa de transição carrega o canto como ritmo:
 *    fragmentos do chamado e da resposta rolando em tipografia gigante,
 *    como um canto que passa pela rua (o gesto do marquee, não o texto
 *    corrido). O texto completo só existe para leitor de tela.
 * 2. `ChamadoRitual` — o encerramento da História: o visitante faz o
 *    chamado tocando no selo e o bloco responde — os 8 naipes acendem
 *    no ritmo 3+3+2 do samba-reggae e a resposta irrompe em tipo gigante,
 *    seguida do lema "Eu curto bloco de rua!" e do próximo chamado na
 *    agenda. Um gesto, uma resposta, um convite para a rua.
 *
 * Sem áudio gravado do canto, sem som automático: o gesto é o clique
 * de quem visita, como quem entra na roda.
 */
"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { BrandMotto, BrandSeal, Spiral } from "@/components/art";

/* Os 8 naipes da bateria, na ordem em que respondem ao chamado:
   3 + 3 + 2 — a clave do samba-reggae. */
const NAIPES = ["Surdo 1", "Surdo 2", "Dobra", "Caixa", "Timbau", "Repinique", "Guira", "Agogô"];
const NAIPE_GROUPS = [NAIPES.slice(0, 3), NAIPES.slice(3, 6), NAIPES.slice(6)];

/* Fragmentos do canto como ritmo: chamado e resposta alternados.
   Nunca o texto corrido — só o gesto da pergunta e da resposta. */
const CHANT_FRAGMENTS = [
  "Quem manda na mata é…",
  "Oxóssi!",
  "No bloco quem manda…",
  "Sou eu!",
  "Sou eu Santo Pecado, sou eu!",
];

const FULL_CHANT =
  "Canto de concentração do Bloco Santo Pecado: “Quem manda na mata é Oxóssi, no Bloco quem manda sou eu! " +
  "Sou eu Santo Pecado, sou eu!” — cantado em roda antes de tocar e ao fim do show, para comemorar.";

/** Faixa de transição com o canto como ritmo (marquee de chamado/resposta). */
export function CantoMarquee() {
  const sequence = [...CHANT_FRAGMENTS, ...CHANT_FRAGMENTS];
  return (
    <div className="relative overflow-hidden bg-sol py-4 sm:py-5" role="presentation">
      <p className="sr-only">{FULL_CHANT}</p>
      <div className="flex w-max animate-marquee items-center gap-8 sm:gap-12" aria-hidden="true">
        {sequence.map((fragment, i) => (
          <span key={`${fragment}-${i}`} className="flex shrink-0 items-center gap-8 sm:gap-12">
            <span
              className="font-display text-2xl uppercase leading-none tracking-[0.01em] text-[#0E2E3E] sm:text-4xl"
              style={
                i % 2 === 1
                  ? { WebkitTextStroke: "1.5px #0E2E3E", color: "transparent" }
                  : undefined
              }
            >
              {fragment}
            </span>
            <Spiral className="h-7 w-7 shrink-0 text-[#0E2E3E] sm:h-9 sm:w-9" stroke={10} />
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ChamadoRitual({ nextCall }: { nextCall?: ReactNode }) {
  const [answered, setAnswered] = useState(false);

  return (
    <section
      id="chamado"
      aria-labelledby="chamado-titulo"
      className="section-pad relative scroll-mt-24 overflow-hidden bg-areia/70 py-16 sm:py-24"
    >
      <Spiral
        className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 animate-spin-slower text-sol/25"
        stroke={8}
      />
      <Spiral
        className="pointer-events-none absolute -bottom-20 -left-20 h-72 w-72 text-lago/15"
        stroke={8}
      />

      <div className="container-bsp relative mx-auto max-w-4xl text-center">
        <span className="chip bg-lago text-creme">A-05 · O chamado</span>

        {/* O chamado: uma frase gigante, inacabada — um convite, não um texto. */}
        <h2
          id="chamado-titulo"
          className="font-display mt-5 text-[clamp(2.6rem,8vw,5rem)] leading-[1.02] text-lago-800"
        >
          Quem manda na mata é<span className="text-sol-700">…</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-tinta/70 sm:text-base">
          Antes de tocar, o bloco se concentra em roda. Um chama — e o bloco responde. Faça o chamado.
        </p>

        {/* A bateria em roda, esperando. Depois do chamado, acende em 3+3+2. */}
        <ul className="mt-10 flex flex-wrap items-center justify-center gap-2" aria-label="Naipes da bateria">
          {NAIPE_GROUPS.map((group, gi) => (
            <li key={group.join("-")} className="flex items-center gap-2">
              {gi > 0 && (
                <span className="mx-1 h-1.5 w-1.5 rounded-full bg-sol" aria-hidden="true" />
              )}
              {group.map((naipe, i) => {
                const index = gi * 3 + i;
                return (
                  <span
                    key={naipe}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-extrabold uppercase tracking-[0.1em] transition-colors sm:text-xs ${
                      answered
                        ? "animate-pop border-sol bg-sol text-[#0E2E3E] shadow-[0_8px_20px_rgba(249,131,78,0.28)]"
                        : "border-tinta/20 bg-white/60 text-lago-800/60"
                    }`}
                    style={answered ? { animationDelay: `${index * 140}ms` } : undefined}
                  >
                    {naipe}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>

        {/* O gesto do visitante: tocar no selo é fazer o chamado. */}
        <button
          type="button"
          onClick={() => setAnswered((a) => !a)}
          aria-expanded={answered}
          aria-controls="resposta-bloco"
          className="group mx-auto mt-10 flex cursor-pointer flex-col items-center gap-3"
        >
          <span
            className={`relative grid h-28 w-28 place-items-center rounded-full bg-white shadow-md ring-2 ring-sol/60 transition-transform duration-200 group-hover:scale-105 group-active:scale-95 sm:h-32 sm:w-32 ${
              answered ? "" : "animate-pulse-ring"
            }`}
          >
            <BrandSeal className="h-20 w-20 sm:h-24 sm:w-24" />
            <Spiral
              className="absolute -right-2 -top-2 h-8 w-8 animate-spin-slower text-sol"
              stroke={10}
            />
          </span>
          <span className="text-sm font-extrabold uppercase tracking-[0.14em] text-sol-700">
            {answered ? "Chamar de novo" : "Chamar o bloco"}
          </span>
        </button>

        {/* A resposta: o bloco responde com o próprio nome, em tipo gigante. */}
        <div id="resposta-bloco" aria-live="polite" className="min-h-[4rem]">
          {answered ? (
            <div className="mt-10">
              <p
                className="animate-rise font-display text-[clamp(2rem,6vw,3.8rem)] leading-[1.05] text-sol-700"
                style={{ animationDelay: "100ms" }}
              >
                Sou eu Santo Pecado,
              </p>
              <p
                className="animate-rise font-display text-[clamp(2.8rem,10vw,5.5rem)] leading-[1.02] text-lago-800"
                style={{ animationDelay: "400ms" }}
              >
                sou eu!
              </p>

              <div className="animate-pop mt-8" style={{ animationDelay: "800ms" }}>
                <BrandMotto className="mx-auto h-20 w-auto sm:h-24" />
              </div>

              {nextCall ? (
                <div className="animate-fade mt-8" style={{ animationDelay: "1000ms" }}>
                  {nextCall}
                </div>
              ) : null}

              <p
                className="animate-fade mx-auto mt-6 max-w-md text-sm leading-relaxed text-tinta/70"
                style={{ animationDelay: "1100ms" }}
              >
                É assim antes de cada show: na concentração, um chama e todos respondem. O próximo chamado é
                na rua.
              </p>
              <div
                className="animate-fade mt-6 flex flex-wrap items-center justify-center gap-3"
                style={{ animationDelay: "1200ms" }}
              >
                <Link href="/#agenda" className="btn btn-sol btn-lg">
                  Ver a agenda
                </Link>
                <Link href="/cadastro" className="btn btn-ghost btn-lg text-lago-800">
                  Quero tocar no bloco
                </Link>
              </div>
            </div>
          ) : (
            <p className="mt-10 text-xs font-semibold uppercase tracking-[0.14em] text-tinta/45">
              O bloco está em roda, esperando o chamado.
            </p>
          )}
        </div>

        <p className="sr-only">{FULL_CHANT}</p>
      </div>
    </section>
  );
}
