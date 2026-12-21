import AdminBell, { type BellItem } from "@/components/app/AdminBell";
import TabBar from "@/components/app/TabBar";
import { BELL_KEPT } from "@/lib/badge";
import { getSession } from "@/lib/auth";
import { moment } from "@/lib/format";
import type { AdminNotification } from "@/lib/types";

const LINKS = [
  { href: "/admin/reservations", label: "Réservations" },
  { href: "/admin/disponibilites", label: "Disponibilités" },
  { href: "/admin/clients", label: "Clients" },
  { href: "/admin/promotions", label: "Codes promo" },
  { href: "/admin/fidelite", label: "Fidélité" },
  { href: "/admin/stats", label: "Stats" },
  { href: "/admin/tarifs", label: "Tarifs et stock" },
];

// Les pages d'administration ont déjà vérifié le rôle ; la session est mise en cache pendant la requête.
async function bell(): Promise<BellItem[] | null> {
  const { supabase, profile } = await getSession();
  const { data, error } = await supabase
    .from("admin_notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(BELL_KEPT)
    .returns<AdminNotification[]>();
  // Table absente (migration pas encore appliquée) ou lecture refusée : pas de cloche plutôt qu'une page en erreur.
  if (error || !data) return null;
  const seen = profile?.notifications_seen_at ? Date.parse(profile.notifications_seen_at) : Infinity;
  return data.map((n) => ({ ...n, unread: Date.parse(n.created_at) > seen, when: moment(n.created_at) }));
}

export default async function AdminNav() {
  const items = await bell();
  return (
    <div className="subnav">
      <TabBar links={LINKS} />
      {items && <AdminBell items={items} />}
    </div>
  );
}
