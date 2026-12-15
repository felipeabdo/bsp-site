"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Spiral, SpiralBackdrop } from "@/components/art";
import { BackArrow } from "@/components/BackArrow";
import { ArrowRightIcon } from "@/components/BspIcons";
import { MemberImage } from "@/components/silhouettes";
import type { PublicMember } from "@/lib/members";
import { displayName, fullName } from "@/lib/member-utils";

const TABS = [
  { key: "fundador", label: "Fundadores", empty: "Os fundadores ainda vão aparecer por aqui." },
  { key: "atual", label: "Formação atual", empty: "Nenhum integrante da formação atual está disponível para exibição neste filtro." },
  { key: "ex", label: "Já passaram pelo bloco", empty: "Ainda não há ex-integrantes disponíveis para exibição neste filtro." },
  { key: "parceiro", label: "Parceiros de palco", empty: "Ainda não há parceiros de palco cadastrados para exibição neste filtro." },
] as const;

const TONES = ["bg-sol text-creme", "bg-lago text-creme"];

/** Chip de instrumento com a cor do naipe (Fase 1): percussão em coral,
   cordas e metais em lago, voz e mestre em tinta. */
function naipeTone(instrument?: string | null) {
  const name = (instrument ?? "").toLowerCase();
  if (/surdo|dobra|martelo|repinique|timbau|caixa|guira|percuss/i.test(name)) return "bg-sol text-[#0E2E3E]";
  if (/guitarra|baixo|metais|trompete|trombone|sax/i.test(name)) return "bg-lago text-creme";
  if (/voz|mestre|canto/i.test(name)) return "bg-tinta text-creme";
  return "bg-areia text-tinta ring-1 ring-tinta/10";
}

// AJUSTE DA SOMBRA DOS RECORTES — altere estes valores para regular a profundidade.
// groundWidth / groundHeight: tamanho da sombra no chão.
// groundBlur: maciez da sombra em pixels.
// groundBottom: distância dos pés até a base visual do card.
// groundCore / groundMid: cor e intensidade (alpha) da sombra de contato.
// figure: sombra projetada no contorno da pessoa (x, y, desfoque, cor).
const CUTOUT_SHADOW = {
  groundWidth: "68%",
  groundHeight: "5.5%",
  groundBlur: 7,
  groundBottom: "1.1%",
  groundCore: "rgba(12, 38, 52, 0.42)",
  groundMid: "rgba(12, 38, 52, 0.22)",
  figure: "drop-shadow-[0_14px_12px_rgba(10,35,48,0.24)]",
} as const;

