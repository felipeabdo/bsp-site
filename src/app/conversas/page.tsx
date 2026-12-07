import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ChatPanel from "@/components/ChatPanel";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Conversas" };
export const dynamic = "force-dynamic";

export default async function ConversasPage({
  searchParams,
}: {
  searchParams: Promise<{ com?: string; conversa?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");

  const { com, conversa } = await searchParams;
  const initialUserId = com && /^\d+$/.test(com) ? Number(com) : null;
  const initialConversationId =
    conversa && /^\d+$/.test(conversa) ? Number(conversa) : null;

  return (
    <section className="section-pad py-8 sm:py-12">
      <div className="container-bsp">
        <h1 className="font-display text-4xl text-lago sm:text-5xl">Conversas</h1>
        <p className="mt-2 max-w-2xl font-semibold text-tinta/75">
          Converse diretamente com outras pessoas do bloco. As mensagens são
          privadas e cifradas de ponta a ponta: só você e a outra pessoa
          leem a conversa, e o histórico fica guardado no seu aparelho —
          o servidor só entrega o que ainda não foi recebido. Faça o backup
          com senha (em “🔒 Backup”, na lista de conversas) antes de trocar
          de aparelho: sem ele, o histórico não volta.
        </p>
        <div className="mt-6 min-w-0 max-w-full">
          <ChatPanel currentUserId={user.id} initialUserId={initialUserId} initialConversationId={initialConversationId} />
        </div>
      </div>
    </section>
  );
}
