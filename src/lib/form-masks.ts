/**
 * Máscaras e validação de documentos e contatos por país, usadas no
 * cadastro e na edição do perfil. Tudo puro (sem dependências), para
 * poder ser usado no navegador e no servidor.
 *
 * O Brasil continua exatamente como era (CPF/RG, CEP com ViaCEP,
 * telefone com DDD). Para os outros países, cada um tem o documento
 * principal dele, o código postal e o telefone no formato local. Onde
 * não há regra conhecida ou cobertura gratuita confiável, o campo é
 * genérico e o endereço é preenchido à mão, sem travar o cadastro.
 */

export const digitsOnly = (v: string) => v.replace(/\D/g, "");

/* ─────────────────────────── Países ─────────────────────────── */

export type CountryCode =
  | "BR" | "PT" | "US" | "AR" | "ES" | "FR" | "DE" | "IT"
  | "GB" | "CA" | "MX" | "CL" | "UY" | "PY" | "JP" | "ZZ";

export type DateOrder = "DMY" | "MDY" | "YMD";
export type PostalLookup = "viacep" | "zippopotam" | null;

export type CountryConfig = {
  code: CountryCode;
  name: string;
  ddi: string; // sem o "+"
  dateOrder: DateOrder;
  datePlaceholder: string;
  /** Rótulo do documento principal do país. */
  docLabel: string;
  docPlaceholder: string;
  docHint?: string;
  postalLabel: string;
  postalPlaceholder: string;
  stateLabel: string;
  /** De onde vem o autocomplete do código postal (null = manual). */
  postalLookup: PostalLookup;
  maskDocument: (v: string) => string;
  isValidDocument: (v: string) => boolean;
  maskPostal: (v: string) => string;
  isValidPostal: (v: string) => boolean;
  maskPhone: (v: string) => string;
  isValidPhone: (v: string) => boolean;
};

/** Agrupa dígitos nos blocos indicados (ex.: [3, 3, 4] -> "212 555 0134"). */
function groupDigits(d: string, groups: number[], sep = " "): string {
  let out = "";
  let i = 0;
  for (const g of groups) {
    if (i >= d.length) break;
    if (out) out += sep;
    out += d.slice(i, i + g);
    i += g;
  }
  if (i < d.length) out += sep + d.slice(i);
  return out;
}

/** Máscara de telefone genérica: "+DDI <nacional agrupado>". */
function maskPhoneIntl(ddi: string, maxNational: number, groups: number[]) {
  return (v: string): string => {
    let d = digitsOnly(v);
    if (d.startsWith(ddi)) d = d.slice(ddi.length);
    d = d.slice(0, maxNational);
    if (!d) return "";
    return `+${ddi} ${groupDigits(d, groups)}`;
  };
}

/** Validação de telefone genérica: nacional com N dígitos e início permitido. */
function isValidPhoneIntl(ddi: string, min: number, max: number, start?: RegExp) {
  return (v: string): boolean => {
    let d = digitsOnly(v);
    if (d.startsWith(ddi)) d = d.slice(ddi.length);
    // Sem o DDI na frente, aceita o nacional puro (o formulário já mostra o DDI).
    if (d.length < min || d.length > max) return false;
    if (start && !start.test(d)) return false;
    return true;
  };
}

/* ── Documentos ── */

/** NIF português: 9 dígitos, primeiro em 1,2,3,5,6,8,9, dígito mod 11. */
function isValidNif(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 9 || !/^[1235689]/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(d[i]) * (9 - i);
  const r = 11 - (sum % 11);
  return Number(d[8]) === (r >= 10 ? 0 : r);
}

/** SSN americano: AAA-GG-SSSS, área 001–665/667–899, grupo e série ≠ 0. */
function isValidSsn(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 9) return false;
  const area = Number(d.slice(0, 3));
  const group = Number(d.slice(3, 5));
  const serial = Number(d.slice(5, 9));
  if (area === 0 || area === 666 || area >= 900) return false;
  if (group === 0 || serial === 0) return false;
  return true;
}

