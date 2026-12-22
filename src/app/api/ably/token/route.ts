import { getCurrentUser } from "@/lib/auth";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Token temporário do Ably para o navegador (push do chat, 2026-12-21).
 *
 * A chave raiz (ABLY_API_KEY) NUNCA sai do servidor: ela não tem prefixo
 * NEXT_PUBLIC_ e nunca vai para o navegador. O navegador recebe só este
 * token request, válido por 1 h, só para assinar canais `chat:*` e usar
 * presença — o cliente não publica (o servidor publica, com a chave raiz,
 * depois de persistir a mensagem).
 *
 * Sem ABLY_API_KEY configurada: o token pede 503 com {ablyEnabled:false}
 * - o cliente entende que o push esta desligado e segue so com o
 * polling adaptativo. `?check=1` e a sonda leve do cliente (so diz se o
 * push esta ligado) e responde 200 nos dois casos, para nao sujar o
 * console do navegador com um 503 a cada login.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Faça login para usar o chat." }, 401);
  const apiKey = process.env.ABLY_API_KEY;
  const url = new URL(req.url);
  if (url.searchParams.get("check") === "1") {
    // Sonda leve: 200 nos dois casos. Antes era 503 sem chave, e o
    // navegador registrava "Failed to load resource" no console a cada
    // login - sem nada quebrado. O cliente le o corpo e so liga o push
    // quando ablyEnabled e true (ver src/lib/chat-realtime.ts).
    return json({ ablyEnabled: Boolean(apiKey) });
  }
  if (!apiKey) {
    return json(
      { ablyEnabled: false, error: "Push em tempo real não configurado neste site." },
      503,
    );
  }
  try {
    const Ably = await import("ably");
    const rest = new Ably.Rest({ key: apiKey });
    const tokenRequest = await rest.auth.createTokenRequest({
      clientId: String(user.id),
      capability: { "chat:*": ["subscribe", "presence"] },
      ttl: 60 * 60 * 1000,
    });
    return json(tokenRequest);
  } catch {
    return json(
      { ablyEnabled: false, error: "Não foi possível gerar o token do push." },
      503,
    );
  }
}
