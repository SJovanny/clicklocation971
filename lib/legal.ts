import { EMAIL, PHONE } from "@/lib/data";

// Identité de l'éditeur, utilisée par les pages légales.
// Les champs vides sont simplement omis des pages : à remplir avant la mise en service officielle
// (SIRET, nom de l'exploitant, e-mail de contact, médiateur de la consommation).
export const LEGAL = {
  brand: "Click Location 971",
  owner: "", // nom et prénom de l'exploitant, ou raison sociale
  status: "", // ex. « SAS au capital de … » pour une société
  siret: "",
  vat: "", // numéro de TVA, ou laisser vide si franchise en base
  address: "Baie-Mahault, 97122, Guadeloupe",
  email: EMAIL,
  phone: PHONE,
  director: "", // directeur de la publication
  host: "Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis",
  mediator: "", // nom, adresse et site du médiateur de la consommation
};

// Dernière modification du texte de chaque page légale (date du sitemap). À mettre à jour quand le texte change.
export const LEGAL_UPDATED = {
  "/mentions-legales": "2026-12-21",
  "/conditions": "2026-12-21",
  "/confidentialite": "2026-12-21",
} as const;

// Liens du pied de page, vitrine et application.
export const LEGAL_LINKS = [
  { href: "/mentions-legales", label: "Mentions légales" },
  { href: "/conditions", label: "Conditions" },
  { href: "/confidentialite", label: "Confidentialité" },
] as const;
