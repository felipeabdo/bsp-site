import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";
import { getPerson, listPeople } from "@/lib/communications";
import { isMusicAdmin } from "@/lib/music-admin";

export const dynamic = "force-dynamic";

/**
 * Pessoas com quem dá para conversar: somente nome de exibição, foto/avatar
 * já público, naipe e categoria. Nunca e-mail, telefone ou dados privados.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para ver as conversas." }, 401);
  const people = await listPeople(user.id);
  // A própria pessoa (para o avatar de Você nos resultados da busca):
  // listPeople exclui quem está logado, então ela vem separada.
  const me = await getPerson(user.id);
  // Para o envio de estudos (?estudo=1): quem não é admin só vê os
  // administradores — a direção do envio é admin → qualquer pessoa e
  // pessoa → admin. Os outros usos (conversa geral) continuam com a
  // lista completa; o servidor continua barrando o envio fora da regra.
  const forStudy = new URL(req.url).searchParams.get("estudo") === "1";
  const visible = forStudy && !isMusicAdmin(user)
    ? people.filter((person) => isMusicAdmin({ memberId: person.memberId, email: null }))
    : people;
  return json({ people: visible, me });
}
