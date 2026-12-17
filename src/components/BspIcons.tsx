/**
 * Ícones do Bloco Santo Pecado (manual BSP 2026).
 *
 * Um só lugar para os ícones de botão do site, no mesmo traço dos ícones
 * já feitos para as abas de mídia (ChatPanel: câmera com espiral, play
 * laranja, tridente com auréola, folha com onda) e da seta de voltar
 * (BackArrow): traço arredondado, `currentColor` (o ícone herda a cor do
 * texto do botão e acompanha o modo claro/escuro sozinho), e um único
 * detalhe fixo em laranja #F9834E — o acento oficial nos dois temas.
 * Azul-petróleo #28799F e creme #F9F9EA entram pela cor do botão, nunca
 * fixos no ícone. O logotipo não foi redesenhado: o tridente aqui é a
 * versão simplificada já usada nas abas, e a estrela é a do manual.
 *
 * Regra de legibilidade: tudo foi conferido em 16–20 px (tamanho real
 * dos botões). Quando o desenho ficaria confuso nesse tamanho, o ícone
 * é o desenho simples no traço do bloco, sem símbolo forçado — o
 * significado vem do desenho + do texto/`aria-label` do botão.
 *
 * Uso: `import { MicIcon } from "@/components/BspIcons";` e
 * `<MicIcon className="h-6 w-6" />`. O tamanho vem sempre do
 * `className` de quem usa; sem ele o SVG fica em 24 px.
 */

type IconProps = {
  className?: string;
};

function Base({
  className = "",
  strokeWidth = 2.2,
  children,
}: IconProps & { strokeWidth?: number; children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Microfone de gravar áudio: cápsula, arco, haste e base; o ponto
 *  laranja é o "gravando" (mesma ideia do ponto do flash da câmera). */
export function MicIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v2.5" />
      <path d="M8.5 20.5h7" />
      <circle cx="18.5" cy="4.5" r="1.4" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Gravador de vídeo: câmera com a lente à direita e o ponto laranja
 *  de REC no meio do corpo. Não é o play (que significa "assistir"). */
export function VideoRecordIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="2.5" y="7" width="12.5" height="10" rx="3" />
      <path d="M15.5 10.8 20.5 8.2v7.6l-5-2.6Z" />
      <circle cx="8.5" cy="12" r="1.7" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Câmera de foto/vídeo: igual ao ícone da aba de mídia (lente em
 *  espiral/onda do manual, ponto laranja do flash). */
export function CameraIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M4 8.5h2.2l1.4-2.3a1 1 0 0 1 .9-.5h7a1 1 0 0 1 .9.5l1.4 2.3H20a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5Z" />
      <path d="M12.00 13.00 L12.13 12.93 L12.28 12.89 L12.46 12.90 L12.65 12.96 L12.83 13.07 L12.98 13.24 L13.10 13.45 L13.17 13.71 L13.18 13.99 L13.11 14.28 L12.98 14.57 L12.77 14.83 L12.49 15.04 L12.15 15.20 L11.77 15.28 L11.36 15.26 L10.94 15.16 L10.55 14.95 L10.20 14.65 L9.91 14.26 L9.71 13.80 L9.61 13.29 L9.63 12.75 L9.78 12.22 L10.04 11.71 L10.43 11.26 L10.92 10.89 L11.49 10.63 L12.13 10.51 L12.80 10.52 L13.46 10.69 L14.09 11.01 L14.65 11.47 L15.11 12.05 L15.43 12.74 L15.60 13.50" />
      <circle cx="18.4" cy="11" r="1.2" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Vídeo para assistir: moldura arredondada como as pílulas do site e
 *  o play em laranja. Igual ao ícone da aba de mídia. */
export function VideoIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="2.5" y="6" width="19" height="12" rx="3.5" />
      <path
        d="M10.2 9.8v4.4c0 .8.9 1.3 1.6.9l3.8-2.2c.6-.4.6-1.4 0-1.8l-3.8-2.2c-.7-.4-1.6.1-1.6.9Z"
        fill="#F9834E"
        stroke="none"
      />
    </Base>
  );
}

