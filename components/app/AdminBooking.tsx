import Link from "next/link";
import BookingCard from "@/components/app/BookingCard";
import Chat from "@/components/app/Chat";
import Photos from "@/components/app/Photos";
import Submit from "@/components/app/Submit";
import { pickupPoint } from "@/lib/data";
import { SheetButton } from "@/components/app/Sheet";
import { day, euros, moment, statusLabel, title, shortDay } from "@/lib/format";
import { awaitsQuote } from "@/lib/quote";
import { refundBooking, updateBooking } from "@/app/actions/admin";
import { acceptQuoteForClient } from "@/app/actions/clients";
import { awaitsReply } from "@/lib/extras";
import type { Booking, BookingMessage, Profile } from "@/lib/types";
import LinkLoader from "@/components/app/LinkLoader";

export type AdminRow = Booking & { profiles: Pick<Profile, "id" | "full_name" | "email"> | null };

/** Photos et discussions des réservations affichées (voir loadExtras). */
export type AdminExtras = { urls: Record<string, string>; messages: Record<string, BookingMessage[]> };

export default function AdminBooking({ booking: b, back, extras }: { booking: AdminRow; back: string; extras?: AdminExtras }) {
  const open = b.status === "pending" || b.status === "confirmed";
  const Action = ({ action, label, primary, confirm }: { action: string; label: string; primary?: boolean; confirm?: string }) => (
    <form action={updateBooking}>
      <input type="hidden" name="id" value={b.id} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="back" value={back} />
      <Submit className={`btn btn--sm ${primary ? "btn--primary" : "btn--secondary"}`} confirm={confirm} danger={action === "cancel"}>{label}</Submit>
    </form>
  );
  return (
    <BookingCard
      booking={b}
      extra={
        b.kind === "service" && (
          <>
            <Photos paths={b.photos} urls={extras?.urls ?? {}} />
            <Chat bookingId={b.id} initial={extras?.messages[b.id] ?? []} me="admin" open={open} accepted={b.quote_accepted_at !== null} />
          </>
        )
      }
      who={
        <p>
          <Link href={`/admin/clients/${b.user_id}`}>{b.profiles?.full_name || b.profiles?.email || "Client"}<LinkLoader /></Link>
          {" · "}
          <a href={`tel:${b.contact_phone.replace(/\s/g, "")}`}>{b.contact_phone}</a>
        </p>
      }
    >
      {b.kind === "service" && open && b.payment_status === "unpaid" && (
        <form action={updateBooking} className="aquote">
          <input type="hidden" name="id" value={b.id} />
          <input type="hidden" name="action" value="quote" />
          <input type="hidden" name="back" value={back} />
          <label className="aquote__field">
            <span>Libellé de la facture</span>
            <textarea name="details" rows={2} maxLength={250} placeholder="Ex. Nettoyage canapé 3 places : shampoing et détachage" defaultValue={b.quote_details ?? ""} />
          </label>
          <label>
            <span className="sr-only">Montant du devis en euros{b.coupon_code ? ", avant remise" : ""}</span>
            <input name="amount" type="number" min="1" step="0.01" required placeholder={b.coupon_code ? "Montant € avant remise" : "Montant €"} defaultValue={(b.subtotal_cents ?? b.total_cents) ? (b.subtotal_cents ?? b.total_cents ?? 0) / 100 : ""} />
          </label>
          {b.coupon_code && <small className="aquote__field">Code {b.coupon_code} : saisissez le prix de la prestation, la remise est calculée à l’envoi.</small>}
          <Submit
            className={`btn btn--sm ${b.total_cents === null ? "btn--primary" : "btn--secondary"}`}
            confirm={b.quote_accepted_at ? "Le client a déjà accepté le devis : il devra l’accepter de nouveau. Modifier ?" : undefined}
          >
            {b.total_cents === null ? "Envoyer le devis" : "Modifier le devis"}
          </Submit>
        </form>
      )}
      {b.kind === "service" && b.total_cents !== null && b.payment_status === "unpaid" && open && (
        <p className="booking__details">
          {b.quote_accepted_at ? `Devis accepté le ${moment(b.quote_accepted_at)}.` : "Devis envoyé : en attente de l’acceptation du client."}
        </p>
      )}
      {/* Le client n'a pas d'appareil, ou a donné son accord de vive voix : l'administrateur l'enregistre (devis réglé sur place). */}
      {awaitsQuote(b) && b.payment_method === "cash" && (
        <form action={acceptQuoteForClient}>
          <input type="hidden" name="id" value={b.id} />
          <input type="hidden" name="back" value={back} />
          <Submit className="btn btn--sm btn--primary" confirm="Le client a-t-il donné son accord pour ce devis (au téléphone ou sur place) ?">Accord du client reçu</Submit>
        </form>
      )}
      {b.status === "pending" && b.total_cents !== null && !awaitsQuote(b) && <Action action="confirm" label="Confirmer" primary />}
      {b.status === "confirmed" && b.kind === "rental" && (
        <Action action="pickup" label="Machine récupérée" primary confirm="Le client a récupéré la machine ?" />
      )}
      {b.status === "confirmed" && b.kind === "service" && (
        <Action action="complete" label="Prestation réalisée" primary confirm="La prestation est terminée ?" />
      )}
      {b.status === "picked_up" && (
        <>
          <Action action="complete" label="Machine rendue" primary confirm="La machine est bien revenue ?" />
          <Action action="undo_pickup" label="Pas encore récupérée" />
        </>
      )}
      {b.payment_status === "unpaid" && b.total_cents !== null && b.status !== "cancelled" && !awaitsQuote(b) && (
        <Action action="cash_paid" label="Encaissé sur place" confirm="Confirmer l’encaissement sur place ?" />
      )}
      {b.payment_status === "paid" && (
        <form action={refundBooking}>
          <input type="hidden" name="id" value={b.id} />
          <input type="hidden" name="back" value={back} />
          <Submit
            className="btn btn--sm btn--secondary"
            danger
            confirm={
              b.payment_method === "card"
                ? `Rembourser ${euros(b.total_cents)} sur la carte du client ? C’est définitif.`
                : `Confirmer que vous avez rendu ${euros(b.total_cents)} sur place au client ?`
            }
          >
            {b.payment_method === "card" ? "Rembourser" : "Remboursé sur place"}
          </Submit>
        </form>
      )}
      {open && (
        <Action
          action="cancel"
          label="Annuler"
          confirm={b.payment_status === "paid" ? "Réservation déjà payée : l’annulation ne rembourse pas, utilisez le bouton Rembourser. Annuler ?" : "Annuler cette réservation ?"}
        />
      )}
    </BookingCard>
  );
}

