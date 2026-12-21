"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { releaseAlerts } from "@/lib/alerts";
import { parseCoords } from "@/lib/address";
import { requireUser } from "@/lib/auth";
import { pickupPoint } from "@/lib/data";
import { message } from "@/lib/errors";
import { day, euros, title } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { verifyPhotos } from "@/lib/photos";
import { notifyAdmins } from "@/lib/push";
import { withParam } from "@/lib/redirect";
import { tooMany } from "@/lib/ratelimit";
import { cardEnabled, checkoutUrl, closeCheckout } from "@/lib/stripe";
import { adminClient } from "@/lib/supabase/admin";
import type { Booking } from "@/lib/types";

export type BookingState = { error?: string };

type Payment = { url?: string; error?: string };

// Retour au compte quand une limite de fréquence est atteinte.
const SLOW_DOWN = "/compte?erreur=rate_limited";

// Vers la page de paiement Stripe, ou vers le compte avec le code d'erreur.
const goToPayment = ({ url, error }: Payment): never => redirect(url ?? withParam("/compte", "erreur", error ?? "unknown"));

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

const find = async (supabase: Supabase, id: string) =>
  (await supabase.from("bookings").select("*").eq("id", id).maybeSingle<Booking>()).data;

// Renvoie l'adresse Stripe, ou un code d'erreur.
async function startPayment(supabase: Supabase, id: string, email: string | undefined) {
  if (!cardEnabled()) return { error: "card_unavailable" };
  const { error } = await supabase.rpc("prepare_card_payment", { p_booking: id });
  if (error) return { error: error.message };
  const booking = await find(supabase, id);
  if (!booking) return { error: "not_found" };
  try {
    const url = await checkoutUrl(booking, email);
    return url ? { url } : { error: "card_unavailable" };
  } catch (e) {
    console.error("Stripe", e instanceof Error ? e.message : e);
    return { error: "card_unavailable" };
  }
}

export async function createBooking(_: BookingState, form: FormData): Promise<BookingState> {
  const { supabase, user, profile } = await requireUser("/reserver");
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const rental = text("kind") === "rental";
  const payment = text("payment");
  if (await tooMany("createBooking", user.id)) return { error: message("rate_limited") };
  if (rental && payment === "card" && !cardEnabled()) return { error: message("card_unavailable") };

  if (rental && !pickupPoint(text("pickup"))) return { error: message("invalid_pickup") };

  // Une prestation se chiffre sur photos : au moins une.
  const photos = rental ? [] : form.getAll("photos").map(String);
  if (!rental && photos.length === 0) return { error: message("no_photo") };
  // Les photos sont du contenu envoyé par le client : on contrôle qu'il s'agit bien d'images (sans clé serveur, c'est impossible).
  const admin = adminClient();
  if (!rental && admin && !(await verifyPhotos(admin, user.id, photos))) return { error: message("invalid_photos") };

  // Sans code, on n'envoie rien : la base sans la migration « coupons et fidélité » ne connaît pas ce paramètre.
  const coupon = text("coupon").slice(0, 40);
  const common = {
    p_date: text("date") || null, p_phone: text("phone"), p_payment: payment, p_details: text("details"),
    ...(coupon ? { p_coupon: coupon } : {}),
  };
  const { data: id, error } = rental
    ? await supabase.rpc("create_rental", { ...common, p_machine: text("machine"), p_options: form.getAll("options").map(String), p_pickup: text("pickup") })
    : await supabase.rpc("create_service", { ...common, p_items: form.getAll("items").map(String), p_address: text("address"), p_photos: photos });
  if (error) return { error: message(error.message) };

  const booking = await find(supabase, id as string);
  if (booking) {
    after(() =>
      notifyAdmins({
        title: rental ? "Nouvelle location" : "Nouvelle demande de prestation",
        body: `${profile?.full_name || user.email} · ${title(booking)} · ${day(booking.date)}`,
        url: "/admin/reservations",
        tag: `new-${booking.id}`,
      }),
    );
  }
  revalidatePath("/compte");

  if (rental && payment === "card") {
    return goToPayment(await startPayment(supabase, id as string, user.email));
  }
  redirect(`/compte?nouvelle=${rental ? "location" : "prestation"}`);
}