/** Tridente alado do bloco, simplificado: igual ao ícone da aba de
 *  figurinhas, com a auréola em laranja. */
export function TridentIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <ellipse cx="12" cy="4" rx="3.6" ry="1.1" stroke="#F9834E" />
      <path d="M7.5 7.8v2.7c0 1.9 2 3 4.5 3s4.5-1.1 4.5-3V7.8" />
      <path d="M12 6.8V20.5" />
      <path d="M7.2 12.4C5.2 11.8 3.8 10.6 3.3 8.6" />
      <path d="M16.8 12.4c2-.6 3.4-1.8 3.9-3.8" />
    </Base>
  );
}

/** Tridente com auréola do símbolo oficial do bloco — vetor REAL do
 *  manual BSP 2026 (`public/brand/vectors/symbol-winged-trident-mask.svg`):
 *  os caminhos do tridente e da auréola foram copiados sem redesenho
 *  (mesmos `d` e `transform` do arquivo). As asas foram omitidas: em
 *  24 px elas virariam ruído e o tridente ficaria ilegível — o recorte
 *  (viewBox 245 164 105 210) cobre só tridente + auréola, conferido
 *  pelas caixas dos caminhos (auréola x 247–348 y 167–188; tridente
 *  x 254–341 y 194–372). Cores pedidas pelo Felipe: tridente laranja
 *  #F9834E, auréola azul-petróleo #28799F no claro e #8ACBDF no escuro
 *  (o azul cheio some sobre o fundo #0A1F2D). Quando o item está ativo
 *  (pílula laranja `bg-sol` do rail), o tridente vira creme e a
 *  auréola lago profundo, para o ícone não sumir no laranja — em hex
 *  fixo, não nos tokens `creme`/`lago-800`: no modo escuro os tokens
 *  viram (#0A1F2D e #8ACBDF) e o tridente sumiria no laranja. */
export function TridentHaloIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="245 164 105 210" className={className} aria-hidden="true">
      <g transform="matrix(1,0,0,-1,297.6401,169.2384)">
        <path
          d="M0 0C18.834 0 34.103-3.486 34.103-7.785 34.103-12.085 18.834-15.57 0-15.57-18.834-15.57-34.102-12.085-34.102-7.785-34.102-3.486-18.834 0 0 0M0-18.264C27.809-18.264 50.352-13.572 50.352-7.785 50.352-1.998 27.809 2.693 0 2.693-27.809 2.693-50.352-1.998-50.352-7.785-50.352-13.572-27.809-18.264 0-18.264"
          className="fill-lago group-[.bg-sol]:fill-[#14506E] dark:fill-[#8ACBDF]"
        />
      </g>
      <g transform="matrix(1,0,0,-1,304.2517,270.54176)">
        <path
          d="M0 0C3.875 .03 7.483 .12 10.241 .174 19.858 .366 24.937 1.333 28.729 4.81 31.261 7.13 34.071 10.625 34.484 19.664 34.821 27.038 34.516 51.431 34.486 53.727 34.485 53.846 34.5 53.959 34.533 54.074L36.903 62.486C36.994 62.811 36.95 63.159 36.78 63.45L31.45 72.581C30.97 73.403 29.781 73.403 29.301 72.581L23.971 63.45C23.801 63.159 23.757 62.811 23.848 62.486L26.221 54.065C26.251 53.956 26.267 53.849 26.267 53.735 26.274 49.687 26.267 25.169 26.267 19.822 26.267 8.55 17.115 7.285 12.007 7.285 8.313 7.285 4.045 7.255-.194 7.229-.874 7.225-1.431 7.767-1.445 8.446L-2.499 57.576C-2.502 57.7-2.486 57.823-2.452 57.942L-.085 66.301C.007 66.626-.037 66.975-.208 67.267L-5.537 76.397C-6.017 77.22-7.206 77.22-7.686 76.397L-13.015 67.267C-13.186 66.975-13.23 66.626-13.138 66.301L-10.771 57.942C-10.737 57.823-10.721 57.7-10.724 57.576L-11.778 8.446C-11.793 7.767-12.349 7.225-13.029 7.229-17.268 7.255-21.536 7.285-25.23 7.285-30.338 7.285-39.49 8.55-39.49 19.822-39.49 25.169-39.498 49.687-39.491 53.735-39.49 53.849-39.475 53.956-39.444 54.065L-37.071 62.486C-36.98 62.811-37.024 63.159-37.194 63.45L-42.524 72.581C-43.004 73.403-44.193 73.403-44.673 72.581L-50.003 63.45C-50.173 63.159-50.218 62.811-50.126 62.486L-47.756 54.074C-47.724 53.959-47.708 53.846-47.709 53.727-47.739 51.431-48.044 27.038-47.707 19.664-47.294 10.625-44.484 7.13-41.952 4.81-38.16 1.333-33.082 .366-23.464 .174-20.706 .12-17.098 .03-13.223 0-12.528-.005-11.971-.576-11.986-1.271L-14.105-100.057C-14.12-100.754-13.559-101.328-12.862-101.328H-.362C.336-101.328 .897-100.754 .882-100.057L-1.237-1.271C-1.252-.576-.695-.005 0 0"
          className="fill-sol group-[.bg-sol]:fill-[#F9F9EA]"
        />
      </g>
    </svg>
  );
}

