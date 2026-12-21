import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { lines } from "@/lib/format";
import { quotePdf } from "@/lib/quote-pdf";
import { quoteRef } from "@/lib/quote";
import { tooMany } from "@/lib/ratelimit";
import { withParam } from "@/lib/redirect";
import type { Booking, Profile } from "@/lib/types";

/**
 * Télécharge le PDF du devis en cours d'une prestation. Réservé au client concerné et à l'administrateur
 * (la lecture passe par la politique de sécurité de la base : un client ne voit que ses réservations).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/devis/[id]">) {
  const { id } = await ctx.params;
  const { supabase, user, profile } = await requireUser(`/api/devis/${id}`);
  const back = profile?.role === "admin" ? "/admin/reservations" : "/compte";
  const fail = (code: string) => NextResponse.redirect(new URL(withParam(back, "erreur", code), request.url));

  if (await tooMany("quotePdf", user.id)) return fail("rate_limited");

  const { data: booking } = await supabase.from("bookings").select("*").eq("id", id).maybeSingle<Booking>();
  if (!booking) return fail("not_found");
  const ref = quoteRef(booking);
  if (booking.kind !== "service" || !booking.total_cents || !ref || !booking.quote_sent_at) return fail("no_quote");

  const { data: client } = await supabase.from("profiles").select("full_name, email").eq("id", booking.user_id).maybeSingle<Pick<Profile, "full_name" | "email">>();

  const pdf = await quotePdf({
    number: ref,
    sentAt: booking.quote_sent_at,
    client: { name: client?.full_name || client?.email || "Client", email: client?.email ?? null, phone: booking.contact_phone },
    address: booking.address,
    date: booking.date,
    items: lines(booking),
    request: booking.details,
    label: booking.quote_details,
    totalCents: booking.total_cents,
    subtotalCents: booking.subtotal_cents ?? null,
    discount: (booking.discount_cents ?? 0) > 0 && booking.coupon_code ? { code: booking.coupon_code, cents: booking.discount_cents ?? 0 } : null,
    payment: booking.payment_method,
    acceptedAt: booking.quote_accepted_at,
  });

  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Devis-${ref}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
