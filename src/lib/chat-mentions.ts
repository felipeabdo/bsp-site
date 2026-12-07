/**
 * Menções com @ nas conversas em grupo — funções puras, sem banco nem
 * APIs do navegador (dá para testar com node puro).
 *
 * Como funciona:
 * - No campo de mensagem de um grupo, "@" abre a lista de participantes;
 *   o que vem depois do @ filtra por nome, sem diferenciar acentos nem
 *   maiúsculas ("jessica" acha "Jéssica").
 * - Escolher alguém insere "@Nome Completo " no texto. Na hora de enviar,
 *   o aparelho extrai quem foi mencionado e manda os ids junto com a
 *   mensagem (o servidor valida que só membros do grupo são mencionados);
 *   o texto continua levando o "@Nome" para todo mundo ler.
 * - Na bolha, o "@Nome" aparece destacado a partir dos ids que o servidor
 *   guardou; sem eles (mensagem antiga do cache), casa "@Nome" com os
 *   membros do grupo. A cifra não atrapalha: os ids viajam como metadado
 *   (como o remetente) e o texto é decifrado no aparelho antes de pintar.
 *
 * Na conversa privada não há lista: só há uma pessoa do outro lado.
 */

/** O mínimo que uma menção precisa saber de uma pessoa. */
export type MentionPerson = {
  id: number;
  displayName: string;
};

/** Compara nomes sem diferenciar acentos nem maiúsculas/minúsculas. */
export function normalizeMentionText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Primeiro nome ("Maria" de "Maria Silva"). */
export function firstNameOf(person: MentionPerson): string {
  return person.displayName.trim().split(/\s+/)[0] ?? person.displayName;
}

function normChar(char: string): string {
  return char
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isNameChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(char);
}

/**
 * Casa `name` com o texto a partir de `pos`, sem diferenciar acentos nem
 * maiúsculas. Devolve quantos caracteres do texto o nome consumiu, ou -1
 * quando não casa. Exige fronteira depois do nome: "@Maria" casa com
 * "Maria Silva", mas não com "Mariana".
 */
function matchNameAt(text: string, pos: number, name: string): number {
  let textIndex = pos;
  let nameIndex = 0;
  while (nameIndex < name.length) {
    if (textIndex >= text.length) return -1;
    const textChar = normChar(text[textIndex]);
    const nameChar = normChar(name[nameIndex]);
    if (textChar === "") {
      textIndex += 1;
      continue;
    }
    if (nameChar === "") {
      nameIndex += 1;
      continue;
    }
    if (textChar !== nameChar) return -1;
    textIndex += 1;
    nameIndex += 1;
  }
  if (isNameChar(text[textIndex])) return -1;
  return textIndex - pos;
}

/** "@" válido para menção: começo do texto ou depois de espaço/quebra. */
function mentionAtOk(text: string, at: number): boolean {
  if (at === 0) return true;
  const before = text[at - 1];
  return before === " " || before === "\n" || before === "\t";
}

/**
 * Acha o "@..." que está sendo digitado antes do cursor. A consulta pode
 * ter letras, espaços, acentos, hífen e apóstrofo (nome completo).
 * Devolve null fora de uma menção: e-mail ("a@b.com") não abre a lista,
 * nem "@Maria," (a vírgula fecha a menção).
 */
export function findMentionQuery(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at === -1) return null;
  if (!mentionAtOk(before, at)) return null;
  const query = before.slice(at + 1);
  if (/[\n@]/.test(query)) return null;
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ'’\- ]*$/.test(query)) return null;
  return { start: at, query };
}

/** Participantes que batem com a consulta, sem acento/maiúscula. */
export function filterMentionCandidates<T extends MentionPerson>(
  members: T[],
  query: string,
  excludeUserId?: number,
): T[] {
  const term = normalizeMentionText(query);
  const listed = members.filter((member) => member.id !== excludeUserId);
  if (term === "") {
    return [...listed].sort((a, b) =>
      a.displayName.localeCompare(b.displayName, "pt-BR"),
    );
  }
  return listed
    .filter(
      (member) =>
        normalizeMentionText(member.displayName).includes(term) ||
        normalizeMentionText(firstNameOf(member)).includes(term),
    )
    .sort((a, b) => {
      const aStarts =
        normalizeMentionText(firstNameOf(a)).startsWith(term) ||
        normalizeMentionText(a.displayName).startsWith(term);
      const bStarts =
        normalizeMentionText(firstNameOf(b)).startsWith(term) ||
        normalizeMentionText(b.displayName).startsWith(term);
      if (aStarts !== bStarts) return aStarts ? -1 : 1;
      return a.displayName.localeCompare(b.displayName, "pt-BR");
    });
}

/**
 * A lista de menção continua aberta enquanto a pessoa está digitando um
 * nome — e fecha quando a menção terminou:
 * - "@" sozinho lista todo mundo;
 * - a consulta precisa ser o começo do nome ("je" acha "Jéssica") ou uma
 *   só palavra no meio dele ("@Silva" acha "Jéssica Silva");
 * - nome completo (ou primeiro nome) seguido de espaço fecha a lista —
 *   é o que acontece ao escolher na lista ("@Jéssica Silva ") e ao
 *   continuar a frase depois da menção ("@Maria Silva foi…").
 * Sem isso, a lista reabriria sozinha depois de inserir a menção.
 */
