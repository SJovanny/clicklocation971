import { awaitsQuote } from "@/lib/quote";
import type { Booking } from "@/lib/types";

const TZ = "America/Guadeloupe";

export const euros = (cents: number | null) =>
  cents === null ? "Sur devis" : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);

// La date est un jour civil (AAAA-MM-JJ) : on la formate en UTC pour qu'elle ne glisse pas.
export const day = (date: string) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));

export const todayLocal = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + offset * 86_400_000));

/** « lun. 21 décembre » ; `offset` : -1 pour la veille. */
export const shortDay = (date: string, offset = 0) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(Date.parse(`${date}T00:00:00Z`) + offset * 86_400_000));

/**
 * Premier jour qu'on peut louer en ligne : le retrait se fait la veille avant 19h30. Passé 19h30, on compte à partir du lendemain
 * (19h30 + 4h30 = minuit). Même calcul dans la base : first_rental_day.
 */
export const firstRentalDay = (now = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(now + 4.5 * 3_600_000 + 86_400_000));

export const ITEMS: Record<string, string> = {
  canape: "Canapé",
  fauteuil: "Fauteuil ou chaises",
  matelas: "Matelas",
  tapis: "Tapis",
  sieges_auto: "Sièges auto",
  autre: "Autre",
};

export const STATUS: Record<Booking["status"], string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  picked_up: "Machine récupérée",
  completed: "Terminée",
  cancelled: "Annulée",
};

export const statusLabel = (b: Booking) =>
  b.status === "completed" ? (b.kind === "rental" ? "Machine rendue" : "Prestation réalisée") : awaitsQuote(b) ? "Devis à accepter" : STATUS[b.status];

export const moment = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));

export const title = (b: Booking) =>
  b.kind === "rental" ? `Location ${b.machine_name ?? (b.options ?? []).map((o) => o.name).join(" + ")}` : "Nettoyage à domicile";

// Sans machine, les accessoires loués sont déjà dans le titre.
export const lines = (b: Booking) =>
  b.kind === "rental" ? (b.machine_name ? b.options.map((o) => o.name).join(", ") : "") : b.items.map((i) => ITEMS[i] ?? i).join(", ");

export function paymentLabel(b: Booking) {
  if (b.payment_status === "paid") return b.payment_method === "card" ? "Payée par carte" : "Payée sur place";
  if (b.payment_status === "refunded") return "Remboursée";
  if (b.status === "cancelled") return "Non payée";
  if (b.total_cents === null) return "Devis à venir";
  if (awaitsQuote(b)) return "Devis non accepté";
  if (b.payment_method === "cash") return "À régler sur place";
  return "Paiement par carte à faire";
}
