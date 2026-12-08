import Img from "@/components/Img";

/** Arte única em PNG transparente: evita montar o percussionista com vários paths SVG. */
export default function DrummerSilhouette({
  variant = "m",
  className = "",
}: {
  variant?: string;
  className?: string;
}) {
  const female = variant === "f";
  // WebP em 2 larguras (o PNG original tinha ~1 MB cada): 512 px cobre
  // o cartão no celular, 1024 px cobre o desktop em 2x.
  const base = female
    ? "/brand/member-silhouettes/drummer-female"
    : "/brand/member-silhouettes/drummer-male";
  return (
    <Img
      src={`${base}.webp`}
      srcSet={`${base}-512.webp 512w, ${base}.webp 1024w`}
      sizes="(max-width: 640px) 100vw, 400px"
      alt={`Ilustração de corpo inteiro de ${female ? "uma mulher" : "um homem"} tocando surdo elevado`}
      frameClassName="relative block h-full w-full overflow-visible"
      className={`${className} h-full w-full object-contain`}
    />
  );
}
