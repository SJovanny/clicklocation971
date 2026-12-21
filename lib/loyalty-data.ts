import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvailableCoupon, LedgerEntry, LoyaltyReward, LoyaltySettings } from "@/lib/types";

export type LoyaltyData = {
  settings: LoyaltySettings;
  rewards: LoyaltyReward[];
  coupons: AvailableCoupon[];
  ledger: LedgerEntry[];
  /** Réservations déjà réglées (elles comptent pour le bon de la N-ième). */
  paid: number;
};

/**
 * Tout ce que montre la section « Fidélité » du compte, lu avec la session du client (la base ne lui rend que ses données).
 * Renvoie null si les réglages ne se lisent pas, par exemple tant que la migration « coupons et fidélité » n'est pas appliquée :
 * la section disparaît plutôt que de casser la page.
 */
export async function loadLoyalty(supabase: SupabaseClient, userId: string): Promise<LoyaltyData | null> {
  const [settings, rewards, coupons, ledger, paid] = await Promise.all([
    supabase.from("loyalty_settings").select("points_per_euro, discount_every, discount_percent").maybeSingle<LoyaltySettings>(),
    supabase.from("loyalty_rewards").select("id, name, points_cost, discount_type, discount_value, is_active").eq("is_active", true).order("points_cost").returns<LoyaltyReward[]>(),
    supabase.rpc("my_available_coupons"),
    supabase.from("loyalty_ledger").select("id, type, points, balance_after, description, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20).returns<LedgerEntry[]>(),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("payment_status", "paid"),
  ]);
  if (settings.error || !settings.data) return null;
  if (rewards.error || coupons.error || ledger.error) {
    console.error("Fidélité : lecture impossible", rewards.error?.message ?? coupons.error?.message ?? ledger.error?.message);
    return null;
  }
  return {
    settings: settings.data,
    rewards: rewards.data ?? [],
    coupons: (coupons.data ?? []) as AvailableCoupon[],
    ledger: ledger.data ?? [],
    paid: paid.count ?? 0,
  };
}
