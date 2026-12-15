import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import { CATEGORIES, isEmail, json, readBody, str } from "@/lib/api";
import { getCountry, isValidCpf, isValidDocumentFor, isValidIsoDate, isValidPhoneFor, isValidPostalFor, isValidRg, normalizeCountry } from "@/lib/form-masks";
import { clientIp, rateLimitResponse, takeRateLimitSlot } from "@/lib/rate-limit";
import { ensureSeed, formatMemberId, nextSequence } from "@/lib/members";

export async function POST(req: Request) {
  const b = await readBody(req);
  const email = str(b.email, 160)?.toLowerCase() ?? "";
  const password = typeof b.password === "string" ? b.password : "";
  const firstName = str(b.firstName, 80);
  const lastName = str(b.lastName, 120);
  const birthDate = str(b.birthDate, 10);
  const birthPlace = str(b.birthPlace, 120);
  const joinYear = Number(b.joinYear);
  const category = str(b.category, 20) ?? "atual";
  const currentYear = new Date().getFullYear();

  // Criação de contas em massa: 5 cadastros por IP a cada hora.
  const retryAfter = takeRateLimitSlot(`register:${clientIp(req)}`, 5, 60 * 60_000);
  if (retryAfter !== null) return rateLimitResponse(retryAfter);
  if (!isEmail(email)) return json({ error: "Informe um e-mail válido." }, 400);
  if (password.length < 8) return json({ error: "A senha precisa ter pelo menos 8 caracteres." }, 400);
  if (!firstName || !lastName) return json({ error: "Informe nome e sobrenome." }, 400);
  if (!birthDate || !isValidIsoDate(birthDate)) return json({ error: "Informe uma data de nascimento válida." }, 400);
  if (!birthPlace) return json({ error: "Informe o local de nascimento." }, 400);
  const country = normalizeCountry(typeof b.country === "string" ? b.country : "BR");
  const cfg = getCountry(country);
  const cpf = str(b.cpf, 14);
  const rg = str(b.rg, 14);
  const documentId = str(b.documentId, 40);
  const phone = str(b.phone, 30);
  const address = str(b.address, 200);
  const city = str(b.city, 100);
  const state = str(b.state, 40);
  const zip = str(b.zip, 12);
  const emergencyName = str(b.emergencyName, 120);
  const emergencyPhone = str(b.emergencyPhone, 30);
  const bloodType = str(b.bloodType, 6);
  const shirtSize = str(b.shirtSize, 6);
  const instrument = str(b.instrument, 60);
  const gender = str(b.gender, 30);
  if (country === "BR") {
    if (!cpf || !isValidCpf(cpf)) return json({ error: "Informe um CPF válido." }, 400);
    if (!rg || !isValidRg(rg)) return json({ error: "Informe um RG válido." }, 400);
  } else if (!documentId || !isValidDocumentFor(country, documentId)) {
    return json({ error: `Informe um ${cfg.docLabel} válido.` }, 400);
  }
  if (!phone || !isValidPhoneFor(country, phone)) return json({ error: "Informe um telefone válido com DDI." }, 400);
  if (!address) return json({ error: "Informe seu endereço." }, 400);
  if (!city) return json({ error: "Informe sua cidade." }, 400);
  if (!state) return json({ error: `Informe ${cfg.stateLabel}.` }, 400);
  if (!zip || !isValidPostalFor(country, zip)) return json({ error: `Informe um ${cfg.postalLabel} válido.` }, 400);
  if (!emergencyName) return json({ error: "Informe o nome do contato de emergência." }, 400);
  if (!emergencyPhone || !isValidPhoneFor(country, emergencyPhone)) return json({ error: "Informe um telefone de emergência válido com DDI." }, 400);
  if (!bloodType) return json({ error: "Selecione seu tipo sanguíneo." }, 400);
  if (!shirtSize) return json({ error: "Selecione o tamanho da camiseta." }, 400);
  if (!instrument) return json({ error: "Selecione seu instrumento." }, 400);
  if (!gender) return json({ error: "Selecione seu gênero." }, 400);
  if (!Number.isInteger(joinYear) || joinYear < 2013 || joinYear > currentYear)
    return json({ error: `O ano de ingresso deve estar entre 2013 e ${currentYear}.` }, 400);
  if (!(CATEGORIES as readonly string[]).includes(category)) return json({ error: "Categoria inválida." }, 400);
  if (category === "fundador" && joinYear !== 2013)
    return json({ error: "Fundadores ingressaram em 2013. Ajuste o ano de ingresso." }, 400);

  await ensureSeed();

  try {
    const created = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${1000 + joinYear}::bigint)`);
      const seq = await nextSequenceTx(joinYear, tx);
      const memberId = formatMemberId(joinYear, seq);
      const silhouette = b.silhouette === "f" ? "f" : "m";
      const [row] = await tx
        .insert(users)
        .values({
          memberId,
          joinYear,
          seq,
          email,
          passwordHash: hashPassword(password),
          firstName,
          lastName,
          stageName: str(b.stageName, 80),
          birthDate,
          birthPlace,
          address,
          city,
          state,
          zip,
          phone,
          gender,
          silhouette,
          category,
          instrument,
          leftYear: category === "ex" && Number(b.leftYear) >= joinYear ? Number(b.leftYear) : null,
          bio: str(b.bio, 2000),
          approvalStatus: "pendente",
          instagram: str(b.instagram, 60)?.replace(/^@/, "") ?? null,
          whatsapp: str(b.whatsapp, 30),
          bloodType,
          emergencyName,
          emergencyPhone,
          shirtSize,
        })
        .returning({ id: users.id, memberId: users.memberId });
      // CPF/RG: salvos à parte para o cadastro não quebrar enquanto a
      // migração 0011 não foi aplicada no banco.
      try {
        await tx.update(users).set({ cpf, rg }).where(eq(users.id, row.id));
      } catch {
        // Migração 0011 pendente: CPF/RG ficam para completar depois.
      }
      // País/documento: salvos à parte para o cadastro não quebrar
      // enquanto a migração 0012 não foi aplicada no banco.
      try {
        await tx.update(users).set({ country, documentId: country === "BR" ? null : documentId }).where(eq(users.id, row.id));
      } catch {
        // Migração 0012 pendente: país/documento ficam para completar depois.
      }
      return row;
    });
    // Sem sessao: o acesso so e liberado apos a aprovacao do admin.
    return json({ ok: true, memberId: created.memberId, pending: true });
  } catch (e) {
    const msg = String((e as { message?: string }).message ?? e);
    if (msg.includes("users_email_unique") || msg.includes("duplicate key"))
      return json({ error: "Já existe um cadastro com esse e-mail." }, 409);
    console.error(e);
    return json({ error: "Não foi possível concluir o cadastro. Tente novamente." }, 500);
  }
}

async function nextSequenceTx(year: number, tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
  const res = await tx.execute(
    sql`select coalesce(max(seq), 0) as max from users where join_year = ${year} and is_demo = false`,
  );
  const max = Number((res.rows[0] as { max: number | string }).max);
  void nextSequence;
  return max + 1;
}