// Le client accepte le devis de la prestation.
//   espèces : la prestation est confirmée aussitôt ;
//   carte   : on l'envoie payer chez Stripe, et c'est le paiement validé qui confirme (voir syncCheckout).
export async function acceptQuote(form: FormData) {
  const { supabase, user, profile } = await requireUser("/compte");
  const id = String(form.get("id"));
  if (await tooMany("payment", user.id)) redirect(SLOW_DOWN);

  const before = await find(supabase, id);
  if (!before) redirect(`/compte?erreur=not_found`);
  const byCard = before.payment_method === "card";
  // Pas de carte possible : on n'accepte pas à moitié, le client choisit une autre solution.
  if (byCard && !cardEnabled()) redirect(`/compte?erreur=card_unavailable`);

  const { data: first, error } = await supabase.rpc("accept_quote", { p_booking: id });
  if (error) redirect(withParam("/compte", "erreur", error.message));

  if (first) {
    after(() =>
      notifyAdmins({
        title: "Devis accepté",
        body: `${profile?.full_name || user.email} · ${title(before)} · ${day(before.date)} · ${euros(before.total_cents)}`,
        url: "/admin/reservations",
        tag: `quote-${id}`,
      }),
    );
  }
  revalidatePath("/compte");
  revalidatePath("/admin", "layout");

  // Si le paiement ne s'ouvre pas, le devis reste accepté : le bouton de paiement reste dans le compte.
  if (byCard) goToPayment(await startPayment(supabase, id, user.email));
  redirect("/compte?devis=accepte");
}

export async function payBooking(form: FormData) {
  const { supabase, user } = await requireUser("/compte");
  if (await tooMany("payment", user.id)) redirect(SLOW_DOWN);
  goToPayment(await startPayment(supabase, String(form.get("id")), user.email));
}

export async function cancelBooking(form: FormData) {
  const { supabase, user, profile } = await requireUser("/compte");
  const id = String(form.get("id"));
  if (await tooMany("cancelBooking", user.id)) redirect(SLOW_DOWN);
  const { error } = await supabase.rpc("cancel_booking", { p_booking: id });
  if (error) redirect(withParam("/compte", "erreur", error.message));
  const booking = await find(supabase, id);
  await closeCheckout(booking?.stripe_session_id);
  // La machine se libère : ceux qui attendaient sont prévenus.
  if (booking?.kind === "rental") after(releaseAlerts);
  if (booking) {
    after(() =>
      notifyAdmins({
        title: "Réservation annulée par le client",
        body: `${profile?.full_name || user.email} · ${title(booking)} · ${day(booking.date)}`,
        url: "/admin/reservations",
        tag: `cancel-${id}`,
      }),
    );
  }
  revalidatePath("/compte");
  redirect("/compte");
}

export async function updateProfile(form: FormData) {
  const { supabase, user } = await requireUser("/compte");
  if (await tooMany("updateProfile", user.id)) redirect(SLOW_DOWN);
  const full_name = String(form.get("full_name") ?? "").trim().slice(0, 120);
  const typedPhone = String(form.get("phone") ?? "").trim();
  // Le téléphone peut rester vide ; rempli, il doit être valide.
  const phone = typedPhone ? formatPhone(typedPhone) : "";
  if (phone === null) redirect("/compte?erreur=invalid_phone");
  await supabase.from("profiles").update({ full_name, phone }).eq("id", user.id);
  // Écriture à part : sans la migration « adresse », le champ est absent et le reste s'enregistre quand même.
  if (form.has("address")) {
    const address = String(form.get("address")).trim().slice(0, 300);
    const coords = address ? parseCoords(form.get("address_lat"), form.get("address_lon")) : null;
    const { error } = await supabase.from("profiles")
      .update({ address: address || null, address_lat: coords?.lat ?? null, address_lon: coords?.lon ?? null })
      .eq("id", user.id);
    if (error) redirect("/compte?erreur=address_not_saved");
  }
  revalidatePath("/compte");
  redirect("/compte?profil=ok");
}

export async function deleteAlert(form: FormData) {
  const { supabase, user } = await requireUser("/compte");
  await supabase.from("stock_alerts").delete().eq("id", String(form.get("id"))).eq("user_id", user.id);
  revalidatePath("/compte");
  redirect("/compte");
}
