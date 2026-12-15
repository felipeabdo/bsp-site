/**
 * Regra da exportação da carteirinha em PDF: só exporta quando todos os
 * dados pessoais estão preenchidos corretamente E a pessoa tem foto 3x4.
 * WhatsApp e Instagram não entram na conta (são os únicos opcionais);
 * nome artístico e história também não (são conteúdo do perfil, não
 * dados pessoais). Quem já tem cadastro continua válido — a regra só
 * trava a exportação até completar o que falta.
 */
import { isValidCep, isValidCpf, isValidIsoDate, isValidPhone, isValidRg } from "./form-masks";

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
};

export type MissingItem = { key: string; label: string; href: string };

const PERFIL = "/configuracoes?aba=perfil";
const FOTOS = "/configuracoes?aba=fotos";

/** Lista o que falta para liberar a exportação (vazia = pode exportar). */
export function cardExportMissing(m: CardExportData): MissingItem[] {
  const missing: MissingItem[] = [];
  if (!m.firstName?.trim() || !m.lastName?.trim())
    missing.push({ key: "nome", label: "Nome completo", href: PERFIL });
  if (!m.instrument?.trim()) missing.push({ key: "instrumento", label: "Instrumento", href: PERFIL });
  if (!m.birthDate || !isValidIsoDate(m.birthDate))
    missing.push({ key: "nascimento", label: "Data de nascimento", href: PERFIL });
  if (!m.birthPlace?.trim()) missing.push({ key: "nascimento-local", label: "Local de nascimento", href: PERFIL });
  if (!m.cpf || !isValidCpf(m.cpf)) missing.push({ key: "cpf", label: "CPF válido", href: PERFIL });
  if (!m.rg || !isValidRg(m.rg)) missing.push({ key: "rg", label: "RG válido", href: PERFIL });
  if (!m.phone || !isValidPhone(m.phone)) missing.push({ key: "telefone", label: "Telefone válido", href: PERFIL });
  if (!m.address?.trim()) missing.push({ key: "endereco", label: "Endereço", href: PERFIL });
  if (!m.city?.trim()) missing.push({ key: "cidade", label: "Cidade", href: PERFIL });
  if (!m.state?.trim()) missing.push({ key: "uf", label: "UF", href: PERFIL });
  if (!m.zip || !isValidCep(m.zip)) missing.push({ key: "cep", label: "CEP válido", href: PERFIL });
  if (!m.emergencyName?.trim())
    missing.push({ key: "emergencia", label: "Contato de emergência", href: PERFIL });
  if (!m.emergencyPhone || !isValidPhone(m.emergencyPhone))
    missing.push({ key: "emergencia-tel", label: "Telefone de emergência válido", href: PERFIL });
  if (!m.bloodType?.trim()) missing.push({ key: "sangue", label: "Tipo sanguíneo", href: PERFIL });
  if (!m.shirtSize?.trim()) missing.push({ key: "camiseta", label: "Tamanho da camiseta", href: PERFIL });
  if (!m.hasPortrait) missing.push({ key: "foto", label: "Foto 3×4", href: FOTOS });
  return missing;
}

export function canExportCard(m: CardExportData): boolean {
  return cardExportMissing(m).length === 0;
}
