import "server-only";
import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/site";
import { day, euros, title } from "@/lib/format";
import { notifyAdmins, notifyUser } from "@/lib/push";
import type { Booking } from "@/lib/types";

export const stripe = () => (process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null);

// La carte demande Stripe et la clé secrète Supabase (pour enregistrer le paiement).
export const cardEnabled = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);

// À appeler quand une réservation est annulée ou réglée autrement.
export async function closeCheckout(sessionId: string | null | undefined) {
  if (sessionId) await stripe()?.checkout.sessions.expire(sessionId).catch(() => {});
}

// Crée la page de paiement. Le montant vient de la base, jamais du navigateur.
export async function checkoutUrl(booking: Booking, email: string | undefined) {
  const api = stripe();
  const db = adminClient();
  if (!api || !db || !booking.total_cents) return null;

  // Une seule page de paiement ouverte à la fois. Si la précédente a déjà été payée, on ne refait pas payer.
  if (booking.stripe_session_id && (await syncCheckout(booking.stripe_session_id))) return `${siteUrl()}/compte?paiement=ok`;
  await closeCheckout(booking.stripe_session_id);

  // Une seule ligne, sans retour à la ligne, dans la limite de Stripe pour un nom de produit.
  const label = booking.quote_details?.replace(/\s+/g, " ").trim().slice(0, 250) || null;
  // Le montant de la ligne est déjà remisé (total_cents) : on rappelle le code sur la page de paiement et la facture.
  const promo = (booking.discount_cents ?? 0) > 0 && booking.coupon_code ? ` · code ${booking.coupon_code} (-${euros(booking.discount_cents ?? 0)})` : "";
  const session = await api.checkout.sessions.create({
    mode: "payment",
    locale: "fr",
    customer_email: email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: booking.total_cents,
          // Le libellé saisi par l'admin devient l'intitulé de la ligne : c'est lui que la facture imprime
          // (la description d'un produit n'apparaît pas sur la facture).
          product_data: label
            ? { name: label, description: `${title(booking)} · ${day(booking.date)}${promo}` }
            : { name: title(booking), description: `${day(booking.date)}${promo}` },
        },
      },
    ],
    // Une facture PDF numérotée est créée par Stripe au paiement (voir invoiceUrl).
    invoice_creation: {
      enabled: true,
      invoice_data: {
        description: `${title(booking)} · ${day(booking.date)}${promo}`,
        metadata: { booking_id: booking.id },
        ...(process.env.STRIPE_INVOICE_FOOTER ? { footer: process.env.STRIPE_INVOICE_FOOTER } : {}),
      },
    },
    metadata: { booking_id: booking.id },
    payment_intent_data: { metadata: { booking_id: booking.id } },
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    success_url: `${siteUrl()}/compte?paiement=retour&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}/compte?paiement=annule`,
  });
  const { error } = await db.from("bookings").update({ stripe_session_id: session.id }).eq("id", booking.id);
  if (error) {
    await api.checkout.sessions.expire(session.id).catch(() => {});
    throw error;
  }
  return session.url;
}

/**
 * Enregistre un paiement après l'avoir relu chez Stripe. Appelée par le webhook et au retour du client :
 * la condition « encore non payée » garantit qu'elle ne s'applique qu'une fois.
 */
