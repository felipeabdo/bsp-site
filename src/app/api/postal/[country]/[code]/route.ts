import { json } from "@/lib/api";

/**
 * Consulta de endereço por código postal fora do Brasil (Zippopotam.us,
 * público e gratuito, sem chave). Rota própria do site para a busca não
 * depender de liberar outro domínio no CSP nem de CORS no navegador —
 * mesmo padrão da rota /api/cep (ViaCEP). O Zippopotam devolve cidade e
 * estado, sem rua: quem cadastra confere e completa o endereço à mão.
 * Países sem cobertura no serviço (Reino Unido, Canadá, Argentina,
 * Chile, Uruguai, Paraguai) nem chegam aqui: o formulário deixa o
 * endereço manual e nem chama a rota.
 */
const SUPPORTED = new Set(["US", "PT", "DE", "FR", "ES", "IT", "MX", "JP"]);

export async function GET(_req: Request, ctx: { params: Promise<{ country: string; code: string }> }) {
  const { country, code } = await ctx.params;
  const cc = country.toUpperCase();
  if (!SUPPORTED.has(cc)) return json({ error: "País sem consulta de código postal." }, 404);
  const clean = decodeURIComponent(code).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{2,11}$/.test(clean)) return json({ error: "Código postal inválido." }, 400);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://api.zippopotam.us/${cc.toLowerCase()}/${encodeURIComponent(clean)}`, {
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return json({ error: "Código postal não encontrado." }, 404);
    const j = await res.json();
    const place = j?.places?.[0];
    if (!place) return json({ error: "Código postal não encontrado." }, 404);
    // A sigla do estado nem sempre é uma sigla: Portugal devolve "11"
    // (código do distrito) e o Japão devolve vazio. Nesses casos usa o
    // nome do estado, para não preencher o campo com um número.
    const abbr = place["state abbreviation"] ?? "";
    const uf = /^[A-Za-z]{2,3}$/.test(abbr) ? abbr : (place["state"] ?? "");
    return json({
      cep: j["post code"] ?? "",
      logradouro: "",
      bairro: "",
      localidade: place["place name"] ?? "",
      uf,
    });
  } catch {
    return json({ error: "Não foi possível consultar o código postal." }, 502);
  }
}
