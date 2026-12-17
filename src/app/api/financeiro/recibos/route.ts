import { getCurrentUser } from "@/lib/auth";
import { json, readBody, str } from "@/lib/api";
import { isMusicAdmin } from "@/lib/music-admin";
import {
  confirmarRecibo,
  criarRecibo,
  descartarRecibo,
  listarAlvosPendentes,
  listarRecibos,
} from "@/lib/portal-recibos";

export const dynamic = "force-dynamic";

/**
 * GET /api/financeiro/recibos — fila de recibos + alvos pendentes para a
 * baixa (cobranças da oficina e partes de compras em aberto).
 *
 * POST /api/financeiro/recibos — ações (campo "action"):
 * - upload: guarda o recibo na fila como "pendente". Body: { dataUrl
 *   (data:image/... ou data:application/pdf;base64,...), nome, origem?,
 *   textoOcr? }. `textoOcr` é o texto lido por OCR no navegador, só
 *   para imagem — o servidor passa esse texto pelo mesmo extrator do
 *   PDF e marca os campos como fonte "ocr". Sem ele (OCR falhou), a
 *   foto entra na fila com os campos "a preencher".
 *   NADA dá baixa aqui: o arquivo só entra na fila para conferir.
 * - confirmar: confere os campos e dá a baixa no alvo escolhido.
 *   Body: { reciboId, memberId, valorCents, data, referencia?,
 *           alvoTipo: "oficina"|"compra", alvoId }. Se o pagamento já
 *   entrou por outra via, o recibo vira "ja-baixado" e nenhuma baixa
 *   nova acontece (resposta traz duplicata: {...}).
 * - descartar: tira um recibo pendente da fila. Body: { reciboId }.
 *
 * Tudo só para administradores: sem login -> 401, não-admin -> 403.
 * O arquivo é guardado como data URL base64 no banco — o mesmo padrão
 * das fotos de perfil (src/app/api/me/photos/route.ts).
 */

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user))
    return { user: null, error: json({ error: "Apenas administradores." }, user ? 403 : 401) };
  return { user, error: null };
}

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const [recibos, alvos] = await Promise.all([listarRecibos(), listarAlvosPendentes()]);
  return json({ recibos, alvos });
}

export async function POST(req: Request) {
  const { user, error } = await requireAdmin();
  if (error || !user) return error;
  const body = await readBody(req);
  const action = str(body.action, 30);

  try {
    if (action === "upload") {
      const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
      const nome = str(body.nome, 200) ?? "recibo";
      const textoOcr = typeof body.textoOcr === "string" ? body.textoOcr.slice(0, 20_000) : null;
      if (!dataUrl.startsWith("data:") || !dataUrl.includes(";base64,"))
        return json({ error: "Envie o recibo como imagem ou PDF." }, 400);
      const recibo = await criarRecibo({ dataUrl, nome, origem: "upload", textoOcr }, user.memberId);
      return json({ recibo });
    }

    if (action === "confirmar") {
      const reciboId =
        typeof body.reciboId === "number" && Number.isInteger(body.reciboId) ? body.reciboId : null;
      const memberId = str(body.memberId, 20);
      const valorCents =
        typeof body.valorCents === "number" && Number.isInteger(body.valorCents) ? body.valorCents : null;
      const data = str(body.data, 10);
      const alvoTipo = body.alvoTipo === "oficina" || body.alvoTipo === "compra" ? body.alvoTipo : null;
      const alvoId =
        typeof body.alvoId === "number" && Number.isInteger(body.alvoId) ? body.alvoId : null;
      if (!reciboId) return json({ error: "Recibo não encontrado." }, 400);
      if (!memberId) return json({ error: "Escolha quem pagou." }, 400);
      if (valorCents === null) return json({ error: "Valor inválido." }, 400);
      if (!data) return json({ error: "Informe a data do pagamento." }, 400);
      if (!alvoTipo || !alvoId) return json({ error: "Escolha a cobrança ou parte para dar baixa." }, 400);
      const { recibo, duplicata } = await confirmarRecibo(
        reciboId,
        { memberId, valorCents, data, referencia: str(body.referencia, 120), alvoTipo, alvoId },
        user.memberId,
      );
      return json({ recibo, duplicata });
    }

    if (action === "descartar") {
      const reciboId =
        typeof body.reciboId === "number" && Number.isInteger(body.reciboId) ? body.reciboId : null;
      if (!reciboId) return json({ error: "Recibo não encontrado." }, 400);
      const recibo = await descartarRecibo(reciboId);
      return json({ recibo });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Não foi possível concluir." }, 400);
  }
}
