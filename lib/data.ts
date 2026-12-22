// Toutes les infos du site vivent ici : contacts, horaires, points de retrait, matériel, questions.
// Sources : informations données par Click Location 971 et clicklocation971.bookinbeautiful.fr (décembre 2026).
// Les prix et les stocks affichés viennent de la base ; ceux d'ici ne servent que si elle ne répond pas.

export const BOOKING = "/reserver";
export const CTA = "Réserver";
export const PHONE = "0690 81 74 72";
export const TEL = "tel:+590690817472";
export const WHATSAPP = "https://wa.me/590690817472";
export const EMAIL = "am.wash.guadeloupe@gmail.com";
export const INSTAGRAM = "https://www.instagram.com/click_location_971";
export const FACEBOOK = "https://www.facebook.com/CLICKLOCATION971";
export const REVIEWS = "https://search.google.com/local/reviews?placeid=ChIJb70Ps-tDE4wRxkpTwuklNV8";

// Le rythme d'une location. Les mêmes heures sont utilisées par la base : 19h30 dans first_rental_day, 18h dans is_late.
export const HOURS = { pickup: "17h à 19h30", day: "6h30 à 18h", back: "18h" } as const;

export type PickupId = "pepinieres" | "vito";
const map = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
export const PICKUP_POINTS: { id: PickupId; name: string; address: string; map: string }[] = [
  { id: "pepinieres", name: "Résidence Les Pépinières", address: "Route de Destrellan, 97122 Baie-Mahault", map: map("Résidence Les Pépinières, Route de Destrellan, 97122 Baie-Mahault, Guadeloupe") },
  { id: "vito", name: "Station Vito de Calvaire", address: "Calvaire, 97122 Baie-Mahault", map: map("Station Vito Calvaire, 97122 Baie-Mahault, Guadeloupe") },
];
export const pickupPoint = (id: string | null | undefined) => PICKUP_POINTS.find((p) => p.id === id);

/** Le matériel est rangé par ce qu'on veut nettoyer : c'est la question que se pose le client. */
export type FamilyId = "textile" | "exterieur" | "vapeur" | "bois" | "autre";
export const FAMILIES: { id: FamilyId; title: string; text: string }[] = [
  { id: "textile", title: "Canapés, matelas, tapis, sièges auto", text: "La shampouineuse injecte l’eau et le produit dans le tissu, puis aspire le tout avec la saleté." },
  { id: "exterieur", title: "Terrasses, façades, voitures", text: "Électrique près d’une prise, thermique partout ailleurs. La perche atteint les murs hauts sans échelle." },
  { id: "vapeur", title: "Sols, joints, cuisine", text: "La vapeur décolle la graisse et la saleté sans produit." },
  { id: "bois", title: "Et pour le bois", text: "Un chant à arrondir, une rainure à creuser." },
  { id: "autre", title: "Autre matériel", text: "" },
];

export type KnownMachine = { id: string; name: string; price: number; family: FamilyId; use: string; img: string | null; alt: string };
export const MACHINES: KnownMachine[] = [
  { id: "puzzi", name: "Kärcher Puzzi 8/1", price: 50, family: "textile", use: "La shampouineuse professionnelle, pour les taches tenaces et les grandes surfaces.", img: "/machines/puzzi.webp", alt: "Shampouineuse professionnelle grise Kärcher Puzzi 8/1 avec son flexible et son suceur" },
  { id: "se", name: "Kärcher SE", price: 35, family: "textile", use: "La shampouineuse pour l’entretien régulier du canapé, du tapis ou de la voiture.", img: "/machines/se.webp", alt: "Shampouineuse jaune Kärcher SE avec son tube et son suceur" },
  { id: "hp-thermique", name: "Nettoyeur haute pression thermique", price: 50, family: "exterieur", use: "Moteur à essence : il se passe de prise électrique.", img: "/machines/hp-thermique.webp", alt: "Nettoyeur haute pression à moteur thermique sur deux roues" },
  { id: "hp-electrique", name: "Nettoyeur haute pression électrique 150 bars", price: 40, family: "exterieur", use: "À brancher sur une prise.", img: "/machines/hp-electrique.webp", alt: "Nettoyeur haute pression électrique gris avec sa lance" },
  { id: "sc4", name: "Nettoyeur vapeur Kärcher SC4", price: 30, family: "vapeur", use: "Pour les sols, les joints, la cuisine et la salle de bains.", img: "/machines/sc4.webp", alt: "Nettoyeur vapeur jaune Kärcher SC4 avec son balai" },
  { id: "defonceuse", name: "Défonceuse", price: 40, family: "bois", use: "Rainures, moulures et bords arrondis.", img: "/machines/defonceuse.webp", alt: "Défonceuse DeWalt jaune avec sa base plongeante" },
];

