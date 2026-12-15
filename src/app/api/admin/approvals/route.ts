import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isMusicAdmin } from "@/lib/music-admin";
import { json, readBody, str } from "@/lib/api";

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user)) return null;
  return user;
}

/** Lista de cadastros aguardando aprovação (só admin). */
export async function GET() {
  if (!(await requireAdmin())) return json({ error: "Acesso restrito ao admin." }, 403);
  try {
    const rows = await db
      .select({
        id: users.id,
        memberId: users.memberId,
        firstName: users.firstName,
        lastName: users.lastName,
        stageName: users.stageName,
        email: users.email,
        instrument: users.instrument,
        category: users.category,
        joinYear: users.joinYear,
        phone: users.phone,
        whatsapp: users.whatsapp,
        city: users.city,
        state: users.state,
        country: users.country,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(eq(users.approvalStatus, "pendente"), eq(users.isDemo, false)))
      .orderBy(asc(users.createdAt));
    return json({ pending: rows });
  } catch {
    // Migração 0013 pendente: sem coluna, não há como listar pendentes.
    return json({ pending: [] });
  }
}

/** Aprova ou recusa um cadastro pendente (só admin). */
export async function POST(req: Request) {
  if (!(await requireAdmin())) return json({ error: "Acesso restrito ao admin." }, 403);
  const b = await readBody(req);
  const userId = Number(b.userId);
  const action = str(b.action, 10);
  if (!Number.isInteger(userId) || (action !== "aprovar" && action !== "recusar"))
    return json({ error: "Ação inválida." }, 400);
  const approvalStatus = action === "aprovar" ? "aprovado" : "recusado";
  try {
    await db.update(users).set({ approvalStatus }).where(eq(users.id, userId));
  } catch {
    return json({ error: "Não foi possível atualizar. Aplique a migração 0013 no banco." }, 500);
  }
  return json({ ok: true });
}