/** Mais / adicionar / novo. Traço mais grosso (2.6) para o sinal
 *  continuar legível em 16 px. */
export function PlusIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M12 5v14M5 12h14" />
    </Base>
  );
}

/** Moeda: círculo com cifrão — aba Financeiro do portal. Mesmo traço
 *  do PlusIcon; o cifrão é o detalhe em laranja do manual. */
export function CoinIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 9.2c0-1.1-1.3-1.9-3-1.9s-3 .8-3 1.9c0 2.6 6 1.3 6 3.9 0 1.1-1.3 1.9-3 1.9s-3-.8-3-1.9" stroke="#F9834E" />
      <path d="M12 6.5v11" stroke="#F9834E" />
    </Base>
  );
}

/** Menos / excluir um pedaço. Mesmo traço do PlusIcon. */
export function MinusIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M5 12h14" />
    </Base>
  );
}

/** Rosto sorrindo do seletor de emojis: o sorriso é a onda laranja. */
export function SmileIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="9" cy="10" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="1.15" fill="currentColor" stroke="none" />
      <path d="M8.3 14.3c1.1 1.7 2.3 2.5 3.7 2.5s2.6-.8 3.7-2.5" stroke="#F9834E" />
    </Base>
  );
}

/** Fechar (X). Traço 2.8, igual aos X em SVG que já existiam no site. */
export function CloseIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.8}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Base>
  );
}

/** Maximizar: setas diagonais para fora (tela cheia do estúdio). */
export function ExpandIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.4}>
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </Base>
  );
}

/** Setas de navegação (ocorrência anterior/próxima, mover parte). */
export function ChevronUpIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M6 14.5l6-6 6 6" />
    </Base>
  );
}

export function ChevronDownIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M6 9.5l6 6 6-6" />
    </Base>
  );
}

/** Setas de navegação (mês anterior/próximo, galeria, abrir grupo). */
export function ChevronLeftIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M14.5 6l-6 6 6 6" />
    </Base>
  );
}

export function ChevronRightIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M9.5 6l6 6-6 6" />
    </Base>
  );
}

/** Seta para a direita, no mesmo desenho da seta de voltar (BackArrow)
 *  espelhada: ponta larga em losango, corpo reto. Usada nos botões e
 *  links "Conhecer… →", "Continuar →" etc. */
export function ArrowRightIcon({ className = "" }: IconProps) {
  return (
    <svg
      viewBox="0 0 26 17"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="26,8.5 17.5,0.7 13,4.7 0,4.4 0,12.5 13,12.1 17.5,16.3" />
    </svg>
  );
}

