import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import BookingForm from "@/components/app/BookingForm";
import LinkLoader from "@/components/app/LinkLoader";
import { requireAdmin } from "@/lib/auth";
import { UUID } from "@/lib/clients";
import { todayLocal } from "@/lib/format";
import type { AvailableCoupon, CalendarRow, Machine, Option, Profile } from "@/lib/types";
import Alert from "@/components/app/Alert";

export const metadata: Metadata = { title: "Réserver pour un client", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase } = await requireAdmin();
  const { data: client } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle<Profile>();
  if (!client) notFound();
  const name = client.full_name || "Sans nom";
  const today = todayLocal();
  const last = todayLocal(180);
  const [machines, options, calendar, closed, coupons] = await Promise.all([
    supabase.from("machines").select("*").eq("active", true).order("position").returns<Machine[]>(),
    supabase.from("options").select("*").eq("active", true).order("position").returns<Option[]>(),
    supabase.rpc("calendar_availability", { p_from: today, p_to: last }),
    supabase.from("day_blocks").select("date").eq("scope", "all").gte("date", today),
    // Les bons personnels du client (échanges de points, N-ième réservation) : l'administrateur peut les appliquer pour lui.
    supabase.rpc("my_available_coupons", { p_user: id }),
  ]);

  return (
    <Shell>
      <p><Link href={`/admin/clients/${id}`}>{name}<LinkLoader /></Link></p>
      <h1>Réserver pour {name}</h1>
      <AdminNav />
      {machines.error || options.error ? (
        <Alert tone="error">Le catalogue ne se charge pas. Réessayez dans un instant.</Alert>
      ) : (
        <BookingForm
          machines={machines.data ?? []}
          options={options.data ?? []}
          signedIn
          hasOpenBooking={false}
          coupons={(coupons.data ?? []) as AvailableCoupon[]}
          phone={client.phone ?? ""}
          address={client.address ?? ""}
          cardEnabled={false}
          today={today}
          firstRental={today}
          last={last}
          calendar={(calendar.data ?? []) as CalendarRow[]}
          closed={(closed.data ?? []).map((b) => b.date as string)}
          initial={{ kind: "rental", machine: "", date: "", options: [], items: [], pickup: "" }}
          forClient={{ id, name }}
        />
      )}
    </Shell>
  );
}
