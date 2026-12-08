import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getPerson, listPeople } from "@/lib/communications";

export const dynamic = "force-dynamic";

/**
 * Pessoas com quem dá para conversar: somente nome de exibição, foto/avatar
 * já público, naipe e categoria. Nunca e-mail, telefone ou dados privados.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const people = await listPeople(user.id);
  // A própria pessoa (para o avatar de Você nos resultados da busca):
  // listPeople exclui quem está logado, então ela vem separada.
  const me = await getPerson(user.id);
  return json({ people, me });
}
