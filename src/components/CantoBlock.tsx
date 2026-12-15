/**
 * Canto do bloco — encerramento da História.
 *
 * "Quem manda na mata é Oxóssi, no Bloco quem manda sou eu!
 *  Sou eu Santo Pecado, sou eu!"
 *
 * Cantado em roda, para concentrar antes de tocar ou comemorar ao fim
 * do show. Aqui ele aparece verso a verso, em pergunta e resposta —
 * como é cantado: um chama, o bloco responde. Não há áudio gravado do
 * canto, então não há botão de play nem som automático: o gesto é o
 * texto aparecendo na ordem do canto, só com o clique de quem lê.
 */
"use client";

import { useState } from "react";
import { Spiral } from "@/components/art";

const LINES = [
  "Quem manda na mata é Oxóssi,",
  "no Bloco quem manda sou eu!",
  "Sou eu Santo Pecado, sou eu!",
];

// Sem áudio gravado do canto: o rótulo é "Chamar", não "Ouvir".
const NEXT_LABEL = ["Chamar o bloco", "Responder", "Responder de novo"];

export default function CantoBlock() {
  const [step, setStep] = useState(0);

  return (
    <section className="relative isolate overflow-hidden bg-[#0E2E3E] py-16 text-creme sm:py-24" aria-labelledby="canto-titulo">
      <Spiral className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 text-sol/15" stroke={8} />
      <Spiral className="pointer-events-none absolute -bottom-28 -right-20 h-96 w-96 text-creme/10" stroke={8} />
      <div className="container-bsp relative mx-auto max-w-3xl text-center">
        <span className="chip bg-creme text-sol-700">Canto do bloco</span>
        <h2 id="canto-titulo" className="display-section mt-5">
          Antes de tocar, a gente se concentra. Depois do show, comemora.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-creme/85">
          O canto é cantado junto, na roda — um chama, o bloco responde. Aqui ele aparece verso a verso, na ordem em que é
          cantado.
        </p>

        <div className="mt-10 min-h-[9rem] sm:min-h-[11rem]" aria-live="polite">
          {LINES.slice(0, step).map((line, i) => (
            <p
              key={line}
              className={`animate-rise font-display leading-[1.15] ${
                i === 2 ? "mt-3 text-[clamp(1.9rem,5.5vw,3.4rem)] text-sol" : "text-[clamp(1.6rem,4.5vw,2.6rem)] text-creme"
              } ${i === 1 ? "mt-2 pl-6 sm:pl-16" : ""}`}
            >
              {line}
            </p>
          ))}
          {step === 0 && (
            <p className="pt-6 text-sm font-semibold text-creme/60">Toque no botão para começar o canto.</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setStep((s) => (s >= LINES.length ? 0 : s + 1))}
          className="btn btn-sol btn-lg mt-6"
        >
          {step >= LINES.length ? "Cantar de novo" : NEXT_LABEL[step]}
        </button>
      </div>
    </section>
  );
}