export async function syncCheckout(sessionId: string) {
  const api = stripe();
  const db = adminClient();
  if (!api || !db) return false;
  const session = await api.checkout.sessions.retrieve(sessionId);
  const id = session.metadata?.booking_id;
  if (!id || session.payment_status !== "paid" || session.currency !== "eur") return false;

  const { data: booking, error } = await db.from("bookings").select("*").eq("id", id).maybeSingle<Booking>();
  if (error) throw error;
  if (!booking) return false;
  if (booking.payment_status !== "unpaid") return booking.payment_status === "paid";

  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  const matches = session.amount_total === booking.total_cents && booking.status !== "cancelled";
  const { data: updated, error: updateError } = await db
    .from("bookings")
    .update({
      payment_status: "paid",
      payment_method: "card",
      paid_at: new Date().toISOString(),
      stripe_session_id: session.id,
      stripe_payment_intent: intent ?? null,
      hold_expires_at: null,
      // Montant différent ou réservation annulée entre-temps : l'argent est noté, l'admin décide.
      ...(matches && booking.status === "pending" ? { status: "confirmed" } : {}),
      // Payer le montant du devis vaut acceptation (cas d'une page de paiement ouverte avant un changement de devis).
      ...(matches && booking.kind === "service" && !booking.quote_accepted_at ? { quote_accepted_at: new Date().toISOString() } : {}),
    })
    .eq("id", id)
    .eq("payment_status", "unpaid")
    .select("id");
  if (updateError) throw updateError;
  if (!updated?.length) return true;

  const amount = euros(session.amount_total);
  await notifyAdmins({
    title: matches ? "Paiement reçu" : "Paiement à vérifier",
    body: `${title(booking)} · ${day(booking.date)} · ${amount}`,
    url: "/admin/reservations",
    tag: `paid-${id}`,
  });
  await notifyUser(booking.user_id, {
    title: "Paiement reçu",
    body: `${title(booking)} · ${day(booking.date)} · ${amount}`,
    url: "/compte",
    tag: `booking-${id}`,
  });
  return true;
}

export type InvoiceLookup = { status: "ready"; url: string } | { status: "pending" } | { status: "none" };

/**
 * Adresse du PDF de la facture Stripe d'un paiement. « pending » : la facture existe mais Stripe ne l'a pas encore
 * finalisée (quelques secondes après le paiement). « none » : paiement sans facture (avant son activation).
 */
export async function invoiceUrl(sessionId: string): Promise<InvoiceLookup> {
  const api = stripe();
  if (!api) return { status: "none" };
  const session = await api.checkout.sessions.retrieve(sessionId, { expand: ["invoice"] });
  const invoice = session.invoice;
  if (!invoice || typeof invoice === "string") return { status: "none" };
  return invoice.invoice_pdf ? { status: "ready", url: invoice.invoice_pdf } : { status: "pending" };
}

/**
 * Rembourse intégralement un paiement par carte. Renvoie true si l'argent est rendu,
 * y compris s'il l'était déjà chez Stripe ; false sinon (l'erreur est journalisée).
 * La clé d'idempotence rend un second clic ou une nouvelle tentative sans danger.
 */
