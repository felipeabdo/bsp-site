import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import { relatorioInadimplente } from "@/lib/portal-financeiro";

export const dynamic = "force-dynamic";

/**
 * GET /api/financeiro/inadimplentes/[memberId] — relatório de uma pessoa.
 * Só administradores: sem login -> 401, não-admin -> 403.
 * Integrante inexistente -> 404.
 *
 * Devolve o cálculo REAL (meses e valores vencidos), mesmo com o portão
 * fechado — mas marcado em `portao.aviso`: enquanto COBRANCA_ATIVA for
 * false, NÃO caracteriza inadimplência real, não suspende ninguém e só
 * vale para validar com dados de teste locais.
 *
 * Resposta: { memberId, nome, inadimplente, mesesEmAtraso,
 *   valorVencidoCents, valorDevidoCents, valorPagoCents,
 *   itensVencidos: [...], itensPendentes: [...],
 *   portao: { cobrancaAtiva, aviso } }
 */
export async function GET(_req: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user))
    return json({ error: "Apenas administradores." }, user ? 403 : 401);
  const { memberId } = await params;
  const relatorio = await relatorioInadimplente(decodeURIComponent(memberId));
  if (!relatorio) return json({ error: "Integrante não encontrado." }, 404);
  return json(relatorio);
}
