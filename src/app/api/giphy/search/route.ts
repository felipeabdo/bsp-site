import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Busca de figurinhas do Giphy — proxy do servidor, chave fora do cliente.
 *
 * O Giphy é gratuito com chave beta: criar um app em developers.giphy.com
 * (conta grátis) dá uma chave na hora, limitada a 100 chamadas por hora
 * (e 50 resultados por chamada). A chave de produção, para passar disso,
 * precisa de pedido no painel do Giphy e tem preço a combinar com eles.
 * Os termos do Giphy exigem mostrar a atribuição "Powered by GIPHY" onde
 * os resultados aparecem (o painel do chat mostra) e pedem classificação
 * etária — aqui é `rating=pg`.
 *
 * Para ligar: colocar `GIPHY_API_KEY=<chave>` no `.env.local` do servidor
 * e reiniciar. Sem a chave, a rota responde `configured: false` e o
 * cliente mostra o que falta, sem quebrar nada.
 *
 * A chave fica só no servidor: o navegador nunca vê `GIPHY_API_KEY`.
 * Cache curto (2 min) por busca, para não queimar o limite de 100/hora
 * com a mesma pesquisa repetida.
 */

const GIPHY_API = "https://api.giphy.com/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_SEND_BYTES = 3 * 1024 * 1024;

type GiphyImage = {
  url?: string;
  width?: string;
  height?: string;
  size?: string;
};

type GiphyItem = {
  id?: string;
  title?: string;
  url?: string;
  images?: Record<string, GiphyImage | undefined>;
};

type GiphyApiResponse = {
  data?: GiphyItem[];
  pagination?: { total_count?: number; count?: number; offset?: number };
};

const cache = new Map<string, { at: number; data: unknown }>();

function pickSendImage(images: Record<string, GiphyImage | undefined>): {
  url: string;
  width: number;
  height: number;
} | null {
  // `downsized` tem mais qualidade; se passar de 3 MB (limite da
  // figurinha), cai para `fixed_width` (200 px), que quase sempre cabe.
  const downsized = images.downsized;
  if (downsized?.url) {
    const size = Number(downsized.size ?? "0");
    if (!size || size <= MAX_SEND_BYTES) {
      return {
        url: downsized.url,
        width: Number(downsized.width ?? "0") || 0,
        height: Number(downsized.height ?? "0") || 0,
      };
    }
  }
  const fixed = images.fixed_width;
  if (fixed?.url) {
    return {
      url: fixed.url,
      width: Number(fixed.width ?? "0") || 0,
      height: Number(fixed.height ?? "0") || 0,
    };
  }
  return null;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para buscar figurinhas." }, 401);
  const apiKey = process.env.GIPHY_API_KEY?.trim();
  if (!apiKey) {
    return json({ configured: false, results: [], total: 0, hasMore: false });
  }
  const params = new URL(req.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  const limit = Math.min(50, Math.max(1, Number(params.get("limit") ?? "24") || 24));
  const offset = Math.max(0, Number(params.get("offset") ?? "0") || 0);
  const cacheKey = `${query}|${limit}|${offset}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return json(cached.data);

  const endpoint = query ? "stickers/search" : "stickers/trending";
  const upstream = new URL(`${GIPHY_API}/${endpoint}`);
  upstream.searchParams.set("api_key", apiKey);
  upstream.searchParams.set("limit", String(limit));
  upstream.searchParams.set("offset", String(offset));
  upstream.searchParams.set("rating", "pg");
  upstream.searchParams.set("lang", "pt");
  if (query) upstream.searchParams.set("q", query);

  let response: Response;
  try {
    response = await fetch(upstream.toString(), {
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return json({ error: "Não consegui falar com o Giphy agora. Tente de novo." }, 502);
  }
  if (response.status === 429) {
    return json(
      { error: "O Giphy avisou que passamos do limite de buscas por hora. Tente de novo mais tarde." },
      429,
    );
  }
  if (response.status === 401 || response.status === 403) {
    return json(
      { error: "A chave do Giphy não foi aceita. Confira a GIPHY_API_KEY no servidor." },
      502,
    );
  }
  if (!response.ok) {
    return json({ error: "O Giphy não respondeu à busca. Tente de novo." }, 502);
  }
  const payload = (await response.json().catch(() => null)) as GiphyApiResponse | null;
  const items = Array.isArray(payload?.data) ? payload.data : [];
  const results = items.flatMap((item) => {
    const images = item.images ?? {};
    const send = pickSendImage(images);
    if (!send) return [];
    const preview =
      images.fixed_width_small?.url ??
      images.fixed_height_small?.url ??
      send.url;
    return [
      {
        id: typeof item.id === "string" ? item.id : "",
        title: (typeof item.title === "string" && item.title.trim()) || "Figurinha do Giphy",
        previewUrl: preview,
        sendUrl: send.url,
        width: send.width,
        height: send.height,
        pageUrl: typeof item.url === "string" ? item.url : "https://giphy.com",
      },
    ];
  });
  const total = payload?.pagination?.total_count ?? results.length;
  const data = {
    configured: true,
    results,
    total,
    hasMore: offset + results.length < total,
  };
  cache.set(cacheKey, { at: Date.now(), data });
  return json(data);
}