/** `families` : les machines avec lesquelles l'accessoire est proposé ; `only` : une seule machine. */
export type KnownOption = { id: string; name: string; price: number; standalone: boolean; families: FamilyId[]; only?: string; text: string; img: string | null };
export const OPTIONS: KnownOption[] = [
  { id: "manche-puzzi", name: "Manche pour Puzzi 8/1", price: 30, standalone: false, families: ["textile"], only: "puzzi", text: "Se monte sur la Puzzi 8/1.", img: null },
  { id: "perche", name: "Perche 8 m", price: 40, standalone: true, families: ["exterieur"], text: "Pour laver une façade ou un mur haut depuis le sol.", img: "/machines/perche.webp" },
  { id: "rallonge-hp", name: "Rallonge haute pression 16 m", price: 25, standalone: true, families: ["exterieur"], text: "16 m de tuyau en plus entre la machine et la lance.", img: null },
  { id: "visseuse", name: "Visseuse et brosses", price: 12, standalone: true, families: ["textile", "vapeur"], text: "Les brosses frottent à votre place les taches et les joints incrustés.", img: "/machines/visseuse.webp" },
  { id: "produit-shampouineuse", name: "Produit shampouineuse supplémentaire", price: 3.5, standalone: false, families: ["textile"], text: "", img: null },
  { id: "detachant", name: "Produit détachant", price: 4.5, standalone: false, families: ["textile"], text: "", img: null },
  { id: "desodorisant", name: "Désodorisant", price: 6, standalone: false, families: ["textile"], text: "", img: null },
  { id: "produit-hp", name: "Produit nettoyant haute pression", price: 10, standalone: false, families: ["exterieur"], text: "", img: null },
];

export const familyOf = (machineId: string): FamilyId => MACHINES.find((m) => m.id === machineId)?.family ?? "autre";

/** Un accessoire inconnu du site (ajouté depuis « Tarifs et stock ») est proposé avec toutes les machines. */
export function optionFits(optionId: string, machineId: string) {
  const option = OPTIONS.find((o) => o.id === optionId);
  if (!option) return true;
  return option.only ? option.only === machineId : option.families.includes(familyOf(machineId)) || familyOf(machineId) === "autre";
}

export const STEPS = [
  { name: "Réservation en ligne", value: "7j/7", text: "Vous choisissez la machine, le jour et le point de retrait." },
  { name: "Retrait la veille", value: HOURS.pickup, text: "Au point de retrait choisi, sans supplément." },
  { name: "Jour de location", value: HOURS.day, text: "La machine est à vous toute la journée." },
  { name: "Retour", value: `avant ${HOURS.back}`, text: "Au même endroit, le jour de la location." },
];

// Le nettoyage à domicile : rien n'est confirmé avant l'accord du client sur le devis.
export const SERVICE_STEPS = [
  { name: "Votre demande", text: "Ce qu’il y a à nettoyer, votre adresse, le jour souhaité et une à trois photos." },
  { name: "Notre devis", text: "Il arrive dans votre compte. Vous pouvez en discuter avec nous avant de répondre." },
  { name: "Votre accord", text: "Rien n’est confirmé tant que vous n’avez pas accepté le devis." },
  { name: "Le nettoyage", text: "Nous venons chez vous à la date convenue." },
];

export const FAQ = [
  ["Quand est-ce que je retire la machine ?", `La veille du jour loué, entre ${HOURS.pickup.replace(" à ", " et ")}. La soirée ne vous est pas facturée.`],
  ["Quand est-ce que je la rends ?", `Le jour de la location, avant ${HOURS.back}, au point où vous l’avez retirée.`],
  ["Puis-je louer pour aujourd’hui ?", `Pas en ligne, puisque le retrait se fait la veille. Appelez le ${PHONE} : si une machine est libre, nous vous le dirons.`],
  ["Où se fait le retrait ?", `À la ${PICKUP_POINTS[0].name}, route de Destrellan, ou à la ${PICKUP_POINTS[1].name}, à Baie-Mahault. Vous choisissez en réservant.`],
  ["Quelle shampouineuse choisir ?", "La Kärcher SE pour l’entretien régulier. La Puzzi 8/1, professionnelle, pour les taches tenaces et les grandes surfaces."],
  ["Êtes-vous ouverts le week-end et les jours fériés ?", "Oui, tous les jours, week-ends et jours fériés compris."],
  ["Pouvez-vous me livrer ?", `C’est possible. Appelez le ${PHONE} ou écrivez-nous sur WhatsApp avant de réserver.`],
  ["Pouvez-vous nettoyer à ma place ?", "Oui, nous nettoyons canapés, matelas, tapis et sièges auto à domicile, sur devis. Faites la demande depuis la page Réserver."],
];
