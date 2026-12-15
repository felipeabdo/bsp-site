/**
 * Máscaras e validação de documentos e contatos brasileiros, usadas no
 * cadastro e na edição do perfil. Tudo puro (sem dependências), para
 * poder ser usado no navegador e no servidor.
 */

export const digitsOnly = (v: string) => v.replace(/\D/g, "");

/** CPF: só digita os números, formata 000.000.000-00. */
export function maskCpf(v: string): string {
  const d = digitsOnly(v).slice(0, 11);
  let out = d.slice(0, 3);
  if (d.length > 3) out += "." + d.slice(3, 6);
  if (d.length > 6) out += "." + d.slice(6, 9);
  if (d.length > 9) out += "-" + d.slice(9, 11);
  return out;
}

/** Valida o CPF pelos dois dígitos verificadores. */
export function isValidCpf(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (base: string, start: number) => {
    let sum = 0;
    for (let i = 0; i < base.length; i++) sum += Number(base[i]) * (start - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(d.slice(0, 9), 10) === Number(d[9]) && dv(d.slice(0, 10), 11) === Number(d[10]);
}

/** RG: 00.000.000-0 (o dígito final pode ser X). */
export function maskRg(v: string): string {
  const c = v
    .toUpperCase()
    .replace(/[^0-9X]/g, "")
    .slice(0, 9);
  let out = c.slice(0, 2);
  if (c.length > 2) out += "." + c.slice(2, 5);
  if (c.length > 5) out += "." + c.slice(5, 8);
  if (c.length > 8) out += "-" + c.slice(8);
  return out;
}

/** RG com 8 ou 9 caracteres, o último podendo ser X. */
export function isValidRg(v: string): boolean {
  const c = v.toUpperCase().replace(/[^0-9X]/g, "");
  return /^[0-9]{7,8}[0-9X]$/.test(c);
}

/** Data: só digita os números, formata DD/MM/AAAA. */
export function maskDate(v: string): string {
  const d = digitsOnly(v).slice(0, 8);
  let out = d.slice(0, 2);
  if (d.length > 2) out += "/" + d.slice(2, 4);
  if (d.length > 4) out += "/" + d.slice(4, 8);
  return out;
}

export function parseBrDate(v: string): { day: number; month: number; year: number } | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return { day, month, year };
}

/** Data de nascimento real, no passado, a partir de 1900. */
export function isValidBirthDate(v: string): boolean {
  const p = parseBrDate(v);
  if (!p) return false;
  if (p.year < 1900) return false;
  const dt = new Date(p.year, p.month - 1, p.day);
  return dt <= new Date();
}

/** DD/MM/AAAA -> AAAA-MM-DD (formato que o banco guarda). */
export function dateBrToIso(v: string): string | null {
  const p = parseBrDate(v);
  if (!p) return null;
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** AAAA-MM-DD -> DD/MM/AAAA (formato que a pessoa digita). */
export function dateIsoToBr(v: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Data ISO real, no passado (para validar o que já está no banco). */
export function isValidIsoDate(v: string | null | undefined): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day && dt <= new Date();
}

/** CEP: só digita os números, formata 00000-000. */
export function maskCep(v: string): string {
  const d = digitsOnly(v).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export const isValidCep = (v: string) => digitsOnly(v).length === 8;

/** Tira o código do país (+55) quando vem junto, para validar e formatar. */
function normalizePhoneDigits(v: string): string {
  const d = digitsOnly(v);
  return d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
}

/** Telefone: (00) 0000-0000 ou (00) 00000-0000, conforme os dígitos. */
export function maskPhone(v: string): string {
  const d = normalizePhoneDigits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Telefone com DDD válido e 10 ou 11 dígitos (celular com 9 na frente). */
export function isValidPhone(v: string): boolean {
  const d = normalizePhoneDigits(v);
  if (d.length !== 10 && d.length !== 11) return false;
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  if (d.length === 11 && d[2] !== "9") return false;
  return true;
}

export type CepAddress = { logradouro: string; bairro: string; localidade: string; uf: string };

/** Busca o endereço pelo CEP (via rota própria, que consulta o ViaCEP). */
export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const d = digitsOnly(cep);
  if (d.length !== 8) return null;
  try {
    const res = await fetch(`/api/cep/${d}`);
    if (!res.ok) return null;
    const j = await res.json();
    if (!j || j.erro) return null;
    return {
      logradouro: j.logradouro ?? "",
      bairro: j.bairro ?? "",
      localidade: j.localidade ?? "",
      uf: j.uf ?? "",
    };
  } catch {
    return null;
  }
}

/** Campos pessoais/documentos/contato usados na validação do cadastro e do perfil. */
export type MemberProfileFields = {
  firstName: string;
  lastName: string;
  birthDate: string; // DD/MM/AAAA (o que a pessoa digita)
  birthPlace: string;
  cpf: string;
  rg: string;
  gender: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  emergencyName: string;
  emergencyPhone: string;
  bloodType: string;
  shirtSize: string;
  instrument: string;
};

/** Passo "Você": nome, nascimento, naturalidade, CPF, RG e gênero. */
export function validatePersonal(d: MemberProfileFields): string {
  if (!d.firstName.trim() || !d.lastName.trim()) return "Informe nome e sobrenome.";
  if (!isValidBirthDate(d.birthDate)) return "Informe uma data de nascimento válida (DD/MM/AAAA).";
  if (!d.birthPlace.trim()) return "Informe seu local de nascimento.";
  if (!isValidCpf(d.cpf)) return "Informe um CPF válido.";
  if (!isValidRg(d.rg)) return "Informe um RG válido.";
  if (!d.gender) return "Selecione seu gênero.";
  return "";
}

/** Passo "Contato": telefone, endereço (com CEP), emergência, sangue e camiseta. */
export function validateContact(d: MemberProfileFields): string {
  if (!isValidPhone(d.phone)) return "Informe um telefone válido com DDD.";
  if (!d.address.trim()) return "Informe seu endereço.";
  if (!d.city.trim()) return "Informe sua cidade.";
  if (!d.state.trim()) return "Informe a UF.";
  if (!isValidCep(d.zip)) return "Informe um CEP válido.";
  if (!d.emergencyName.trim()) return "Informe o nome do contato de emergência.";
  if (!isValidPhone(d.emergencyPhone)) return "Informe um telefone de emergência válido com DDD.";
  if (!d.bloodType) return "Selecione seu tipo sanguíneo.";
  if (!d.shirtSize) return "Selecione o tamanho da camiseta.";
  return "";
}

/** Passo "No bloco": instrumento (o resto do passo tem regra própria). */
export function validateBlock(d: MemberProfileFields): string {
  if (!d.instrument) return "Selecione seu instrumento.";
  return "";
}
