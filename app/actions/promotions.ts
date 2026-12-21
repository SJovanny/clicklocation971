"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { parseCoupon } from "@/lib/coupons";
import { parseAdjustment, parseReward, parseSettings } from "@/lib/loyalty";
import { withParam } from "@/lib/redirect";

// Codes promo, récompenses et réglages de fidélité. Les écritures passent par la session de l'administrateur :
// ce sont les règles de sécurité de la base qui réservent ces tables aux administrateurs (voir 202612170001).

const COUPONS = "/admin/promotions";
const LOYALTY = "/admin/fidelite";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (form: FormData) => {
  const id = String(form.get("id") ?? "");
  return UUID.test(id) ? id : "";
};
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

export async function saveCoupon(form: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = idOf(form);
  const parsed = parseCoupon(form);
  if ("error" in parsed) redirect(withParam(COUPONS, "erreur", parsed.error));

  // Seuls les codes de l'administrateur se modifient ici : les bons personnels des clients restent tels qu'émis.
  const { data, error } = id
    ? await supabase.from("coupons").update(parsed.data).eq("id", id).is("user_id", null).select("id")
    : await supabase.from("coupons").insert({ ...parsed.data, created_by: user.id }).select("id");
  if (error) redirect(withParam(COUPONS, "erreur", error.code === UNIQUE_VIOLATION ? "coupon_exists" : "coupon_not_saved"));
  if (!data?.length) redirect(withParam(COUPONS, "erreur", "not_found"));
  revalidatePath(COUPONS);
  redirect(withParam(COUPONS, "ok", "coupon_saved"));
}

export async function deleteCoupon(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = idOf(form);
  const { data, error } = await supabase.from("coupons").delete().eq("id", id || "00000000-0000-0000-0000-000000000000").is("user_id", null).select("id");
  if (error) redirect(withParam(COUPONS, "erreur", error.code === FOREIGN_KEY_VIOLATION ? "coupon_in_use" : "coupon_not_saved"));
  if (!data?.length) redirect(withParam(COUPONS, "erreur", "not_found"));
  revalidatePath(COUPONS);
  redirect(withParam(COUPONS, "ok", "coupon_deleted"));
}

export async function saveSettings(form: FormData) {
  const { supabase } = await requireAdmin();
  const parsed = parseSettings(form);
  if ("error" in parsed) redirect(withParam(LOYALTY, "erreur", parsed.error));
  const { data, error } = await supabase
    .from("loyalty_settings")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("singleton", true)
    .select("singleton");
  if (error || !data?.length) redirect(withParam(LOYALTY, "erreur", "settings_not_saved"));
  revalidatePath(LOYALTY);
  revalidatePath("/compte");
  redirect(withParam(LOYALTY, "ok", "settings_saved"));
}

export async function saveReward(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = idOf(form);
  const parsed = parseReward(form);
  if ("error" in parsed) redirect(withParam(LOYALTY, "erreur", parsed.error));
  const { data, error } = id
    ? await supabase.from("loyalty_rewards").update(parsed.data).eq("id", id).select("id")
    : await supabase.from("loyalty_rewards").insert(parsed.data).select("id");
  if (error || !data?.length) redirect(withParam(LOYALTY, "erreur", "reward_not_saved"));
  revalidatePath(LOYALTY);
  revalidatePath("/compte");
  redirect(withParam(LOYALTY, "ok", "reward_saved"));
}

// Les bons déjà obtenus restent valables : ce sont des codes à part, qui ne dépendent plus de la récompense.
export async function deleteReward(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = idOf(form);
  const { data, error } = await supabase.from("loyalty_rewards").delete().eq("id", id || "00000000-0000-0000-0000-000000000000").select("id");
  if (error || !data?.length) redirect(withParam(LOYALTY, "erreur", "reward_not_saved"));
  revalidatePath(LOYALTY);
  revalidatePath("/compte");
  redirect(withParam(LOYALTY, "ok", "reward_deleted"));
}

/** Geste commercial ou correction. La base consigne qui l'a fait, et refuse un solde négatif. */
export async function adjustPoints(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = idOf(form);
  if (!id) redirect(`/admin/clients?erreur=profile_not_found`);
  const back = `/admin/clients/${id}`;
  const parsed = parseAdjustment(form);
  if ("error" in parsed) redirect(withParam(back, "erreur", parsed.error));
  const { error } = await supabase.rpc("admin_adjust_loyalty_points", { p_user: id, p_points: parsed.data.points, p_reason: parsed.data.reason });
  if (error) redirect(withParam(back, "erreur", error.message));
  revalidatePath(back);
  redirect(withParam(back, "ok", "points_adjusted"));
}
