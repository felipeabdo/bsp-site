import Link from "next/link";
import { Suspense } from "react";
import { preload } from "react-dom";
import { redirect } from "next/navigation";
import { LogoMark, Marquee, Spiral, SpiralBackdrop } from "@/components/art";
import Parallax from "@/components/Parallax";
import { ArrowRightIcon } from "@/components/BspIcons";
import HomeHeroImage, { HERO_AVIF_SRCSET, HERO_SIZES } from "@/components/HomeHeroImage";
import ArtistsMarquee from "@/components/ArtistsMarquee";
import { SeeAll } from "@/components/Calendar";
import HomeAgenda, { HomeCalendarSkeleton } from "@/components/HomeAgenda";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

function saoPauloToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/**
 * A sessão é confirmada ANTES de qualquer HTML da home ser enviado.
 * Antes, a home de deslogado era transmitida primeiro e o redirecionamento
 * de quem estava logado só acontecia depois — era esse o flash da home de
 * deslogado ao entrar numa página de logado. Agora, enquanto a sessão não
 * foi confirmada, o Next mostra o loading do bloco (loading.tsx); a home
 * de deslogado só é enviada quando já se sabe que ninguém está logado.
 * Sem cookie de sessão o retorno é imediato (sem ida ao banco).
 */
