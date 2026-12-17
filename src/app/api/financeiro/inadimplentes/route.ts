import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import { listarInadimplentes } from "@/lib/portal-financeiro";

export const dynamic = "force-dynamic";

/**
 * GET /api/financeiro/inadimplentes — lista de inadimplentes.
 * Só administradores: sem login -> 401, não-admin -> 403.
 *
 * PORTÃO: enquanto os pagamentos não estiverem ativos
 * (COBRANCA_ATIVA=false), a lista vem vazia com o motivo em
 * `portao.motivo` — por hora ninguém está inadimplente. Quando o
 * pagamento for integrado, a mesma rota passa a devolver o cálculo real.
 *
 * Resposta: { portao: { cobrancaAtiva, motivo }, inadimplentes: [
 *   { memberId, nome, mesesEmAtraso, valorVencidoCents, valorDevidoCents,
 *     itens: [{ tipo, descricao, valorCents, vencimento, origem,
 *     referenciaId }] } ] }
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user))
    return json({ error: "Apenas administradores." }, user ? 403 : 401);
  return json(await listarInadimplentes());
}
