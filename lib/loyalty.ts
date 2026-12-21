import { euros } from "@/lib/format";
import type { DiscountType, LedgerEntry, LoyaltyReward } from "@/lib/types";

// Points de fidélité : calculs d'affichage et validation des formulaires de l'administration.
// Les règles qui comptent (gain, retrait, échange) sont dans la base (202612170001_coupons_fidelite.sql) : ici on les reflète.

/** Points gagnés pour un montant réglé. Même arithmétique que loyalty_earn_for_booking (taux à deux décimales). */
export function pointsForTotal(totalCents: number, pointsPerEuro: number) {
  if (!Number.isFinite(totalCents) || !Number.isFinite(pointsPerEuro) || totalCents <= 0 || pointsPerEuro <= 0) return 0;
  return Math.floor((totalCents * Math.round(pointsPerEuro * 100)) / 10_000);
}

export const pointsLabel = (points: number) => `${new Intl.NumberFormat("fr-FR").format(points)} ${Math.abs(points) > 1 ? "points" : "point"}`;

export const discountLabel = (type: DiscountType, value: number) => (type === "percent" ? `${value} %` : euros(value));

export const rateLabel = (pointsPerEuro: number) =>
  `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(pointsPerEuro)} ${pointsPerEuro > 1 ? "points" : "point"} par euro réglé`;

/** La récompense la moins chère que le client ne peut pas encore s'offrir, ou null quand tout est à sa portée. */
export function nextReward<T extends Pick<LoyaltyReward, "points_cost">>(rewards: T[], balance: number) {
  return [...rewards].sort((a, b) => a.points_cost - b.points_cost).find((reward) => reward.points_cost > balance) ?? null;
}

/** Réservations à régler avant le bon de la N-ième (0 : le bon est déjà accordé). Reflète loyalty_grant_nth_coupon. */
export function bookingsBeforeDiscount(paid: number, every: number) {
  const count = Math.max(0, Math.floor(paid) || 0);
  return every - 1 - (count % every);
}

export const LEDGER_LABEL: Record<LedgerEntry["type"], string> = {
  earn: "Gagnés",
  redeem: "Échange",
  refund: "Remboursement",
  adjustment: "Ajustement",
};

// ---------------------------------------------------------------- formulaires de l'administration
// Les erreurs sont des codes : lib/errors.ts leur donne leur message.

type Form = Pick<FormData, "get">;
const text = (form: Form, key: string) => String(form.get(key) ?? "").trim();

/** « 12,50 » ou « 12.5 » en centimes ; null si ce n'est pas un montant. */
export function parseCents(value: string): number | null {
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(value)) return null;
  return Math.round(Number(value.replace(",", ".")) * 100);
}

const integer = (value: string, min: number, max: number) => {
  if (!/^-?\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
};

export type RewardInput = { name: string; points_cost: number; discount_type: DiscountType; discount_value: number; is_active: boolean };

export function parseReward(form: Form): { data: RewardInput } | { error: string } {
  const name = text(form, "name").replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return { error: "reward_form_name" };
  const points = integer(text(form, "points_cost"), 1, 100_000);
  if (points === null) return { error: "reward_form_points" };
  const type = text(form, "discount_type");
  if (type !== "percent" && type !== "fixed") return { error: "reward_form_value" };
  const value = type === "percent" ? integer(text(form, "discount_value"), 1, 100) : parseCents(text(form, "discount_value"));
  if (value === null || value < 1 || value > (type === "percent" ? 100 : 100_000)) return { error: "reward_form_value" };
  return { data: { name, points_cost: points, discount_type: type, discount_value: value, is_active: form.get("is_active") === "on" } };
}

/** Taux de points : 0 à 100 avec deux décimales au plus. */
export function parseRate(value: string): number | null {
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(value)) return null;
  const rate = Number(value.replace(",", "."));
  return rate >= 0 && rate <= 100 ? rate : null;
}

export type SettingsInput = { points_per_euro?: number; discount_every?: number; discount_percent?: number };

/** Seuls les champs présents dans le formulaire sont modifiés (le taux et la remise N-ième ont chacun leur formulaire). */
export function parseSettings(form: Form): { data: SettingsInput } | { error: string } {
  const data: SettingsInput = {};
  if (form.get("points_per_euro") !== null) {
    const rate = parseRate(text(form, "points_per_euro"));
    if (rate === null) return { error: "settings_form_rate" };
    data.points_per_euro = rate;
  }
  if (form.get("discount_every") !== null || form.get("discount_percent") !== null) {
    const every = integer(text(form, "discount_every"), 2, 100);
    const percent = integer(text(form, "discount_percent"), 0, 100);
    if (every === null) return { error: "settings_form_every" };
    if (percent === null) return { error: "settings_form_percent" };
    data.discount_every = every;
    data.discount_percent = percent;
  }
  return Object.keys(data).length ? { data } : { error: "settings_form_rate" };
}

export function parseAdjustment(form: Form): { data: { points: number; reason: string } } | { error: string } {
  const points = integer(text(form, "points"), -100_000, 100_000);
  if (points === null || points === 0) return { error: "invalid_points" };
  const reason = text(form, "reason").replace(/\s+/g, " ");
  if (reason.length < 2 || reason.length > 160) return { error: "invalid_reason" };
  return { data: { points, reason } };
}
