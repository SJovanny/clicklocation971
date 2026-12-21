import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// /connexion et /nouveau-mot-de-passe restent explorables : leur « noindex » ne se lit que si le robot peut les ouvrir.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/auth/", "/compte"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
