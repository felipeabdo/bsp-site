import { BrandStarburst, LogoMark, Spiral } from "@/components/art";

/**
 * Loading do Bloco Santo Pecado, reutilizável em qualquer lugar que
 * demore: navegação entre páginas, abertura de área logada, conversas.
 *
 * Usa só os vetores oficiais do manual de identidade (nada redesenhado):
 * - tridente alado com auréola (`LogoMark`, laranja #F9834E) pulsando;
 * - espiral/onda (`Spiral`, azul-petróleo #28799F) girando devagar ao redor;
 * - selo em estrela do bloco (`BrandStarburst`) como detalhe.
 *
 * O fundo usa `bg-creme`, que no modo escuro vira o azul bem escuro
 * #0A1F2D da paleta do site — o loading funciona nos dois temas.
 * O loading aparece na hora (é o primeiro HTML da navegação) e some
 * assim que o conteúdo fica pronto; sem `prefers-reduced-motion`, a
 * animação é desligada (ver `globals.css`).
 */
export default function BspLoading({
  message = "Carregando…",
  detail,
  variant = "full",
}: {
  /** Texto principal, lido por leitor de tela. */
  message?: string;
  /** Linha pequena opcional abaixo do texto principal. */
  detail?: string;
  /** "full": ocupa a tela (navegação/página). "compact": só o símbolo, para uso dentro de um painel. */
  variant?: "full" | "compact";
}) {
  const markSize = variant === "full" ? "h-24 w-24 sm:h-28 sm:w-28" : "h-14 w-14";
  const spiralSize = variant === "full" ? "h-44 w-44 sm:h-52 sm:w-52" : "h-28 w-28";
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={message}
      className={
        variant === "full"
          ? "flex min-h-[70svh] flex-col items-center justify-center gap-7 bg-creme px-6 py-16 text-center"
          : "flex flex-col items-center justify-center gap-4 bg-transparent px-4 py-10 text-center"
      }
    >
      <div className="relative flex items-center justify-center" aria-hidden="true">
        <Spiral
          className={`${spiralSize} animate-bsp-spin text-lago/25 dark:text-lago-700/30`}
        />
        <span className="absolute inset-0 flex items-center justify-center">
          <LogoMark className={`${markSize} animate-bsp-breathe text-sol`} />
        </span>
        <BrandStarburst className="absolute -right-1 -top-1 h-7 w-7 sm:h-8 sm:w-8" />
        <BrandStarburst className="absolute -bottom-1 -left-1 h-5 w-5 sm:h-6 sm:w-6 opacity-70" />
      </div>
      <div>
        <p
          className={
            variant === "full"
              ? "font-display text-2xl text-lago sm:text-3xl"
              : "text-base font-extrabold text-lago"
          }
        >
          {message}
        </p>
        {detail ? (
          <p className="mt-2 text-sm font-semibold text-tinta/70">{detail}</p>
        ) : null}
      </div>
      <span className="sr-only">{message}</span>
    </div>
  );
}
