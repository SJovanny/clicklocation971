import type { MetadataRoute } from "next";
import { LEGAL_UPDATED } from "@/lib/legal";
import { SITE_URL } from "@/lib/site";

// Pages publiques seulement : connexion, compte, admin et mot de passe n'ont rien à faire dans l'index.
// lastModified n'est donné que là où la date est vraie (les textes légaux) : une date inventée à chaque build
// apprend à Google à ignorer le champ. Priorité et fréquence sont ignorées par Google et Bing, on ne les écrit pas.
export default function sitemap(): MetadataRoute.Sitemap {
  const legal = Object.entries(LEGAL_UPDATED).map(([path, date]) => ({ url: `${SITE_URL}${path}`, lastModified: new Date(date) }));
  return [{ url: SITE_URL }, { url: `${SITE_URL}/reserver` }, { url: `${SITE_URL}/questions` }, ...legal];
}
