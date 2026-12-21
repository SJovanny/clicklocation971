import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Booking } from "@/lib/types";
import { shiftMonth, type StatBooking, type StatPayment } from "@/lib/stats";

/** Mois d'historique chargés : de quoi comparer une période de 12 mois à la précédente. */
export const HISTORY = 24;

// La Guadeloupe est à UTC−4 toute l'année.
export const startOf = (month: string) => `${month}-01T00:00:00-04:00`;
export const monthOf = (iso: string) => new Date(new Date(iso).getTime() - 4 * 3600_000).toISOString().slice(0, 7);

type Row = Booking & { profiles: { full_name: string | null; email: string | null } | null };

/** Réservations, paiements et inscriptions des `HISTORY` derniers mois, déjà réduits à ce que les stats utilisent. */
export async function loadStats(supabase: SupabaseClient, now: string) {
  const first = shiftMonth(now, -(HISTORY - 1));
  const end = shiftMonth(now, 1);
  const [booked, paid, profiles] = await Promise.all([
    supabase.from("bookings").select("*, profiles(full_name, email)").gte("date", `${first}-01`).lt("date", `${end}-01`).returns<Row[]>(),
    supabase.from("bookings").select("kind, total_cents, payment_method, paid_at").eq("payment_status", "paid")
      .gte("paid_at", startOf(first)).lt("paid_at", startOf(end)),
    supabase.from("profiles").select("created_at").eq("role", "customer").gte("created_at", startOf(first)),
  ]);

  const bookings: StatBooking[] = (booked.data ?? []).map((b) => ({
    month: b.date.slice(0, 7),
    kind: b.kind,
    cancelled: b.status === "cancelled",
    machine: b.machine_name ?? "",
    options: b.options,
    total: b.total_cents ?? 0,
    method: b.payment_method,
    unpaid: b.payment_status === "unpaid",
    user: b.user_id,
    who: b.profiles?.full_name || b.profiles?.email || "Client",
  }));
  const payments: StatPayment[] = (paid.data ?? []).flatMap((p) =>
    p.paid_at ? [{ month: monthOf(p.paid_at), kind: p.kind, method: p.payment_method, cents: p.total_cents ?? 0 }] : []);
  const newClients: Record<string, number> = {};
  for (const p of profiles.data ?? []) newClients[monthOf(p.created_at)] = (newClients[monthOf(p.created_at)] ?? 0) + 1;

  return { bookings, payments, newClients, rows: booked.data ?? [], failed: Boolean(booked.error || paid.error) };
}
