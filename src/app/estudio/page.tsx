import type { Metadata } from "next";
import { redirect } from "next/navigation";
import MemberStudio from "@/components/MemberStudio";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";

export const metadata: Metadata = {
  title: "Estúdio musical",
  description: "Estúdio musical do Bloco Santo Pecado: componha na grade, na pauta e nos acordes.",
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
        <h1 className="font-display mt-2 text-4xl text-lago sm:text-5xl">Compor no estúdio</h1>
        <p className="mt-2 max-w-2xl text-sm text-tinta/65">
          Monte sua música na grade de 16 passos, na pauta ou nos acordes. Suas composições salvas são só suas — o envio de estudos para outros integrantes continua com o administrador.
        </p>
        <div className="mt-6">
          <MemberStudio isAdmin={isMusicAdmin(user)} />
        </div>
      </div>
    </section>
  );
}