/** Seta diagonal para cima e para a direita ("Ver álbum ↗"). */
export function ArrowUpRightIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M7 17 17 7M9 7h8v8" />
    </Base>
  );
}

/** Play (ouvir / assistir): triângulo preenchido, igual ao play
 *  laranja das abas de mídia, mas na cor do botão (branco sobre o
 *  laranja do player de áudio, por exemplo). */
export function PlayIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M9 7.5v9c0 .8.9 1.3 1.6.9l7-4.5c.6-.4.6-1.4 0-1.8l-7-4.5c-.7-.4-1.6.1-1.6.9Z" />
    </svg>
  );
}

/** Pausar: duas barras preenchidas. */
export function PauseIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <rect x="8" y="7" width="2.8" height="10" rx="1.4" />
      <rect x="13.2" y="7" width="2.8" height="10" rx="1.4" />
    </svg>
  );
}

/** Parar: quadrado arredondado preenchido. */
export function StopIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <rect x="7.5" y="7.5" width="9" height="9" rx="2" />
    </svg>
  );
}

/** Estrela do manual (a mesma do selo "Minhas figurinhas"): com
 *  `filled`, laranja cheia; sem, só o contorno na cor do texto. */
export function StarIcon({
  className = "",
  filled = false,
}: IconProps & { filled?: boolean }) {
  const points =
    "12,0.5 14.8,8.2 23,8.5 16.4,13.4 18.8,21.3 12,16.7 5.2,21.3 7.6,13.4 1.1,8.5 9.2,8.2";
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? "#F9834E" : "none"}
      stroke={filled ? "#F9834E" : "currentColor"}
      strokeWidth={filled ? 1.5 : 1.8}
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points={points} />
    </svg>
  );
}

/** Brilho de 4 pontas ("Base pronta"): estrela grande na cor do texto
 *  (o botão é laranja, então ela fica creme sobre laranja) + um brilho
 *  menor em laranja. */
export function SparkleIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M12 3l1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9L12 3Z"
        fill="currentColor"
      />
      <path
        d="M18.5 15.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z"
        fill="#F9834E"
      />
    </svg>
  );
}

/** Cadeado: criptografia, backup. O furo da fechadura é laranja. */
export function LockIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M9 11V8a3 3 0 0 1 6 0v3" />
      <rect x="5" y="11" width="14" height="9.5" rx="2.5" />
      <circle cx="12" cy="15.8" r="1.3" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Cadeado aberto: identidade ainda não criada. */
export function UnlockIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M9 11V8a3 3 0 0 1 5.9-1.2" />
      <rect x="5" y="11" width="14" height="9.5" rx="2.5" />
      <circle cx="12" cy="15.8" r="1.3" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Atenção: triângulo com "!", o ponto em laranja. */
export function WarningIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M12 4.5 21 19.5H3L12 4.5Z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.3" r="1.1" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Sino de notificações: o sino que já existia, com o badalo em
 *  laranja cheia (o selo de "não lidas" continua sendo o número sobre
 *  o botão, fora do ícone). */
export function BellIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" />
      <circle cx="12" cy="19" r="1.6" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Lápis: criar figurinha / desenhar. A ponta é laranja. */
export function PencilIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M16.8 3.8a2.4 2.4 0 0 1 3.4 3.4L8.5 18.9 3 20.5l1.6-5.5L16.8 3.8Z" />
      <path d="M14.7 6.8l2.4 2.4" />
      <polygon points="3,20.5 6.9,18.4 5.3,16.6" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Enviar para cima (importar, enviar backup): a bandeja é laranja e
 *  a seta fica na cor do texto — no botão laranja de "Importar" a seta
 *  branca continua visível, e no botão claro a bandeja dá o acento. */
export function UploadIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path
        d="M4 15v4.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V15"
        stroke="#F9834E"
      />
      <path d="M12 15.5V4M6.8 9.2 12 4l5.2 5.2" />
    </Base>
  );
}

/** Baixar (baixar backup, restaurar): bandeja laranja, seta na cor
 *  do texto. */
