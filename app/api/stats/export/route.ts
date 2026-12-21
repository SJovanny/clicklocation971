import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { todayLocal } from "@/lib/format";
import { computeKpis, csv, csvEuros, csvPercent, monthsBack, parseFilters, shiftMonth } from "@/lib/stats";
import { HISTORY, loadStats, monthOf, startOf } from "@/lib/stats-data";
import type { Booking } from "@/lib/types";

const TYPES = ["kpi", "reservations", "encaissements"] as const;
const KIND = { rental: "Location", service: "Prestation" } as const;
const METHOD = { card: "Carte", cash: "Sur place" } as const;
const STATUS = { pending: "En attente", confirmed: "Confirmée", picked_up: "Récupérée", completed: "Terminée", cancelled: "Annulée" } as const;
const PAYMENT = { unpaid: "À payer", paid: "Payée", refunded: "Remboursée" } as const;

const stamp = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Guadeloupe" }).format(new Date(iso)) : "";

/**
 * Export CSV des stats pour l'administrateur, avec les mêmes filtres que la page (période, type, paiement).
 * `?type=kpi` : les indicateurs ; `reservations` : une ligne par réservation datée dans la période ;
 * `encaissements` : une ligne par paiement encaissé dans la période.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const { supabase } = await requireAdmin();
  const type = TYPES.find((t) => t === params.get("type"));
  if (!type) return NextResponse.json({ error: "type_invalid" }, { status: 400 });

  const filters = parseFilters(Object.fromEntries(params));
  const now = todayLocal().slice(0, 7);
  const data = await loadStats(supabase, now);
  if (data.failed) return NextResponse.json({ error: "load_failed" }, { status: 500 });

  const months = new Set(monthsBack(now, Number(filters.range)));
  const keep = (kind: "rental" | "service", method: "card" | "cash") =>
    (filters.kind === "all" || filters.kind === kind) && (filters.method === "all" || filters.method === method);

  let rows: (string | number | null)[][];
  if (type === "kpi") {
    const k = computeKpis(now, data, filters, HISTORY);
    rows = [
      ["Indicateur", "Valeur"],
      ["Période", `${filters.range} mois (jusqu'à ${now})`],
      ["Encaissé (€)", csvEuros(k.revenue)],
      ["Par carte (€)", csvEuros(k.card)],
      ["Sur place (€)", csvEuros(k.cash)],
      ["Part carte", csvPercent(k.cardShare)],
      ["Reste à encaisser (€)", csvEuros(k.due)],
      ["Encaissement moyen (€)", csvEuros(k.avgBasket)],
      ["Encaissé période précédente (€)", k.previousRevenue === null ? "" : csvEuros(k.previousRevenue)],
      ["Évolution", k.revenueTrend === null ? "" : csvPercent(k.revenueTrend)],
      ["Locations", k.rentals],
      ["Prestations", k.services],
      ["Annulations", k.cancelled],
      ["Taux d'annulation", csvPercent(k.cancelRate)],
      ["Nouveaux clients", k.newClients],
      ["Clients actifs", k.activeClients],
      ["Clients fidèles (2 réservations ou plus)", k.repeatClients],
      ["Taux de clients fidèles", csvPercent(k.repeatRate)],
      ["Machine la plus louée", k.topMachine ? `${k.topMachine.name} (${k.topMachine.count})` : ""],
    ];
  } else if (type === "reservations") {
    rows = [["Date", "Type", "Statut", "Client", "Email", "Téléphone", "Machine", "Options", "Total (€)", "Paiement", "Mode", "Payé le"],
      ...data.rows
        .filter((b) => months.has(b.date.slice(0, 7)) && keep(b.kind, b.payment_method))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((b) => [b.date, KIND[b.kind], STATUS[b.status], b.profiles?.full_name ?? "", b.profiles?.email ?? "", b.contact_phone,
          b.machine_name ?? "", b.options.map((o) => o.name).join(", "), b.total_cents === null ? "Sur devis" : csvEuros(b.total_cents),
          PAYMENT[b.payment_status], METHOD[b.payment_method], stamp(b.paid_at)])];
  } else {
    // Un paiement peut concerner une réservation datée après la période (payée à l'avance) : on les cherche par date de paiement.
    const first = monthsBack(now, Number(filters.range))[0];
    const { data: paid, error } = await supabase.from("bookings").select("*, profiles(full_name, email)").eq("payment_status", "paid")
      .gte("paid_at", startOf(first)).lt("paid_at", startOf(shiftMonth(now, 1)))
      .returns<(Booking & { profiles: { full_name: string | null; email: string | null } | null })[]>();
    if (error) return NextResponse.json({ error: "load_failed" }, { status: 500 });
    rows = [["Payé le", "Type", "Client", "Email", "Mode", "Machine", "Montant (€)"],
      ...paid
        .filter((b) => b.paid_at && months.has(monthOf(b.paid_at)) && keep(b.kind, b.payment_method))
        .sort((a, b) => (a.paid_at ?? "").localeCompare(b.paid_at ?? ""))
        .map((b) => [stamp(b.paid_at), KIND[b.kind], b.profiles?.full_name ?? "", b.profiles?.email ?? "", METHOD[b.payment_method],
          b.machine_name ?? "", csvEuros(b.total_cents ?? 0)])];
  }

  return new Response(csv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="clicklocation971-${type}-${now}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
