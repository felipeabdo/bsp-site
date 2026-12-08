import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { RegisterForm } from "@/components/AuthForms";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Cadastro de integrante",
  description: "Cadastre-se no Bloco Santo Pecado: em 4 passos você ganha seu ID, sua carteirinha e seu espaço na página de integrantes.",
  alternates: { canonical: "/cadastro" },
};
export const dynamic = "force-dynamic";

export default async function CadastroPage() {
  if (await getCurrentUser()) redirect("/area-integrante");
  return (
    <AuthShell wide title="Cadastro de integrante" subtitle="Em 4 passos rápidos você ganha seu ID (ano-ordem), sua carteirinha e seu espaço na página de integrantes.">
      <RegisterForm />
    </AuthShell>
  );
}
