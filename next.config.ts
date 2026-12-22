import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache de arquivos estaticos (banda): o padrao do Next e
  // `public, max-age=0` (revalida tudo a cada visita). Arquivos com
  // conteudo estavel por versao ganham 1 ano imutavel; imagens de marca
  // e figurinhas, 1 dia + revalidacao em segundo plano.
  async headers() {
    // Segurança (todo o site): sem estes, o publicado não enviava nenhum
    // header de segurança. O CSP é permissivo onde o site precisa
    // (scripts inline do tema/Next, Jitsi no fairmeeting.net, Google
    // Identity Services, Pexels/Giphy/Freesound) e restritivo no resto;
    // a Permissions-Policy libera câmera/microfone só para o próprio site
    // e para o Jitsi — sem isso a chamada de vídeo não teria mídia.
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value:
          'camera=(self "https://fairmeeting.net"), microphone=(self "https://fairmeeting.net"), geolocation=(), payment=()',
      },
      {
        key: "Content-Security-Policy",
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://fairmeeting.net https://accounts.google.com",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https://images.pexels.com https://*.giphy.com https://cdn.freesound.org",
          "media-src 'self' blob: data: https://cdn.freesound.org",
          "font-src 'self'",
          // Ably (push do chat, 2026-12-22): sem estes hosts o navegador
          // bloqueia a troca do TokenRequest por TokenDetails e o WebSocket —
          // o push nunca conectava (painel Ably em 0). *.ably.net cobre
          // main.realtime.ably.net (REST/token + realtime); *.ably-realtime.com
          // cobre os fallbacks a–e e internet-up/ws-up; *.ably.io cobre os
          // defaults rest.ably.io / realtime.ably.io.
          "connect-src 'self' https://api.giphy.com https://www.googleapis.com https://accounts.google.com https://fairmeeting.net wss://fairmeeting.net https://cdn.freesound.org https://storage.googleapis.com https://api.groq.com https://api.assemblyai.com https://*.ably.net https://*.ably-realtime.com https://*.ably.io wss://*.ably.net wss://*.ably-realtime.com wss://*.ably.io",
          "frame-src 'self' https://fairmeeting.net",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'self'",
        ].join("; "),
      },
    ];
    const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    const brand = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/:path*", headers: security },
      { source: "/mediapipe-wasm/:path*", headers: immutable },
      { source: "/tesseract/:path*", headers: immutable },
      { source: "/models/:path*", headers: immutable },
      { source: "/audio/:path*", headers: immutable },
      { source: "/fonts/:path*", headers: immutable },
      { source: "/brand/:path*", headers: brand },
      { source: "/stickers/:path*", headers: brand },
      { source: "/images/:path*", headers: brand },
    ];
  },
  images: {
    // Extra widths avoid sending 256px logos into 100px mobile containers at 2x DPR.
    imageSizes: [16, 32, 48, 64, 96, 128, 160, 192, 200, 224, 256, 320, 384],
    // Next.js 16 requires custom optimizer qualities to be explicitly allowed.
    qualities: [70, 75],
  },
};

export default nextConfig;
