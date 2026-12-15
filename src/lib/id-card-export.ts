/**
 * Regra da exportação da carteirinha em PDF: só exporta quando todos os
 * dados pessoais estão preenchidos corretamente E a pessoa tem foto 3x4.
 * WhatsApp e Instagram não entram na conta (são os únicos opcionais);
 * nome artístico e história também não (são conteúdo do perfil, não
 * dados pessoais). Quem já tem cadastro continua válido — a regra só
 * trava a exportação até completar o que falta.
 *
 * A MESMA lista de pendências alimenta o toast de cobrança a cada login
 * (ver /api/me/profile-status): não duplique esta lógica em outro lugar.
 * O documento, o telefone e o código postal seguem o país da pessoa:
 * Brasil usa CPF/RG, CEP e telefone com DDD; fora do Brasil vale o
 * documento principal do país, sem nunca exigir CPF de quem não é do BR.
 */
import {
  getCountry,
  isValidCpf,
  isValidIsoDate,
  isValidPhoneFor,
  isValidPostalFor,
  isValidRg,
  normalizeCountry,
} from "./form-masks";

export type CardExportData = {
  firstName?: string | null;
  lastName?: string | null;
  instrument?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  cpf?: string | null;
  rg?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  emergencyName?: string | null;
  emergencyPhone?: string | null;
  bloodType?: string | null;
  shirtSize?: string | null;
  hasPortrait: boolean;
  country?: string | null;
  documentId?: string | null;
};

export type MissingItem = { key: string; label: string; href: string };

const PERFIL = "/configuracoes?aba=perfil";
const FOTOS = "/configuracoes?aba=fotos";

/** Lista o que falta para liberar a exportação (vazia = pode exportar). */
export function cardExportMissing(m: CardExportData): MissingItem[] {
  const missing: MissingItem[] = [];
  const country = normalizeCountry(m.country);
  const cfg = getCountry(country);
  if (!m.firstName?.trim() || !m.lastName?.trim())
    missing.push({ key: "nome", label: "Nome completo", href: PERFIL });
  if (!m.instrument?.trim()) missing.push({ key: "instrumento", label: "Instrumento", href: PERFIL });
  if (!m.birthDate || !isValidIsoDate(m.birthDate))
    missing.push({ key: "nascimento", label: "Data de nascimento", href: PERFIL });
  if (!m.birthPlace?.trim()) missing.push({ key: "nascimento-local", label: "Local de nascimento", href: PERFIL });
  if (country === "BR") {
    if (!m.cpf || !isValidCpf(m.cpf)) missing.push({ key: "cpf", label: "CPF válido", href: PERFIL });
    if (!m.rg || !isValidRg(m.rg)) missing.push({ key: "rg", label: "RG válido", href: PERFIL });
  } else {
    const { isValidDocument } = cfg;
    if (!m.documentId || !isValidDocument(m.documentId))
      missing.push({ key: "documento", label: `${cfg.docLabel} válido`, href: PERFIL });
  }
  if (!m.phone || !isValidPhoneFor(country, m.phone)) missing.push({ key: "telefone", label: "Telefone válido", href: PERFIL });
  if (!m.address?.trim()) missing.push({ key: "endereco", label: "Endereço", href: PERFIL });
  if (!m.city?.trim()) missing.push({ key: "cidade", label: "Cidade", href: PERFIL });
  if (!m.state?.trim()) missing.push({ key: "uf", label: cfg.stateLabel, href: PERFIL });
  if (!m.zip || !isValidPostalFor(country, m.zip)) missing.push({ key: "cep", label: `${cfg.postalLabel} válido`, href: PERFIL });
  if (!m.emergencyName?.trim())
    missing.push({ key: "emergencia", label: "Contato de emergência", href: PERFIL });
  if (!m.emergencyPhone || !isValidPhoneFor(country, m.emergencyPhone))
    missing.push({ key: "emergencia-tel", label: "Telefone de emergência válido", href: PERFIL });
  if (!m.bloodType?.trim()) missing.push({ key: "sangue", label: "Tipo sanguíneo", href: PERFIL });
  if (!m.shirtSize?.trim()) missing.push({ key: "camiseta", label: "Tamanho da camiseta", href: PERFIL });
  if (!m.hasPortrait) missing.push({ key: "foto", label: "Foto 3×4", href: FOTOS });
  return missing;
}

export function canExportCard(m: CardExportData): boolean {
  return cardExportMissing(m).length === 0;
}
