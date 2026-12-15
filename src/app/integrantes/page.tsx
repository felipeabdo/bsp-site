import type { Metadata } from "next";
import MembersExplorer from "@/components/MembersExplorer";
import PageHero from "@/components/PageHero";
import { listMembers } from "@/lib/members";

export const metadata: Metadata = {
  title: "Integrantes",
  description: "Conheça os integrantes do Bloco Santo Pecado: a galera que faz o som, por naipe e ano de entrada.",
  alternates: { canonical: "/integrantes" },
};
export const dynamic = "force-dynamic";

export default async function IntegrantesPage() {
  const members = await listMembers();
  return (
    <>
      <PageHero
        tone="sol"
        eyebrow="Quem faz o som"
        title="Gente de"
        accent="tambor"
        subtitle="Fundadores, formação atual e quem já passou pelo bloco. Toque em um rosto para ver o músico em destaque, sua história e seus contatos."
      />
      <section className="section-pad py-14 sm:py-20">
        <div className="container-bsp">
          <MembersExplorer members={members} />
        </div>
      </section>
    </>
  );
}
