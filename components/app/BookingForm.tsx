"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useActionState, useEffect, useMemo, useState, startTransition } from "react";
import { createBooking, type BookingState } from "@/app/actions/bookings";
import { createBookingForClient } from "@/app/actions/clients";
import Calendar, { type DayInfo } from "@/components/app/Calendar";
import CouponField, { type AppliedCoupon } from "@/components/app/CouponField";
import PhotoPicker from "@/components/app/PhotoPicker";
import ProductInfo from "@/components/app/ProductInfo";
import { machineDescription, optionDescription } from "@/lib/products";
import StockAlert from "@/components/app/StockAlert";
import { createClient } from "@/lib/supabase/client";
import { message } from "@/lib/errors";
import { HOURS, optionFits, PICKUP_POINTS, pickupPoint } from "@/lib/data";
import { day as longDay, euros, ITEMS, shortDay } from "@/lib/format";
import type { AvailableCoupon, CalendarRow, DayState, Machine, Option } from "@/lib/types";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";
import AddressField from "@/components/app/AddressField";
import Spinner from "@/components/app/Spinner";

type Props = {
  machines: Machine[];
  options: Option[];
  signedIn: boolean;
  /** Le client a déjà une réservation en cours : il ne peut pas en faire une autre. */
  hasOpenBooking: boolean;
  /** Bons personnels du client (échanges de points, N-ième réservation). */
  coupons: AvailableCoupon[];
  phone: string;
  address: string;
  cardEnabled: boolean;
  today: string;
  /** Premier jour qu'on peut louer en ligne : le retrait se fait la veille (voir firstRentalDay). */
  firstRental: string;
  last: string;
  // Disponibilités des 180 prochains jours, lues par le serveur ; le navigateur les relit après chaque erreur.
  calendar: CalendarRow[];
  closed: string[];
  initial: { kind: "rental" | "service"; machine: string; date: string; options: string[]; items: string[]; pickup: string };
  /** Réservation saisie par l'administrateur au nom de ce client : paiement sur place, bons du client, pas d'alerte de stock. */
  forClient?: { id: string; name: string };
};

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((v) => v !== id) : [...list, id]);