export function DownloadIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path
        d="M4 15v4.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V15"
        stroke="#F9834E"
      />
      <path d="M12 4v11.5M6.8 10.8 12 16l5.2-5.2" />
    </Base>
  );
}

/** Sincronizar / recarregar: seta circular, com a ponta laranja. */
export function RefreshIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20.2 3.2v5h-5" stroke="#F9834E" />
    </Base>
  );
}

/** Nota musical (estudo / arranjo): colcheia com a cabeça laranja. */
/** Ligadura: o arco que liga duas notas, no mesmo traço da pauta.
 *  Sem detalhe laranja de propósito: em 16 px o arco sozinho já se
 *  lê, como no desenho de grupo. */
export function TieIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M3.5 15.5C7 8.5 17 8.5 20.5 15.5" />
    </Base>
  );
}

/** Colcheia de uma cor só (`currentColor`): a cor vem de quem usa o
 *  ícone, sempre contrastando com o fundo. Regra do bloco: sobre fundo
 *  laranja a nota é azul (`text-lago`) e sobre fundo azul é laranja
 *  (`text-sol`). Antes a bolinha era laranja fixa e sumia sobre fundo
 *  laranja; depois a bandeirinha laranja sumia do mesmo jeito. */
export function MusicNoteIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="7.5" cy="18" r="2.3" fill="currentColor" stroke="none" />
      <path d="M9.8 18V6.2" />
      <path d="M9.8 6.2c3 .6 5 2.2 5.4 5" />
    </Base>
  );
}

/** Surdo: tambor cilindrico com a pele em cima. Desenho simples no
 *  traco do bloco — corpo em `currentColor`, aro da pele em laranja
 *  #F9834E (o acento oficial, como a aureola do tridente). Em 20 px
 *  le como tambor: a elipse da pele + o corpo com o aro do meio. */
export function SurdoIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <ellipse cx="12" cy="6.5" rx="7.5" ry="2.6" stroke="#F9834E" />
      <path d="M4.5 6.5V17" />
      <path d="M19.5 6.5V17" />
      <path d="M4.5 13h15" />
      <path d="M4.5 17c0 1.8 3.4 2.8 7.5 2.8s7.5-1 7.5-2.8" />
    </Base>
  );
}

/** Grupo: duas pessoas. Sem detalhe laranja de propósito: sobre o
 *  círculo azul-petróleo do avatar do grupo, o desenho de uma cor só
 *  é o que se lê em 20 px. */
export function GroupIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="16.8" cy="8.6" r="2.7" />
      <path d="M13.5 19.5c.3-3 1.8-4.6 3.3-4.6s3 1.6 3.3 4.6" />
      <circle cx="9" cy="8.5" r="3.4" />
      <path d="M3.8 19.5a5.2 5.2 0 0 1 10.4 0" />
    </Base>
  );
}

/** Balão de conversa (notificação de mensagem): a onda laranja do
 *  manual dentro do balão. */
export function ChatBubbleIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M7 4h10a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4h-6.5L6 20.5V17H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z" />
      <path
        d="M7.5 11c.8-.9 1.6.9 2.4 0s1.6.9 2.4 0 1.6.9 2.4 0 1.6.9 2.4 0"
        stroke="#F9834E"
      />
    </Base>
  );
}

/** Megafone (aviso da administração): as ondas sonoras em laranja. */
export function MegaphoneIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M3 10.5v3h3l7 4.5v-12L6 10.5H3Z" />
      <path d="M8 14.2v3a1.5 1.5 0 0 0 3 0v-2.6" />
      <path d="M16 9.2a4.2 4.2 0 0 1 0 5.6" stroke="#F9834E" />
      <path d="M18.8 6.8a7.5 7.5 0 0 1 0 10.4" stroke="#F9834E" />
    </Base>
  );
}

/** Mixer: dois trilhos com os botões laranja. */
export function SlidersIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M7 4v16M17 4v16" />
      <circle cx="7" cy="9" r="2.3" fill="#F9834E" stroke="none" />
      <circle cx="17" cy="15" r="2.3" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Desfazer: seta curva para a esquerda, ponta laranja. */