/** Ligne compacte à toucher : le détail et les actions s'ouvrent en modale. */
export function AdminBookingRow({ booking: b, back, extras }: { booking: AdminRow; back: string; extras?: AdminExtras }) {
  const who = b.profiles?.full_name || b.profiles?.email || "Client";
  return (
    <SheetButton
      className="brow"
      title="Réservation"
      label={
        <>
          <span className="brow__main">
            <b>{title(b)}</b>
            <small>{who}</small>
            <small className="booking__date">{day(b.date)}</small>
            {b.kind === "rental" && b.status === "confirmed" && (
              <small>Retrait {shortDay(b.date, -1)}{b.pickup_point ? `, ${pickupPoint(b.pickup_point)?.name}` : ""}</small>
            )}
          </span>
          <span className="brow__side">
            <b>{euros(b.total_cents)}</b>
            <span className={`tag tag--${b.status}`}>{statusLabel(b)}</span>
            {b.is_late && <span className="tag tag--cancelled">En retard</span>}
            {(b.status === "pending" || b.status === "confirmed") && awaitsReply(extras?.messages[b.id]) && <span className="tag tag--pending">À répondre</span>}
          </span>
        </>
      }
    >
      <AdminBooking booking={b} back={back} extras={extras} />
    </SheetButton>
  );
}
