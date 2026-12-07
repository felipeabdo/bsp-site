/**
 * Seta de voltar do Bloco Santo Pecado, redesenhada a partir da imagem
 * enviada pelo Felipe (dez/2026): ponta larga em losango apontando para a
 * esquerda e corpo reto e comprido, sem fundo e sem caixa atrás — só a forma.
 *
 * Proporções medidas na imagem original (1137x928, seta com 880x149 px):
 * ponta em x=0, vértice superior da cabeça em x≈16, junção com o corpo em
 * x≈25 e corpo até x=52, com o leve afunilamento do original preservado.
 * O corpo foi encurtado em relação à imagem (bem panorâmica) para a seta
 * caber como ícone ao lado do texto "Voltar" sem dominar o botão; a cabeça
 * em losango e o corpo reto e comprido continuam fiéis ao desenho.
 *
 * Cor pelo contexto (currentColor): azul-petróleo #28799F no modo claro e
 * laranja #F9834E no modo escuro (a cor da imagem do Felipe), via
 * `text-lago dark:text-sol`. Passe outra cor em `className` se um lugar
 * específico pedir — mas evite duplicar `text-*`/`dark:text-*` junto.
 */
export function BackArrow({ className = "h-5 w-auto" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 52 17"
      width={52}
      height={17}
      className={`shrink-0 text-lago dark:text-sol ${className}`}
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="0,8.5 16.4,0.7 24.7,4.7 52,4.4 52,12.5 24.7,12.1 16.4,16.3" />
    </svg>
  );
}

export default BackArrow;
