import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import { estatisticasPortal, resumoPortal } from "@/lib/portal-financeiro";

export const dynamic = "force-dynamic";

/**
 * GET /api/financeiro — resumo geral + estatísticas do período.
 * Só administradores (isMusicAdmin): sem login -> 401, não-admin -> 403.
 *
 * Query params (todos opcionais):
 * - preset=dia|semana|mes|periodo (sem preset, vale o mês corrente;
 *   com de/ate e sem preset, vale periodo)
 * - de, ate: AAAA-MM-DD (obrigatórios com preset=periodo)
 *
 * Resposta: { resumo, estatisticas }
 * - resumo: totais de todos os tempos + últimas 5 compras.
 * - estatisticas: entradas, saídas, lucro, sobra, taxa de inadimplência
 *   do período resolvido (ver src/lib/portal-financeiro.ts).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user))
    return json({ error: "Apenas administradores." }, user ? 403 : 401);
  const url = new URL(req.url);
  const preset = url.searchParams.get("preset");
  const de = url.searchParams.get("de");
  const ate = url.searchParams.get("ate");
  try {
    const [resumo, estatisticas] = await Promise.all([
      resumoPortal(),
      estatisticasPortal({ de, ate, preset }),
    ]);
    return json({ resumo, estatisticas });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Não foi possível calcular." }, 400);
  }
}
