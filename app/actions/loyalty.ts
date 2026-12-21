"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession, requireUser } from "@/lib/auth";
import { UUID } from "@/lib/clients";
import { message } from "@/lib/errors";
import { tooMany } from "@/lib/ratelimit";
import { withParam } from "@/lib/redirect";
import type { DiscountType } from "@/lib/types";

export type CouponCheck = { ok: true; discountCents: number; type: DiscountType; value: number } | { ok: false; error: string };

/**
 * Aperçu d'un code dans le formulaire de réservation. Rien n'est réservé : c'est la base qui calcule la remise
 * définitive à la création de la réservation (ou, pour une prestation, au devis).
 * `subtotalCents` vide : prestation, dont le prix n'est pas encore connu.
 */
export async function checkCoupon(code: string, subtotalCents: number | null, clientId?: string): Promise<CouponCheck> {
  const { supabase, user } = await getSession();
  if (!user) return { ok: false, error: message("not_authenticated") };
  const typed = String(code ?? "").trim().slice(0, 40);
  if (!typed) return { ok: false, error: message("coupon_invalid") };
  // Chaque essai interroge la base : sans limite, on pourrait deviner des codes.
  if (await tooMany("coupon", user.id)) return { ok: false, error: message("rate_limited") };

  const subtotal = typeof subtotalCents === "number" && Number.isInteger(subtotalCents) && subtotalCents >= 0 ? subtotalCents : null;
  // Un administrateur qui réserve pour un client voit ce que le client obtiendrait ; pour tout autre appelant la base ignore p_user.
  const { data, error } = await supabase.rpc("preview_coupon", { p_code: typed, p_subtotal_cents: subtotal, ...(clientId && UUID.test(clientId) ? { p_user: clientId } : {}) });
  const row = data?.[0];
  if (error || !row) {
    if (error) console.error("Aperçu du code promo", error.message);
    return { ok: false, error: message(error ? "unknown" : "coupon_invalid") };
  }
  if (row.out_error) return { ok: false, error: message(row.out_error) };
  return { ok: true, discountCents: row.out_discount_cents, type: row.out_discount_type, value: row.out_discount_value };
}

/** Échange de points contre un bon personnel à usage unique. La base ne dépense que les points du client connecté. */
export async function redeemReward(form: FormData) {
  const { supabase, user } = await requireUser("/compte");
  if (await tooMany("redeem", user.id)) redirect("/compte?erreur=rate_limited#fidelite");
  const { error } = await supabase.rpc("loyalty_redeem_reward", { p_reward: String(form.get("reward") ?? "") });
  if (error) redirect(`${withParam("/compte", "erreur", error.message)}#fidelite`);
  revalidatePath("/compte");
  redirect(`${withParam("/compte", "ok", "redeemed")}#fidelite`);
}
