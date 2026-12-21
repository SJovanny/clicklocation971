import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import Alert from "@/components/app/Alert";
import BookingFlash from "@/components/app/BookingFlash";
import CouponForm from "@/components/app/CouponForm";
import Submit from "@/components/app/Submit";
import { deleteCoupon, saveCoupon } from "@/app/actions/promotions";
import { requireAdmin } from "@/lib/auth";
import { couponState, couponUses, shortDay } from "@/lib/coupons";
import { euros } from "@/lib/format";
import { discountLabel } from "@/lib/loyalty";
import type { Booking, Coupon } from "@/lib/types";

export const metadata: Metadata = { title: "Codes promo", robots: { index: false } };

type Use = Pick<Booking, "status" | "payment_status" | "hold_expires_at" | "coupon_id" | "discount_cents">;

export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { ok, erreur } = await searchParams;
  const { supabase } = await requireAdmin();
  const [coupons, uses, personal] = await Promise.all([
    supabase.from("coupons").select("*").is("user_id", null).order("created_at", { ascending: false }).returns<Coupon[]>(),
    supabase.from("bookings").select("coupon_id, status, payment_status, hold_expires_at, discount_cents").not("coupon_id", "is", null).returns<Use[]>(),
    // Bons des clients (échanges de points, N-ième réservation) : comptés, pas gérés ici.
    supabase.from("coupons").select("id", { count: "exact", head: true }).not("user_id", "is", null),
  ]);

  const used = couponUses(uses.data ?? []);
  // Remise réellement accordée : réservations réglées seulement.
  const given: Record<string, number> = {};
  for (const b of uses.data ?? []) if (b.coupon_id && b.payment_status === "paid") given[b.coupon_id] = (given[b.coupon_id] ?? 0) + (b.discount_cents ?? 0);

  return (
    <Shell wide>
      <h1>Codes promo</h1>
      <AdminNav />
      <BookingFlash ok={ok} erreur={erreur} />
      {coupons.error && <Alert tone="error">Les codes promo ne peuvent pas être chargés. La migration « coupons et fidélité » est-elle appliquée ?</Alert>}

      <p>
        Le client saisit un code en réservant ; la remise est calculée par le serveur et déduite du montant à régler. Une prestation reçoit sa remise au devis.
        {personal.count ? ` ${personal.count} bon${personal.count > 1 ? "s" : ""} personnel${personal.count > 1 ? "s" : ""} (points échangés, fidélité) circule${personal.count > 1 ? "nt" : ""} chez les clients.` : ""}
      </p>

      <details className="apanel">
        <summary className="btn btn--primary">Nouveau code promo</summary>
        <CouponForm action={saveCoupon} />
      </details>

      {!coupons.error && (coupons.data ?? []).length === 0 && <p className="empty">Aucun code promo pour le moment.</p>}
      <div className="list list--grid">
        {(coupons.data ?? []).map((coupon) => {
          const count = used[coupon.id] ?? 0;
          const [label, tone] = couponState(coupon, count);
          return (
            <article className="booking" key={coupon.id}>
              <header>
                <div>
                  <h3 className="coupon-code">{coupon.code}</h3>
                  {coupon.description && <p className="booking__details">{coupon.description}</p>}
                </div>
                <strong>{discountLabel(coupon.discount_type, coupon.discount_value)}</strong>
              </header>
              <p className="booking__tags">
                <span className={`tag tag--${tone}`}>{label}</span>
              </p>
              <ul className="facts">
                <li>{coupon.min_order_cents > 0 ? `Dès ${euros(coupon.min_order_cents)} de réservation` : "Aucun minimum"}</li>
                {coupon.max_discount_cents && <li>Remise plafonnée à {euros(coupon.max_discount_cents)}</li>}
                <li>
                  {coupon.starts_at && coupon.expires_at
                    ? `Du ${shortDay(coupon.starts_at)} au ${shortDay(coupon.expires_at, true)}`
                    : coupon.starts_at
                      ? `À partir du ${shortDay(coupon.starts_at)}`
                      : coupon.expires_at
                        ? `Jusqu’au ${shortDay(coupon.expires_at, true)} inclus`
                        : "Sans limite de date"}
                </li>
                <li>
                  {count}
                  {coupon.usage_limit ? ` / ${coupon.usage_limit}` : ""} utilisation{count > 1 ? "s" : ""}
                  {given[coupon.id] ? ` · ${euros(given[coupon.id])} de remises réglées` : ""}
                </li>
              </ul>
              <details>
                <summary className="btn btn--secondary btn--sm">Modifier</summary>
                <CouponForm coupon={coupon} action={saveCoupon} />
              </details>
              <form action={deleteCoupon}>
                <input type="hidden" name="id" value={coupon.id} />
                <Submit className="btn btn--secondary btn--sm" danger confirm={`Supprimer le code ${coupon.code} ? Un code déjà utilisé ne peut pas être supprimé : désactivez-le.`}>
                  Supprimer
                </Submit>
              </form>
            </article>
          );
        })}
      </div>
    </Shell>
  );
}