/** DNI/NIE espanhol: 8 dígitos + letra (tabela mod 23); NIE começa em X/Y/Z. */
const ES_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
function isValidEsDoc(v: string): boolean {
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(v.toUpperCase().replace(/[^0-9XYZ]/g, ""));
  if (!m) return false;
  const prefix = m[1] === "X" ? "0" : m[1] === "Y" ? "1" : m[1] === "Z" ? "2" : "";
  const num = Number(prefix + m[2]);
  return ES_LETTERS[num % 23] === m[3];
}

/** NIR francês: 13 dígitos + chave (97 − resto da divisão por 97). */
function isValidNir(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 15) return false;
  // Resto da divisão por 97, dígito a dígito (sem BigInt).
  let rem = 0;
  for (let i = 0; i < 13; i++) rem = (rem * 10 + Number(d[i])) % 97;
  const key = Number(d.slice(13));
  return key === 97 - rem;
}

/** Codice fiscale italiano: formato + dígito verificador (posições pares/ímpares). */
const CF_ODD: Record<string, number> = {
  "0": 1, "1": 0, "2": 5, "3": 7, "4": 9, "5": 13, "6": 15, "7": 17, "8": 19, "9": 21,
  A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21, K: 2, L: 4, M: 18,
  N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
};
function isValidCodiceFiscale(v: string): boolean {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/.test(c)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const ch = c[i];
    sum += i % 2 === 0 ? CF_ODD[ch] : /[0-9]/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 65;
  }
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[sum % 26] === c[15];
}

/** National Insurance (Reino Unido): 2 letras + 6 dígitos + letra, com exclusões. */
function isValidNino(v: string): boolean {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-CEGHJ-PR-TW-Z]{2}\d{6}[A-D]$/.test(c)) return false;
  const prefix = c.slice(0, 2);
  if (["BG", "GB", "NK", "KN", "TN", "ZZ"].includes(prefix)) return false;
  if ("DFIQUV".includes(c[1])) return false;
  return true;
}

/** SIN canadense: 9 dígitos com Luhn. */
function luhn(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
function isValidSin(v: string): boolean {
  const d = digitsOnly(v);
  return d.length === 9 && luhn(d);
}

/** CURP mexicana: formato de 18 caracteres + dígito verificador mod 10. */
function isValidCurp(v: string): boolean {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(c)) return false;
  const val = (ch: string) => (/[0-9]/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 55);
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += val(c[i]) * (18 - i);
  return Number(c[17]) === (10 - (sum % 10)) % 10;
}

/** RUT chileno: 7–8 dígitos + dígito verificador mod 11 (0 ou K). */
function rutDv(num: string): string {
  let sum = 0;
  let mult = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    sum += Number(num[i]) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}
function isValidRut(v: string): boolean {
  const c = v.toUpperCase().replace(/[^0-9K]/g, "");
  if (c.length < 8 || c.length > 9) return false;
  return rutDv(c.slice(0, -1)) === c.slice(-1);
}

/** Cédula uruguaia: 8 dígitos, dígito pelos pesos 2,9,8,7,6,3,4. */
function isValidCiUy(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 8) return false;
  const w = [2, 9, 8, 7, 6, 3, 4];
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(d[i]) * w[i];
  return Number(d[7]) === (10 - (sum % 10)) % 10;
}

/** My Number japonês: 12 dígitos, dígito mod 11 (pesos 2–7 da direita). */
function isValidMyNumber(v: string): boolean {
  const d = digitsOnly(v);
  if (d.length !== 12) return false;
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    const digit = Number(d[10 - i]);
    sum += digit * (2 + (i % 6));
  }
  const r = 11 - (sum % 11);
  return Number(d[11]) === (r > 9 ? 0 : r);
}

/* ── Máscaras de documento ── */
const maskPlain = (max: number, groups?: number[]) => (v: string) => {
  const d = digitsOnly(v).slice(0, max);
  return groups ? groupDigits(d, groups) : d;
};
const maskAlnum = (max: number) => (v: string) =>
  v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);

/* ─────────────────────────── Tabela de países ─────────────────────────── */