export default function MembersExplorer({ members }: { members: PublicMember[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("fundador");
  const [openId, setOpenId] = useState<string | null>(null);

  const groups = useMemo(
    () => ({
      fundador: members.filter((m) => m.category === "fundador"),
      atual: members.filter((m) => m.category === "atual"),
      ex: members.filter((m) => m.category === "ex"),
      parceiro: members.filter((m) => m.category === "parceiro"),
    }),
    [members],
  );
  const list = groups[tab];
  const current = list.find((m) => m.memberId === openId) ?? null;

  const step = useCallback(
    (dir: 1 | -1) => {
      if (!current) return;
      const i = list.findIndex((m) => m.memberId === current.memberId);
      setOpenId(list[(i + dir + list.length) % list.length].memberId);
    },
    [current, list],
  );

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [current, step]);

  return (
    <div>
      <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-full px-5 py-3 text-base font-semibold transition ${
              tab === t.key ? "bg-lago text-creme shadow-[0_10px_24px_rgba(40,121,159,0.24)]" : "bg-white text-tinta ring-1 ring-tinta/10 hover:bg-sol-100"
            }`}
          >
            {t.label} <span className="ml-1 opacity-70">{groups[t.key].length}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="mt-10 rounded-[2rem] bg-areia p-10 text-center">
          <p className="text-lg font-medium">{TABS.find((t) => t.key === tab)?.empty}</p>
        </div>
      ) : (
        <ul className="mt-20 grid grid-cols-2 gap-x-4 gap-y-20 sm:gap-x-6 sm:gap-y-24 md:grid-cols-3 lg:grid-cols-4">
          {list.map((m, i) => {
            const isCutout = m.hasBody && m.bodyPhotoType === "cutout";
            return (
              <li key={m.memberId} className="relative isolate hover:z-30 focus-within:z-30">
                <button
                  onClick={() => setOpenId(m.memberId)}
                  className="group block w-full overflow-visible text-left"
                  aria-label={`Ver destaque de ${displayName(m)}`}
                >
                  <div className="relative isolate aspect-[3/4] w-full overflow-visible transform-gpu transition duration-300 group-hover:-translate-y-2 group-hover:rotate-[-1.5deg]">
                    {/* O fundo mantém o recorte, a cor e a espiral animada originais. */}
                    <div className={`absolute inset-0 z-0 overflow-hidden rounded-[1.75rem] ${TONES[i % TONES.length]}`}>
                      <Spiral className="absolute -right-8 -top-8 h-36 w-36 opacity-25 transition duration-700 group-hover:rotate-90" stroke={8} />
                    </div>
                    {isCutout ? (
                      <div className="pointer-events-none absolute -inset-x-[6%] top-[-18%] bottom-0 z-20 flex items-end justify-center overflow-visible">
                        {/* Sombra de contato no chão, atrás dos pés do integrante. */}
                        <div
                          aria-hidden="true"
                          className="absolute left-1/2 z-0 -translate-x-1/2 rounded-[50%]"
                          style={{
                            bottom: CUTOUT_SHADOW.groundBottom,
                            width: CUTOUT_SHADOW.groundWidth,
                            height: CUTOUT_SHADOW.groundHeight,
                            filter: `blur(${CUTOUT_SHADOW.groundBlur}px)`,
                            background: `radial-gradient(ellipse at center, ${CUTOUT_SHADOW.groundCore} 0%, ${CUTOUT_SHADOW.groundMid} 46%, rgba(12, 38, 52, 0) 78%)`,
                          }}
                        />
                        <MemberImage
                          member={m}
                          kind="body"
                          fit="contain"
                          className={`relative z-10 block h-full w-full object-contain object-bottom ${CUTOUT_SHADOW.figure}`}
                        />
                      </div>
                    ) : (
                      <div className="absolute inset-x-0 bottom-0 z-10 flex h-[88%] items-end justify-center overflow-hidden rounded-b-[1.75rem]">
                        <MemberImage member={m} kind="body" className="h-full w-full" tone={i % 2 === 0 ? "original" : "claro"} />
                      </div>
                    )}
                    <span className="absolute left-3 top-3 z-30 rounded-full bg-creme px-3 py-1 text-xs font-bold text-tinta shadow-sm">{m.memberId}</span>
                    {m.isDemo && (
                      <span className="absolute bottom-3 left-3 z-30 rounded-full bg-tinta/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-creme">Exemplo</span>
                    )}
                  </div>
                  <div className="mt-5 px-1">
                    <h3 className="title-component min-h-[3.15rem] leading-tight">{displayName(m)}</h3>
                    <span className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-bold ${naipeTone(m.instrument)}`}>
                      {m.instrument ?? "Integrante"}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {current && <Spotlight key={current.memberId} m={current} onClose={() => setOpenId(null)} onStep={step} many={list.length > 1} />}
    </div>
  );
}

