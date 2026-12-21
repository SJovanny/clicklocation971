"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { euros } from "@/lib/format";
import { DEFAULT_FILTERS, type Filters, type Kpis, type StatBooking, type StatPayment } from "@/lib/stats";

const CARD = "#f0cc42";
const CASH = "#8c6f1e";
const RENTAL = "#f0cc42";
const SERVICE = "#d9d2c0";
const CANCEL = "#5d5644";

const monthLabel = (m: string, long = false) =>
  new Intl.DateTimeFormat("fr-FR", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit", timeZone: "UTC" })
    .format(new Date(`${m}-01T00:00:00Z`)).replace(".", "");

type Series = { key: string; label: string; color: string };

/** Histogramme empilé : un groupe de colonnes par mois. */
function Columns({ months, series, data, money, label, narrow }: {
  months: string[]; series: Series[]; data: Record<string, Record<string, number>>; money: boolean; label: string; narrow: boolean;
}) {
  const W = narrow ? 340 : 640, H = narrow ? 220 : 240, L = narrow ? 36 : 44, B = 28, T = 16;
  const totals = months.map((m) => series.reduce((s, x) => s + (data[m]?.[x.key] ?? 0), 0));
  const rawMax = Math.max(...totals, 0);
  const step = (() => {
    const base = money ? rawMax / 100 : rawMax;
    const pow = 10 ** Math.floor(Math.log10(Math.max(base, 1) / 4));
    const n = Math.max(base, 1) / 4 / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow * (money ? 100 : 1);
  })();
  const max = Math.max(step * 4, 1);
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  const slot = (W - L) / months.length;
  const bar = Math.min(slot * 0.62, 48);
  const fmt = (v: number) => (money ? euros(v) : String(v));
  const short = (v: number) => (money ? `${Math.round(v / 100)} €` : String(v));
  const showValues = !narrow || months.length <= 6;
  return (
    <svg className="st-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line x1={L} x2={W} y1={y(step * i)} y2={y(step * i)} stroke="#322a14" />
          <text x={L - 6} y={y(step * i) + 4} textAnchor="end" className="st-chart__tick">{money ? `${Math.round(step * i / 100)} €` : step * i}</text>
        </g>
      ))}
      {months.map((m, i) => {
        let acc = 0;
        const x = L + slot * i + (slot - bar) / 2;
        return (
          <g key={m}>
            <title>{`${monthLabel(m, true)} : ${series.map((s) => `${s.label} ${fmt(data[m]?.[s.key] ?? 0)}`).join(", ")}`}</title>
            {series.map((s) => {
              const v = data[m]?.[s.key] ?? 0;
              if (!v) return null;
              const top = y(acc + v), h = y(acc) - top;
              acc += v;
              return <rect key={s.key} x={x} y={top} width={bar} height={h} fill={s.color} rx="2" />;
            })}
            {showValues && totals[i] > 0 && <text x={x + bar / 2} y={y(totals[i]) - 5} textAnchor="middle" className="st-chart__val">{narrow ? short(totals[i]) : fmt(totals[i])}</text>}
            <text x={x + bar / 2} y={H - 8} textAnchor="middle" className="st-chart__tick">{narrow ? monthLabel(m).split(" ")[0] : monthLabel(m)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Legend({ items }: { items: Series[] }) {
  return (
    <ul className="st-legend">
      {items.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.label}</li>)}
    </ul>
  );
}

/** Barres horizontales empilées carte / espèces. */
function Bars({ rows, money, empty }: { rows: { label: React.ReactNode; key: string; card: number; cash: number; count: number }[]; money: boolean; empty: string }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.card + r.cash), 1);
  return (
    <ul className="st-hbars">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="st-hbars__head">
            <span>{r.label}</span>
            <b>{money ? euros(r.card + r.cash) : r.count}</b>
          </div>
          <div className="st-hbars__track" title={`Carte ${money ? euros(r.card) : r.card} · Sur place ${money ? euros(r.cash) : r.cash}`}>
            <span style={{ width: `${(r.card / max) * 100}%`, background: CARD }} />
            <span style={{ width: `${(r.cash / max) * 100}%`, background: CASH }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Donut({ card, cash }: { card: number; cash: number }) {
  const total = card + cash;
  if (!total) return <p className="empty">Aucun encaissement sur la période.</p>;
  const r = 70, c = 2 * Math.PI * r, share = card / total;
  return (
    <div className="st-donut">
      <svg viewBox="0 0 200 200" role="img" aria-label={`Carte ${Math.round(share * 100)} %, sur place ${Math.round((1 - share) * 100)} %`}>
        <circle cx="100" cy="100" r={r} fill="none" stroke={CASH} strokeWidth="32" />
        <circle cx="100" cy="100" r={r} fill="none" stroke={CARD} strokeWidth="32" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 100 100)" />
        <text x="100" y="106" textAnchor="middle" className="st-donut__total">{euros(total)}</text>
      </svg>
      <dl>
        <div><dt><i style={{ background: CARD }} />Carte</dt><dd>{euros(card)} · {Math.round(share * 100)} %</dd></div>
        <div><dt><i style={{ background: CASH }} />Sur place</dt><dd>{euros(cash)} · {Math.round((1 - share) * 100)} %</dd></div>
      </dl>
    </div>
  );
}

function Choice<T extends string>({ name, label, value, onChange, options }: {
  name: string; label: string; value: T; onChange: (v: T) => void; options: [T, string][];
}) {
  return (
    <fieldset className="st-filter">
      <legend>{label}</legend>
      <div className="chips">
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const pct = (r: number) => `${Math.round(r * 100)} %`;
const trend = (r: number | null) => (r === null ? "—" : `${r > 0 ? "+" : ""}${Math.round(r * 100)} %`);

export default function StatsCharts({ now, filters, kpis, bookings, payments }: {
  now: string; filters: Filters; kpis: Kpis; bookings: StatBooking[]; payments: StatPayment[];
}) {
  const [range, setRange] = useState(filters.range);
  const [kind, setKind] = useState(filters.kind);
  const [method, setMethod] = useState(filters.method);
  const [narrow, setNarrow] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  const active = [range !== DEFAULT_FILTERS.range, kind !== DEFAULT_FILTERS.kind, method !== DEFAULT_FILTERS.method].filter(Boolean).length;
  // Les graphiques réagissent tout de suite ; les KPI sont recalculés par le serveur : l'adresse porte les filtres.
  const query = (f: Filters) => new URLSearchParams(f).toString();
  const apply = (next: Filters) => {
    setRange(next.range); setKind(next.kind); setMethod(next.method);
    startTransition(() => router.replace(`${path}?${query(next)}`, { scroll: false }));
  };
  const reset = () => apply(DEFAULT_FILTERS);
  const exportHref = (type: string) => `/api/stats/export?${new URLSearchParams({ type, range, kind, method })}`;
  const summary = [
    `${range} mois`,
    kind === "rental" ? "Locations" : kind === "service" ? "Prestations" : null,
    method === "card" ? "Carte" : method === "cash" ? "Sur place" : null,
  ].filter(Boolean).join(" · ");
  useEffect(() => {
    const q = window.matchMedia("(max-width: 639px)");
    const sync = () => setNarrow(q.matches);
    sync();
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);

  const months = useMemo(() => {
    const [y, m] = now.split("-").map(Number);
    return Array.from({ length: Number(range) }, (_, i) =>
      new Date(Date.UTC(y, m - 1 - (Number(range) - 1 - i), 1)).toISOString().slice(0, 7));
  }, [now, range]);

  const view = useMemo(() => {
    const inRange = new Set(months);
    const okKind = (k: StatBooking["kind"]) => kind === "all" || k === kind;
    const okMethod = (m: StatBooking["method"]) => method === "all" || m === method;
    const bk = bookings.filter((b) => inRange.has(b.month) && okKind(b.kind) && okMethod(b.method));
    const kept = bk.filter((b) => !b.cancelled);
    const pay = payments.filter((p) => inRange.has(p.month) && okKind(p.kind) && okMethod(p.method));

    const cashIn: Record<string, Record<string, number>> = {};
    for (const p of pay) (cashIn[p.month] ??= {})[p.method] = (cashIn[p.month]?.[p.method] ?? 0) + p.cents;
    const activity: Record<string, Record<string, number>> = {};
    for (const b of bk) {
      const k = b.cancelled ? "cancelled" : b.kind;
      (activity[b.month] ??= {})[k] = (activity[b.month]?.[k] ?? 0) + 1;
    }

    const split = (entries: { key: string; label: React.ReactNode; method: "card" | "cash"; cents: number }[]) => {
      const map = new Map<string, { label: React.ReactNode; card: number; cash: number; count: number }>();
      for (const e of entries) {
        const row = map.get(e.key) ?? { label: e.label, card: 0, cash: 0, count: 0 };
        row[e.method] += e.cents;
        row.count += 1;
        map.set(e.key, row);
      }
      return [...map].map(([key, v]) => ({ key, ...v }));
    };
    const rentals = kept.filter((b) => b.kind === "rental");
    const machines = split(rentals.filter((b) => b.machine).map((b) => ({
      key: b.machine, label: b.machine, method: b.method, cents: b.total - b.options.reduce((s, o) => s + o.price_cents, 0),
    }))).sort((a, b) => b.count - a.count);
    const options = split(rentals.flatMap((b) => b.options.map((o) => ({ key: o.name, label: o.name, method: b.method, cents: o.price_cents }))))
      .sort((a, b) => b.count - a.count);
    const clients = split(kept.map((b) => ({
      key: b.user, label: <Link href={`/admin/clients/${b.user}`}>{b.who}</Link>, method: b.method, cents: b.total,
    }))).sort((a, b) => b.card + b.cash - (a.card + a.cash)).slice(0, 6);

    return { cashIn, activity, machines, options, clients };
  }, [bookings, payments, months, kind, method]);

  const paySeries: Series[] = [
    { key: "card", label: "Carte", color: CARD },
    { key: "cash", label: "Sur place", color: CASH },
  ].filter((s) => method === "all" || s.key === method);
  const actSeries: Series[] = [
    { key: "rental", label: "Locations", color: RENTAL },
    { key: "service", label: "Prestations", color: SERVICE },
    { key: "cancelled", label: "Annulations", color: CANCEL },
  ].filter((s) => s.key === "cancelled" || kind === "all" || s.key === kind);

  return (
    <>
      <div className="st-bar">
        <button type="button" className="btn btn--secondary btn--sm st-burger" onClick={() => menu.current?.showModal()} aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
          </svg>
          Filtres
          {active > 0 && <b className="st-badge">{active}</b>}
        </button>
        <span className="st-summary">{summary}</span>
      </div>

      <dialog ref={menu} className="st-menu" aria-label="Filtres"
        onClick={(e) => { if (e.target === menu.current) menu.current?.close(); }}>
        <div className="st-menu__head">
          <h2>Filtres</h2>
          <button type="button" className="st-menu__x" onClick={() => menu.current?.close()} aria-label="Fermer">×</button>
        </div>
        <div className="st-menu__body">
          <Choice name="range" label="Période" value={range} onChange={(v) => apply({ range: v, kind, method })} options={[["3", "3 mois"], ["6", "6 mois"], ["12", "12 mois"]]} />
          <Choice name="kind" label="Type" value={kind} onChange={(v) => apply({ range, kind: v, method })} options={[["all", "Tout"], ["rental", "Locations"], ["service", "Prestations"]]} />
          <Choice name="method" label="Paiement" value={method} onChange={(v) => apply({ range, kind, method: v })} options={[["all", "Tous"], ["card", "Carte"], ["cash", "Sur place"]]} />
        </div>
        <div className="st-menu__foot">
          <button type="button" className="btn btn--secondary" onClick={reset}>Réinitialiser</button>
          <button type="button" className="btn btn--primary" onClick={() => menu.current?.close()}>Voir les résultats</button>
        </div>
      </dialog>

      <div className="st-bar st-export" aria-busy={pending}>
        <span className="st-summary">Exporter (CSV, filtres actuels)</span>
        <a className="btn btn--secondary btn--sm" href={exportHref("kpi")} download>Indicateurs</a>
        <a className="btn btn--secondary btn--sm" href={exportHref("reservations")} download>Réservations</a>
        <a className="btn btn--secondary btn--sm" href={exportHref("encaissements")} download>Encaissements</a>
      </div>

      <dl className="astats" aria-busy={pending} style={pending ? { opacity: 0.6 } : undefined}>
        <div><dt>Encaissé</dt><dd>{euros(kpis.revenue)}</dd><small>{kpis.revenueTrend === null ? "Pas de période précédente" : `${trend(kpis.revenueTrend)} vs période précédente`}</small></div>
        <div><dt>Par carte</dt><dd>{euros(kpis.card)}</dd><small>{pct(kpis.cardShare)} de l&apos;encaissé</small></div>
        <div><dt>Sur place</dt><dd>{euros(kpis.cash)}</dd></div>
        <div><dt>Reste à encaisser</dt><dd>{euros(kpis.due)}</dd></div>
        <div><dt>Encaissement moyen</dt><dd>{euros(kpis.avgBasket)}</dd></div>
        <div><dt>Locations</dt><dd>{kpis.rentals}</dd>{kpis.topMachine && <small>Top : {kpis.topMachine.name} ({kpis.topMachine.count})</small>}</div>
        <div><dt>Prestations</dt><dd>{kpis.services}</dd></div>
        <div><dt>Annulations</dt><dd>{kpis.cancelled}</dd><small>{pct(kpis.cancelRate)} des réservations</small></div>
        <div><dt>Nouveaux clients</dt><dd>{kpis.newClients}</dd></div>
        <div><dt>Clients actifs</dt><dd>{kpis.activeClients}</dd></div>
        <div><dt>Clients fidèles</dt><dd>{kpis.repeatClients}</dd><small>{pct(kpis.repeatRate)} des clients actifs</small></div>
      </dl>

      <section className="st-panel">
        <h2>Encaissements par mois</h2>
        <Legend items={paySeries} />
        <Columns months={months} series={paySeries} data={view.cashIn} money label="Encaissements par mois, carte et sur place" narrow={narrow} />
      </section>

      <section className="st-panel">
        <h2>Réservations par mois</h2>
        <Legend items={actSeries} />
        <Columns months={months} series={actSeries} data={view.activity} money={false} label="Réservations par mois" narrow={narrow} />
      </section>

      <div className="st-grid">
        <section className="st-panel">
          <h2>Carte ou sur place</h2>
          <Donut card={kpis.card} cash={kpis.cash} />
        </section>
        <section className="st-panel">
          <h2>Meilleurs clients</h2>
          <Legend items={[{ key: "card", label: "Carte", color: CARD }, { key: "cash", label: "Sur place", color: CASH }]} />
          <Bars rows={view.clients} money empty="Rien sur la période." />
        </section>
        <section className="st-panel">
          <h2>Machines</h2>
          <Legend items={[{ key: "card", label: "Carte", color: CARD }, { key: "cash", label: "Sur place", color: CASH }]} />
          <Bars rows={view.machines} money={false} empty="Aucune location sur la période." />
        </section>
        <section className="st-panel">
          <h2>Options</h2>
          <Legend items={[{ key: "card", label: "Carte", color: CARD }, { key: "cash", label: "Sur place", color: CASH }]} />
          <Bars rows={view.options} money={false} empty="Aucune option sur la période." />
        </section>
      </div>
    </>
  );
}
