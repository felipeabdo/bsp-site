"use client";

// Error boundary do segmento /conversas (2026-12-22): sem isto, qualquer
// erro lançado num efeito do ChatPanel — foi o caso do push Ably
// (ErrorInfo 40025 do presence.subscribe) — faz o Next desmontar a página
// inteira ("This page couldn't load"). Com isto, o erro fica contido no
// segmento e o usuário vê uma mensagem com botão de tentar de novo.
export default function ConversasError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-4 bg-[#0A1F2D] px-6 text-center text-[#F2EFE3]">
      <h1 className="text-xl font-bold">Não foi possível carregar as conversas</h1>
      <p className="max-w-md text-sm opacity-80">
        Algo deu errado ao abrir o chat. Suas mensagens estão salvas — tente
        abrir de novo.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="rounded-full bg-[#F9834E] px-5 py-2.5 text-sm font-bold text-[#0A1F2D]"
      >
        Tentar novamente
      </button>
      {process.env.NODE_ENV === "development" && error?.message ? (
        <p className="max-w-md break-words text-xs opacity-60">{error.message}</p>
      ) : null}
    </main>
  );
}
