// Rascunho local do estúdio: editar (grade, pauta, transpor,
// ajustes) fica só no aparelho, em localStorage, e sobrevive a
// recarregar a página. Nada aqui chama o servidor: o servidor só
// entra quando a pessoa salva/publica/envia de propósito.
const PREFIX = "bsp:studio-draft:v1:";

export function loadStudioDraft<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    return parsed && typeof parsed === "object" && "data" in parsed ? (parsed.data ?? null) : null;
  } catch {
    return null;
  }
}

export function saveStudioDraft<T>(key: string, data: T): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Armazenamento local bloqueado ou cheio: a edição continua na
    // memória da página, sem travar nem chamar o servidor.
  }
}

export function clearStudioDraft(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // idem
  }
}
