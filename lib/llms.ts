import { SHOP, SHOP_ADDRESS, type CatalogMachine, type CatalogOption } from "@/lib/business";
import { FAQ, HOURS, PHONE, SERVICE_STEPS, STEPS } from "@/lib/data";
import { euros } from "@/lib/format";
import { LEGAL } from "@/lib/legal";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

export type PublicCatalog = { machines: readonly CatalogMachine[]; options: readonly CatalogOption[] };

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const price = (n: number) => euros(Math.round(n * 100));

function catalogSection({ machines, options }: PublicCatalog) {
  if (!machines.length) return [`Les machines et leurs prix à jour sont sur ${SITE_URL}/ et ${SITE_URL}/reserver.`, ""];
  return [
    "Prix à la journée :",
    "",
    ...machines.map((m) => `- ${m.name} : ${price(m.price)}${m.use ? ` — ${oneLine(m.use)}` : ""}`),
    "",
    ...(options.length
      ? [
          "Options, ajoutées à la réservation :",
          "",
          ...options.map((o) => `- ${o.name} : ${price(o.price)}${o.standalone ? " (louable seul)" : ""}${o.text ? ` — ${oneLine(o.text)}` : ""}`),
          "",
        ]
      : []),
  ];
}

/**
 * llms.txt (https://llmstxt.org) : un résumé du site en Markdown pour les assistants IA, afin qu'une réponse à
 * « où louer une shampouineuse en Guadeloupe ? » repose sur des faits exacts, prix compris.
 */
export function buildLlmsTxt(catalog: PublicCatalog) {
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `${SITE_NAME} loue à la journée des shampouineuses, des nettoyeurs haute pression et des nettoyeurs vapeur à Baie-Mahault, en Guadeloupe, et nettoie canapés, matelas, tapis et sièges auto à domicile sur devis. La réservation se fait en ligne.`,
    "",
    "## Infos pratiques",
    "",
    `- Points de retrait, au choix : ${SHOP_ADDRESS}`,
    `- Horaires : tous les jours de ${HOURS.day}, retrait la veille de ${HOURS.pickup}`,
    `- Téléphone : ${PHONE}`,
    ...(LEGAL.email ? [`- E-mail : ${LEGAL.email}`] : []),
    ...SHOP.socials.map((social) => `- ${social.name} : ${social.url}`),
    "- Réservation en ligne, paiement par carte ou sur place.",
    "",
    "## Location de matériel",
    "",
    ...catalogSection(catalog),
    "Comment ça se passe :",
    "",
    ...STEPS.map((s) => `- ${s.name} (${s.value}) : ${s.text}`),
    "",
    "## Nettoyage à domicile",
    "",
    "Uniquement sur devis : rien n'est confirmé tant que le client n'a pas accepté le devis.",
    "",
    ...SERVICE_STEPS.map((s, i) => `${i + 1}. ${s.name} : ${s.text}`),
    "",
    "## Questions fréquentes",
    "",
    ...FAQ.flatMap(([question, answer]) => [`### ${question}`, "", answer, ""]),
    "## Pages",
    "",
    `- [Accueil](${SITE_URL}/) : machines, tarifs, options, nettoyage à domicile`,
    `- [Réserver](${SITE_URL}/reserver) : choisir la machine et le jour, ou demander un nettoyage à domicile`,
    `- [Questions](${SITE_URL}/questions) : retrait, retour, livraison, choix de la machine`,
    "",
    "## Optional",
    "",
    `- [Conditions de réservation](${SITE_URL}/conditions)`,
    `- [Mentions légales](${SITE_URL}/mentions-legales)`,
    `- [Confidentialité](${SITE_URL}/confidentialite)`,
    "",
  ].join("\n");
}
