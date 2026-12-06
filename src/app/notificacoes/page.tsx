import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminNotifications from "@/components/AdminNotifications";
import { NotificationList } from "@/components/NotificationBell";
import { getCurrentUser } from "@/lib/auth";
import { isAdmin } from "@/lib/communications";

export const metadata: Metadata = { title: "Notificações" };
export const dynamic = "force-dynamic";

export default async function NotificacoesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");

  const admin = isAdmin(user);

  return (
    <section className="section-pad py-8 sm:py-12">
      <div className="container-bsp">
        <h1 className="font-display text-4xl text-lago sm:text-5xl">Notificações</h1>
        <p className="mt-2 max-w-2xl font-semibold text-tinta/75">
          Mensagens, fotos, vídeos, estudos e avisos para você, tudo organizado
          por tipo. Toque numa notificação para abrir o conteúdo.
        </p>

        <div className="mt-6">
          <NotificationList />
        </div>

        {admin && (
          <div className="mt-10">
            <AdminNotifications />
          </div>
        )}
      </div>
    </section>
  );
}
