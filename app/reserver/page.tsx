import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import BookingForm from "@/components/app/BookingForm";
import { getSession } from "@/lib/auth";
import { cardEnabled } from "@/lib/stripe";
import { firstRentalDay, todayLocal } from "@/lib/format";
import type { AvailableCoupon, CalendarRow, Machine, Option } from "@/lib/types";
import Alert from "@/components/app/Alert";
import JsonLd from "@/components/JsonLd";
import { breadcrumbJsonLd } from "@/lib/business";

export const metadata: Metadata = {
  title: "Réserver une machine",
  description: "Choisissez votre machine, votre jour et votre point de retrait à Baie-Mahault, ou demandez un nettoyage à domicile. Paiement par carte ou sur place.",
  // Les liens de l'accueil ajoutent ?machine=… ou ?options=… : toutes ces adresses sont la même page.
  alternates: { canonical: "/reserver" },
};

type Search = Promise<{ [key: string]: string | string[] | undefined }>;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const list = (key: string) => one(key).split(",").filter(Boolean);
  const { supabase, user, profile } = await getSession();
  const today = todayLocal();
  const last = todayLocal(180);
  const [machines, options, calendar, closed, open, coupons] = await Promise.all([
    supabase.from("machines").select("*").eq("active", true).order("position").returns<Machine[]>(),
    supabase.from("options").select("*").eq("active", true).order("position").returns<Option[]>(),
    supabase.rpc("calendar_availability", { p_from: today, p_to: last }),
    supabase.from("day_blocks").select("date").eq("scope", "all").gte("date", today),
    // Une réservation à la fois : la base décide (voir has_open_booking). Un visiteur n'a rien en cours.
    user ? supabase.rpc("has_open_booking") : Promise.resolve({ data: false }),
    // Bons personnels à toucher plutôt qu'à saisir ; sans la migration « coupons et fidélité », la liste reste vide.
    user ? supabase.rpc("my_available_coupons") : Promise.resolve({ data: [] }),
  ]);
  // Une date passée ou trop lointaine dans l'adresse est ignorée.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(one("date")) && one("date") >= today && one("date") <= last ? one("date") : "";

  return (
    <Shell>
      <JsonLd data={breadcrumbJsonLd("Réserver", "/reserver")} />
      <h1>Réserver</h1>
      {machines.error || options.error ? (
        <Alert tone="error">La réservation en ligne est indisponible pour le moment. Appelez le 0690 81 74 72.</Alert>
      ) : (
        <BookingForm
          machines={machines.data ?? []}
          options={options.data ?? []}
          signedIn={Boolean(user)}
          // Sans la migration ou en cas d'erreur, le formulaire reste ouvert : la base refuse de toute façon.
          hasOpenBooking={open.data === true}
          coupons={(coupons.data ?? []) as AvailableCoupon[]}
          phone={profile?.phone ?? ""}
          address={profile?.address ?? ""}
          cardEnabled={cardEnabled()}
          today={today}
          firstRental={firstRentalDay()}
          last={last}
          calendar={(calendar.data ?? []) as CalendarRow[]}
          closed={(closed.data ?? []).map((b) => b.date as string)}
          initial={{
            kind: one("type") === "prestation" ? "service" : "rental",
            machine: one("machine"),
            date,
            options: list("options"),
            items: list("items"),
            pickup: one("retrait"),
          }}
        />
      )}
    </Shell>
  );
}