export async function refundCard(paymentIntent: string, bookingId: string) {
  const api = stripe();
  if (!api) return false;
  try {
    await api.refunds.create({ payment_intent: paymentIntent }, { idempotencyKey: `refund-${bookingId}` });
    return true;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError && error.code === "charge_already_refunded") return true;
    console.error("Remboursement Stripe", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Passe une réservation payée à « remboursée », retrouvée par son id ou par son paiement Stripe.
 * Renvoie false si aucune ligne n'a changé : elle n'était pas (ou plus) « payée », par exemple
 * parce qu'un autre clic ou le webhook l'a déjà enregistrée.
 */
export async function markRefunded(db: SupabaseClient, match: { id: string } | { paymentIntent: string }) {
  const update = db.from("bookings").update({ payment_status: "refunded" }).eq("payment_status", "paid");
  const { data, error } = await ("id" in match ? update.eq("id", match.id) : update.eq("stripe_payment_intent", match.paymentIntent)).select("id");
  if (error) throw error;
  return data.length > 0;
}

const idOf = (ref: string | { id: string } | null | undefined) => (typeof ref === "string" ? ref : (ref?.id ?? null));

async function bookingBy(db: SupabaseClient, match: { id: string } | { paymentIntent: string }) {
  const query = db.from("bookings").select("*");
  const { data, error } = await ("id" in match ? query.eq("id", match.id) : query.eq("stripe_payment_intent", match.paymentIntent)).maybeSingle<Booking>();
  if (error) throw error;
  return data;
}

/**
 * Paiement par carte refusé (événement payment_intent.payment_failed). La réservation reste « non payée » et la page
 * de paiement reste ouverte : le client peut réessayer. On le prévient, et l'administrateur voit l'échec dans la cloche.
 */
export async function paymentFailed(intent: Stripe.PaymentIntent) {
  const id = intent.metadata?.booking_id;
  const db = adminClient();
  if (!id || !db) return;
  const booking = await bookingBy(db, { id });
  // Déjà payée (autre essai réussi, ou espèces) ou annulée : l'échec n'a plus d'importance.
  if (!booking || booking.payment_status !== "unpaid" || booking.status === "cancelled") return;

  const error = intent.last_payment_error;
  const reason = error?.decline_code ?? error?.code ?? "inconnu";
  const label = `${title(booking)} · ${day(booking.date)} · ${euros(booking.total_cents)}`;
  await notifyAdmins({ title: "Paiement refusé", body: `${label} · motif : ${reason}`, url: "/admin/reservations", tag: `failed-${id}` });
  await notifyUser(booking.user_id, {
    title: "Paiement refusé",
    body: `${label}. Réessayez ou utilisez une autre carte.`,
    url: "/compte",
    tag: `booking-${id}`,
  });
}

/**
 * Remboursement refusé après coup (événement refund.failed) : la banque du client a rejeté le virement de retour.
 * La réservation « remboursée » ne l'est donc pas : on la remet à « payée » pour que l'administrateur le voie,
 * sauf si un autre remboursement a bien rendu l'argent. L'administrateur doit rembourser autrement.
 */
export async function refundFailed(refund: Stripe.Refund) {
  const api = stripe();
  const db = adminClient();
  const intent = idOf(refund.payment_intent);
  if (!api || !db || !intent) return;
  const booking = await bookingBy(db, { paymentIntent: intent });
  if (!booking) return;

  const chargeId = idOf(refund.charge);
  if (chargeId && (await api.charges.retrieve(chargeId)).refunded) return;

  if (booking.payment_status === "refunded") {
    const { error } = await db.from("bookings").update({ payment_status: "paid" }).eq("id", booking.id).eq("payment_status", "refunded");
    if (error) throw error;
  }
  const label = `${title(booking)} · ${day(booking.date)} · ${euros(refund.amount)}`;
  await notifyAdmins({
    title: "Remboursement refusé",
    body: `${label} · motif : ${refund.failure_reason ?? "inconnu"}. À rembourser autrement (virement, espèces).`,
    url: "/admin/reservations",
    tag: `refund-failed-${booking.id}`,
  });
  await notifyUser(booking.user_id, {
    title: "Remboursement en échec",
    body: `${label}. Nous vous contactons pour le régler autrement.`,
    url: "/compte",
    tag: `booking-${booking.id}`,
  });
}

// Le client conteste le paiement auprès de sa banque. Rien ne change dans la réservation : on prévient l'administrateur
// pour qu'il réponde à temps (dashboard Stripe), faute de quoi le litige est perdu.
export async function disputeOpened(dispute: Stripe.Dispute) {
  const db = adminClient();
  const intent = idOf(dispute.payment_intent);
  if (!db || !intent) return;
  const booking = await bookingBy(db, { paymentIntent: intent });
  if (!booking) return;

  const due = dispute.evidence_details?.due_by;
  const deadline = due ? ` Réponse avant le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "America/Guadeloupe" }).format(new Date(due * 1000))}.` : "";
  await notifyAdmins({
    title: "Litige ouvert",
    body: `${title(booking)} · ${day(booking.date)} · ${euros(dispute.amount)} · motif : ${dispute.reason}.${deadline}`,
    url: "/admin/reservations",
    tag: `dispute-${booking.id}`,
  });
}
