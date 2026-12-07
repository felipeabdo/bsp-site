/**
 * Seta de voltar do Bloco Santo Pecado, redesenhada a partir da imagem
 * enviada pelo Felipe (dez/2026): ponta larga em losango apontando para a
 * esquerda e corpo reto e comprido, sem fundo e sem caixa atrás — só a forma.
 *
 * Tamanho fixo de propósito: 26x17 px, do tamanho de um emoji de seta
 * (mais ou menos a altura do texto ao lado). A primeira versão tinha o
 * corpo bem comprido (52x17) e, a 20 px de altura, ficava com ~61 px de
 * largura — gigante ao lado do "Voltar", como o Felipe mostrou no print.
 * Aqui o corpo foi encurtado e a cabeça em losango mantida, então a seta
 * continua fiel ao desenho mas ocupa só ~26 px de largura. O tamanho é
 * travado por `style` (vence qualquer classe de altura ou largura
 * passada por quem usa o componente); o alvo de toque do botão
 * continua com 44 px.
 *
 * Cor pelo contexto (currentColor): azul-petróleo #28799F no modo claro e
 * laranja #F9834E no modo escuro (a cor da imagem do Felipe), via
 * `text-lago dark:text-sol`. Passe outra cor em `className` se um lugar
 * específico pedir — mas evite duplicar `text-*`/`dark:text-*` junto.
 */
export function BackArrow({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 26 17"
      width={26}
      height={17}
      style={{ width: 26, height: 17 }}
      className={`shrink-0 text-lago dark:text-sol ${className}`}
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="0,8.5 8.5,0.7 13,4.7 26,4.4 26,12.5 13,12.1 8.5,16.3" />
    </svg>
  );
}

export default BackArrow;
