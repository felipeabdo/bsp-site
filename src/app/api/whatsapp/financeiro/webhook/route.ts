import { json } from "@/lib/api";
import { criarRecibo } from "@/lib/portal-recibos";

export const dynamic = "force-dynamic";

/**
 * Webhook do WhatsApp do financeiro — ENDPOINT PRONTO, NÃO CONECTADO.
 *
 * O que isto é: o endereço que a Meta vai chamar quando (e se) o
 * WhatsApp Business do bloco for ligado, e a fila de intake que recebe
 * os recibos mandados por lá. O que isto NÃO é: uma conexão ao vivo —
 * não há número, credencial nem verificação configurados (ver o estado
 * em GET sem parâmetros). Nada aqui finge que o WhatsApp está ligado.
 *
 * GET sem parâmetros de verificação -> estado claro, sem segredo:
 * { conectado: false, configurado: false, falta: [...] }.
 *
 * GET com hub.mode=subscribe (verificação da Meta): se
 * WHATSAPP_VERIFY_TOKEN estiver configurado e o hub.verify_token
 * conferir, devolve o hub.challenge como texto puro (é o que a Meta
 * exige); sem token configurado ou com token diferente, devolve 200
 * com o estado "não configurado" — a verificação falha do lado da
 * Meta, honestamente, sem vazar nada.
 *
 * POST (mensagem da Meta): sem WHATSAPP_TOKEN configurado, responde
 * 200 com { ok: false, configurado: false } e não faz nada (a Meta
 * exige 200; outro código faria ela reenviar sem parar). Com token,
 * baixa a mídia de cada mensagem com imagem/documento pela Graph API
 * e cria o recibo na fila como origem "whatsapp", status "pendente"
 * — a baixa continua exigindo confirmação manual na aba Financeiro.
 *
 * O que falta para ligar de verdade (pendência explícita, sem atalho):
 * 1. Um número de WhatsApp Business do bloco (conta Business na Meta).
 * 2. Credenciais da API do WhatsApp Business (token de acesso de longa
 *    duração + verify token) guardadas no ambiente do servidor
 *    (WHATSAPP_TOKEN e WHATSAPP_VERIFY_TOKEN) — nunca no código.
 * 3. Registrar esta URL como webhook no painel da Meta
 *    (https://<dominio>/api/whatsapp/financeiro/webhook) e concluir a
 *    verificação com o hub.challenge.
 * 4. Assinar o campo "messages" do webhook para o número do bloco.
 */
const GRAPH_API = "https://graph.facebook.com/v19.0";

type WhatsappStatus = {
  conectado: boolean;
  configurado: boolean;
  falta: string[];
};

function statusWhatsApp(): WhatsappStatus {
  const falta: string[] = [];
  if (!process.env.WHATSAPP_TOKEN) falta.push("WHATSAPP_TOKEN (token da API do WhatsApp Business)");
  if (!process.env.WHATSAPP_VERIFY_TOKEN)
    falta.push("WHATSAPP_VERIFY_TOKEN (token de verificação do webhook)");
  if (!process.env.WHATSAPP_PHONE_NUMBER_ID)
    falta.push("WHATSAPP_PHONE_NUMBER_ID (número do WhatsApp Business do bloco)");
  return { conectado: false, configurado: falta.length === 0, falta };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  // Verificação da Meta: só responde o challenge quando o token confere.
  if (mode === "subscribe") {
    const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
    if (verifyToken && token && token === verifyToken && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return json(
      {
        ...statusWhatsApp(),
        erro: verifyToken
          ? "O token de verificação não confere."
          : "WHATSAPP_VERIFY_TOKEN não configurado: o webhook não pode ser verificado.",
      },
      200,
    );
  }

  // Sem parâmetros de verificação: estado claro, sem segredo.
  return json(statusWhatsApp());
}

type WhatsappMessage = {
  from?: string;
  type?: string;
  image?: { id?: string; mime_type?: string; caption?: string };
  document?: { id?: string; mime_type?: string; filename?: string; caption?: string };
};

/** Baixa uma mídia do WhatsApp pela Graph API e devolve como data URL. */
async function baixarMidia(mediaId: string, token: string): Promise<{ dataUrl: string; mime: string } | null> {
  const metaRes = await fetch(`${GRAPH_API}/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) return null;
  const meta = (await metaRes.json().catch(() => ({}))) as { url?: string; mime_type?: string };
  if (!meta.url) return null;
  const fileRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!fileRes.ok) return null;
  const buf = Buffer.from(await fileRes.arrayBuffer());
  if (buf.length > 2_000_000) return null;
  const mime = meta.mime_type ?? "image/jpeg";
  return { dataUrl: `data:${mime};base64,${buf.toString("base64")}`, mime };
}

export async function POST(req: Request) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) {
    // Sem credencial: 200 com estado claro (a Meta exige 200; sem isso
    // ela reenvia a mensagem sem parar). Nada é processado.
    return json({
      ok: false,
      configurado: false,
      motivo:
        "WhatsApp do financeiro não configurado: falta o WHATSAPP_TOKEN (e o número do WhatsApp Business). Nenhuma mensagem foi processada.",
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, erro: "Corpo inválido." });
  }
  const entries = (body as { entry?: { changes?: { value?: { messages?: WhatsappMessage[] } }[] }[] })
    .entry;
  const messages: WhatsappMessage[] = [];
  for (const entry of entries ?? []) {
    for (const change of entry.changes ?? []) {
      for (const m of change.value?.messages ?? []) messages.push(m);
    }
  }

  let criados = 0;
  let semMidia = 0;
  const erros: string[] = [];
  for (const msg of messages) {
    const midia = msg.image ?? msg.document;
    if (!midia?.id) {
      semMidia++;
      continue;
    }
    const mime = midia.mime_type ?? "image/jpeg";
    if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime)) {
      semMidia++;
      continue;
    }
    try {
      const arquivo = await baixarMidia(midia.id, token);
      if (!arquivo) {
        erros.push(`Não consegui baixar a mídia ${midia.id}.`);
        continue;
      }
      const nome =
        (msg.document?.filename ?? msg.image?.caption ?? msg.document?.caption ?? "recibo-whatsapp")
          .slice(0, 200) || "recibo-whatsapp";
      await criarRecibo(
        { dataUrl: arquivo.dataUrl, nome, origem: "whatsapp", pagadorNome: null },
        "whatsapp",
      );
      criados++;
    } catch {
      erros.push(`Não consegui guardar a mídia ${midia.id}.`);
    }
  }
  return json({ ok: true, recebidos: messages.length, criados, semMidia, erros });
}
