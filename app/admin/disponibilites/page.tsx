import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import Submit from "@/components/app/Submit";
import { DaySheet, Flash, SheetButton } from "@/components/app/Sheet";
import { blockRange, setStock, toggleBlock } from "@/app/actions/admin";
import { requireAdmin } from "@/lib/auth";
import { isDay, isMonth, lastDayOf, monthCells, monthLabel, shiftMonth, WEEKDAYS } from "@/lib/calendar";
import { day, title, todayLocal } from "@/lib/format";
import type { Booking, CalendarRow, DayBlock, DayState, Machine, Option } from "@/lib/types";
import LinkLoader from "@/components/app/LinkLoader";

export const metadata: Metadata = { title: "Disponibilités", robots: { index: false } };

const STATE: Record<DayState, string> = {
  ok: "Disponible",
  booked: "Déjà louée",
  out: "Épuisée",
  blocked: "Retirée ce jour",
  closed: "Atelier fermé",
};

type Search = Promise<{ mois?: string; jour?: string; ok?: string; erreur?: string }>;
type Row = Booking & { profiles: { full_name: string | null; email: string | null } | null };

export default async function Page({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const today = todayLocal();
  const month = isMonth(params.mois) ? params.mois : isDay(params.jour) ? params.jour.slice(0, 7) : today.slice(0, 7);
  const selected = isDay(params.jour) && params.jour.startsWith(month) ? params.jour : "";
  const first = `${month}-01`;
  const last = lastDayOf(month);
  const { supabase } = await requireAdmin();

  const [machines, options, grid, blocks, booked, waiting, optionsFree] = await Promise.all([
    supabase.from("machines").select("*").order("position").returns<Machine[]>(),
    supabase.from("options").select("*").order("position").returns<Option[]>(),
    supabase.rpc("calendar_availability", { p_from: first, p_to: last }),
    supabase.rpc("admin_day_blocks", { p_from: first, p_to: last }),
    supabase.from("bookings").select("*, is_late, profiles(full_name, email)").gte("date", first).lte("date", last)
      .in("status", ["pending", "confirmed", "picked_up"]).order("created_at").returns<Row[]>(),
    supabase.from("stock_alerts").select("machine_id").is("notified_at", null),
    selected ? supabase.rpc("option_availability", { p_date: selected }) : Promise.resolve({ data: [] }),
  ]);

  const rows = (grid.data ?? []) as CalendarRow[];
  const blockList = (blocks.data ?? []) as DayBlock[];
  const closed = new Map(blockList.filter((b) => b.scope === "all").map((b) => [b.date, b.reason ?? ""]));
  const blocked = (date: string, scope: "machine" | "option", id: string) =>
    blockList.some((b) => b.date === date && b.scope === scope && b.item_id === id);
  const byDay = (date: string) => rows.filter((r) => r.day === date);
  const bookings = (date: string) => (booked.data ?? []).filter((b) => b.date === date);
  const waitingFor = (id: string) => (waiting.data ?? []).filter((w) => w.machine_id === id).length;
  const optionFree = new Map(((optionsFree.data ?? []) as { option_id: string; free: number }[]).map((o) => [o.option_id, o.free]));

  const link = (extra: Record<string, string>) => `/admin/disponibilites?${new URLSearchParams({ mois: month, ...extra })}`;
  const hidden = (date?: string) => (
    <>
      <input type="hidden" name="mois" value={month} />
      {date && <input type="hidden" name="jour" value={date} />}
    </>
  );

  const stockCard = (item: Machine | Option, kind: "machine" | "option") => (
    <div className="rate" key={`${kind}-${item.id}`}>
      <h3>{item.name}</h3>
      <p className="booking__tags">
        {!item.active ? <span className="tag">Masquée</span>
          : item.stock === 0 ? <span className="tag tag--cancelled">Épuisée : réservations fermées</span>
          : <span className="tag tag--confirmed">En stock : {item.stock}</span>}
        {kind === "machine" && waitingFor(item.id) > 0 && (
          <span className="tag tag--pending">{waitingFor(item.id)} client{waitingFor(item.id) > 1 ? "s" : ""} en attente</span>
        )}
      </p>
      <form action={setStock} className="aquote">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={item.id} />
        {hidden(selected)}
        <label className="afield">
          <span className="sr-only">Exemplaires de {item.name}</span>
          <input name="stock" type="number" min="0" max="99" step="1" required defaultValue={item.stock} />
        </label>
        <Submit className="btn btn--primary btn--sm">Enregistrer</Submit>
      </form>
      {item.stock > 0 && (
        <form action={setStock}>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={item.id} />
          <input type="hidden" name="stock" value="0" />
          {hidden(selected)}
          <Submit className="btn btn--secondary btn--sm" confirm={`Déclarer « ${item.name} » épuisé ? Plus aucune réservation ne sera possible.`}>
            Déclarer épuisé
          </Submit>
        </form>
      )}
    </div>
  );

  const toggle = (date: string, scope: "machine" | "option", id: string, off: boolean) => (
    <form action={toggleBlock}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="item" value={id} />
      <input type="hidden" name="op" value={off ? "unblock" : "block"} />
      {hidden(date)}
      <Submit className="btn btn--secondary btn--sm">{off ? "Remettre" : "Retirer"}</Submit>
    </form>
  );

  const dayRows = selected ? bookings(selected) : [];

  const rangeForm = (
    <form action={blockRange} className="sheet__form">
      {hidden(selected || undefined)}
      <label className="afield">
        <span>Du</span>
        <input type="date" name="from" required min={today} defaultValue={selected >= today ? selected : ""} />
      </label>
      <label className="afield">
        <span>Au <small>(vide = un seul jour)</small></span>
        <input type="date" name="to" min={today} />
      </label>
      <label className="afield">
        <span>Motif</span>
        <input name="reason" maxLength={120} placeholder="Congés…" />
      </label>
      <div className="sheet__btns">
        <Submit name="op" value="block">Fermer</Submit>
        <Submit className="btn btn--secondary" name="op" value="unblock">Rouvrir</Submit>
      </div>
      <p className="empty">Maximum 200 jours à la fois. Les réservations déjà prises ne sont pas annulées.</p>
    </form>
  );
  const stockList = (
    <>
      <p className="empty">À 0 exemplaire, la machine ou l’option n’est plus réservable. Le prix se règle dans « Tarifs et stock ».</p>
      <div className="list">
        {machines.data?.map((m) => stockCard(m, "machine"))}
        {options.data?.map((o) => stockCard(o, "option"))}
      </div>
    </>
  );


  return (
    <Shell wide>
      <h1>Disponibilités</h1>
      <AdminNav />
      {(params.ok || params.erreur) && (
        <Flash key={`${params.ok}${params.erreur}${Date.now()}`} error={!!params.erreur}>
          {params.erreur ? "Modification refusée." : "Enregistré."}
        </Flash>
      )}
      <div className="aactions">
        <SheetButton className="btn btn--primary btn--sm" title="Fermer plusieurs jours" label="Fermer plusieurs jours">{rangeForm}</SheetButton>
        <SheetButton className="btn btn--secondary btn--sm" title="Matériel en stock" label="Stock du matériel">{stockList}</SheetButton>
      </div>

      <section aria-labelledby="agenda">
        <div className="month">
          <Link className="btn btn--secondary btn--sm" href={link({ mois: shiftMonth(month, -1) })} aria-label="Mois précédent">←<LinkLoader /></Link>
          <h2 id="agenda">{monthLabel(month)}</h2>
          <Link className="btn btn--secondary btn--sm" href={link({ mois: shiftMonth(month, 1) })} aria-label="Mois suivant">→<LinkLoader /></Link>
        </div>

        <div className="acal">
          {WEEKDAYS.map((w) => <span className="acal__head" key={w} aria-hidden="true">{w}</span>)}
          {monthCells(month).map((date, i) => {
            if (!date) return <span key={`empty-${i}`} aria-hidden="true" />;
            const states = byDay(date);
            const isClosed = closed.has(date);
            const free = states.filter((s) => s.state === "ok").length;
            const level = isClosed ? "closed" : states.length === 0 ? "none" : free === 0 ? "full" : free < states.length ? "partial" : "open";
            const count = bookings(date).length;
            return (
              <Link
                key={date}
                href={link({ jour: date })}
                className={`acal__day acal__day--${level}`}
                aria-current={date === selected ? "true" : undefined}
                aria-label={`${day(date)} : ${isClosed ? "fermé" : `${free} machine${free > 1 ? "s" : ""} libre${free > 1 ? "s" : ""}`}, ${count} réservation${count > 1 ? "s" : ""}`}
                data-today={date === today ? "" : undefined}
                data-past={date < today ? "" : undefined}
              >
                <b>{Number(date.slice(8))}</b>
                <small>{isClosed ? "Fermé" : states.length ? `${free}/${states.length} libres` : ""}</small>
                {count > 0 && <small className="acal__count">{count} rés.</small>}
                <LinkLoader />
              </Link>
            );
          })}
        </div>
        <p className="acal__legend">
          <span><i className="acal__key acal__key--open" /> Tout est libre</span>
          <span><i className="acal__key acal__key--partial" /> Une machine au moins est prise ou retirée</span>
          <span><i className="acal__key acal__key--full" /> Plus aucune machine libre</span>
          <span><i className="acal__key acal__key--closed" /> Atelier fermé</span>
        </p>
      </section>

      {selected && (
        <DaySheet
          key={selected}
          title={day(selected)}
          closeHref={link({})}
          subtitle={closed.has(selected) ? <span className="tag tag--cancelled">Atelier fermé</span> : <span className="tag tag--confirmed">Atelier ouvert</span>}
        >
          {closed.has(selected) ? (
            <div className="sheet__block">
              {closed.get(selected) && <p>Motif : {closed.get(selected)}</p>}
              <form action={toggleBlock}>
                <input type="hidden" name="date" value={selected} />
                <input type="hidden" name="scope" value="all" />
                <input type="hidden" name="op" value="unblock" />
                {hidden(selected)}
                <Submit className="btn btn--primary btn--block">Rouvrir ce jour</Submit>
              </form>
            </div>
          ) : (
            selected >= today && (
              <form action={toggleBlock} className="sheet__block">
                <input type="hidden" name="date" value={selected} />
                <input type="hidden" name="scope" value="all" />
                <input type="hidden" name="op" value="block" />
                {hidden(selected)}
                <label className="afield">
                  <span>Motif (facultatif)</span>
                  <input name="reason" maxLength={120} placeholder="Férié, congé…" />
                </label>
                <Submit className="btn btn--secondary btn--block" confirm={dayRows.length ? `${dayRows.length} réservation(s) existent ce jour. Fermer quand même ?` : undefined}>
                  Fermer l’atelier ce jour
                </Submit>
              </form>
            )
          )}

          <h3>Machines</h3>
          <ul className="achecks">
            {byDay(selected).map((r) => {
              const name = machines.data?.find((m) => m.id === r.machine_id)?.name ?? r.machine_id;
              return (
                <li key={r.machine_id}>
                  <span><b>{name}</b> <small>{STATE[r.state]}{r.state === "ok" ? ` (${r.free})` : ""}</small></span>
                  {selected >= today && r.state !== "closed" && r.state !== "out" && toggle(selected, "machine", r.machine_id, r.state === "blocked")}
                </li>
              );
            })}
          </ul>

          <h3>Options</h3>
          <ul className="achecks">
            {options.data?.filter((o) => o.active).map((o) => {
              const off = blocked(selected, "option", o.id);
              const free = optionFree.get(o.id) ?? 0;
              return (
                <li key={o.id}>
                  <span><b>{o.name}</b> <small>{closed.has(selected) ? "Atelier fermé" : off ? "Retirée ce jour" : free > 0 ? `Disponible (${free})` : o.stock === 0 ? "Épuisée" : "Déjà louée"}</small></span>
                  {selected >= today && !closed.has(selected) && toggle(selected, "option", o.id, off)}
                </li>
              );
            })}
          </ul>

          <h3>Réservations ce jour</h3>
          {dayRows.length === 0 ? (
            <p className="empty">Aucune réservation.</p>
          ) : (
            <ul className="achecks">
              {dayRows.map((b) => (
                <li key={b.id}>
                  <span><b>{b.profiles?.full_name || b.profiles?.email || "Client"}</b> <small>{title(b)}</small></span>
                  <Link className="btn btn--secondary btn--sm" href={`/admin/reservations?vue=toutes&du=${selected}&au=${selected}`}>Voir<LinkLoader /></Link>
                </li>
              ))}
            </ul>
          )}
        </DaySheet>
      )}
    </Shell>
  );
}