export default function BookingForm({ machines, options, signedIn, hasOpenBooking, coupons, phone: knownPhone, address: knownAddress, cardEnabled, today, firstRental, last, calendar: firstCalendar, closed: firstClosed, initial, forClient }: Props) {
  const [state, action, pending] = useActionState<BookingState, FormData>(forClient ? createBookingForClient : createBooking, {});
  const [kind, setKind] = useState(initial.kind);
  // Appareils louables sans machine ; machine vide = accessoires seuls (« aucune » dans l’adresse).
  const solo = options.filter((o) => o.standalone);
  const [machine, setMachine] = useState(
    initial.machine === "aucune" && solo.length ? "" : machines.some((m) => m.id === initial.machine) ? initial.machine : machines[0]?.id ?? "",
  );
  const [date, setDate] = useState(initial.date);
  const [picked, setPicked] = useState(initial.options);
  const [items, setItems] = useState(initial.items);
  const [phone, setPhone] = useState(knownPhone);
  const [address, setAddress] = useState(knownAddress);
  const [details, setDetails] = useState("");
  const [payment, setPayment] = useState<"card" | "cash">("cash");
  const [calendar, setCalendar] = useState(firstCalendar);
  const [closed, setClosed] = useState(firstClosed);
  const [optionFree, setOptionFree] = useState<Record<string, number>>({});
  const [pickup, setPickup] = useState<string>(pickupPoint(initial.pickup)?.id ?? "");
  const [uploading, setUploading] = useState(false);
  const [promo, setPromo] = useState<AppliedCoupon>(null);

  const rental = kind === "rental";
  // Une location par carte exige Stripe ; une prestation se paie après le devis.
  const cardOff = rental && !cardEnabled;
  const method = forClient || cardOff ? "cash" : payment;

  // La page se relit toute seule (AutoRefresh) : le calendrier suit les nouvelles données du serveur.
  useEffect(() => setCalendar(firstCalendar), [firstCalendar]);
  useEffect(() => setClosed(firstClosed), [firstClosed]);

  // Le calendrier se relit après une erreur : quelqu'un a pu prendre la dernière machine entre-temps.
  useEffect(() => {
    let current = true;
    const supabase = createClient();
    Promise.all([
      supabase.rpc("calendar_availability", { p_from: today, p_to: last }),
      supabase.from("day_blocks").select("date").eq("scope", "all").gte("date", today),
    ]).then(([rows, blocks]) => {
      if (!current) return;
      if (rows.data) setCalendar(rows.data as CalendarRow[]);
      if (blocks.data) setClosed(blocks.data.map((b) => b.date as string));
    });
    return () => {
      current = false;
    };
  }, [today, last, state]);

  // Vidé seulement quand le jour change ou après un envoi : une relecture de la page ne fait rien clignoter.
  useEffect(() => setOptionFree({}), [date, state]);
  useEffect(() => {
    if (!date) return;
    let current = true;
    createClient()
      .rpc("option_availability", { p_date: date })
      .then(({ data }) => {
        if (current && data) setOptionFree(Object.fromEntries((data as { option_id: string; free: number }[]).map((r) => [r.option_id, r.free])));
      });
    return () => {
      current = false;
    };
  }, [date, state, firstCalendar]);

  const closedDays = useMemo(() => new Set(closed), [closed]);
  const rows = useMemo(() => {
    const map = new Map<string, CalendarRow>();
    for (const r of calendar) map.set(`${r.day}|${r.machine_id}`, r);
    return map;
  }, [calendar]);
  // Ce que dit le calendrier d'une machine un jour donné.
  const stateOf = (d: string, id: string): DayState => (closedDays.has(d) ? "closed" : rows.get(`${d}|${id}`)?.state ?? "booked");

  const selected = machines.find((m) => m.id === machine);
  const alone = rental && machine === "" && solo.length > 0;
  // Seuls les accessoires qui vont avec la machine choisie sont proposés.
  const offered = alone ? solo : options.filter((o) => optionFits(o.id, machine));
  // Une option épuisée ce jour-là n’est ni comptée ni envoyée.
  const chosen = picked.filter((id) => {
    const option = options.find((o) => o.id === id);
    return optionFree[id] !== 0 && option?.stock !== 0 && offered.some((o) => o.id === id);
  });
  const subtotal = (selected?.price_cents ?? 0) + options.filter((o) => chosen.includes(o.id)).reduce((sum, o) => sum + o.price_cents, 0);
  // Aperçu : la base recalcule la remise à l'envoi (elle laisse toujours au moins 0,50 € à encaisser).
  const discount = rental && promo ? Math.min(promo.discountCents, Math.max(subtotal - 50, 0)) : 0;
  const total = subtotal - discount;
  const here = rental && date ? (alone ? (closedDays.has(date) ? "closed" : "ok") : stateOf(date, machine)) : null;
  const taken = rental && (selected?.stock === 0 || (here !== null && here !== "ok"));
  // Le retrait se fait la veille : l'administrateur, lui, peut accepter une location de dernière minute.
  const from = rental && !forClient ? firstRental : today;
  const tooSoon = date !== "" && date < from;
  const closedToday = !rental && date !== "" && closedDays.has(date);
  const otherFree = rental && date ? machines.some((m) => m.id !== machine && stateOf(date, m.id) === "ok") : false;
  const info = (d: string): DayInfo | null => {
    if (!rental || alone) return { state: closedDays.has(d) ? "closed" : "ok" };
    if (!machine) return null;
    const there = stateOf(d, machine);
    // Machine épuisée : tous les jours sont indisponibles, sauf ceux où l'atelier est fermé.
    return { state: selected?.stock === 0 && there !== "closed" ? "out" : there };
  };

  const back = new URLSearchParams({ type: rental ? "location" : "prestation" });
  if (rental) back.set("machine", machine || "aucune");
  if (date) back.set("date", date);
  if (rental && pickup) back.set("retrait", pickup);
  if (rental && picked.length) back.set("options", picked.join(","));
  if (!rental && items.length) back.set("items", items.join(","));
  const login = `/connexion?next=${encodeURIComponent(`/reserver?${back}`)}`;

  return (
    <form
      className="aform"
      // onSubmit plutôt que action : React ne vide pas les champs après une erreur.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      {forClient && <input type="hidden" name="client" value={forClient.id} />}
      <fieldset className="switch">
        <legend className="sr-only">Que souhaitez-vous ?</legend>
        <label>
          <input type="radio" name="kind" value="rental" checked={rental} onChange={() => setKind("rental")} />
          <span><b>{forClient ? "Location d’une machine" : "Je loue une machine"}</b><small>À retirer à Baie-Mahault</small></span>
        </label>
        <label>
          <input type="radio" name="kind" value="service" checked={!rental} onChange={() => setKind("service")} />
          <span><b>{forClient ? "Prestation à domicile" : "Je réserve une prestation"}</b><small>{forClient ? "Nous nettoyons chez le client" : "Nous nettoyons chez vous"}</small></span>
        </label>
      </fieldset>

      {rental && (
        <fieldset className="choices">
          <legend>Machine</legend>
          {machines.map((m) => {
            const there = date ? stateOf(date, m.id) : null;
            return (
              <div className="choice-wrap" key={m.id}>
                <label className="choice choice--machine">
                  <input type="radio" name="machine" value={m.id} checked={machine === m.id} onChange={() => setMachine(m.id)} />
                  {m.image ? <img src={m.image} alt="" width={64} height={64} /> : null}
                  <span>
                    <b>{m.name}</b>
                    {m.stock === 0 ? <small className="choice__off">Épuisée pour le moment</small>
                      : there === "closed" ? <small className="choice__off">Atelier fermé ce jour</small>
                      : there === "blocked" ? <small className="choice__off">Indisponible ce jour</small>
                      : there === "booked" ? <small className="choice__off">Déjà réservée ce jour</small>
                      : there === "ok" ? <small className="choice__on">Disponible ce jour</small> : null}
                  </span>
                  <strong>{euros(m.price_cents)}</strong>
                </label>
                {machineDescription(m) && (
                  <ProductInfo name={m.name} price_cents={m.price_cents} image={m.image}>
                    <p>{machineDescription(m)}</p>
                  </ProductInfo>
                )}
              </div>
            );
          })}
          {solo.length > 0 && (
            <div className="choice-wrap">
              <label className="choice">
                <input type="radio" name="machine" value="" checked={alone} onChange={() => setMachine("")} />
                <span><b>Une option seule</b><small>{solo.map((o) => o.name).join(", ")}</small></span>
              </label>
            </div>
          )}
        </fieldset>
      )}

      {!forClient && rental && selected?.stock === 0 && (
        <StockAlert
          key={`${machine}-stock`}
          signedIn={signedIn}
          machine={machine}
          date={null}
          text={`${selected.name} est épuisée pour le moment : elle ne peut pas être réservée.`}
          button="Me prévenir de son retour"
          login={login}
        />
      )}
      <fieldset className="afield">
        <legend>{rental ? "Jour de location" : "Jour souhaité"}</legend>
        <Calendar value={date} onChange={setDate} info={info} today={today} first={from} last={last} />
        <input type="hidden" name="date" value={date} />
        {date && <p className="bcal__picked">{longDay(date)}</p>}
        {rental && date && !tooSoon && (
          <dl className="slot">
            <div><dt>Retrait la veille</dt><dd>{shortDay(date, -1)}, {HOURS.pickup}</dd></div>
            <div><dt>Retour</dt><dd>{shortDay(date)}, avant {HOURS.back}</dd></div>
          </dl>
        )}
        {rental && !date && <small>Vous retirez la machine la veille, de {HOURS.pickup}, et la rendez le jour choisi avant {HOURS.back}.</small>}
        {tooSoon && <Alert tone="warning">{message("too_late")}</Alert>}
        {closedToday && <Alert tone="warning">Nous sommes fermés ce jour-là. Choisissez un autre jour.</Alert>}
      </fieldset>

      {!forClient && rental && selected && selected.stock > 0 && date && (here === "booked" || here === "blocked") && (
        <StockAlert
          key={`${machine}-${date}`}
          signedIn={signedIn}
          machine={otherFree ? machine : null}
          date={date}
          text={
            otherFree
              ? `${selected.name} n’est pas disponible le ${longDay(date)}. Une autre machine est libre ce jour-là, ou vous pouvez attendre celle-ci.`
              : `Aucune machine n’est libre le ${longDay(date)}.`
          }
          button={otherFree ? `Me prévenir si ${selected.name} se libère` : "Me prévenir si une machine se libère"}
          login={login}
        />
      )}

      {rental ? (
        <>
          <fieldset className="choices">
            <legend>Options</legend>
            {offered.map((o) => (
              <div className="choice-wrap" key={o.id}>
                <label className="choice choice--option">
                  <input type="checkbox" name="options" value={o.id} checked={chosen.includes(o.id)} disabled={o.stock === 0 || optionFree[o.id] === 0} onChange={() => setPicked(toggle(picked, o.id))} />
                  {o.image ? <img src={o.image} alt="" width={48} height={48} /> : null}
                  <span>
                    <b>{o.name}</b>
                    {o.stock === 0 ? <small className="choice__off">Épuisée pour le moment</small>
                      : optionFree[o.id] === 0 && <small className="choice__off">Indisponible ce jour</small>}
                  </span>
                  <strong>+ {euros(o.price_cents)}</strong>
                </label>
                {optionDescription(o) && (
                  <ProductInfo name={o.name} price_cents={o.price_cents} image={o.image}>
                    <p>{optionDescription(o)}</p>
                  </ProductInfo>
                )}
              </div>
            ))}
          </fieldset>
          <fieldset className="choices">
            <legend>Point de retrait</legend>
            {PICKUP_POINTS.map((p) => (
              <label className="choice" key={p.id}>
                <input type="radio" name="pickup" value={p.id} required={signedIn} checked={pickup === p.id} onChange={() => setPickup(p.id)} />
                <span><b>{p.name}</b><small>{p.address}</small></span>
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <>
          <fieldset className="chips">
            <legend>À nettoyer</legend>
            {Object.entries(ITEMS).map(([id, label]) => (
              <label key={id}>
                <input type="checkbox" name="items" value={id} checked={items.includes(id)} onChange={() => setItems(toggle(items, id))} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <AddressField required defaultValue={address} onChange={setAddress} />
          {signedIn && <PhotoPicker onBusy={setUploading} optional={Boolean(forClient)} />}
        </>
      )}

      <label className="afield">
        <span>Téléphone</span>
        <input type="tel" name="phone" autoComplete="tel" required={signedIn} maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="afield">
        <span>{rental ? "Un message (facultatif)" : "Précisions : tailles, taches, accès (facultatif)"}</span>
        <textarea name="details" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>

      {forClient ? (
        <p className="booking__details">Paiement sur place : vous enregistrerez l’encaissement sur la réservation, le client gagnera ses points à ce moment-là.</p>
      ) : (
      <fieldset className="choices">
        <legend>Paiement</legend>
        <label className="choice">
          <input type="radio" name="payment" value="cash" checked={method === "cash"} onChange={() => setPayment("cash")} />
          <span><b>Paiement sur place</b><small>{rental ? (alone ? "Au retrait" : "Au retrait de la machine") : "Le jour de la prestation"}</small></span>
        </label>
        <label className="choice">
          <input type="radio" name="payment" value="card" checked={method === "card"} disabled={cardOff} onChange={() => setPayment("card")} />
          <span>
            <b>Carte bancaire en ligne</b>
            <small>{cardOff ? "Bientôt disponible" : rental ? "Paiement sécurisé, réservation confirmée aussitôt" : "Après acceptation du devis"}</small>
          </span>
        </label>
      </fieldset>
      )}

      {signedIn && <CouponField coupons={coupons} subtotalCents={rental ? subtotal : null} onChange={setPromo} clientId={forClient?.id} />}

      {rental && discount > 0 && promo && (
        <p className="total__promo">
          {euros(subtotal)} - code {promo.code} : -{euros(discount)}
        </p>
      )}
      <div className="total">
        <span>{rental ? "Total" : "Tarif"}</span>
        <strong>{rental ? euros(total) : "Sur devis"}</strong>
      </div>

      {hasOpenBooking && (
        <Alert tone="warning">
          {message("booking_in_progress")} <Link href="/compte">Voir mon compte</Link>
        </Alert>
      )}
      {state.error && <Alert tone="error">{state.error}</Alert>}

      {signedIn ? (
        <button type="submit" className="btn btn--primary btn--block" disabled={pending || uploading || hasOpenBooking || taken || tooSoon || closedToday || !date || (alone && chosen.length === 0)} aria-busy={pending}>
          {(pending || uploading) && <Spinner />}
          {hasOpenBooking ? "Réservation en cours" : uploading ? "Envoi des photos…" : alone && chosen.length === 0 ? "Choisissez une option" : !date || tooSoon ? "Choisissez un jour" : closedToday || here === "closed" ? "Atelier fermé ce jour" : selected?.stock === 0 ? "Machine épuisée" : taken ? "Machine indisponible ce jour" : forClient ? "Enregistrer la réservation" : !rental ? "Envoyer ma demande" : method === "card" ? `Payer ${euros(total)}` : "Réserver"}
        </button>
      ) : (
        <Link className="btn btn--primary btn--block" href={login}>
          Se connecter pour continuer
          <LinkLoader />
        </Link>
      )}
    </form>
  );
}
