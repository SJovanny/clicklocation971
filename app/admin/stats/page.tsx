import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import StatsCharts from "@/components/app/StatsCharts";
import { requireAdmin } from "@/lib/auth";
import { todayLocal } from "@/lib/format";
import { computeKpis, monthsBack, parseFilters } from "@/lib/stats";
import { HISTORY, loadStats } from "@/lib/stats-data";
import Alert from "@/components/app/Alert";

export const metadata: Metadata = { title: "Stats", robots: { index: false } };

export default async function Page({ searchParams }: PageProps<"/admin/stats">) {
  const now = todayLocal().slice(0, 7);
  const filters = parseFilters(await searchParams);
  const { supabase } = await requireAdmin();
  const data = await loadStats(supabase, now);

  // Les KPI sont calculés ici, sur 24 mois (pour la comparaison avec la période précédente) ; les graphiques n'en reçoivent que 12.
  const kpis = computeKpis(now, data, filters, HISTORY);
  const shown = new Set(monthsBack(now, 12));

  return (
    <Shell wide>
      <h1>Stats</h1>
      <AdminNav />
      {data.failed && <Alert tone="error">Chargement impossible.</Alert>}
      <StatsCharts
        now={now}
        filters={filters}
        kpis={kpis}
        bookings={data.bookings.filter((b) => shown.has(b.month))}
        payments={data.payments.filter((p) => shown.has(p.month))}
      />
    </Shell>
  );
}
