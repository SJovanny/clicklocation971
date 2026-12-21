import { parseCents } from "@/lib/loyalty";
import type { Booking, Coupon, DiscountType } from "@/lib/types";

// Codes promo : validation du formulaire de l'administration, et comptage des utilisations.
// La remise elle-même est toujours calculée par la base (coupon_discount) : ici on valide la saisie et on affiche.

const TZ = "America/Guadeloupe";
// La Guadeloupe n'a pas d'heure d'été : un jour civil commence toujours à minuit, heure locale, soit UTC-4.
const OFFSET = "-04:00";
const DAY = 86_400_000;

// Date.parse accepte « 2026-02-31 » et la décale au 3 mars : on relit le jour obtenu pour refuser ce qui n'existe pas.
const validDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
};

/** Début d'un jour civil (heure de la Guadeloupe), en date ISO. */
export const startOfDay = (day: string) => new Date(`${day}T00:00:00${OFFSET}`).toISOString();

/** Fin de validité « jusqu'au jour J inclus » : minuit qui suit ce jour. */
export const endOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00${OFFSET}`) + DAY).toISOString();

/** Jour civil (AAAA-MM-JJ, heure de la Guadeloupe) d'une date ISO ; `exclusiveEnd` : lit une fin de validité telle que stockée par endOfDay. */
export function dayOf(iso: string | null, exclusiveEnd = false) {
  if (!iso) return "";
  const at = Date.parse(iso) - (exclusiveEnd ? 1 : 0);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(at));
}

/** « 17 déc. 2026 » : jour civil d'une date de début, ou d'une fin de validité (`exclusiveEnd`, voir dayOf). */
export function shortDay(iso: string, exclusiveEnd = false) {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${dayOf(iso, exclusiveEnd)}T00:00:00Z`));
}

export type CouponInput = {
  code: string;
  description: string | null;
  discount_type: DiscountType;
  discount_value: number;
  min_order_cents: number;
  max_discount_cents: number | null;
  starts_at: string | null;
  expires_at: string | null;
  usage_limit: number | null;
  is_active: boolean;
};

type Form = Pick<FormData, "get">;

/** Valide le formulaire complet ; renvoie la ligne à enregistrer, ou un code d'erreur (voir lib/errors.ts). */
export function parseCoupon(form: Form): { data: CouponInput } | { error: string } {
  const text = (key: string) => String(form.get(key) ?? "").trim();

  const code = text("code").toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return { error: "coupon_form_code" };

  const type = text("discount_type");
  if (type !== "percent" && type !== "fixed") return { error: "coupon_form_type" };
  const percent = type === "percent";
  const value = percent ? (/^\d{1,3}$/.test(text("discount_value")) ? Number(text("discount_value")) : null) : parseCents(text("discount_value"));
  if (value === null || value < 1 || value > (percent ? 100 : 100_000)) return { error: "coupon_form_value" };

  const min = text("min_order") === "" ? 0 : parseCents(text("min_order"));
  if (min === null || min > 100_000) return { error: "coupon_form_min" };

  // Le plafond n'a de sens que pour un pourcentage.
  const max = !percent || text("max_discount") === "" ? null : parseCents(text("max_discount"));
  if (percent && text("max_discount") !== "" && (max === null || max < 1 || max > 100_000)) return { error: "coupon_form_max" };

  const from = text("starts");
  const to = text("expires");
  if ((from && !validDay(from)) || (to && !validDay(to)) || (from && to && to < from)) return { error: "coupon_form_dates" };

  const limitText = text("usage_limit");
  const limit = limitText === "" ? null : /^\d{1,6}$/.test(limitText) ? Number(limitText) : NaN;
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 100_000)) return { error: "coupon_form_limit" };

  const description = text("description").replace(/\s+/g, " ");
  if (description.length > 200) return { error: "coupon_form_description" };

  return {
    data: {
      code,
      description: description || null,
      discount_type: type,
      discount_value: value,
      min_order_cents: min,
      max_discount_cents: max,
      starts_at: from ? startOfDay(from) : null,
      expires_at: to ? endOfDay(to) : null,
      usage_limit: limit,
      is_active: form.get("is_active") === "on",
    },
  };
}

type Use = Pick<Booking, "status" | "payment_status" | "hold_expires_at"> & { coupon_id?: string | null };

/**
 * Une réservation retient-elle encore son code ? Reflète coupon_uses de la base : une réservation annulée, ou une carte jamais
 * payée dont les 35 minutes sont écoulées, ne retient plus rien ; une réservation payée ou remboursée l'a consommé.
 */
export function holdsCoupon(b: Use, now = Date.now()) {
  if (b.payment_status === "paid" || b.payment_status === "refunded") return true;
  if (b.status === "cancelled") return false;
  return !(b.payment_status === "unpaid" && b.hold_expires_at !== null && Date.parse(b.hold_expires_at) <= now);
}

/** Utilisations retenues par code, à partir des réservations qui en portent un. */
export function couponUses(bookings: Use[], now = Date.now()) {
  const uses: Record<string, number> = {};
  for (const b of bookings) if (b.coupon_id && holdsCoupon(b, now)) uses[b.coupon_id] = (uses[b.coupon_id] ?? 0) + 1;
  return uses;
}

/** État d'un code pour l'administrateur : [libellé, classe de l'étiquette]. */
export function couponState(c: Pick<Coupon, "is_active" | "starts_at" | "expires_at" | "usage_limit">, used: number, now = Date.now()): [string, string] {
  if (!c.is_active) return ["Désactivé", "cancelled"];
  if (c.expires_at && Date.parse(c.expires_at) <= now) return ["Expiré", "cancelled"];
  if (c.starts_at && Date.parse(c.starts_at) > now) return ["Programmé", "pending"];
  if (c.usage_limit !== null && used >= c.usage_limit) return ["Épuisé", "cancelled"];
  return ["Actif", "confirmed"];
}
