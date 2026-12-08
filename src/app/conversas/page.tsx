import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ChatPanel from "@/components/ChatPanel";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Conversas",
  description: "Conversas dos integrantes do Bloco Santo Pecado: mensagens privadas e em grupo, com criptografia de ponta a ponta.",
  alternates: { canonical: "/conversas" },
};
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

  // Respiro pequeno (py-3/py-4): a janela de conversa mede a altura que
  // sobra na tela e ocupa tudo — respiro grande aqui era parte do motivo
  // do compositor ficar cortado na dobra (ver o efeito de ajuste no
  // ChatPanel). O título grande "Conversas" e o texto de explicação vivem
  // dentro do ChatPanel: só aparecem na primeira vez que a pessoa entra
  // no chat — depois da primeira mensagem enviada ou recebida, somem para
  // sempre (guardado no aparelho, por pessoa), e o chat ocupa a janela
  // toda para cima. A faixa "Você está em Conversas" do cabeçalho do site
  // continua sempre visível e é o indicativo da página.
  return (
    <section className="section-pad py-3 sm:py-4">
      <div className="container-bsp">
        <div className="min-w-0 max-w-full">
          <ChatPanel currentUserId={user.id} initialUserId={initialUserId} initialConversationId={initialConversationId} />
        </div>
      </div>
    </section>
  );
}
