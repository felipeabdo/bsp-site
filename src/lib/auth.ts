import { cache } from "react";
import { cookies } from "next/headers";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { memberColumns, type PublicMember } from "@/lib/members";

const COOKIE = "bsp_session";
const SESSION_DAYS = 30;

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = scryptSync(password, salt, 64);
  const original = Buffer.from(hash, "hex");
  return original.length === test.length && timingSafeEqual(original, test);
}

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ id: sha(token), userId, expiresAt });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, sha(token)));
  jar.delete(COOKIE);
}

export type CurrentUser = PublicMember & {
  email: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
  gender: string | null;
  bloodType: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  shirtSize: string | null;
  showContact: boolean;
  createdAt: Date;
  cpf: string | null;
  rg: string | null;
  country: string | null;
  documentId: string | null;
};

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({
      ...memberColumns,
      whatsapp: users.whatsapp,
      email: users.email,
      birthDate: users.birthDate,
      birthPlace: users.birthPlace,
      address: users.address,
      city: users.city,
      state: users.state,
      zip: users.zip,
      phone: users.phone,
      gender: users.gender,
      bloodType: users.bloodType,
      emergencyName: users.emergencyName,
      emergencyPhone: users.emergencyPhone,
      shirtSize: users.shirtSize,
      showContact: users.showContact,
      createdAt: users.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, sha(token)))
    .limit(1);
  const row = rows[0];
  if (!row || row.expiresAt < new Date()) return null;
  const { expiresAt: _e, ...user } = row;
  void _e;
  // CPF/RG vivem em colunas próprias (migração 0011) e país/documento
  // em colunas próprias (migração 0012): busca à parte para não quebrar
  // o login enquanto a migração não foi aplicada no banco.
  let cpf: string | null = null;
  let rg: string | null = null;
  let country: string | null = null;
  let documentId: string | null = null;
  try {
    const extra = await db
      .select({ cpf: users.cpf, rg: users.rg })
      .from(users)
      .where(eq(users.id, row.id))
      .limit(1);
    cpf = extra[0]?.cpf ?? null;
    rg = extra[0]?.rg ?? null;
  } catch {
    // Migração 0011 pendente: CPF/RG indisponíveis até lá.
  }
  try {
    const extra = await db
      .select({ country: users.country, documentId: users.documentId })
      .from(users)
      .where(eq(users.id, row.id))
      .limit(1);
    country = extra[0]?.country ?? null;
    documentId = extra[0]?.documentId ?? null;
  } catch {
    // Migração 0012 pendente: país/documento indisponíveis até lá (vale BR).
  }
  return { ...user, cpf, rg, country, documentId };
});
