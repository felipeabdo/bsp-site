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

  // O texto de explicação do chat vive dentro do ChatPanel: ele só
  // aparece na primeira vez que a pessoa entra no chat — depois da
  // primeira mensagem enviada ou recebida, some para sempre (guardado
  // no aparelho, por pessoa). O título fica aqui, sempre visível.
  return (
    <section className="section-pad py-8 sm:py-12">
      <div className="container-bsp">
        <h1 className="font-display text-4xl text-lago sm:text-5xl">Conversas</h1>
        <div className="mt-6 min-w-0 max-w-full">
          <ChatPanel currentUserId={user.id} initialUserId={initialUserId} initialConversationId={initialConversationId} />
        </div>
      </div>
    </section>
  );
}
