import type { Metadata } from "next";
import { redirect } from "next/navigation";
import MemberStudio from "@/components/MemberStudio";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";

export const metadata: Metadata = {
  title: "Estúdio musical",
  description: "Estúdio musical do Bloco Santo Pecado: partitura com vários instrumentos, editor de batidas e acordes.",
  alternates: { canonical: "/estudio" },
};
export const dynamic = "force-dynamic";

export default async function EstudioPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");
  return (
    <section className="section-pad py-8 sm:py-12">
      <div className="container-bsp">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-sol-700">Estúdio musical</p>
        <h1 className="font-display mt-2 text-4xl text-lago sm:text-5xl">Partitura do bloco</h1>
        <p className="studio-page-intro mt-2 hidden sm:block max-w-2xl text-sm text-tinta/65">
          Um compositor só, que abre na pauta: vários instrumentos, várias pautas e o editor de batidas para os trechos. Tudo é editado e guardado neste aparelho; o servidor só entra quando você salva, publica ou envia.
        </p>
        <div className="mt-4">
          <MemberStudio isAdmin={isMusicAdmin(user)} />
        </div>
      </div>
    </section>
  );
}
