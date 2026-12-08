/**
 * Limite de tentativas em memória (por instância do servidor).
 *
 * No plano atual o servidor roda sem store compartilhada (Redis), então o
 * contador vive no processo: suficiente para frear força bruta e spam de
 * formulário, mas cada réplica/instância serverless conta separado e o
 * contador zera a cada deploy/reinício. Se o abuso persistir, a evolução
 * é trocar o Map por um store externo — a API (`takeRateLimitSlot`) é a
 * mesma.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown";
  return ip.slice(0, 64);
}

/**
 * Consome uma tentativa da chave. Devolve null quando liberado, ou os
 * segundos até poder tentar de novo quando o limite estourou.
 */
export function takeRateLimitSlot(key: string, limit: number, windowMs: number): number | null {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || now >= current.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (current.count >= limit) return Math.ceil((current.resetAt - now) / 1000);
  current.count += 1;
  return null;
}

/** Resposta 429 padrão, com Retry-After para o cliente respeitar. */
export function rateLimitResponse(retryAfterSeconds: number): Response {
  const when =
    retryAfterSeconds >= 60
      ? `em ${Math.ceil(retryAfterSeconds / 60)} min`
      : "em alguns segundos";
  return Response.json(
    { error: `Muitas tentativas. Tente de novo ${when}.` },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}
