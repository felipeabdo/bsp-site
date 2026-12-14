import Img from "@/components/Img";
import { Spiral } from "@/components/art";

/**
 * Figuras genéricas de instrumentista do Felipe (SVG puro, sem fundo).
 * Originais em `public/brand/silhouettes/`; variantes claras em `claro/`.
 *
 * As cores são editáveis por transformação dos fills (multi-tom, sem
 * `currentColor`): a variante clara remapeia só a luminosidade de cada
 * fill (L' = 0.7 + 0.3·L, mesmo matiz e saturação), para a figura ler
 * sobre fundos escuros e sobre o cartão azul. Gerada por
 * `~/workspace/silhuetas-felipe-svg/gerar-claro.py` — os desenhos do
 * Felipe não foram alterados.
 *
 * Lacunas (sem SVG próprio do Felipe; fallback mais próximo, sem
 * inventar desenho): sax/madeiras → trompete; agogô → percussão geral;
 * mestre de bateria → repinique; cordas → guitarra.
 */
export type InstrumentFigureTone = "original" | "claro";

const FIGURE_FILES = {
  "surdo-1": "surdo-1.svg",
  "surdo-2": "surdo-2.svg",
  dobra: "dobra.svg",
  caixa: "caixa.svg",
  timbau: "timbau.svg",
  repinique: "repinique.svg",
  teclado: "teclado.svg",
  "percussao-geral": "percussao-geral.svg",
  guira: "guira.svg",
  baixo: "baixo.svg",
  trombone: "trombone.svg",
  guitarra: "guitarra.svg",
  trompete: "trompete.svg",
} as const;

export type InstrumentFigureKey = keyof typeof FIGURE_FILES;

/** Normaliza o nome do instrumento do integrante para uma figura. */
export function instrumentFigureKey(name: string | null | undefined): InstrumentFigureKey {
  const n = (name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (n.includes("surdo")) return n.includes("2") || n.includes("segundo") ? "surdo-2" : "surdo-1";
  if (n.includes("timbau") || n.includes("timbal")) return "timbau";
  if (n.includes("caixa")) return "caixa";
  if (n.includes("repinique") || n.includes("repique") || n.includes("martelo")) return "repinique";
  if (n.includes("guira") || n.includes("reco")) return "guira";
  if (n.includes("agogo")) return "percussao-geral"; // lacuna: sem SVG próprio
  if (n.includes("baixo") || n.includes("bass")) return "baixo";
  if (n.includes("guitarra") || n.includes("violao") || n.includes("cavaquinho")) return "guitarra";
  if (n.includes("trombone")) return "trombone";
  if (n.includes("trompete") || n.includes("metais") || n.includes("sopro")) return "trompete";
  if (n.includes("sax")) return "trompete"; // lacuna: sem SVG próprio
  if (n.includes("teclado") || n.includes("piano") || n.includes("sanfona")) return "teclado";
  if (n.includes("voz") || n.includes("vocal") || n.includes("canto") || n.includes("dobra")) return "dobra";
  if (n.includes("mestre") || n.includes("regente")) return "repinique"; // lacuna: sem SVG próprio
  if (n.includes("flauta") || n.includes("clarinete") || n.includes("oboe") || n.includes("fagote") || n.includes("madeira")) return "trompete"; // lacuna: sem SVG próprio
  if (n.includes("violino") || n.includes("viola") || n.includes("cello") || n.includes("contrabaixo") || n.includes("corda")) return "guitarra"; // lacuna: sem SVG próprio
  return "surdo-1";
}

/** Figura do instrumento, sem cortar nem distorcer (contain). */
export function InstrumentFigure({
  figure,
  tone = "original",
  className = "",
  title,
}: {
  figure: InstrumentFigureKey | string;
  tone?: InstrumentFigureTone;
  className?: string;
  title?: string;
}) {
  const key = (figure in FIGURE_FILES ? figure : "surdo-1") as InstrumentFigureKey;
  const src = `/brand/silhouettes/${tone === "claro" ? "claro/" : ""}${FIGURE_FILES[key]}`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      className={`${className} object-contain`}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    />
  );
}

