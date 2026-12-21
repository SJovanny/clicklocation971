import { EMAIL, FACEBOOK, FAQ, INSTAGRAM, PICKUP_POINTS } from "@/lib/data";
import { LEGAL } from "@/lib/legal";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * L'entreprise vue de l'extérieur : une source pour les données structurées et llms.txt,
 * pour que Google, un assistant IA et un visiteur lisent la même adresse, les mêmes tarifs et les mêmes réponses.
 */
export const SHOP = {
  neighbourhood: "Calvaire",
  locality: "Baie-Mahault",
  postalCode: "97122",
  region: "Guadeloupe",
  country: "GP",
  telephone: "+590690817472",
  socials: [{ name: "Instagram", url: INSTAGRAM }, { name: "Facebook", url: FACEBOOK }],
} as const;

export const SHOP_ADDRESS = PICKUP_POINTS.map((p) => `${p.name} (${p.address})`).join(" ou ");

export const BUSINESS_ID = `${SITE_URL}/#business`;
export const WEBSITE_ID = `${SITE_URL}/#website`;
export const CATALOG_ID = `${SITE_URL}/#machines`;

/** Ce qu'il faut du catalogue pour décrire les tarifs : `HomeMachine` et `HomeOption` en sont des cas particuliers. */
export type CatalogMachine = { id: string; name: string; price: number; use: string; img: string | null };
export type CatalogOption = { id: string; name: string; text: string; price: number; standalone: boolean; image: string | null };

/** Euros avec un point, comme schema.org attend `price`. */
const schemaPrice = (euros: number) => euros.toFixed(2);
const absoluteUrl = (src: string | null | undefined) => {
  if (!src) return undefined;
  try {
    return new URL(src, SITE_URL).toString();
  } catch {
    return undefined;
  }
};

/** Fourchette de prix lisible (« 35 € - 60 € »), ou « € » tant que le catalogue est inconnu. */
function priceRange(machines: readonly CatalogMachine[]) {
  const prices = machines.map((m) => m.price);
  if (!prices.length) return "€";
  const [min, max] = [Math.min(...prices), Math.max(...prices)];
  return min === max ? `${min} €` : `${min} € - ${max} €`;
}

/**
 * L'entreprise : lieu, contact, offre et comment réserver. À mettre sur toute page qui parle de Click Location 971.
 * Horaires : tous les jours de 6h30 à 18h, comme annoncé par l'entreprise. Pas de coordonnées GPS : rien ne se devine.
 */
export function businessJsonLd(machines: readonly CatalogMachine[] = []) {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": BUSINESS_ID,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    image: [`${SITE_URL}/share.jpg`],
    logo: `${SITE_URL}/logo.png`,
    telephone: SHOP.telephone,
    email: EMAIL,
    priceRange: priceRange(machines),
    currenciesAccepted: "EUR",
    paymentAccepted: "Carte bancaire, paiement sur place",
    inLanguage: "fr",
    address: { "@type": "PostalAddress", addressLocality: SHOP.locality, postalCode: SHOP.postalCode, addressRegion: SHOP.region, addressCountry: SHOP.country },
    areaServed: { "@type": "AdministrativeArea", name: SHOP.region },
    openingHoursSpecification: {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      opens: "06:30",
      closes: "18:00",
    },
    hasOfferCatalog: { "@id": CATALOG_ID },
    potentialAction: {
      "@type": "ReserveAction",
      name: "Réserver une machine",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/reserver`,
        actionPlatform: ["http://schema.org/DesktopWebPlatform", "http://schema.org/MobileWebPlatform"],
      },
    },
    sameAs: SHOP.socials.map((social) => social.url),
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    url: SITE_URL,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "fr-FR",
    publisher: { "@id": BUSINESS_ID },
  };
}

/**
 * Ce qu'on peut louer : les machines (prix à la journée), puis les options louables seules, avec les prix de la base :
 * si l'administrateur les change, les données structurées suivent.
 *
 * Ce sont des `Service` (une location), pas des `Product` : Google lit un `Product` seul, exige `offers`, `review` ou
 * `aggregateRating` sur lui (l'offre qui l'entoure ne compte pas) et réserve ses extraits aux pages d'un seul produit.
 * Les options qu'on ajoute à une réservation (détachant, désodorisant…) n'y figurent pas : ce ne sont pas des offres à elles seules.
 */
export function catalogJsonLd(machines: readonly CatalogMachine[], options: readonly CatalogOption[]) {
  const service = (item: { name: string; text?: string; image?: string | null }, brand?: string) => ({
    "@type": "Service",
    name: item.name,
    serviceType: "Location de matériel de nettoyage",
    ...(item.text ? { description: item.text } : {}),
    ...(absoluteUrl(item.image) ? { image: absoluteUrl(item.image) } : {}),
    ...(brand ? { brand: { "@type": "Brand", name: brand } } : {}),
    provider: { "@id": BUSINESS_ID },
    areaServed: { "@type": "AdministrativeArea", name: SHOP.region },
  });
  const LEASE = "http://purl.org/goodrelations/v1#LeaseOut";
  return {
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    "@id": CATALOG_ID,
    name: "Location de matériel de nettoyage",
    url: `${SITE_URL}/#machines`,
    provider: { "@id": BUSINESS_ID },
    itemListElement: [
      ...machines.map((m) => ({
        "@type": "Offer",
        url: `${SITE_URL}/reserver?machine=${encodeURIComponent(m.id)}`,
        businessFunction: LEASE,
        priceCurrency: "EUR",
        priceSpecification: { "@type": "UnitPriceSpecification", price: schemaPrice(m.price), priceCurrency: "EUR", unitCode: "DAY", unitText: "journée" },
        itemOffered: service({ name: m.name, text: m.use, image: m.img }, /kärcher/i.test(m.name) ? "Kärcher" : undefined),
      })),
      ...options
        .filter((o) => o.standalone)
        .map((o) => ({
          "@type": "Offer",
          url: `${SITE_URL}/reserver?machine=aucune&options=${encodeURIComponent(o.id)}`,
          businessFunction: LEASE,
          price: schemaPrice(o.price),
          priceCurrency: "EUR",
          itemOffered: service({ name: o.name, text: o.text, image: o.image }),
        })),
    ],
  };
}

/** La FAQ de /questions : à n'afficher que sur la page qui montre ces mêmes réponses. */
export function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(([question, answer]) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })),
  };
}

/** Accueil › page, pour que les moteurs et les assistants placent chaque page dans le site. */
export function breadcrumbJsonLd(name: string, path: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: SITE_URL },
      { "@type": "ListItem", position: 2, name, item: `${SITE_URL}${path}` },
    ],
  };
}

/** Pour un <script type="application/ld+json"> : « < » est échappé, une valeur ne peut donc pas refermer la balise. */
export const serializeJsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
