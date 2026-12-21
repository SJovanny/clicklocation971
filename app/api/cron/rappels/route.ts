import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { releaseAlerts } from "@/lib/alerts";
import { purgeOrphans, purgePhotos } from "@/lib/photos";
import { notifyUser } from "@/lib/push";
import { HOURS, pickupPoint } from "@/lib/data";
import { title, todayLocal } from "@/lib/format";
import type { Booking } from "@/lib/types";

// Chaque jour (vercel.json) : rappel aux clients attendus le lendemain, alertes de disponibilité à envoyer, photos à effacer.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Refusé" }, { status: 401 });
  }
  const db = adminClient();
  if (!db) return NextResponse.json({ error: "Non configuré" }, { status: 503 });
  const { data, error } = await db
    .from("bookings")
    .update({ reminded_at: new Date().toISOString() })
    .eq("date", todayLocal(1))
    .eq("status", "confirmed")
    .is("reminded_at", null)
    .select("*")
    .returns<Booking[]>();
  if (error) return NextResponse.json({ error: "Échec" }, { status: 500 });
  for (const b of data ?? []) {
    await notifyUser(b.user_id, {
      title: b.kind === "rental" ? "Retrait ce soir" : "C’est demain",
      body: b.kind === "rental" ? `${title(b)} : retrait aujourd’hui de ${HOURS.pickup}${pickupPoint(b.pickup_point) ? `, ${pickupPoint(b.pickup_point)?.name}` : ""}.` : `${title(b)} prévu demain chez vous.`,
      url: "/compte",
      tag: `reminder-${b.id}`,
    });
  }
  // Filet de sécurité : une réservation carte non payée libère sa machine sans qu'aucune action ne l'annonce.
  const released = await releaseAlerts();
  // Photos des prestations terminées dont la suppression n'a pas abouti, puis fichiers jamais liés à une demande.
  const { data: done } = await db.from("bookings").select("id, photos").eq("kind", "service").eq("status", "completed").neq("photos", "{}").limit(100);
  const photos = (await purgePhotos(db, done ?? [])) + (await purgeOrphans(db));
  return NextResponse.json({ sent: data?.length ?? 0, alerts: released, photos });
}
