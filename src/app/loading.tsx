import BspLoading from "@/components/BspLoading";

/**
 * Fallback de navegação do site inteiro (Next.js `loading.tsx`).
 * Antes era um esqueleto com o formato da home de deslogado — quem
 * estava logado e navegava para uma página de logado via esse esqueleto
 * com cara de home pública. Agora é o loading do bloco (tridente,
 * espiral e estrela), neutro: não mostra conteúdo de logado nem de
 * deslogado enquanto a sessão ainda não foi confirmada.
 */
export default function Loading() {
  return (
    <BspLoading
      message="Carregando o Bloco Santo Pecado..."
      detail="Só um instante, já estamos afinando tudo."
    />
  );
}
