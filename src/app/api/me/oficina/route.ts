import { eq } from "drizzle-orm";
import { db } from "@/db";
import { oficinaEnrollments } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json } from "@/lib/api";

/** O rail da área do integrante mostra "Oficina" só para quem tem
 *  matrícula na oficina ou é admin (mesma regra da aba Oficina do
 *  painel). Sem sessão, 401; sem as tabelas da oficina (migração
 *  pendente), responde false em vez de quebrar. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return json({ error: "Faça login para continuar." }, 401);
  let enrolled = false;
  try {
    const rows = await db
      .select({ memberId: oficinaEnrollments.memberId })
      .from(oficinaEnrollments)
      .where(eq(oficinaEnrollments.memberId, me.memberId))
      .limit(1);
    enrolled = rows.length > 0;
  } catch {
    enrolled = false;
  }
  return json({ showOficina: enrolled || isMusicAdmin(me) });
}
