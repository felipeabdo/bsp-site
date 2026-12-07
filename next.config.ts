import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache de arquivos estaticos (banda): o padrao do Next e
  // `public, max-age=0` (revalida tudo a cada visita). Arquivos com
  // conteudo estavel por versao ganham 1 ano imutavel; imagens de marca
  // e figurinhas, 1 dia + revalidacao em segundo plano.
  async headers() {
    const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    const brand = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/mediapipe-wasm/:path*", headers: immutable },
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
