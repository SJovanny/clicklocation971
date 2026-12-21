// Identité publique du site : une seule source pour les balises, le sitemap, les données structurées et llms.txt.

/** Adresse publique : NEXT_PUBLIC_SITE_URL (domaine perso), sinon le domaine Vercel de production, sinon le poste local. */
export function siteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}

export const SITE_URL = siteUrl();
export const SITE_NAME = "Click Location 971";
export const SITE_TITLE = "Click Location 971 : location de matériel de nettoyage en Guadeloupe";
export const SITE_DESCRIPTION =
  "Shampouineuses, nettoyeurs haute pression et vapeur à louer à la journée à Baie-Mahault, dès 30 €. Retrait la veille, 7 jours sur 7. Nettoyage à domicile sur devis.";