function Spotlight({ m, onClose, onStep, many }: { m: PublicMember; onClose: () => void; onStep: (d: 1 | -1) => void; many: boolean }) {
  const half = m.hasBody && m.bodyPhotoType === "half";
  const cutout = m.hasBody && m.bodyPhotoType === "cutout";
  const since = m.category === "ex" && m.leftYear ? `${m.joinYear} – ${m.leftYear}` : `desde ${m.joinYear}`;
  const label = (m.instrument ?? "Bloco Santo Pecado").toUpperCase();
  return (
    <div className="fixed inset-0 z-50 h-dvh animate-fade overflow-x-hidden overflow-y-auto bg-lago text-creme lg:overflow-hidden" role="dialog" aria-modal="true" aria-label={displayName(m)}>
      {/* Desktop: sem rolagem nenhuma — o modal cabe na viewport (h-dvh + overflow-hidden) e o conteúdo encolhe para caber. Mobile: o conteúdo flui em coluna e o modal rola INTERNAMENTE (overflow-y-auto); nada de posicionamento absoluto empilhando texto sobre a foto e nada de altura fixa espremendo o conteúdo — cada elemento no seu lugar, botões sempre alcançáveis ao rolar. A espiral de fundo (50rem, -left-40) e o recorte da foto ultrapassam as bordas do overlay e são recortados pelo overflow-hidden. */}
      <div className="pointer-events-none absolute inset-0 select-none overflow-hidden" aria-hidden="true">
        <SpiralBackdrop className="absolute -left-40 top-1/4 h-[44rem] w-[50rem] text-creme/10" />
        <span className="font-display absolute -right-10 top-10 whitespace-nowrap text-[18vw] uppercase leading-none text-creme/[0.07]">{label}</span>
        <span className="font-display absolute -right-24 bottom-0 whitespace-nowrap text-[18vw] uppercase leading-none text-creme/[0.07]">{label}</span>
      </div>

      <div className="relative mx-auto flex min-h-full max-w-6xl flex-col px-5 py-3 sm:px-8 sm:py-4 lg:h-full">
        <div className="sticky top-0 z-30 -mx-5 flex items-center justify-between bg-lago px-5 py-2 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:py-0">
          <span className="chip bg-creme text-lago-700">{m.memberId}</span>
          <button onClick={onClose} className="grid h-12 w-12 place-items-center rounded-full bg-creme text-lago transition hover:rotate-90" aria-label="Fechar">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="grid gap-4 py-2 sm:gap-6 lg:min-h-0 lg:flex-1 lg:items-center lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
          <div className="relative mx-auto flex w-full max-w-sm items-center justify-center lg:min-h-0">
            <div className="absolute left-1/2 top-1/2 aspect-square w-[105%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sol lg:top-[22%] lg:w-[118%] lg:translate-y-0" />
            {cutout ? (
              <div className="relative mx-auto aspect-[4/5] max-h-[36dvh] w-full max-w-full overflow-visible lg:max-h-[62dvh]">
                <div className="absolute inset-0 overflow-hidden rounded-t-[999px] rounded-b-[2rem] border-8 border-creme bg-areia shadow-[0_40px_80px_-30px_rgba(0,0,0,0.6)]" />
                <MemberImage
                  member={m}
                  kind="body"
                  fit="contain"
                  className="absolute -left-[9%] -top-[10%] h-[118%] w-[118%] animate-pop object-contain object-bottom drop-shadow-[0_18px_22px_rgba(0,0,0,0.24)] max-lg:left-0 max-lg:top-0 max-lg:h-full max-lg:w-full"
                />
              </div>
            ) : (
              <div
                className={`relative mx-auto animate-pop overflow-hidden rounded-t-[999px] rounded-b-[2rem] border-8 border-creme bg-areia text-lago shadow-[0_40px_80px_-30px_rgba(0,0,0,0.6)] ${
                  half ? "aspect-[4/5]" : "aspect-[3/5]"
                } max-h-[36dvh] w-full max-w-full lg:max-h-[62dvh]`}
              >
                <div className={`flex h-full w-full items-end justify-center ${m.hasBody ? "" : "px-6 pt-10"}`}>
                  <MemberImage member={m} kind="body" className="h-full w-full" />
                </div>
              </div>
            )}
            <span className="absolute -right-3 top-24 z-20 rotate-6 animate-pop rounded-2xl bg-sol px-4 py-2 font-display text-lg uppercase text-creme shadow-xl [animation-delay:0.25s]">
              {m.instrument ?? "Integrante"}
            </span>
          </div>

          <div className="animate-rise [animation-delay:0.15s] lg:min-h-0">
            <p className="font-semibold uppercase tracking-widest text-sol">{labelCat(m.category)} · {since}</p>
            <h2 className="font-display mt-2 text-[clamp(2rem,6vw,4.5rem)] uppercase leading-none max-lg:text-[clamp(1.75rem,8vw,2.5rem)]">{displayName(m)}</h2>
            {fullName(m) !== displayName(m) && <p className="mt-1 text-lg font-medium text-creme/80">{fullName(m)}</p>}
            {m.bio && (
              <div className="mt-4 space-y-3 text-base leading-relaxed text-creme/95 sm:text-lg">
                {m.bio.split("\n").map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:flex-wrap">
              {m.instagram && (
                <a className="btn btn-sol w-full lg:w-auto" href={`https://instagram.com/${m.instagram}`} target="_blank" rel="noreferrer">Instagram @{m.instagram}</a>
              )}
              {m.whatsapp && (
                <a className="btn btn-creme w-full lg:w-auto" href={`https://wa.me/${m.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a>
              )}
              <Link className="btn btn-ghost w-full lg:w-auto" href={`/verificar/${m.memberId}`}>Ver carteirinha pública</Link>
            </div>
          </div>
        </div>

        {many && (
          <div className="mt-6 flex shrink-0 items-center justify-between gap-3 pb-1 lg:mt-0">
            <button onClick={() => onStep(-1)} className="btn btn-ghost min-h-11 flex-1 justify-center !px-3 !py-3 lg:flex-none lg:!px-5"><BackArrow className="h-4 w-auto" color="#FFFFFF" /> Anterior</button>
            <button onClick={() => onStep(1)} className="btn btn-ghost flex-1 justify-center !px-3 !py-3 lg:flex-none lg:!px-5">Próximo <ArrowRightIcon className="ml-1 inline h-4 w-4 align-[-2px]" /></button>
          </div>
        )}
      </div>
    </div>
  );
}

const labelCat = (c: string) =>
  c === "fundador"
    ? "Fundador"
    : c === "ex"
      ? "Já passou pelo bloco"
      : c === "parceiro"
        ? "Parceiro de palco"
        : "Formação atual";
