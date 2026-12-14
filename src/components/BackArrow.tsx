/**
 * Seta de voltar do Bloco Santo Pecado, redesenhada a partir da imagem
 * enviada pelo Felipe (dez/2026): ponta larga em losango apontando para a
 * esquerda e corpo reto e comprido, sem fundo e sem caixa atrás — só a forma.
 *
 * Tamanho fixo de propósito: 17x11 px, 2/3 do tamanho anterior (26x17),
 * a pedido do Felipe em dez/2026 ("menos larga e menos grossa"). A forma
 * é exatamente a mesma — o viewBox e o polígono não mudaram, só o tamanho
 * de renderização. O tamanho é travado por `style` (vence qualquer classe
 * de altura ou largura passada por quem usa o componente); o alvo de toque
 * do botão continua com 44 px.
 *
 * Cor pelo contexto (currentColor): azul-petróleo #28799F no modo claro e
 * laranja #F9834E no modo escuro (a cor da imagem do Felipe), via
 * `text-lago dark:text-sol`. Passe outra cor em `color` se um lugar
 * específico pedir (ex.: branca #FFFFFF sobre o fundo azul do modal de
 * integrante) — `color` usa style inline e vence as classes padrão.
 */
export function BackArrow({ className = "", color }: { className?: string; color?: string }) {
  return (
    <svg
      viewBox="0 0 26 17"
      width={17}
      height={11}
      style={{ width: 17, height: 11, ...(color ? { color } : {}) }}
      className={`shrink-0 text-lago dark:text-sol ${className}`}
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="0,8.5 8.5,0.7 13,4.7 26,4.4 26,12.5 13,12.1 8.5,16.3" />
    </svg>
  );
}

export default BackArrow;
