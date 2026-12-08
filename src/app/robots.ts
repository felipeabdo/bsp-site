import type { MetadataRoute } from "next";

const SITE_URL = "https://bsp-site-delta.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/q/"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
