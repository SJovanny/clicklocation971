import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import { AdminBookingRow, type AdminRow } from "@/components/app/AdminBooking";
import BookingFlash from "@/components/app/BookingFlash";
import Notifications from "@/components/app/Notifications";
import Pager from "@/components/app/Pager";
import { SheetButton } from "@/components/app/Sheet";
import { requireAdmin } from "@/lib/auth";
import { loadExtras } from "@/lib/extras";
import { todayLocal } from "@/lib/format";
import { pageCount, pageNumber, rangeOf } from "@/lib/pagination";
import { searchTerm } from "@/lib/search";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";
import Form from "next/form";
import Submit from "@/components/app/Submit";

export const metadata: Metadata = { title: "Réservations", robots: { index: false } };

const PAGE_SIZE = 20;

const VIEWS = {
  a_traiter: "À valider",
  devis: "Devis envoyés",
  a_venir: "Confirmées",
  chez_client: "Récupérées",
  terminees: "Rendues et réalisées",
  annulees: "Annulées",
  toutes: "Toutes",
};
type View = keyof typeof VIEWS;
const STATUS_OF: Record<Exclude<View, "toutes">, string> = {
  a_traiter: "pending",
  devis: "pending",
  a_venir: "confirmed",
  chez_client: "picked_up",
  terminees: "completed",
  annulees: "cancelled",
};

// « À valider » = ce que l'administrateur a à traiter : une location à confirmer, une prestation à chiffrer.
// Une prestation dont le devis est parti attend le client (acceptation, puis paiement par carte) : vue « Devis envoyés ».
const TO_HANDLE = "kind.eq.rental,total_cents.is.null";

