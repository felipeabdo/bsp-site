import { json } from "@/lib/api";

/**
 * Consulta de endereço por CEP (ViaCEP, público e gratuito, sem chave).
 * Rota própria do site para a busca não depender de liberar outro domínio
 * no CSP nem de CORS no navegador.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ cep: string }> }) {
  const { cep } = await ctx.params;
  if (!/^\d{8}$/.test(cep)) return json({ error: "CEP inválido." }, 400);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return json({ error: "Não foi possível consultar o CEP." }, 502);
    const j = await res.json();
    if (!j || j.erro) return json({ error: "CEP não encontrado." }, 404);
    return json({
      cep: j.cep ?? "",
      logradouro: j.logradouro ?? "",
      bairro: j.bairro ?? "",
      localidade: j.localidade ?? "",
      uf: j.uf ?? "",
    });
  } catch {
    return json({ error: "Não foi possível consultar o CEP." }, 502);
  }
}