export const COUNTRIES: CountryConfig[] = [
  {
    code: "BR", name: "Brasil", ddi: "55", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "CPF", docPlaceholder: "000.000.000-00",
    postalLabel: "CEP", postalPlaceholder: "00000-000", stateLabel: "UF", postalLookup: "viacep",
    maskDocument: (v) => maskCpf(v), isValidDocument: (v) => isValidCpf(v),
    maskPostal: (v) => maskCep(v), isValidPostal: (v) => isValidCep(v),
    maskPhone: (v) => maskPhone(v), isValidPhone: (v) => isValidPhone(v),
  },
  {
    code: "PT", name: "Portugal", ddi: "351", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "NIF", docPlaceholder: "123 456 789", docHint: "Número de Identificação Fiscal (9 dígitos).",
    postalLabel: "Código postal", postalPlaceholder: "1000-100", stateLabel: "Distrito", postalLookup: "zippopotam",
    maskDocument: maskPlain(9, [3, 3, 3]), isValidDocument: isValidNif,
    maskPostal: (v) => {
      const d = digitsOnly(v).slice(0, 7);
      return d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d;
    },
    isValidPostal: (v) => digitsOnly(v).length === 7,
    maskPhone: maskPhoneIntl("351", 9, [3, 3, 3]), isValidPhone: isValidPhoneIntl("351", 9, 9, /^[29]/),
  },
  {
    code: "US", name: "Estados Unidos", ddi: "1", dateOrder: "MDY", datePlaceholder: "MM/DD/AAAA",
    docLabel: "SSN", docPlaceholder: "000-00-0000", docHint: "Social Security Number.",
    postalLabel: "ZIP code", postalPlaceholder: "90210", stateLabel: "Estado", postalLookup: "zippopotam",
    maskDocument: (v) => {
      const d = digitsOnly(v).slice(0, 9);
      let out = d.slice(0, 3);
      if (d.length > 3) out += "-" + d.slice(3, 5);
      if (d.length > 5) out += "-" + d.slice(5);
      return out;
    },
    isValidDocument: isValidSsn,
    maskPostal: (v) => {
      const d = digitsOnly(v).slice(0, 9);
      return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
    },
    isValidPostal: (v) => {
      const d = digitsOnly(v);
      return d.length === 5 || d.length === 9;
    },
    maskPhone: (v) => {
      const m = maskPhoneIntl("1", 10, [3, 3, 4])(v);
      return m.replace(/^\+1 (\d{3}) (\d{3}) (\d{4})$/, "+1 ($1) $2-$3");
    },
    isValidPhone: isValidPhoneIntl("1", 10, 10, /^[2-9]/),
  },
  {
    code: "AR", name: "Argentina", ddi: "54", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "DNI", docPlaceholder: "12.345.678", docHint: "Documento Nacional de Identidad.",
    postalLabel: "Código postal", postalPlaceholder: "C1425", stateLabel: "Província", postalLookup: null,
    maskDocument: (v) => groupDigits(digitsOnly(v).slice(0, 8), [2, 3, 3], "."),
    isValidDocument: (v) => {
      const d = digitsOnly(v);
      return d.length === 7 || d.length === 8;
    },
    maskPostal: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5),
    isValidPostal: (v) => /^[A-Z]?\d{4}$/.test(v.toUpperCase().replace(/[^A-Z0-9]/g, "")),
    maskPhone: maskPhoneIntl("54", 10, [2, 4, 4]), isValidPhone: isValidPhoneIntl("54", 10, 10),
  },
  {
    code: "ES", name: "Espanha", ddi: "34", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "DNI / NIE", docPlaceholder: "12345678Z", docHint: "DNI (8 dígitos + letra) ou NIE (X/Y/Z + 7 dígitos + letra).",
    postalLabel: "Código postal", postalPlaceholder: "28001", stateLabel: "Província", postalLookup: "zippopotam",
    maskDocument: maskAlnum(9), isValidDocument: isValidEsDoc,
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: maskPhoneIntl("34", 9, [3, 3, 3]), isValidPhone: isValidPhoneIntl("34", 9, 9, /^[679]/),
  },
  {
    code: "FR", name: "França", ddi: "33", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Nº de Sécurité sociale", docPlaceholder: "1 23 45 67 890 123 45",
    docHint: "Numéro de Sécurité sociale (13 dígitos + chave de 2).",
    postalLabel: "Code postal", postalPlaceholder: "75001", stateLabel: "Département", postalLookup: "zippopotam",
    maskDocument: (v) => groupDigits(digitsOnly(v).slice(0, 15), [1, 2, 2, 2, 3, 3, 2]),
    isValidDocument: isValidNir,
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: (v) => {
      let d = digitsOnly(v);
      if (d.startsWith("33")) d = d.slice(2);
      d = d.slice(0, 10);
      return d ? `+33 ${groupDigits(d, [2, 2, 2, 2, 2])}` : "";
    },
    isValidPhone: (v) => {
      let d = digitsOnly(v);
      if (d.startsWith("33")) d = d.slice(2);
      return d.length === 10 && /^0[67]/.test(d);
    },
  },
  {
    code: "DE", name: "Alemanha", ddi: "49", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Steuer-ID", docPlaceholder: "12345678901",
    docHint: "Steueridentifikationsnummer (11 dígitos). Validação só de formato.",
    postalLabel: "Postleitzahl", postalPlaceholder: "10115", stateLabel: "Bundesland", postalLookup: "zippopotam",
    maskDocument: maskPlain(11), isValidDocument: (v) => {
      const d = digitsOnly(v);
      return d.length === 11 && !/^(\d)\1{10}$/.test(d) && d[0] !== "0";
    },
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: maskPhoneIntl("49", 12, [3, 4, 5]), isValidPhone: isValidPhoneIntl("49", 10, 12, /^1/),
  },
  {
    code: "IT", name: "Itália", ddi: "39", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Codice fiscale", docPlaceholder: "RSSMRA80A01H501U",
    docHint: "Codice fiscale (16 caracteres).",
    postalLabel: "CAP", postalPlaceholder: "00100", stateLabel: "Província", postalLookup: "zippopotam",
    maskDocument: maskAlnum(16), isValidDocument: isValidCodiceFiscale,
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: maskPhoneIntl("39", 10, [3, 7]), isValidPhone: isValidPhoneIntl("39", 9, 10, /^[03]/),
  },
  {
    code: "GB", name: "Reino Unido", ddi: "44", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "National Insurance number", docPlaceholder: "QQ 12 34 56 C",
    docHint: "National Insurance number (2 letras + 6 dígitos + letra).",
    postalLabel: "Postcode", postalPlaceholder: "SW1A 1AA", stateLabel: "Condado", postalLookup: null,
    maskDocument: (v) => {
      const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 9);
      return groupDigits(c, [2, 2, 2, 2, 1]).trim();
    },
    isValidDocument: isValidNino,
    maskPostal: (v) => {
      const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
      return c.length > 3 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c;
    },
    isValidPostal: (v) => /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/.test(v.toUpperCase().trim()),
    maskPhone: maskPhoneIntl("44", 11, [5, 6]), isValidPhone: isValidPhoneIntl("44", 10, 11, /^[127]/),
  },
  {
    code: "CA", name: "Canadá", ddi: "1", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "SIN", docPlaceholder: "123 456 789", docHint: "Social Insurance Number (9 dígitos).",
    postalLabel: "Postal code", postalPlaceholder: "K1A 0B1", stateLabel: "Província", postalLookup: null,
    maskDocument: maskPlain(9, [3, 3, 3]), isValidDocument: isValidSin,
    maskPostal: (v) => {
      const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      return c.length > 3 ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
    },
    isValidPostal: (v) => /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/.test(v.toUpperCase()),
    maskPhone: (v) => {
      const m = maskPhoneIntl("1", 10, [3, 3, 4])(v);
      return m.replace(/^\+1 (\d{3}) (\d{3}) (\d{4})$/, "+1 ($1) $2-$3");
    },
    isValidPhone: isValidPhoneIntl("1", 10, 10, /^[2-9]/),
  },
  {
    code: "MX", name: "México", ddi: "52", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "CURP", docPlaceholder: "ABCD800101HDFXXX00",
    docHint: "Clave Única de Registro de Población (18 caracteres).",
    postalLabel: "Código postal", postalPlaceholder: "06600", stateLabel: "Estado", postalLookup: "zippopotam",
    maskDocument: maskAlnum(18), isValidDocument: isValidCurp,
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: maskPhoneIntl("52", 10, [2, 4, 4]), isValidPhone: isValidPhoneIntl("52", 10, 10),
  },
  {
    code: "CL", name: "Chile", ddi: "56", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "RUT", docPlaceholder: "12.345.678-9", docHint: "Rol Único Tributario (dígito verificador).",
    postalLabel: "Código postal", postalPlaceholder: "8320000", stateLabel: "Región", postalLookup: null,
    maskDocument: (v) => {
      const c = v.toUpperCase().replace(/[^0-9K]/g, "").slice(0, 9);
      if (c.length <= 1) return c;
      const body = c.slice(0, -1);
      const dv = c.slice(-1);
      return `${groupDigits(body, [2, 3, 3], ".")}-${dv}`;
    },
    isValidDocument: isValidRut,
    maskPostal: maskPlain(7), isValidPostal: (v) => digitsOnly(v).length === 7,
    maskPhone: maskPhoneIntl("56", 9, [1, 4, 4]), isValidPhone: isValidPhoneIntl("56", 9, 9, /^[92]/),
  },
  {
    code: "UY", name: "Uruguai", ddi: "598", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Cédula de Identidad", docPlaceholder: "4.567.890-1",
    docHint: "Cédula de Identidad (8 dígitos, com dígito verificador).",
    postalLabel: "Código postal", postalPlaceholder: "11000", stateLabel: "Departamento", postalLookup: null,
    maskDocument: (v) => {
      const d = digitsOnly(v).slice(0, 8);
      return d.length > 7 ? `${groupDigits(d.slice(0, 7), [1, 3, 3], ".")}-${d.slice(7)}` : groupDigits(d, [1, 3, 3], ".");
    },
    isValidDocument: isValidCiUy,
    maskPostal: maskPlain(5), isValidPostal: (v) => digitsOnly(v).length === 5,
    maskPhone: maskPhoneIntl("598", 9, [3, 3, 3]), isValidPhone: isValidPhoneIntl("598", 8, 9, /^0?9/),
  },
  {
    code: "PY", name: "Paraguai", ddi: "595", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Cédula de Identidad", docPlaceholder: "1.234.567",
    docHint: "Cédula de Identidad Civil (só números).",
    postalLabel: "Código postal", postalPlaceholder: "1001", stateLabel: "Departamento", postalLookup: null,
    maskDocument: (v) => groupDigits(digitsOnly(v).slice(0, 8), [1, 3, 3], "."),
    isValidDocument: (v) => {
      const d = digitsOnly(v);
      return d.length >= 6 && d.length <= 8;
    },
    maskPostal: maskPlain(4), isValidPostal: (v) => digitsOnly(v).length === 4,
    maskPhone: maskPhoneIntl("595", 10, [4, 6]), isValidPhone: isValidPhoneIntl("595", 9, 10, /^0?9/),
  },
  {
    code: "JP", name: "Japão", ddi: "81", dateOrder: "YMD", datePlaceholder: "AAAA/MM/DD",
    docLabel: "My Number", docPlaceholder: "123456789012",
    docHint: "Número pessoal (My Number, 12 dígitos, com dígito verificador).",
    postalLabel: "Código postal", postalPlaceholder: "100-0001", stateLabel: "Prefeitura", postalLookup: "zippopotam",
    maskDocument: maskPlain(12, [4, 4, 4]), isValidDocument: isValidMyNumber,
    maskPostal: (v) => {
      const d = digitsOnly(v).slice(0, 7);
      return d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
    },
    isValidPostal: (v) => digitsOnly(v).length === 7,
    maskPhone: (v) => {
      let d = digitsOnly(v);
      if (d.startsWith("81")) d = d.slice(2);
      d = d.slice(0, 11);
      if (!d) return "";
      if (d.length <= 3) return `+81 ${d}`;
      if (d.length <= 7) return `+81 ${d.slice(0, 3)}-${d.slice(3)}`;
      return `+81 ${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
    },
    isValidPhone: (v) => {
      let d = digitsOnly(v);
      if (d.startsWith("81")) d = d.slice(2);
      return (d.length === 10 || d.length === 11) && /^(0?[789]0|0[1-9])/.test(d);
    },
  },
  {
    code: "ZZ", name: "Outro país", ddi: "", dateOrder: "DMY", datePlaceholder: "DD/MM/AAAA",
    docLabel: "Documento de identidade", docPlaceholder: "Número do documento",
    docHint: "Documento de identidade do seu país.",
    postalLabel: "Código postal", postalPlaceholder: "", stateLabel: "Estado / Província", postalLookup: null,
    maskDocument: (v) => v.toUpperCase().replace(/[^A-Z0-9 \-]/g, "").slice(0, 30),
    isValidDocument: (v) => v.trim().replace(/[^A-Z0-9]/gi, "").length >= 4,
    maskPostal: (v) => v.toUpperCase().replace(/[^A-Z0-9 \-]/g, "").slice(0, 12),
    isValidPostal: (v) => v.trim().length >= 3,
    maskPhone: (v) => {
      const plus = v.trim().startsWith("+") ? "+" : "";
      return plus + digitsOnly(v).slice(0, 15);
    },
    isValidPhone: (v) => {
      const d = digitsOnly(v);
      return d.length >= 7 && d.length <= 15;
    },
  },
];

/** Código desconhecido ou vazio vira Brasil (cadastros antigos). */
export function normalizeCountry(code: string | null | undefined): CountryCode {
  const c = (code ?? "").toUpperCase();
  return COUNTRIES.some((x) => x.code === c) ? (c as CountryCode) : "BR";
}

export function getCountry(code: string | null | undefined): CountryConfig {
  return COUNTRIES.find((x) => x.code === normalizeCountry(code))!;
}

/** Países com autocomplete de código postal (fora o Brasil, que usa o ViaCEP). */
export const POSTAL_LOOKUP_COUNTRIES: CountryCode[] = COUNTRIES.filter(
  (c) => c.postalLookup === "zippopotam",
).map((c) => c.code);

/* ── Atalhos por país (usados pelos formulários e pelo servidor) ── */

export const maskDocumentFor = (country: string | null | undefined, v: string) =>
  getCountry(country).maskDocument(v);
export const isValidDocumentFor = (country: string | null | undefined, v: string) =>
  getCountry(country).isValidDocument(v);
export const maskPostalFor = (country: string | null | undefined, v: string) =>
  getCountry(country).maskPostal(v);
export const isValidPostalFor = (country: string | null | undefined, v: string) =>
  getCountry(country).isValidPostal(v);
export const maskPhoneFor = (country: string | null | undefined, v: string) =>
  getCountry(country).maskPhone(v);
export const isValidPhoneFor = (country: string | null | undefined, v: string) =>
  getCountry(country).isValidPhone(v);

/* ─────────────────────────── Brasil (como era) ─────────────────────────── */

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

/* ─────────────────────────── Data de nascimento ─────────────────────────── */

/** Data: só digita os números, formata conforme o país (BR: DD/MM/AAAA). */
export function maskDate(v: string): string {
  return maskDateFor("BR", v);
}

export function maskDateFor(country: string | null | undefined, v: string): string {
  const order = getCountry(country).dateOrder;
  const d = digitsOnly(v).slice(0, 8);
  if (order === "YMD") {
    let out = d.slice(0, 4);
    if (d.length > 4) out += "/" + d.slice(4, 6);
    if (d.length > 6) out += "/" + d.slice(6, 8);
    return out;
  }
  let out = d.slice(0, 2);
  if (d.length > 2) out += "/" + d.slice(2, 4);
  if (d.length > 4) out += "/" + d.slice(4, 8);
  return out;
}

export function parseBrDate(v: string): { day: number; month: number; year: number } | null {
  return parseLocalDate("BR", v);
}

export function parseLocalDate(
  country: string | null | undefined,
  v: string,
): { day: number; month: number; year: number } | null {
  const order = getCountry(country).dateOrder;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  const y = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(v);
  let day: number;
  let month: number;
  let year: number;
  if (order === "YMD") {
    if (!y) return null;
    year = Number(y[1]);
    month = Number(y[2]);
    day = Number(y[3]);
  } else if (order === "MDY") {
    if (!m) return null;
    month = Number(m[1]);
    day = Number(m[2]);
    year = Number(m[3]);
  } else {
    if (!m) return null;
    day = Number(m[1]);
    month = Number(m[2]);
    year = Number(m[3]);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return { day, month, year };
}

/** Data de nascimento real, no passado, a partir de 1900. */
export function isValidBirthDate(v: string): boolean {
  return isValidBirthDateFor("BR", v);
}

export function isValidBirthDateFor(country: string | null | undefined, v: string): boolean {
  const p = parseLocalDate(country, v);
  if (!p) return false;
  if (p.year < 1900) return false;
  const dt = new Date(p.year, p.month - 1, p.day);
  return dt <= new Date();
}

/** DD/MM/AAAA -> AAAA-MM-DD (formato que o banco guarda). */
export function dateBrToIso(v: string): string | null {
  return dateLocalToIso("BR", v);
}

export function dateLocalToIso(country: string | null | undefined, v: string): string | null {
  const p = parseLocalDate(country, v);
  if (!p) return null;
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** AAAA-MM-DD -> DD/MM/AAAA (formato que a pessoa digita). */
export function dateIsoToBr(v: string | null | undefined): string {
  return dateIsoToLocal("BR", v);
}

export function dateIsoToLocal(country: string | null | undefined, v: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  if (!m) return "";
  const order = getCountry(country).dateOrder;
  if (order === "YMD") return `${m[1]}/${m[2]}/${m[3]}`;
  if (order === "MDY") return `${m[2]}/${m[3]}/${m[1]}`;
  return `${m[3]}/${m[2]}/${m[1]}`;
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

/* ─────────────────────────── CEP / código postal ─────────────────────────── */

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

/**
 * Busca o endereço pelo código postal do país: Brasil usa o ViaCEP
 * (rota /api/cep); os países cobertos pelo Zippopotam.us usam a rota
 * própria /api/postal; sem cobertura, devolve null e o endereço é
 * preenchido à mão, sem travar o cadastro.
 */
export async function lookupPostal(
  country: string | null | undefined,
  code: string,
): Promise<CepAddress | null> {
  const cfg = getCountry(country);
  if (cfg.code === "BR") return lookupCep(code);
  if (cfg.postalLookup !== "zippopotam") return null;
  if (!cfg.isValidPostal(code)) return null;
  try {
    const res = await fetch(`/api/postal/${cfg.code}/${encodeURIComponent(code)}`);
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
  birthDate: string; // no formato local do país (o que a pessoa digita)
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
  country?: string;
  documentId?: string;
};

/** Passo "Você": nome, nascimento, naturalidade, documento e gênero. */
export function validatePersonal(d: MemberProfileFields): string {
  const country = normalizeCountry(d.country);
  const cfg = getCountry(country);
  if (!d.firstName.trim() || !d.lastName.trim()) return "Informe nome e sobrenome.";
  if (!isValidBirthDateFor(country, d.birthDate))
    return `Informe uma data de nascimento válida (${cfg.datePlaceholder}).`;
  if (!d.birthPlace.trim()) return "Informe seu local de nascimento.";
  if (country === "BR") {
    if (!isValidCpf(d.cpf)) return "Informe um CPF válido.";
    if (!isValidRg(d.rg)) return "Informe um RG válido.";
  } else if (!isValidDocumentFor(country, d.documentId ?? "")) {
    return `Informe um ${cfg.docLabel} válido.`;
  }
  if (!d.gender) return "Selecione seu gênero.";
  return "";
}

/** Passo "Contato": telefone, endereço (com código postal), emergência, sangue e camiseta. */
export function validateContact(d: MemberProfileFields): string {
  const country = normalizeCountry(d.country);
  const cfg = getCountry(country);
  if (!isValidPhoneFor(country, d.phone)) return "Informe um telefone válido com DDI.";
  if (!d.address.trim()) return "Informe seu endereço.";
  if (!d.city.trim()) return "Informe sua cidade.";
  if (!d.state.trim()) return `Informe ${cfg.stateLabel === "UF" ? "a UF" : `o(a) ${cfg.stateLabel}`}.`;
  if (!isValidPostalFor(country, d.zip)) return `Informe um ${cfg.postalLabel} válido.`;
  if (!d.emergencyName.trim()) return "Informe o nome do contato de emergência.";
  if (!isValidPhoneFor(country, d.emergencyPhone)) return "Informe um telefone de emergência válido com DDI.";
  if (!d.bloodType) return "Selecione seu tipo sanguíneo.";
  if (!d.shirtSize) return "Selecione o tamanho da camiseta.";
  return "";
}

/** Passo "No bloco": instrumento (o resto do passo tem regra própria). */
export function validateBlock(d: MemberProfileFields): string {
  if (!d.instrument) return "Selecione seu instrumento.";
  return "";
}