export default async function Home() {
  const user = await getCurrentUser();
  if (user) redirect("/area-integrante");

  // Antecipa o preload no início da renderização (só chega aqui quem
  // realmente não está logado — a verificação de sessão já aconteceu).
  preload("/brand/photos/home-hero-complete-480.avif", {
    as: "image",
    fetchPriority: "high",
    imageSrcSet: HERO_AVIF_SRCSET,
    imageSizes: HERO_SIZES,
    type: "image/avif",
  });

  const today = saoPauloToday();

  return (
    <>
      {/* 01 · HERO: o mantra como motivo central, com foto real do bloco. */}
      <section className="home-hero home-hero--mantra relative isolate w-full overflow-hidden bg-[#0E2E3E] text-creme">
        <Parallax speed={-0.05} className="pointer-events-none absolute -right-[12%] top-[2%] z-0">
          <SpiralBackdrop className="aspect-[1.21] w-[min(60vw,52rem)] text-creme/10" />
        </Parallax>
        <Parallax speed={0.04} className="pointer-events-none absolute -bottom-24 -left-20 z-0">
          <Spiral className="h-72 w-72 animate-spin-slower text-sol/15" stroke={8} />
        </Parallax>

        <div className="home-hero__stage relative z-10">
          <div className="container-bsp section-pad home-hero--mantra__grid">
            <div className="home-hero__copy">
              <p className="mb-5 inline-flex rounded-full border border-creme/35 bg-[#0E2E3E] px-4 py-2 text-xs font-black uppercase tracking-[0.17em] text-creme sm:text-sm">
                Eu curto bloco de rua!
              </p>
              <h1 className="mantra text-left">
                <span className="mantra-line">Reza uma lenda</span>
                <span className="mantra-line mantra-line--indent-1">em Brasília:</span>
                <span className="mantra-line">não somos uma banda,</span>
                <span className="mantra-line mantra-line--indent-2">
                  somos <strong>UM BLOCO</strong>
                </span>
              </h1>
              <p className="home-hero__description mt-6">
                Uma big band percussiva que nasceu do encontro de amigos e hoje faz Brasília dançar com a força do samba-reggae, do axé e da música de rua.
              </p>
              <div className="home-hero__actions">
                <a href="#agenda" className="btn btn-sol btn-lg">
                  Próximos eventos e ensaios
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12h15M13 5l7 7-7 7" />
                  </svg>
                </a>
                <Link href="/oficina" className="home-hero__quiet-link">
                  Quero tocar na Oficina BSP
                  <ArrowRightIcon className="inline-block h-4 w-4" />
                </Link>
              </div>
            </div>

            <Parallax speed={0.06} className="w-full max-w-[520px] justify-self-center lg:justify-self-end">
              <div className="home-hero__media home-hero__media--complete mx-auto w-full">
                <HomeHeroImage />
                <div className="home-hero__seal" aria-hidden="true">
                  <svg className="home-hero__badge" viewBox="0 0 140 140">
                    <circle className="home-hero__badge-disc" cx="70" cy="70" r="66" />
                    <defs>
                      <path id="home-hero-badge-path" d="M70 70m-51 0a51 51 0 1 1 102 0a51 51 0 1 1-102 0" />
                    </defs>
                    <g className="home-hero__badge-type">
                      <text>
                        <textPath href="#home-hero-badge-path">Samba-reggae · Brasília · Desde 2013 · </textPath>
                      </text>
                    </g>
                  </svg>
                  <LogoMark className="home-hero__badge-mark" />
                </div>
              </div>
            </Parallax>
          </div>
        </div>
      </section>

      {/* Faixa de prova social: retorna para logo abaixo da Hero. */}
      <ArtistsMarquee />

      {/* 02 · AGENDA: primeiro conteúdo depois da apresentação. */}
      <section className="bsp-section scroll-mt-24 bg-areia/70" id="agenda">
        <div className="container-bsp section-pad">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              {/* Texto escuro sobre laranja, igual ao .btn-sol: 5,67:1. Creme sobre laranja era 2,36:1. */}
              <span className="chip bg-sol text-[#0E2E3E]">A rua tem hora marcada</span>
              <h2 className="display-section mt-4 text-lago">Agenda &amp; eventos</h2>
              {/* Tinta cheia sobre areia/creme = 4,57:1. A 75% era 2,97:1. */}
              <p className="mt-3 max-w-2xl text-base font-semibold text-tinta sm:text-lg">
                Cortejos, ensaios abertos e encontros do Santo Pecado. Consulte a programação publicada pela equipe.
              </p>
            </div>
            <SeeAll href="/galeria#agenda">Agenda completa</SeeAll>
          </div>
          <div className="home-events-agenda mt-9">
            <Suspense fallback={<HomeCalendarSkeleton />}>
              <HomeAgenda today={today} />
            </Suspense>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-extrabold">
            <span className="rounded-full bg-lago px-3 py-1.5 text-creme">Cortejo gratuito</span>
            {/* Texto escuro sobre laranja, igual ao .btn-sol: 5,67:1. Creme sobre laranja era 2,36:1. */}
            <span className="rounded-full bg-sol px-3 py-1.5 text-[#0E2E3E]">Ensaio aberto</span>
            <span className="rounded-full bg-tinta px-3 py-1.5 text-creme">Evento pago</span>
          </div>
        </div>
      </section>

      {/* Faixa dos naipes: os instrumentos do bloco em marquee. */}
      <section aria-label="Naipes e instrumentos do bloco" className="overflow-hidden border-y-2 border-[#0E2E3E] bg-lago text-creme">
        <Marquee text="Surdo · Dobra · Repinique · Timbau · Caixa · Guira · Martelo · Metais · Voz" />
      </section>

      {/* 03 · PROVA SOCIAL E HISTÓRIA. */}
      <section className="bsp-section relative overflow-hidden bg-creme" id="historia-resumida">
        <Spiral className="pointer-events-none absolute -left-40 top-16 h-[30rem] w-[30rem] text-sol/10" stroke={6} />
        <div className="container-bsp section-pad relative">
          <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              {/* Laranja escuro sol-700 sobre sol-100 = 5,86:1. O sol-600 era 2,13:1. */}
              <span className="chip bg-sol-100 text-sol-700">Nossa caminhada</span>
              <h2 className="display-section mt-4 text-lago">
                Um sonho de amigos
                <br />
                <span className="text-sol">que virou rua.</span>
              </h2>
              {/* Lago profundo sobre creme = 8,23:1 mesmo com a espiral sol/10
                  sobre o fundo (7,58:1). A tinta a 85% era 3,52:1 — por isso
                  o <strong> "15 de janeiro de 2013" reprovava. No escuro
                  vira lago claro #8ACBDF sobre o fundo escuro. */}
              <div className="mt-6 space-y-4 text-lg leading-relaxed text-lago-800">
                <p>
                  O Bloco Santo Pecado nasceu em Brasília em <strong>15 de janeiro de 2013</strong>, idealizado pelos irmãos João Gustavo (Jonny) e Rodolpho Xéu. A maioria dos músicos nunca tinha encostado em um instrumento — e a missão sempre foi levar música de graça para todos.
                </p>
                <p>
                  A estreia nas ruas foi na orla da Ponte JK. De lá para cá vieram grandes carnavais, palcos ao lado de artistas nacionais e uma turnê pela Ásia.
                </p>
              </div>
              <Link href="/historia" className="btn btn-sol mt-8">Conhecer nossa história completa</Link>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:gap-5">
              {[
                /* Texto escuro sobre laranja (5,67:1) e lago profundo sobre
                   fundos claros (7,07–7,44:1). Creme sobre laranja era 2,36:1;
                   lago cheio sobre lago-100 era 3,93:1 e sobre sol-100 4,13:1. */
                { n: "2013", t: "Ano de fundação", c: "bg-sol text-[#0E2E3E]" },
                { n: "23", t: "amigos no primeiro dia", c: "bg-lago text-creme" },
                { n: "32", t: "integrantes em 2014", c: "bg-lago-100 text-lago-800" },
                { n: "Ásia", t: "turnê internacional", c: "bg-sol-100 text-lago-800" },
              ].map((item, index) => (
                <div key={item.t} className={`${item.c} rounded-[2rem] p-6 sm:p-8 ${index % 2 ? "translate-y-6" : ""}`}>
                  <p className="font-display text-5xl sm:text-6xl">{item.n}</p>
                  <p className="mt-2 font-semibold">{item.t}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 04 · ATALHOS EDITORIAIS: as experiências completas ficam nas páginas internas. */}
      <section className="section-pad bg-areia/70 py-12 sm:py-14" id="explore-bsp">
        <div className="container-bsp">
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              {/* Laranja escuro sol-700 sobre sol-100 = 5,86:1. O sol-600 era 2,13:1. */}
              <span className="chip bg-sol-100 text-sol-700">Mais para conhecer</span>
              <h2 className="font-display mt-3 text-3xl text-lago sm:text-4xl">Entre no universo Santo Pecado</h2>
              {/* Tinta cheia sobre areia/creme = 4,57:1. A 70% era 2,73:1. */}
              <p className="mt-2 text-sm font-semibold leading-relaxed text-tinta sm:text-base">
                Aprenda com a bateria, descubra os sons que movem o bloco e veja o Santo Pecado na rua — cada experiência no seu espaço.
              </p>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <Link
              href="/oficina"
              className="group flex min-h-[148px] flex-col rounded-2xl border border-lago/10 bg-creme p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-sol/50 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sol"
            >
              <span className="mb-3 inline-flex text-sol-700" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <ellipse cx="12" cy="7" rx="7.5" ry="3.5" />
                  <path d="M4.5 7v8c0 1.9 3.4 3.5 7.5 3.5s7.5-1.6 7.5-3.5V7M7.5 10.2l9 4.2M16.5 10.2l-9 4.2" />
                </svg>
              </span>
              <span className="font-display text-xl text-lago">Oficina BSP</span>
              {/* Tinta cheia = 4,57:1 sobre creme. A 70% era 2,73:1. */}
              <span className="mt-1 text-sm leading-relaxed text-tinta">Samba-reggae na prática com o Mestre Reinaldo Bráz, do primeiro toque aos quatro naipes.</span>
              {/* Laranja escuro sol-700 = 6,48:1 sobre creme. O sol-600 era 2,36:1. */}
              <span className="mt-auto pt-4 text-sm font-extrabold text-sol-700">Conhecer a oficina <ArrowRightIcon className="inline-block h-4 w-4 align-[-2px] transition-transform group-hover:translate-x-1" /></span>
            </Link>

            <Link
              href="/inspiracoes"
              className="group flex min-h-[148px] flex-col rounded-2xl border border-lago/10 bg-creme p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-sol/50 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sol"
            >
              <span className="mb-3 inline-flex text-lago" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12h2l2.2-6 4.1 12 3.4-10 2.1 4H21" />
                </svg>
              </span>
              <span className="font-display text-xl text-lago">Sons & Inspirações</span>
              {/* Tinta cheia = 4,57:1 sobre creme. A 70% era 2,73:1. */}
              <span className="mt-1 text-sm leading-relaxed text-tinta">Escute os timbres dos naipes e conheça as referências musicais por trás da nossa batida.</span>
              {/* Laranja escuro sol-700 = 6,48:1 sobre creme. O sol-600 era 2,36:1. */}
              <span className="mt-auto pt-4 text-sm font-extrabold text-sol-700">Explorar os sons <ArrowRightIcon className="inline-block h-4 w-4 align-[-2px] transition-transform group-hover:translate-x-1" /></span>
            </Link>

            <Link
              href="/galeria"
              className="group flex min-h-[148px] flex-col rounded-2xl border border-lago/10 bg-creme p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-sol/50 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sol"
            >
              <span className="mb-3 inline-flex text-sol-700" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="2.5" />
                  <circle cx="8.5" cy="9" r="1.5" />
                  <path d="m21 15-5-5L5 20" />
                </svg>
              </span>
              <span className="font-display text-xl text-lago">Galeria</span>
              {/* Tinta cheia = 4,57:1 sobre creme. A 70% era 2,73:1. */}
              <span className="mt-1 text-sm leading-relaxed text-tinta">Registros de Carnaval, shows, cortejos e momentos da Oficina BSP para rever e compartilhar.</span>
              {/* Laranja escuro sol-700 = 6,48:1 sobre creme. O sol-600 era 2,36:1. */}
              <span className="mt-auto pt-4 text-sm font-extrabold text-sol-700">Ver fotos e vídeos <ArrowRightIcon className="inline-block h-4 w-4 align-[-2px] transition-transform group-hover:translate-x-1" /></span>
            </Link>
          </div>
        </div>
      </section>

      {/* 05 · CONTRATAÇÃO: oferta clara antes do rodapé. */}
      <section className="bsp-section" id="contrate-o-bloco">
        <div className="container-bsp section-pad">
          <div className="relative isolate overflow-hidden rounded-[2.5rem] bg-sol px-7 py-10 text-creme sm:px-12 sm:py-14">
            <LogoMark className="pointer-events-none absolute -bottom-12 -right-12 -z-10 h-72 w-72 text-creme/15" />
            <div className="max-w-3xl">
              {/* Laranja escuro sol-700 sobre o selo creme = 6,48:1. O sol-600 era 2,36:1. */}
              <span className="chip bg-creme text-sol-700">Shows & eventos</span>
              {/*
                Título e parágrafo em azul-petróleo escuro sobre o cartão
                laranja = 5,67:1. O creme sobre laranja era 2,36:1 (título,
                mesmo grande) e 2,17:1 (parágrafo) — por isso o título
                reprovava; o parágrafo segue o mesmo padrão do botão laranja.
              */}
              <h2 className="font-display mt-5 text-4xl leading-[1.08] text-[#0E2E3E] sm:text-5xl lg:text-6xl">Leve a energia do Santo Pecado para o seu evento.</h2>
              <p className="mt-5 max-w-2xl text-lg text-[#0E2E3E]">Festas, casamentos, eventos corporativos e festivais: a bateria do BSP chega junto para transformar encontro em celebração.</p>
              <Link href="/contato?assunto=contratar" className="btn btn-lago mt-8">Pedir orçamento <ArrowRightIcon className="ml-1 inline h-4 w-4 align-[-2px]" /></Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
