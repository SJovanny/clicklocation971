import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { disputeOpened, markRefunded, paymentFailed, refundFailed, stripe, syncCheckout } from "@/lib/stripe";
import { adminClient } from "@/lib/supabase/admin";

// Événements à activer dans Stripe : checkout.session.completed, checkout.session.async_payment_succeeded,
// charge.refunded, payment_intent.payment_failed, refund.failed, charge.dispute.created.
export async function POST(request: Request) {
  const api = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const db = adminClient();
  if (!api || !secret || !db) return NextResponse.json({ error: "Non configuré" }, { status: 503 });

  let event: Stripe.Event;
  try {
    event = api.webhooks.constructEvent(await request.text(), request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      await syncCheckout(event.data.object.id);
    } else if (event.type === "charge.refunded") {
      const charge = event.data.object;
      const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      // Un remboursement partiel laisse la réservation « payée ». Seule une réservation « payée » passe à
      // « remboursée » : un paiement jamais enregistré chez nous reste tel quel, et l'admin le voit.
      // Le résultat est ignoré : si le bouton Rembourser a déjà tout enregistré, il n'y a rien à faire.
      if (intent && charge.refunded) await markRefunded(db, { paymentIntent: intent });
    } else if (event.type === "payment_intent.payment_failed") {
      await paymentFailed(event.data.object);
    } else if (event.type === "refund.failed") {
      await refundFailed(event.data.object);
    } else if (event.type === "charge.dispute.created") {
      await disputeOpened(event.data.object);
    }
  } catch (error) {
    console.error("Webhook Stripe", error instanceof Error ? error.message : error);
    // Stripe renverra l'événement.
    return NextResponse.json({ error: "Échec" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
