import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/app/Shell";
import BookingFlash from "@/components/app/BookingFlash";
import AdminNav from "@/components/app/AdminNav";
import { AdminBookingRow, type AdminRow } from "@/components/app/AdminBooking";
import { requireAdmin } from "@/lib/auth";
import { loadExtras } from "@/lib/extras";
import { day, euros, moment, todayLocal } from "@/lib/format";
import { LEDGER_LABEL, pointsLabel } from "@/lib/loyalty";
import { adjustPoints } from "@/app/actions/promotions";
import { redeemRewardForClient, updateClientFile } from "@/app/actions/clients";
import AccessPanel from "@/components/app/AccessPanel";
import AddressField from "@/components/app/AddressField";
import PhoneField from "@/components/app/PhoneField";
import { accessOf } from "@/lib/clients";
import { adminClient } from "@/lib/supabase/admin";
import Submit from "@/components/app/Submit";
import type { AvailableCoupon, LedgerEntry, LoyaltyReward, Profile } from "@/lib/types";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";

export const metadata: Metadata = { title: "Fiche client", robots: { index: false } };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string; ok?: string }> }) {
  const [{ id }, { erreur, ok }] = await Promise.all([params, searchParams]);
  const { supabase } = await requireAdmin();
  const { data: client } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle<Profile>();
  if (!client) notFound();
  const { data, error } = await supabase
    .from("bookings").select("*, is_late, profiles(id, full_name, email)").eq("user_id", id).order("date", { ascending: false }).returns<AdminRow[]>();

  const all = data ?? [];
  const extras = await loadExtras(supabase, all);
  // Absent tant que la migration « coupons et fidélité » n'est pas appliquée : la section disparaît.
  const ledger = await supabase
    .from("loyalty_ledger").select("id, type, points, balance_after, description, created_at").eq("user_id", id).order("created_at", { ascending: false }).limit(30)
    .returns<LedgerEntry[]>();
  // Accès au compte : lu côté serveur (dernière connexion). Sans clé serveur, on s'en tient à l'adresse du profil.
  const db = adminClient();
  const account = db ? (await db.auth.admin.getUserById(id)).data.user : null;
  const access = accessOf(account ?? { email: client.email });
  const [rewards, coupons] = await Promise.all([
    supabase.from("loyalty_rewards").select("id, name, points_cost, discount_type, discount_value, is_active").eq("is_active", true).order("points_cost").returns<LoyaltyReward[]>(),
    supabase.rpc("my_available_coupons", { p_user: id }),
  ]);
  const kept = all.filter((b) => b.status !== "cancelled");
  const total = (list: AdminRow[]) => list.reduce((s, b) => s + (b.total_cents ?? 0), 0);
  const today = todayLocal();
  const current = all.filter((b) => b.status === "picked_up" || (b.date >= today && (b.status === "pending" || b.status === "confirmed")));
  const previous = all.filter((b) => !current.includes(b));
  const list = (title: string, rows: AdminRow[], empty: string) => (
    <>
      <h2>{title}</h2>
      {rows.length === 0 && <p className="empty">{empty}</p>}
      <div className="list list--grid">
        {rows.map((b) => <AdminBookingRow booking={b} back={`/admin/clients/${id}`} extras={extras} key={b.id} />)}
      </div>
    </>
  );

  return (
    <Shell wide>
      <p><Link href="/admin/clients">Tous les clients<LinkLoader /></Link></p>
      <h1>{client.full_name || "Sans nom"}</h1>
      <AdminNav />
      <p>
        {client.phone && <><a href={`tel:${client.phone.replace(/\s/g, "")}`}>{client.phone}</a> · </>}
        {client.email && <><a href={`mailto:${client.email}`}>{client.email}</a>{" · "}</>}
        {access === "none" ? "fiche sans compte" : access === "invited" ? "pas encore connecté" : "compte actif"}
        {" · "}créé le {day(client.created_at.slice(0, 10))}
      </p>
      {client.address && <p>{client.address}</p>}
      <dl className="astats">
        <div><dt>Locations</dt><dd>{kept.filter((b) => b.kind === "rental").length}</dd></div>
        <div><dt>Prestations</dt><dd>{kept.filter((b) => b.kind === "service").length}</dd></div>
        <div><dt>Total réglé</dt><dd>{euros(total(all.filter((b) => b.payment_status === "paid")))}</dd></div>
        <div><dt>Reste à régler</dt><dd>{euros(total(kept.filter((b) => b.payment_status === "unpaid")))}</dd></div>
      </dl>
      <BookingFlash ok={ok} erreur={erreur} />
      <p>
        <Link className="btn btn--primary" href={`/admin/clients/${id}/reserver`}>Nouvelle réservation pour ce client<LinkLoader /></Link>
      </p>
      <details className="apanel">
        <summary className="btn btn--secondary btn--sm">Modifier la fiche</summary>
        <form action={updateClientFile} className="aform aform--admin">
          <input type="hidden" name="id" value={client.id} />
          <label className="afield">
            <span>Prénom et nom</span>
            <input name="full_name" required minLength={2} maxLength={120} defaultValue={client.full_name ?? ""} />
          </label>
          <PhoneField required defaultValue={client.phone ?? ""} />
          <AddressField
            defaultValue={client.address ?? ""}
            defaultCoords={client.address_lat != null && client.address_lon != null ? { lat: client.address_lat, lon: client.address_lon } : null}
          />
          <div className="booking__actions">
            <Submit className="btn btn--primary btn--sm">Enregistrer la fiche</Submit>
          </div>
        </form>
      </details>
      <details className="apanel">
        <summary className="btn btn--secondary btn--sm">Accès au compte</summary>
        <AccessPanel id={client.id} email={client.email ?? ""} access={access} />
      </details>
      {error && <Alert tone="error">Chargement impossible.</Alert>}
      {!ledger.error && client.loyalty_points_balance !== undefined && (
        <section className="apanel" aria-labelledby="points">
          <h2 id="points">Fidélité : {pointsLabel(client.loyalty_points_balance)}</h2>
          <form action={adjustPoints} className="aform aform--admin">
            <input type="hidden" name="id" value={client.id} />
            <div className="aform__pair">
              <label className="afield">
                <span>Points à ajouter ou retirer</span>
                <input name="points" type="number" step="1" min="-100000" max="100000" required placeholder="20 ou -10" />
              </label>
              <label className="afield">
                <span>Motif (visible dans l’historique du client)</span>
                <input name="reason" minLength={2} maxLength={160} required placeholder="Geste commercial" />
              </label>
            </div>
            <div className="booking__actions">
              <Submit className="btn btn--primary btn--sm" confirm="Ajuster le solde de points de ce client ?">Ajuster les points</Submit>
            </div>
          </form>
          {(rewards.data?.length ?? 0) > 0 && (
            <details className="ledger">
              <summary>Échanger des points pour ce client</summary>
              <ul>
                {rewards.data!.map((reward) => (
                  <li key={reward.id}>
                    <form action={redeemRewardForClient} className="aform aform--admin">
                      <input type="hidden" name="client" value={client.id} />
                      <input type="hidden" name="reward" value={reward.id} />
                      <span><b>{reward.name}</b><small>{pointsLabel(reward.points_cost)}</small></span>
                      <Submit
                        className="btn btn--secondary btn--sm"
                        confirm={`Dépenser ${pointsLabel(reward.points_cost)} de ce client pour « ${reward.name} » ?`}
                      >
                        Échanger
                      </Submit>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {((coupons.data ?? []) as AvailableCoupon[]).length > 0 && (
            <p className="empty">Bons à utiliser : {((coupons.data ?? []) as AvailableCoupon[]).map((c) => c.out_code).join(", ")}</p>
          )}
          {ledger.data && ledger.data.length > 0 && (
            <details className="ledger">
              <summary>Historique des points</summary>
              <ul>
                {ledger.data.map((entry) => (
                  <li key={entry.id}>
                    <span>
                      <b>{entry.description}</b>
                      <small>{LEDGER_LABEL[entry.type]} · {moment(entry.created_at)} · solde {entry.balance_after}</small>
                    </span>
                    <strong className={entry.points > 0 ? "ledger__plus" : "ledger__minus"}>{entry.points > 0 ? "+" : "-"}{Math.abs(entry.points)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      {list("En cours et à venir", current, "Rien de prévu.")}
      {list("Précédentes commandes", previous, "Aucune commande passée.")}
    </Shell>
  );
}