type Search = Promise<{ [key: string]: string | undefined }>;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const view: View = params.vue && params.vue in VIEWS ? (params.vue as View) : "toutes";
  const kind = params.type === "rental" || params.type === "service" ? params.type : "";
  const pay = ["paid", "unpaid", "card", "cash"].includes(params.paiement ?? "") ? params.paiement! : "";
  const date = (value?: string) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "");
  const today = todayLocal();
  const tomorrow = todayLocal(1);
  // Par défaut : aujourd'hui et demain, car une machine louée demain se retire ce soir. Des dates vides envoyées par le formulaire retirent le filtre.
  const noDates = params.du === undefined && params.au === undefined;
  const from = noDates ? today : date(params.du);
  const to = noDates ? tomorrow : date(params.au);
  const page = pageNumber(params.page);
  const q = (params.q ?? "").slice(0, 60);
  const term = searchTerm(q);
  const { supabase } = await requireAdmin();

  let query = supabase.from("bookings").select("*, is_late, profiles(id, full_name, email)", { count: "exact" });
  if (view !== "toutes") query = query.eq("status", STATUS_OF[view]);
  if (view === "a_traiter") query = query.or(TO_HANDLE);
  if (view === "devis") query = query.eq("kind", "service").not("total_cents", "is", null);
  if (kind) query = query.eq("kind", kind);
  if (pay === "paid" || pay === "unpaid") query = query.eq("payment_status", pay);
  if (pay === "card" || pay === "cash") query = query.eq("payment_method", pay);
  if (from) query = query.gte("date", from);
  if (to) query = query.lte("date", to);
  if (term) {
    const { data: people } = await supabase
      .from("profiles").select("id").or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`).limit(100);
    const ids = (people ?? []).map((p) => p.id);
    query = query.or(`contact_phone.ilike.%${term}%${ids.length ? `,user_id.in.(${ids.join(",")})` : ""}`);
  }
  // Ce qui est à faire : le plus proche d'abord. Ce qui est fini : le plus récent d'abord.
  const ascending = view === "a_traiter" || view === "devis" || view === "a_venir" || view === "chez_client";

  const count = () => supabase.from("bookings").select("id", { count: "exact", head: true });
  const [rows, pending, pickups, out, late] = await Promise.all([
    query.order("date", { ascending }).range(...rangeOf(page, PAGE_SIZE)).returns<AdminRow[]>(),
    count().eq("status", "pending").or(TO_HANDLE),
    count().eq("status", "confirmed").eq("kind", "rental").gte("date", today).lte("date", tomorrow),
    count().eq("status", "picked_up"),
    count().eq("is_late", true).eq("status", "picked_up"),
  ]);

  const extras = await loadExtras(supabase, rows.data ?? []);
  const pages = pageCount(rows.count ?? 0, PAGE_SIZE);

  // Les filtres sont conservés quand on change d'onglet ou après une action.
  const filters = Object.entries({ type: kind, paiement: pay, du: from, au: to, q }).filter(([, v]) => v);
  const url = (v: string) =>
    `/admin/reservations?${new URLSearchParams([["vue", v], ...filters.filter(([k]) => k !== "du" && k !== "au"), ["du", from], ["au", to]])}`;
  if (page > pages) redirect(pages > 1 ? `${url(view)}&page=${pages}` : url(view));

  return (
    <Shell wide>
      <h1>Gestion</h1>
      <AdminNav />
      <p>
        <Link className="btn btn--secondary btn--sm" href="/admin/clients?choisir=reservation">Réserver pour un client<LinkLoader /></Link>
      </p>
      <dl className="astats">
        <div><dt>À valider</dt><dd>{pending.count ?? 0}</dd></div>
        <div><dt>Retraits aujourd’hui</dt><dd>{pickups.count ?? 0}</dd></div>
        <div><dt>Chez les clients</dt><dd>{out.count ?? 0}</dd></div>
        <div><dt>Retours en retard</dt><dd>{late.count ?? 0}</dd></div>
      </dl>
      <Notifications />
      <div className="st-bar">
        <SheetButton className="btn btn--secondary btn--sm st-burger" title="Filtres" closeOnNavigate label={
          <>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
            </svg>
            Filtres
            {filters.length > 0 && <b className="st-badge">{filters.length}</b>}
          </>
        }>
          <div className="sheet__block">
            <h3>Statut</h3>
            <nav className="vchips" aria-label="Statut">
              {Object.entries(VIEWS).map(([key, label]) => (
                <Link key={key} href={url(key)} aria-current={key === view ? "true" : undefined}>{label}<LinkLoader /></Link>
              ))}
            </nav>
          </div>
          {/* key : les champs reprennent les filtres de l'adresse après « Effacer » */}
          <div key={url(view)}>
          <Form action="/admin/reservations" className="sheet__form" role="search">
            <input type="hidden" name="vue" value={view} />
            <label className="afield">
              <span>Client</span>
              <input type="search" name="q" defaultValue={q} placeholder="Nom ou téléphone" />
            </label>
            <label className="afield">
              <span>Type</span>
              <select name="type" defaultValue={kind}>
                <option value="">Tous</option>
                <option value="rental">Location</option>
                <option value="service">Prestation</option>
              </select>
            </label>
            <label className="afield">
              <span>Paiement</span>
              <select name="paiement" defaultValue={pay}>
                <option value="">Tous</option>
                <option value="paid">Payé</option>
                <option value="unpaid">Non payé</option>
                <option value="card">Carte</option>
                <option value="cash">Sur place</option>
              </select>
            </label>
            <div className="sheet__btns">
              <label className="afield"><span>Du</span><input type="date" name="du" defaultValue={from} /></label>
              <label className="afield"><span>Au</span><input type="date" name="au" defaultValue={to} /></label>
            </div>
            <div className="sheet__btns">
              <Submit>Filtrer</Submit>
              {filters.length > 0 ? <Link className="btn btn--secondary" href={`/admin/reservations?vue=${view}&du=&au=`}>Effacer<LinkLoader /></Link> : <span />}
            </div>
          </Form>
          </div>
        </SheetButton>
        <span className="st-summary">{VIEWS[view]}{filters.length > 0 ? ` · ${filters.length} filtre${filters.length > 1 ? "s" : ""}` : ""}</span>
      </div>
      <BookingFlash ok={params.ok} erreur={params.erreur} />
      {rows.error && <Alert tone="error">Chargement impossible.</Alert>}
      {rows.data?.length === 0 && <p className="empty">Aucune réservation avec ces critères.</p>}
      <div className="list list--grid">
        {rows.data?.map((b) => <AdminBookingRow booking={b} back={url(view)} extras={extras} key={b.id} />)}
      </div>
      <Pager page={page} pages={pages} href={(p) => `${url(view)}&page=${p}`} />
    </Shell>
  );
}
