import { getCurrentUser } from "@/lib/auth";
import { json, readBody, str } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import {
  COMPRA_CATEGORIAS,
  criarCompra,
  darBaixaDistribuicao,
  distribuirCompra,
  estornarBaixaDistribuicao,
  listarCompras,
  validYMD,
  type DistribuicaoInput,
  type FiltroGrupo,
} from "@/lib/portal-financeiro";

export const dynamic = "force-dynamic";

/**
 * GET /api/financeiro/compras — lista compras com as distribuições.
 * Query params opcionais: de, ate (AAAA-MM-DD), categoria.
 *
 * POST /api/financeiro/compras — ações (campo "action"):
 * - criar (ou sem action): cria a compra e já distribui (opcional).
 *   Body: { descricao, valorTotalCents, data, categoria?, comprovante?,
 *           imagem?, local?, motivo?, distribuicao? }
 *   imagem é a foto do item (data URL JPEG/PNG/WebP, ~2 MB); local é
 *   onde foi feita; motivo é o motivo da compra. Os três são opcionais.
 * - distribuir: (re)distribui uma compra existente.
 *   Body: { action: "distribuir", compraId, distribuicao }
 * - dar-baixa: marca uma parte como paga.
 *   Body: { action: "dar-baixa", distribuicaoId, baixaId? }
 * - estornar-baixa: volta uma parte paga para pendente.
 *   Body: { action: "estornar-baixa", distribuicaoId }
 *
 * Distribuição ("distribuicao"):
 * - { tipo: "membros", memberIds: ["2013-001", ...] } — divide o total
 *   em partes iguais entre os membros listados.
 * - { tipo: "grupo", filtro: { instrumento?, joinYear?, category?,
 *   isOficinaStudent? } } — divide em partes iguais entre os integrantes
 *   do grupo filtrado (naipe/ano de entrada/vínculo/aluno da oficina).
 * - { tipo: "valores", partes: [{ memberId, valorCents }] } — valores
 *   explícitos; a soma das partes tem que fechar com o valor total.
 * Sem "distribuicao", a compra é criada sem distribuição.
 *
 * Tudo só para administradores: sem login -> 401, não-admin -> 403.
 */

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user)) return { user: null, error: json({ error: "Apenas administradores." }, user ? 403 : 401) };
  return { user, error: null };
}

function parseDistribuicao(raw: unknown): DistribuicaoInput | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  if (d.tipo === "membros") {
    const memberIds = Array.isArray(d.memberIds)
      ? d.memberIds.filter((m): m is string => typeof m === "string")
      : [];
    return { tipo: "membros", memberIds };
  }
  if (d.tipo === "grupo") {
    const f = (d.filtro ?? {}) as Record<string, unknown>;
    const filtro: FiltroGrupo = {};
    if (typeof f.instrumento === "string" && f.instrumento.trim()) filtro.instrumento = f.instrumento.trim();
    if (typeof f.joinYear === "number" && Number.isInteger(f.joinYear)) filtro.joinYear = f.joinYear;
    if (typeof f.category === "string" && f.category.trim()) filtro.category = f.category.trim();
    if (typeof f.isOficinaStudent === "boolean") filtro.isOficinaStudent = f.isOficinaStudent;
    return { tipo: "grupo", filtro };
  }
  if (d.tipo === "valores") {
    const partes = Array.isArray(d.partes)
      ? d.partes
          .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
          .map((p) => ({
            memberId: typeof p.memberId === "string" ? p.memberId : "",
            valorCents: typeof p.valorCents === "number" ? p.valorCents : 0,
          }))
      : [];
    return { tipo: "valores", partes };
  }
  return null;
}

export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const url = new URL(req.url);
  const compras = await listarCompras({
    de: url.searchParams.get("de"),
    ate: url.searchParams.get("ate"),
    categoria: url.searchParams.get("categoria"),
  });
  return json({ compras });
}

export async function POST(req: Request) {
  const { user, error } = await requireAdmin();
  if (error || !user) return error;
  const body = await readBody(req);
  const action = str(body.action, 30) ?? "criar";

  try {
    if (action === "criar") {
      const descricao = str(body.descricao, 200);
      const valorTotalCents =
        typeof body.valorTotalCents === "number" && Number.isInteger(body.valorTotalCents)
          ? body.valorTotalCents
          : null;
      const data = str(body.data, 10);
      const categoriaRaw = typeof body.categoria === "string" ? body.categoria : "outro";
      const categoria = (COMPRA_CATEGORIAS as readonly string[]).includes(categoriaRaw)
        ? categoriaRaw
        : "outro";
      const comprovante = str(body.comprovante, 500);
      const imagem = typeof body.imagem === "string" ? body.imagem : null;
      const local = str(body.local, 200);
      const motivo = str(body.motivo, 500);
      const distribuicao = parseDistribuicao(body.distribuicao);
      if (!descricao) return json({ error: "Descreva a compra." }, 400);
      if (valorTotalCents === null) return json({ error: "Valor inválido." }, 400);
      if (!data || !validYMD(data)) return json({ error: "Data da compra inválida (AAAA-MM-DD)." }, 400);
      if (body.distribuicao !== undefined && !distribuicao)
        return json({ error: "Distribuição inválida." }, 400);
      const compra = await criarCompra(
        { descricao, valorTotalCents, data, categoria, comprovante, imagem, local, motivo, distribuicao },
        user.memberId,
      );
      return json({ compra });
    }

    if (action === "distribuir") {
      const compraId =
        typeof body.compraId === "number" && Number.isInteger(body.compraId) ? body.compraId : null;
      const distribuicao = parseDistribuicao(body.distribuicao);
      if (!compraId) return json({ error: "Compra não encontrada." }, 400);
      if (!distribuicao) return json({ error: "Distribuição inválida." }, 400);
      const compra = await distribuirCompra(compraId, distribuicao);
      return json({ compra });
    }

    if (action === "dar-baixa") {
      const distribuicaoId =
        typeof body.distribuicaoId === "number" && Number.isInteger(body.distribuicaoId)
          ? body.distribuicaoId
          : null;
      if (!distribuicaoId) return json({ error: "Parte não encontrada." }, 400);
      const distribuicao = await darBaixaDistribuicao(distribuicaoId, str(body.baixaId, 120));
      return json({ distribuicao });
    }

    if (action === "estornar-baixa") {
      const distribuicaoId =
        typeof body.distribuicaoId === "number" && Number.isInteger(body.distribuicaoId)
          ? body.distribuicaoId
          : null;
      if (!distribuicaoId) return json({ error: "Parte não encontrada." }, 400);
      const distribuicao = await estornarBaixaDistribuicao(distribuicaoId);
      return json({ distribuicao });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Não foi possível concluir." }, 400);
  }
}