/**
 * Figura de corpo inteiro do instrumentista.
 * `variant` é aceito por compatibilidade (cadastro), mas as figuras do
 * Felipe não têm variação de gênero — a figura segue o instrumento.
 */
export function BodySilhouette({
  variant: _variant = "m",
  instrument = "surdo",
  className = "",
  title,
}: {
  variant?: string;
  instrument?: string;
  className?: string;
  title?: string;
}) {
  void _variant;
  return <InstrumentFigure figure={instrumentFigureKey(instrument)} className={className} title={title} />;
}

/** Figura de corpo inteiro de percussionista tocando surdo. */
export function DrummerSilhouette({
  variant: _variant = "m",
  className = "",
  title,
}: {
  variant?: string;
  className?: string;
  title?: string;
}) {
  void _variant;
  return <InstrumentFigure figure="surdo-1" className={className} title={title} />;
}

/**
 * Retrato: a mesma figura de corpo inteiro, contida no quadro (sem
 * cortar nem distorcer), já que os SVGs do Felipe são de corpo inteiro.
 */
export function PortraitSilhouette({
  variant: _variant = "m",
  instrument = "surdo",
  className = "",
  title,
}: {
  variant?: string;
  instrument?: string;
  className?: string;
  title?: string;
}) {
  void _variant;
  return <InstrumentFigure figure={instrumentFigureKey(instrument)} className={className} title={title} />;
}

/** Placeholder genérico para fotos de eventos. */
export function PhotoPlaceholder({ label = "Foto em breve", className = "" }: { label?: string; className?: string }) {
  return (
    <div className={`relative flex flex-col items-center justify-center gap-2 overflow-hidden bg-lago-100 text-lago ${className}`}>
      <Spiral className="absolute -right-6 -top-6 h-28 w-28 opacity-30" stroke={8} />
      <svg viewBox="0 0 48 48" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="12" width="40" height="28" rx="6" />
        <circle cx="24" cy="26" r="7" />
        <path d="M16 12l3-5h10l3 5" />
      </svg>
      <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
    </div>
  );
}

/**
 * Foto do integrante (ou a figura do instrumento dele, quando não houver foto).
 * `tone="claro"` usa a variante clara, para fundos escuros e cartão azul.
 * `silClass` é aceito por compatibilidade e ignorado: as figuras são
 * arquivos de imagem, não `currentColor`.
 */
export function MemberImage({
  member,
  kind,
  className = "",
  fit,
  silClass: _silClass = "text-lago/70",
  tone = "original",
}: {
  member: {
    memberId: string;
    silhouette: string;
    instrument?: string | null;
    hasBody: boolean;
    hasPortrait: boolean;
    photoVersion: number;
    bodyPhotoType: string;
  };
  kind: "body" | "portrait";
  className?: string;
  fit?: "cover" | "contain";
  silClass?: string;
  tone?: InstrumentFigureTone;
}) {
  void _silClass;
  const has = kind === "body" ? member.hasBody : member.hasPortrait;
  const resolvedFit = fit ?? (kind === "body" && member.bodyPhotoType === "cutout" ? "contain" : "cover");
  if (has) {
    const pos = kind === "body" && member.bodyPhotoType === "half" ? "object-top" : kind === "body" && member.bodyPhotoType === "cutout" ? "object-bottom" : "object-center";
    return (
      <Img
        src={`/api/photo/${member.memberId}/${kind}?v=${member.photoVersion}`}
        alt=""
        frameClassName="bsp-member-image-frame relative block h-full w-full overflow-visible"
        className={`${className} ${resolvedFit === "cover" ? "object-cover" : "object-contain"} ${pos}`}
      />
    );
  }
  return <InstrumentFigure figure={instrumentFigureKey(member.instrument)} tone={tone} className={className} />;
}
