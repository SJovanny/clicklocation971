// Adresse d'image acceptée pour un produit : une image du site (/machines/…) ou une photo de notre espace public
// « produits ». Tout le reste (autre site, adresse « //site.com », paramètres) est refusé.
const SITE_IMAGE = /^\/(?!\/)[\w\-./]+$/;
const STORAGE_PATH = /^\/storage\/v1\/object\/public\/produits\/[\w\-./]+$/;

export function productImage(value: unknown): string | null {
  const url = String(value ?? "").trim();
  if (SITE_IMAGE.test(url)) return url;
  const own = URL.parse(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")?.origin;
  const parsed = URL.parse(url);
  if (!own || !parsed || parsed.origin !== own || parsed.search || parsed.hash) return null;
  return STORAGE_PATH.test(parsed.pathname) ? url : null;
}
