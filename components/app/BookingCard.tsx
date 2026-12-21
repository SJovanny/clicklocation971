import { HOURS, pickupPoint } from "@/lib/data";
import { day, euros, lines, moment, paymentLabel, shortDay, statusLabel, title } from "@/lib/format";
import type { Booking } from "@/lib/types";

// `fold` (historique) : seul le résumé est visible, le détail se déplie au clic.
export default function BookingCard({ booking: b, children, who, extra, fold }: { booking: Booking; children?: React.ReactNode; who?: React.ReactNode; extra?: React.ReactNode; fold?: boolean }) {
  // Facture émise par Stripe au paiement par carte (voir app/api/facture/[id]/route.ts).
  // PDF du devis en cours : dès qu'il est envoyé, avant même son acceptation (voir app/api/devis/[id]/route.ts).
  const place = pickupPoint(b.pickup_point);
  const quote = b.kind === "service" && b.total_cents !== null && b.quote_number !== null;
  const invoice = b.payment_method === "card" && b.payment_status !== "unpaid" && b.stripe_session_id !== null;
  const header = (
    <header>
      <div>
        <h3>{title(b)}</h3>
        <p className="booking__date">{day(b.date)}</p>
      </div>
      <strong>{euros(b.total_cents)}</strong>
    </header>
  );
  const tags = (
    <p className="booking__tags">
      <span className={`tag tag--${b.status}`}>{statusLabel(b)}</span>
      {b.is_late && <span className="tag tag--cancelled">{b.status === "completed" ? "Rendue en retard" : "Retour en retard"}</span>}
      <span className={b.payment_status === "paid" ? "tag tag--confirmed" : "tag"}>{paymentLabel(b)}</span>
    </p>
  );
  const info = (
    <>
      {who}
      {lines(b) && <p>{b.kind === "rental" ? "Avec : " : ""}{lines(b)}</p>}
      {b.address && <p>{b.address}</p>}
      {b.details && <p className="booking__details">{b.details}</p>}
      {b.quote_details && <p className="booking__details">Devis : {b.quote_details}</p>}
      {b.coupon_code && (
        <p className="booking__details">
          Code {b.coupon_code}
          {(b.discount_cents ?? 0) > 0 ? ` : -${euros(b.discount_cents ?? 0)} sur ${euros(b.subtotal_cents ?? null)}` : b.total_cents === null ? " : remise calculée sur le devis" : ""}
        </p>
      )}
      {extra}
    </>
  );
  const follow = (
    <>
      {b.kind === "rental" && (b.status === "pending" || b.status === "confirmed" || b.status === "picked_up") && (
        <ol className="timeline" aria-label="Retrait et retour">
          <li className={b.status === "picked_up" ? "is-done" : "is-next"}>
            <strong>Retrait</strong>
            <span>{shortDay(b.date, -1)}, {HOURS.pickup}</span>
          </li>
          <li className={b.status === "picked_up" ? "is-next" : ""}>
            <strong>Retour</strong>
            <span>{shortDay(b.date)}, avant {HOURS.back}</span>
          </li>
        </ol>
      )}
      {b.kind === "rental" && place && (
        <p className="booking__details">{place.name}, <a href={place.map} target="_blank" rel="noopener">{place.address}</a></p>
      )}
      {(b.picked_up_at || b.completed_at) && (
        <p className="booking__details">
          {b.picked_up_at && `Récupérée le ${moment(b.picked_up_at)}`}
          {b.picked_up_at && b.completed_at && " · "}
          {b.completed_at && `${b.kind === "rental" ? "Rendue" : "Réalisée"} le ${moment(b.completed_at)}`}
        </p>
      )}
      {(children || invoice || quote) && (
        <div className="booking__actions">
          {quote && <a href={`/api/devis/${b.id}`} target="_blank" rel="noopener" className="btn btn--secondary btn--sm">Télécharger le devis</a>}
          {invoice && <a href={`/api/facture/${b.id}`} className="btn btn--secondary btn--sm">Télécharger la facture</a>}
          {children}
        </div>
      )}
    </>
  );
  if (fold) {
    return (
      <details className="booking booking--fold">
        <summary>
          {header}
          {tags}
        </summary>
        <div className="booking__body">
          {info}
          {follow}
        </div>
      </details>
    );
  }
  return (
    <article className="booking">
      {header}
      {info}
      {tags}
      {follow}
    </article>
  );
}
