import type { MetadataRoute } from "next";

const SITE_URL = "https://bsp-site-delta.vercel.app";

// Rotas públicas do site. /q/* (redirecionamento do QR) e /api/* ficam
// fora do índice — o robots.txt também os bloqueia.
const ROUTES = [
  "",
  "/historia",
  "/integrantes",
  "/inspiracoes",
  "/oficina",
  "/galeria",
  "/contato",
  "/entrar",
  "/cadastro",
  "/area-integrante",
  "/conversas",
  "/configuracoes",
  "/notificacoes",
  "/eventos/leitor",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return ROUTES.map((route) => ({
    url: `${SITE_URL}${route || "/"}`,
    lastModified: now,
    changeFrequency: route === "" ? "weekly" : "monthly",
    priority: route === "" ? 1 : 0.7,
  }));
}
