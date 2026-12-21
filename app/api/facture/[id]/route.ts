import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { invoiceUrl } from "@/lib/stripe";
import { withParam } from "@/lib/redirect";
import { tooMany } from "@/lib/ratelimit";
import type { Booking } from "@/lib/types";

/**
 * Télécharge la facture Stripe d'une réservation payée par carte. Réservé au client concerné et à l'administrateur
 * (la lecture passe par la politique de sécurité de la base : un client ne voit que ses réservations).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/facture/[id]">) {
  const { id } = await ctx.params;
  const { supabase, user, profile } = await requireUser(`/api/facture/${id}`);
  const back = profile?.role === "admin" ? "/admin/reservations" : "/compte";
  const fail = (code: string) => NextResponse.redirect(new URL(withParam(back, "erreur", code), request.url));

  if (await tooMany("invoice", user.id)) return fail("rate_limited");

  const { data: booking } = await supabase.from("bookings").select("*").eq("id", id).maybeSingle<Booking>();
  if (!booking) return fail("not_found");
  // Une réservation remboursée garde sa facture : elle a bien été émise.
  if (booking.payment_method !== "card" || booking.payment_status === "unpaid" || !booking.stripe_session_id) return fail("no_invoice");

  let invoice;
  try {
    invoice = await invoiceUrl(booking.stripe_session_id);
  } catch (error) {
    console.error("Facture Stripe", id, error instanceof Error ? error.message : error);
    return fail("invoice_failed");
  }
  if (invoice.status === "pending") return fail("invoice_pending");
  if (invoice.status === "none") return fail("no_invoice");
  return NextResponse.redirect(invoice.url);
}
