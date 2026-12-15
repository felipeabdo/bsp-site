import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { CATEGORIES, json, readBody, str } from "@/lib/api";
import { getCountry, isValidCpf, isValidDocumentFor, isValidIsoDate, isValidPhoneFor, isValidPostalFor, isValidRg, normalizeCountry } from "@/lib/form-masks";

/** Quem está logado (só o id): a janelinha de mensagens precisa saber
 *  quem sou eu para mostrar só o que chegou dos outros.
 *  Sem sessão devolve 200 com id null em vez de 401: "ninguém logado"
 *  não é erro, é estado esperado — e assim o navegador não registra
 *  "Failed to load resource: 401" no console de quem visita deslogado. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return json({ id: null });
  return json({ id: me.id });
}

export async function PATCH(req: Request) {
  const me = await getCurrentUser();
  if (!me) return json({ error: "Faça login para continuar." }, 401);
  const b = await readBody(req);
  const category = str(b.category, 20);
  const set: Partial<typeof users.$inferInsert> = {};

  const firstName = str(b.firstName, 80);
  const lastName = str(b.lastName, 120);
  if (!firstName || !lastName) return json({ error: "Nome e sobrenome são obrigatórios." }, 400);
  const birthDate = str(b.birthDate, 10);
  if (birthDate && !isValidIsoDate(birthDate)) return json({ error: "Informe uma data de nascimento válida (DD/MM/AAAA)." }, 400);
  if (!str(b.birthPlace, 120)) return json({ error: "Informe seu local de nascimento." }, 400);
  const country = normalizeCountry(typeof b.country === "string" ? b.country : "BR");
  const cfg = getCountry(country);
  const cpf = str(b.cpf, 14);
  const rg = str(b.rg, 14);
  const documentId = str(b.documentId, 40);
  if (country === "BR") {
    if (!cpf || !isValidCpf(cpf)) return json({ error: "Informe um CPF válido." }, 400);
    if (!rg || !isValidRg(rg)) return json({ error: "Informe um RG válido." }, 400);
  } else if (!documentId || !isValidDocumentFor(country, documentId)) {
    return json({ error: `Informe um ${cfg.docLabel} válido.` }, 400);
  }
  const phone = str(b.phone, 30);
  if (!phone || !isValidPhoneFor(country, phone)) return json({ error: "Informe um telefone válido com DDI." }, 400);
  if (!str(b.address, 200)) return json({ error: "Informe seu endereço." }, 400);
  if (!str(b.city, 100)) return json({ error: "Informe sua cidade." }, 400);
  if (!str(b.state, 40)) return json({ error: `Informe ${cfg.stateLabel}.` }, 400);
  const zip = str(b.zip, 12);
  if (!zip || !isValidPostalFor(country, zip)) return json({ error: `Informe um ${cfg.postalLabel} válido.` }, 400);
  if (!str(b.emergencyName, 120)) return json({ error: "Informe o nome do contato de emergência." }, 400);
  const emergencyPhone = str(b.emergencyPhone, 30);
  if (!emergencyPhone || !isValidPhoneFor(country, emergencyPhone)) return json({ error: "Informe um telefone de emergência válido com DDD." }, 400);
  if (!str(b.bloodType, 6)) return json({ error: "Selecione seu tipo sanguíneo." }, 400);
  if (!str(b.shirtSize, 6)) return json({ error: "Selecione o tamanho da camiseta." }, 400);
  if (!str(b.instrument, 60)) return json({ error: "Selecione seu instrumento." }, 400);
  if (!str(b.gender, 30)) return json({ error: "Selecione seu gênero." }, 400);
  set.firstName = firstName;
  set.lastName = lastName;
  set.stageName = str(b.stageName, 80);
  set.birthDate = birthDate;
  set.birthPlace = str(b.birthPlace, 120);
  set.address = str(b.address, 200);
  set.city = str(b.city, 100);
  set.state = str(b.state, 40);
  set.zip = zip;
  set.phone = phone;
  set.gender = str(b.gender, 30);
  set.silhouette = b.silhouette === "f" ? "f" : "m";
  set.instrument = str(b.instrument, 60);
  set.bio = str(b.bio, 2000);
  set.instagram = str(b.instagram, 60)?.replace(/^@/, "") ?? null;
  set.whatsapp = str(b.whatsapp, 30);
  set.showContact = b.showContact !== false;
  set.bloodType = str(b.bloodType, 6);
  set.emergencyName = str(b.emergencyName, 120);
  set.emergencyPhone = emergencyPhone;
  set.shirtSize = str(b.shirtSize, 6);
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    if (category === "fundador" && me.joinYear !== 2013)
      return json({ error: "Somente quem ingressou em 2013 pode ser fundador." }, 400);
    set.category = category;
    set.leftYear = category === "ex" && Number(b.leftYear) >= me.joinYear ? Number(b.leftYear) : null;
  }
  await db.update(users).set(set).where(eq(users.id, me.id));
  // CPF/RG: salvos à parte para a edição não quebrar enquanto a migração
  // 0011 não foi aplicada no banco.
  let cpfRgPending = false;
  try {
    await db.update(users).set({ cpf, rg }).where(eq(users.id, me.id));
  } catch (e) {
    if (String((e as { message?: string }).message ?? "").includes("does not exist")) cpfRgPending = true;
    else throw e;
  }
  // País/documento: salvos à parte enquanto a migração 0012 não foi aplicada.
  let countryPending = false;
  try {
    await db.update(users).set({ country, documentId: country === "BR" ? null : documentId }).where(eq(users.id, me.id));
  } catch (e) {
    if (String((e as { message?: string }).message ?? "").includes("does not exist")) countryPending = true;
    else throw e;
  }
  return json({ ok: true, ...(cpfRgPending ? { cpfRgPending: true } : {}), ...(countryPending ? { countryPending: true } : {}) });
}