export function UndoIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M4.5 11H14a5.5 5.5 0 0 1 0 11h-2.5" />
      <path d="M9 6.5 4.5 11 9 15.5" stroke="#F9834E" />
    </Base>
  );
}

/** Refazer: seta curva para a direita, ponta laranja. */
export function RedoIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M19.5 11H10a5.5 5.5 0 0 0 0 11h2.5" />
      <path d="M15 6.5l4.5 4.5L15 15.5" stroke="#F9834E" />
    </Base>
  );
}

/** Apagar (borracha do criador de figurinhas): o traço diagonal
 *  laranja é a faixa da borracha. */
export function EraserIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" stroke="#F9834E" />
    </Base>
  );
}

/** Pincel restaurar: cabo no traço do bloco e ponta laranja. */
export function BrushIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M3 21l9.5-9.5" />
      <path d="M12 12l6-6c2 .5 3.5 2 4 4l-6 6-4-4Z" fill="#F9834E" stroke="none" />
      <path d="M10.5 13.5l3-3" />
    </Base>
  );
}

/** Selecionar elemento: seta de cursor preenchida. Em 20 px a mão
 *  apontando vira um borrão; a seta diz "selecionar" sem ambiguidade. */
export function CursorIcon({ className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M6 3.5 19 11.5l-6.8 1.6L9 19.5 6 3.5Z" />
    </svg>
  );
}

/** Celular / outro aparelho (figurinhas esperando para sincronizar). */
export function PhoneIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </Base>
  );
}

/** Nuvem com seta: backup no Google Drive (sobe / desce). */
export function CloudUploadIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M7 19a4.2 4.2 0 0 1-.4-8.4 5.6 5.6 0 0 1 10.9-1.3A3.9 3.9 0 0 1 17.5 19H7Z" />
      <path d="M12 14.5v-5M9.2 11.5 12 8.8l2.8 2.7" stroke="#F9834E" />
    </Base>
  );
}

export function CloudDownloadIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M7 19a4.2 4.2 0 0 1-.4-8.4 5.6 5.6 0 0 1 10.9-1.3A3.9 3.9 0 0 1 17.5 19H7Z" />
      <path d="M12 9.5v5M9.2 12.5 12 15.2l2.8-2.7" stroke="#F9834E" />
    </Base>
  );
}

/** Certo / marcado (chip selecionado, "Copiado!", sincronizado). */
export function CheckIcon({ className = "" }: IconProps) {
  return (
    <Base className={className} strokeWidth={2.6}>
      <path d="M4.5 12.5l5 5L19.5 7" />
    </Base>
  );
}

/** Compartilhar a tela: monitor arredondado com uma seta laranja
 *  subindo para fora dele (a tela vai para os outros participantes). */
export function ScreenShareIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="2.5" y="4" width="19" height="12.5" rx="3" />
      <path d="M12 14.5v-6" stroke="#F9834E" />
      <path d="M9.5 10.5 12 8l2.5 2.5" stroke="#F9834E" />
    </Base>
  );
}

/** Levantar a mão: palma com os dedos para cima (pedir para falar).
 *  O ponto laranja é o acento do bloco, como no microfone e na câmera. */
export function HandIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M8.5 12.5V7a1.5 1.5 0 0 1 3 0v5.5" />
      <path d="M11.5 11.5V5.5a1.5 1.5 0 0 1 3 0v6" />
      <path d="M14.5 11.5V7.5a1.5 1.5 0 0 1 3 0v5.5" />
      <path d="M17.5 13V10a1.5 1.5 0 0 1 3 0v4.5" />
      <path d="M8.5 12.5v5.5a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-4" />
      <circle cx="19" cy="4.6" r="1.3" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Pessoa de frente: cabeça e ombros, sem detalhe laranja para não
 *  confundir o desenho nesse tamanho. Aba Perfil. */
