import Link from "next/link";
import { LogoMark, Marquee, Wordmark, SpiralBackdrop } from "@/components/art";
import { InstagramIcon, MailIcon, WhatsAppIcon, YoutubeIcon } from "@/components/BspIcons";
import { NAV, SITE } from "@/lib/site";

export default function Footer() {
  return (
    <footer className="relative mt-24 overflow-hidden bg-lago text-creme">
      <div className="bg-sol text-creme">
        <Marquee />
      </div>
      {/*
        Espiral em azul-petróleo escuro a 15%: ela fica ATRÁS dos links e do
        parágrafo do rodapé, e o PageSpeed soma a cor dela ao fundo lago
        #28799F. Como espiral clara (creme/10) o fundo composto ia para
        #3D86A6 e o creme caía para 3,84:1 — por isso todos os links do
        rodapé (Início, História, Integrantes, …) e o parágrafo
        "Música de graça…" reprovavam. Como espiral escura o fundo composto
        é #246E90 e o creme fica em 5,34:1. A espiral continua visível,
        só muda de clara para escura sobre o azul-petróleo.
      */}
      <SpiralBackdrop className="pointer-events-none absolute -right-32 top-40 h-[34rem] w-[38rem] text-[#0E2E3E]/15" />
      <div className="container-bsp section-pad relative grid gap-12 py-16 md:grid-cols-[1.2fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-5">
            <LogoMark className="h-24 w-24 text-sol" />
            <Wordmark className="h-28 w-44 text-creme sm:h-36 sm:w-56" />
          </div>
          <p className="mt-6 max-w-sm text-lg text-creme">
            Música de graça para todos desde 2013. Um bloco de amigos de Brasília que leva samba-reggae para as ruas,
            orlas e palcos da cidade.
          </p>
        </div>

        <nav aria-label="Rodapé">
          <p className="title-component-lg text-creme">Navegue</p>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="font-medium text-creme hover:text-sol">
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/entrar" className="font-medium text-creme hover:text-sol">
                Área do integrante
              </Link>
            </li>
          </ul>
        </nav>

        <div>
          <p className="title-component-lg text-creme">Fale com a gente</p>
          <ul className="mt-4 flex gap-3">
            <li>
              <a href={SITE.instagramUrl} target="_blank" rel="noreferrer" className="footer-social" aria-label="Instagram do Bloco Santo Pecado">
                <InstagramIcon className="h-5 w-5" />
              </a>
            </li>
            <li>
              <a href={`https://wa.me/${SITE.whatsapp}`} target="_blank" rel="noreferrer" className="footer-social" aria-label="WhatsApp do Bloco Santo Pecado">
                <WhatsAppIcon className="h-5 w-5" />
              </a>
            </li>
            <li>
              <a href={SITE.youtubeUrl} target="_blank" rel="noreferrer" className="footer-social" aria-label="YouTube do Bloco Santo Pecado">
                <YoutubeIcon className="h-5 w-5" />
              </a>
            </li>
            <li>
              <a href={`mailto:${SITE.email}`} className="footer-social" aria-label="E-mail do Bloco Santo Pecado">
                <MailIcon className="h-5 w-5" />
              </a>
            </li>
          </ul>
          <p className="mt-4 text-creme">{SITE.city}</p>
          <Link href="/contato" className="btn btn-sol mt-6">
            Contratar o bloco
          </Link>
        </div>
      </div>
      <div className="relative border-t border-creme/20">
        <div className="container-bsp section-pad flex flex-col gap-2 py-6 text-sm text-creme sm:flex-row sm:justify-between">
          <p>© {new Date().getFullYear()} Bloco Santo Pecado · BSB 2013. Todos os direitos reservados.</p>
          <p>Feito em Brasília, com samba-reggae e carinho.</p>
        </div>
      </div>
    </footer>
  );
}
