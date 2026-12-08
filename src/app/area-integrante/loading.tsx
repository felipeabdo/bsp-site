import BspLoading from "@/components/BspLoading";

/**
 * Enquanto a sessão é confirmada no servidor antes de abrir a área do
 * integrante, mostra o loading do bloco em vez de qualquer conteúdo.
 */
export default function Loading() {
  return <BspLoading message="Abrindo a área do integrante..." />;
}