export function PersonIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5 20c.8-3.2 3.4-5 7-5s6.2 1.8 7 5" />
    </Base>
  );
}

/** Carteirinha: cartão com foto e linhas de texto; a primeira linha é
 *  laranja, o acento do bloco. Aba Carteirinha. */
export function IdCardIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="8.2" cy="11" r="1.8" />
      <path d="M5.4 16.2c.5-1.6 1.5-2.4 2.8-2.4s2.3.8 2.8 2.4" />
      <path d="M14.5 10.5h4" stroke="#F9834E" />
      <path d="M14.5 13.5h4" />
      <path d="M14.5 16h2.5" />
    </Base>
  );
}

/** Livro aberto: páginas e lombada laranja. Aba Meus estudos. */
export function BookIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M12 6.5C10 5 7.5 4.5 4 4.5v13.5c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.5c-3.5 0-6 .5-8 2Z" />
      <path d="M12 6.5v13.5" stroke="#F9834E" />
    </Base>
  );
}

/** Casinha do início do estúdio: telhado e paredes no traço do
 *  bloco, porta em arco laranja (o acento oficial). */
export function HomeIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6.5 9.5V20h11V9.5" />
      <path d="M10 20v-5a2 2 0 0 1 4 0v5" stroke="#F9834E" />
    </Base>
  );
}

/** Pasta do menu Arquivo: aba e corpo, fecho laranja. */
export function FolderIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M3.5 6.5a2 2 0 0 1 2-2h4l2.2 2.6h6.8a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2Z" />
      <path d="M3.5 10h17" stroke="#F9834E" />
    </Base>
  );
}

/** Lista dos Detalhes: três linhas com pontos, o do meio laranja. */
export function ListIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.8" cy="6" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="4.8" cy="12" r="1.3" fill="#F9834E" stroke="none" />
      <circle cx="4.8" cy="18" r="1.3" fill="currentColor" stroke="none" />
    </Base>
  );
}

/** Salvar: disquete simples, janela laranja. */
export function SaveIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M5 3.5h11L20.5 8v11a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z" />
      <path d="M8 3.5V9h7V3.5" />
      <rect x="8" y="14" width="8" height="6.5" stroke="#F9834E" />
    </Base>
  );
}

/** Bússola do destino: círculo e agulha com ponta laranja. */
export function CompassIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5Z" />
      <circle cx="12" cy="12" r="1.2" fill="#F9834E" stroke="none" />
    </Base>
  );
}

/** Metrônomo do BPM: corpo trapezoidal e pêndulo com peso laranja. */
export function MetronomeIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M9.5 3.5h5l2.5 17h-10Z" />
      <path d="M12 17.5 16.5 7" />
      <circle cx="15.6" cy="9.2" r="1.7" fill="#F9834E" stroke="none" />
      <path d="M8.8 13.5h6.4" />
    </Base>
  );
}

export default MicIcon;

/** Instagram: moldura arredondada, lente e ponto — traço do bloco. */
export function InstagramIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" />
    </Base>
  );
}

/** WhatsApp: balão de conversa com o telefone dentro. */
export function WhatsAppIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5Z" />
      <g transform="translate(7.4,7.4) scale(0.38)" fill="currentColor" stroke="none">
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      </g>
    </Base>
  );
}

/** YouTube: moldura com o triângulo de play. */
export function YoutubeIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="2.5" y="5" width="19" height="14" rx="4" />
      <path d="M10.2 9.3v5.4l4.8-2.7-4.8-2.7Z" fill="currentColor" stroke="none" />
    </Base>
  );
}

/** E-mail: envelope — traço do bloco. */
export function MailIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </Base>
  );
}

/** Sair: porta com seta para fora; a seta é laranja, o acento do bloco. */
export function LogoutIcon({ className = "" }: IconProps) {
  return (
    <Base className={className}>
      <path d="M13 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H13" />
      <path d="M10 12h10" stroke="#F9834E" />
      <path d="M17 8.5 20.5 12 17 15.5" stroke="#F9834E" />
    </Base>
  );
}
