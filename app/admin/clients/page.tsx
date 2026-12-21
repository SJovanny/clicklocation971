import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import Pager from "@/components/app/Pager";
import { SheetButton } from "@/components/app/Sheet";
import { requireAdmin } from "@/lib/auth";
import { day, euros } from "@/lib/format";
import { pointsLabel } from "@/lib/loyalty";
import { pageCount, pageNumber, rangeOf } from "@/lib/pagination";
import { searchTerm } from "@/lib/search";
import type { Booking, Profile } from "@/lib/types";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";
import Form from "next/form";
import Submit from "@/components/app/Submit";

export const metadata: Metadata = { title: "Clients", robots: { index: false } };

const PAGE_SIZE = 25;

type Row = Profile & { bookings: Pick<Booking, "kind" | "total_cents" | "payment_status" | "status">[] };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; choisir?: string }> }) {
  const { q = "", page: pageParam, choisir } = await searchParams;
  // Venu de « Réserver pour un client » : choisir le client est la seule chose à faire ici.
  const picking = choisir === "reservation";
  const page = pageNumber(pageParam);
  const { supabase } = await requireAdmin();
  const term = searchTerm(q);
  let query = supabase
    .from("profiles")
    .select("*, bookings(kind, total_cents, payment_status, status)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(...rangeOf(page, PAGE_SIZE));
  if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
  const { data, error, count } = await query.returns<Row[]>();
  const pages = pageCount(count ?? 0, PAGE_SIZE);
  const href = (p: number) => `/admin/clients?${new URLSearchParams([...(picking ? [["choisir", "reservation"]] : []), ...(q ? [["q", q]] : []), ...(p > 1 ? [["page", String(p)]] : [])])}`;
  if (page > pages) redirect(href(pages));

  return (
    <Shell wide>
      <h1>Clients</h1>
      <AdminNav />
      <p>
        <Link className="btn btn--primary" href="/admin/clients/nouveau">Nouveau client<LinkLoader /></Link>
      </p>
      {picking && <Alert tone="info">Choisissez le client pour qui réserver. S’il n’a pas encore de fiche, créez-la d’abord.</Alert>}
      <Form action="/admin/clients" className="search" role="search">
        {picking && <input type="hidden" name="choisir" value="reservation" />}
        <label className="afield">
          <span className="sr-only">Chercher un client</span>
          <input type="search" name="q" defaultValue={q} placeholder="Nom, e-mail ou téléphone" />
        </label>
        <Submit className="btn btn--secondary">Chercher</Submit>
      </Form>
      {error && <Alert tone="error">Chargement impossible.</Alert>}
      {data?.length === 0 && <p className="empty">Aucun client trouvé.</p>}
      {Boolean(data?.length) && (
        <ul className="clients">
          {data!.map((c) => {
            const kept = c.bookings.filter((b) => b.status !== "cancelled");
            const sum = (list: typeof kept) => list.reduce((t, b) => t + (b.total_cents ?? 0), 0);
            const paid = sum(c.bookings.filter((b) => b.payment_status === "paid"));
            const due = sum(kept.filter((b) => b.payment_status === "unpaid"));
            const name = c.full_name || "Sans nom";
            return (
              <li key={c.id}>
                <SheetButton
                  className="client"
                  title={name}
                  label={
                    <>
                      <span className="client__main">
                        <b>{name}</b>{c.role === "admin" && <span className="tag">Admin</span>}
                        <small>{c.phone || c.email || "Sans coordonnées"}{!c.email && " · sans compte"}</small>
                      </span>
                      <span className="client__side">
                        <b>{euros(paid)}</b>
                        <small>{kept.length} réservation{kept.length > 1 ? "s" : ""}</small>
                      </span>
                    </>
                  }
                >
                  <p className="client__contact">
                    {c.phone && <a className="btn btn--secondary btn--block" href={`tel:${c.phone.replace(/\s/g, "")}`}>Appeler {c.phone}</a>}
                    {c.email && <a className="btn btn--secondary btn--block" href={`mailto:${c.email}`}>{c.email}</a>}
                  </p>
                  <dl className="astats astats--sheet">
                    <div><dt>Locations</dt><dd>{kept.filter((b) => b.kind === "rental").length}</dd></div>
                    <div><dt>Prestations</dt><dd>{kept.filter((b) => b.kind === "service").length}</dd></div>
                    <div><dt>Total réglé</dt><dd>{euros(paid)}</dd></div>
                    <div><dt>Reste à régler</dt><dd>{euros(due)}</dd></div>
                  </dl>
                  <p className="empty">{c.email ? "Inscrit" : "Fiche créée"} le {day(c.created_at.slice(0, 10))}</p>
                  {c.loyalty_points_balance !== undefined && <p>Points de fidélité : <b>{pointsLabel(c.loyalty_points_balance)}</b></p>}
                  <Link className={`btn ${picking ? "btn--primary" : "btn--secondary"} btn--block`} href={`/admin/clients/${c.id}/reserver`}>Nouvelle réservation<LinkLoader /></Link>
                  <Link className={`btn ${picking ? "btn--secondary" : "btn--primary"} btn--block`} href={`/admin/clients/${c.id}`}>Voir la fiche et les commandes<LinkLoader /></Link>
                </SheetButton>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} pages={pages} href={href} />
    </Shell>
  );
}
