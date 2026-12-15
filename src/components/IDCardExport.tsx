"use client";

import Link from "next/link";
import { cardExportMissing, type CardExportData } from "@/lib/id-card-export";

/**
 * Exporta a carteirinha em PDF no tamanho de um cartão de crédito
 * (85,6 × 53,98 mm — frente e verso, uma página cada). Só libera quando
 * todos os dados pessoais estão preenchidos corretamente e a pessoa tem
 * foto 3×4; sem isso, o botão fica travado e mostra o que falta, com
 * atalho para completar. A impressão usa o CSS de impressão do site.
 * O aviso usa caixa branca com texto escuro para ler tanto sobre o
 * fundo escuro do painel quanto sobre o fundo claro das configurações.
 */
export function IDCardExportButton({ member }: { member: CardExportData }) {
  const missing = cardExportMissing(member);
  if (missing.length > 0) {
    return (
      <div className="no-print rounded-2xl bg-white p-4 text-tinta shadow-sm ring-1 ring-tinta/10">
        <button
          type="button"
          disabled
          aria-disabled="true"
          title="Complete os dados abaixo para liberar a exportação"
          className="btn btn-sol w-full cursor-not-allowed opacity-50"
        >
          Exportar PDF (tamanho cartão)
        </button>
        <p className="mt-3 text-sm font-bold">Para exportar, falta completar:</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {missing.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="inline-block rounded-full bg-lago px-3 py-1 text-xs font-extrabold text-creme transition hover:bg-sol hover:text-creme"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <button type="button" onClick={printCard} className="btn btn-sol no-print">
      Exportar PDF (tamanho cartão)
    </button>
  );
}

/**
 * Imprime só a carteirinha no tamanho exato de um cartão de crédito.
 * O `@page` padrão do site é A4 paisagem (impressão das partes do
 * estúdio) e o Chrome não aplica o `@page card` nomeado na hora de
 * imprimir, então o tamanho do cartão é injetado aqui, só durante
 * esta impressão, e removido logo depois — a impressão das partes
 * continua em A4. O resto da página, escondido só com `visibility`,
 * continuaria ocupando espaço e gerando páginas em branco no formato
 * cartão, então também sai do fluxo durante esta impressão.
 */
function printCard() {
  const style = document.createElement("style");
  style.setAttribute("data-card-print", "");
  style.textContent =
    "@media print { @page { size: 85.6mm 53.98mm; margin: 0; } " +
    "body *:not(.print-area):not(.print-area *) { position: absolute !important; top: 0 !important; left: 0 !important; } }";
  document.head.appendChild(style);
  const cleanup = () => {
    style.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Segurança: se o afterprint não disparar, tira o estilo depois.
  window.setTimeout(cleanup, 60_000);
}
