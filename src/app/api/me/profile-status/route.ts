import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { cardExportMissing } from "@/lib/id-card-export";

/**
 * O que falta para o cadastro estar completo, para o toast de cobrança
 * a cada login. Usa a MESMA verificação da exportação da carteirinha
 * (cardExportMissing) — não duplique a regra em outro lugar. Sem
 * sessão, devolve lista vazia (ninguém logado não é erro).
 */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return json({ missing: [] });
  return json({ missing: cardExportMissing(me) });
}
