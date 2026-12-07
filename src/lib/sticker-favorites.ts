/**
 * Figurinhas favoritas — só neste aparelho, como no WhatsApp.
 *
 * Favoritar é por pessoa/aparelho: a lista vive no localStorage deste
 * navegador/celular e NUNCA viaja ao servidor nem aparece para a outra
 * pessoa da conversa. Desfavoritar nunca apaga nada da biblioteca.
 *
 * A chave identifica a figurinha de forma estável:
 * - figurinha do bloco: `bsp:<id>` (o slug oficial, ex.: `bsp:tridente`);
 * - figurinha pessoal (importada, criada ou recebida): `personal:<syncKey>`
 *   (o SHA-256 dos bytes, o mesmo usado na sincronização entre aparelhos).
 * Assim a favorita continua valendo depois de fechar e reabrir o site, e
 * continua valendo se a figurinha viajar para outro aparelho pelo sync.
 */

export type FavoriteEntry = {
  key: string;
  addedAt: number;
};

const FAVORITES_KEY = "bsp-sticker-favorites";

/** Chave de favorita de uma figurinha do bloco. */
export function favoriteKeyForBsp(id: string): string {
  return `bsp:${id}`;
}

/** Chave de favorita de uma figurinha pessoal (pelo hash dos bytes). */
export function favoriteKeyForPersonal(syncKey: string): string {
  return `personal:${syncKey}`;
}

function parseStored(raw: string | null): FavoriteEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is FavoriteEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as FavoriteEntry).key === "string" &&
        typeof (entry as FavoriteEntry).addedAt === "number",
    );
  } catch {
    return [];
  }
}

function store(favorites: FavoriteEntry[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  } catch {
    // Sem armazenamento local: favoritar só vale nesta sessão.
  }
}

/** Lista de favoritas deste aparelho, da mais recente para a mais antiga. */
export function listFavorites(): FavoriteEntry[] {
  try {
    return parseStored(localStorage.getItem(FAVORITES_KEY)).sort(
      (a, b) => b.addedAt - a.addedAt,
    );
  } catch {
    return [];
  }
}

/** Esta chave já está favoritada neste aparelho? */
export function isFavoriteKey(key: string): boolean {
  return listFavorites().some((entry) => entry.key === key);
}

/**
 * Marca ou desmarca uma favorita. Devolve a lista nova (para o estado
 * da tela) e se a figurinha ficou favoritada.
 */
export function setFavoriteKey(
  key: string,
  value: boolean,
): { favorited: boolean; favorites: FavoriteEntry[] } {
  const current = listFavorites();
  if (value) {
    if (current.some((entry) => entry.key === key)) {
      return { favorited: true, favorites: current };
    }
    const next = [{ key, addedAt: Date.now() }, ...current];
    store(next);
    return { favorited: true, favorites: next };
  }
  const next = current.filter((entry) => entry.key !== key);
  store(next);
  return { favorited: false, favorites: next };
}

/** Inverte o estado de uma favorita (tocar na estrela). */
export function toggleFavoriteKey(
  key: string,
): { favorited: boolean; favorites: FavoriteEntry[] } {
  return setFavoriteKey(key, !isFavoriteKey(key));
}
