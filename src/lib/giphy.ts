/**
 * Busca de figurinhas do Giphy — só cliente, sem chave aqui.
 *
 * A chave do Giphy NUNCA vem para o navegador: o cliente fala só com a
 * rota `/api/giphy/search` do próprio site, e é o servidor que chama o
 * Giphy com a chave guardada em `GIPHY_API_KEY` (.env.local).
 * Sem chave configurada no servidor, a rota responde `configured: false`
 * e a aba do Giphy explica o que falta, em vez de quebrar.
 */

export type GiphyStickerResult = {
  /** Id do Giphy (estável; vira parte do nome do arquivo ao enviar). */
  id: string;
  title: string;
  /** Prévia pequena e animada para a grade de resultados. */
  previewUrl: string;
  /** GIF em tamanho de envio (até 3 MB, cabe no limite de figurinha). */
  sendUrl: string;
  width: number;
  height: number;
  /** Página da figurinha no Giphy (crédito). */
  pageUrl: string;
};

export type GiphySearchResponse = {
  configured: boolean;
  results: GiphyStickerResult[];
  total: number;
  hasMore: boolean;
  error?: string;
};

/**
 * Busca figurinhas (em português, `lang=pt` no servidor) ou, sem texto,
 * traz as figurinhas em alta no Giphy. `offset` pagina ("Carregar mais").
 */
export async function searchGiphy(
  query: string,
  offset = 0,
): Promise<GiphySearchResponse> {
  const params = new URLSearchParams({ offset: String(offset) });
  if (query.trim()) params.set("q", query.trim());
  const response = await fetch(`/api/giphy/search?${params.toString()}`, {
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as Partial<GiphySearchResponse> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || "Não consegui buscar no Giphy. Tente de novo.");
  }
  return {
    configured: data.configured ?? false,
    results: Array.isArray(data.results) ? data.results : [],
    total: typeof data.total === "number" ? data.total : 0,
    hasMore: data.hasMore ?? false,
    error: data.error,
  };
}
