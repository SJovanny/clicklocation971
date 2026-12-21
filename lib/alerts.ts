import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { day } from "@/lib/format";
import { notifyUser } from "@/lib/push";

type Claimed = { alert_id: string; user_id: string; machine_id: string | null; machine_name: string | null; date: string | null };

// À appeler après tout ce qui libère du matériel (stock relevé, jour rouvert, réservation annulée) et chaque jour.
// La base décide quelles alertes sont satisfaites et les marque envoyées ; on prévient ensuite chaque client.
// Au mieux : sans clé secrète, les alertes restent en attente et partiront au prochain passage.
export async function releaseAlerts() {
  const db = adminClient();
  if (!db) return 0;
  const { data, error } = await db.rpc("claim_stock_alerts");
  if (error) {
    console.error("Alertes de stock", error.message);
    return 0;
  }
  const alerts = (data ?? []) as Claimed[];
  await Promise.all(
    alerts.map((a) => {
      const what = a.machine_name ?? "Une machine";
      const query = new URLSearchParams({ type: "location" });
      if (a.machine_id) query.set("machine", a.machine_id);
      if (a.date) query.set("date", a.date);
      return notifyUser(a.user_id, {
        title: "Une machine est disponible",
        body: a.date ? `${what} est libre le ${day(a.date)}. Premier arrivé, premier servi.` : `${what} est de nouveau en stock.`,
        url: `/reserver?${query}`,
        tag: `alert-${a.alert_id}`,
      });
    }),
  );
  return alerts.length;
}