export function isMentionQueryLive(query: string, members: MentionPerson[]): boolean {
  if (query === "") return true;
  const term = normalizeMentionText(query);
  if (term === "") return false;
  if (query.endsWith(" ")) {
    const complete = members.some(
      (member) =>
        normalizeMentionText(member.displayName) === term ||
        normalizeMentionText(firstNameOf(member)) === term,
    );
    if (complete) return false;
  }
  const singleWord = !term.includes(" ");
  return members.some((member) => {
    const full = normalizeMentionText(member.displayName);
    const first = normalizeMentionText(firstNameOf(member));
    if (full.startsWith(term) || first.startsWith(term)) return true;
    return singleWord && full.includes(term);
  });
}

/**
 * Insere "@Nome Completo " no lugar do "@..." digitado e devolve o texto
 * novo com o cursor depois do espaço final.
 */
export function insertMention(
  text: string,
  queryStart: number,
  caret: number,
  person: MentionPerson,
): { text: string; caret: number } {
  const inserted = `@${person.displayName} `;
  return {
    text: text.slice(0, queryStart) + inserted + text.slice(caret),
    caret: queryStart + inserted.length,
  };
}

type NameCandidate = { userId: number; name: string; firstName: boolean };

/** Nomes para casar, do mais comprido para o mais curto (nome completo antes do primeiro nome). */
function nameCandidates(
  members: MentionPerson[],
  onlyUserIds?: number[],
): NameCandidate[] {
  const allowed =
    onlyUserIds === undefined
      ? members
      : members.filter((member) => onlyUserIds.includes(member.id));
  const candidates: NameCandidate[] = [];
  for (const member of allowed) {
    candidates.push({ userId: member.id, name: member.displayName, firstName: false });
    const first = firstNameOf(member);
    if (first !== member.displayName) {
      candidates.push({ userId: member.id, name: first, firstName: true });
    }
  }
  return candidates.sort((a, b) => b.name.length - a.name.length);
}

/**
 * Quem foi mencionado no texto final: cada "@Nome" é comparado com o nome
 * completo e com o primeiro nome dos membros. Primeiro nome só vale quando
 * é único no grupo: com duas "Maria", "@Maria" não marca ninguém — a
 * pessoa escolhe na lista (que insere o nome completo).
 */
export function extractMentionedIds(
  text: string,
  members: MentionPerson[],
): number[] {
  const found = new Set<number>();
  const candidates = nameCandidates(members);
  // Primeiro nome ambíguo não marca ninguém.
  const firstNameCounts = new Map<string, number>();
  for (const member of members) {
    const first = normalizeMentionText(firstNameOf(member));
    firstNameCounts.set(first, (firstNameCounts.get(first) ?? 0) + 1);
  }
  let index = 0;
  while (index < text.length) {
    const at = text.indexOf("@", index);
    if (at === -1) break;
    index = at + 1;
    if (!mentionAtOk(text, at)) continue;
    const after = at + 1;
    let matched: NameCandidate | null = null;
    let consumed = 0;
    for (const candidate of candidates) {
      const length = matchNameAt(text, after, candidate.name);
      if (length === -1) continue;
      // Primeiro nome ambíguo: ignora e tenta o próximo candidato.
      if (
        candidate.firstName &&
        (firstNameCounts.get(normalizeMentionText(candidate.name)) ?? 0) > 1
      ) {
        continue;
      }
      matched = candidate;
      consumed = length;
      break;
    }
    if (matched) {
      found.add(matched.userId);
      index = after + consumed;
    }
  }
  return [...found];
}

export type MentionSegment = {
  text: string;
  /** null = texto comum; número = id de quem foi mencionado. */
  mentionedUserId: number | null;
};

/**
 * Divide o texto em trechos para destacar as menções na bolha.
 * `mentionedIds` (do servidor) é a fonte da verdade: só os "@Nome" de
 * quem está nele viram destaque. Sem ele (mensagem antiga do cache),
 * casa "@Nome" com qualquer membro do grupo.
 */
export function splitMessageMentions(
  text: string,
  members: MentionPerson[],
  mentionedIds?: number[],
): MentionSegment[] {
  const segments: MentionSegment[] = [];
  const candidates = nameCandidates(members, mentionedIds);
  let index = 0;
  let plainStart = 0;
  const pushPlain = (end: number) => {
    if (end > plainStart) {
      segments.push({ text: text.slice(plainStart, end), mentionedUserId: null });
    }
  };
  while (index < text.length) {
    const at = text.indexOf("@", index);
    if (at === -1) break;
    index = at + 1;
    if (!mentionAtOk(text, at)) continue;
    const after = at + 1;
    let matched: NameCandidate | null = null;
    let consumed = 0;
    for (const candidate of candidates) {
      const length = matchNameAt(text, after, candidate.name);
      if (length === -1) continue;
      matched = candidate;
      consumed = length;
      break;
    }
    if (!matched) continue;
    pushPlain(at);
    segments.push({
      text: text.slice(at, after + consumed),
      mentionedUserId: matched.userId,
    });
    index = after + consumed;
    plainStart = index;
  }
  pushPlain(text.length);
  return segments.length > 0 ? segments : [{ text, mentionedUserId: null }];
}
