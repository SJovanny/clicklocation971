import type { Booking } from "@/lib/types";

/**
 * Prestation dont le devis est envoyé mais pas encore accepté par le client.
 * C'est la règle de l'interface ; la base la fait respecter avec public.assert_quote_accepted
 * (202612100002_devis_acceptation.sql) : tant qu'elle est vraie, ni paiement par carte, ni « Confirmer »,
 * ni « Encaissé sur place ». Les deux doivent changer ensemble.
 */
/** Référence du devis en cours : DEV-2026-0003 (année d'envoi, heure de la Guadeloupe). Absente tant qu'aucun devis n'est envoyé. */
export const quoteRef = (b: Pick<Booking, "quote_number" | "quote_sent_at">) =>
  b.quote_number === null || b.quote_sent_at === null
    ? null
    : `DEV-${new Intl.DateTimeFormat("fr-FR", { year: "numeric", timeZone: "America/Guadeloupe" }).format(new Date(b.quote_sent_at))}-${String(b.quote_number).padStart(4, "0")}`;

export const awaitsQuote = (b: Booking) =>
  b.kind === "service" &&
  b.total_cents !== null &&
  b.quote_accepted_at === null &&
  b.payment_status === "unpaid" &&
  (b.status === "pending" || b.status === "confirmed");
