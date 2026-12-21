import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import Alert from "@/components/app/Alert";
import BookingFlash from "@/components/app/BookingFlash";
import Submit from "@/components/app/Submit";
import { deleteReward, saveReward, saveSettings } from "@/app/actions/promotions";
import { requireAdmin } from "@/lib/auth";
import { euros, moment } from "@/lib/format";
import { discountLabel, LEDGER_LABEL, pointsForTotal, pointsLabel } from "@/lib/loyalty";
import type { LedgerEntry, LoyaltyReward, LoyaltySettings, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Fidélité", robots: { index: false } };

type Movement = LedgerEntry & { profiles: Pick<Profile, "full_name" | "email"> | null };

const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

function RewardForm({ reward }: { reward?: LoyaltyReward }) {
  const percent = reward?.discount_type === "percent";
  return (
    <form action={saveReward} className="aform aform--admin">
      {reward && <input type="hidden" name="id" value={reward.id} />}
      <label className="afield">
        <span>Nom affiché au client</span>
        <input name="name" defaultValue={reward?.name ?? ""} required minLength={2} maxLength={80} placeholder="5 € de réduction" />
      </label>
      <div className="aform__pair">
        <label className="afield">
          <span>Coût (points)</span>
          <input name="points_cost" type="number" min="1" max="100000" step="1" defaultValue={reward?.points_cost ?? 100} required />
        </label>
        <label className="afield">
          <span>Type de remise</span>
          <select name="discount_type" defaultValue={reward?.discount_type ?? "fixed"}>
            <option value="fixed">Montant fixe</option>
            <option value="percent">Pourcentage</option>
          </select>
        </label>
      </div>
      <label className="afield">
        <span>Valeur</span>
        <input name="discount_value" inputMode="decimal" required defaultValue={reward ? (percent ? String(reward.discount_value) : euroInput(reward.discount_value)) : "5,00"} />
        <small>Pourcentage entier (10), ou montant en euros (5,00). Un bon en montant fixe demande une réservation au moins égale à son montant.</small>
      </label>
      <label className="check">
        <input type="checkbox" name="is_active" defaultChecked={reward?.is_active ?? true} />
        <span>Proposée aux clients</span>
      </label>
      <div className="booking__actions">
        <Submit className="btn btn--primary btn--sm">{reward ? "Enregistrer" : "Créer la récompense"}</Submit>
      </div>
    </form>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { ok, erreur } = await searchParams;
  const { supabase } = await requireAdmin();
  const [settings, rewards, balances, ledger] = await Promise.all([
    supabase.from("loyalty_settings").select("points_per_euro, discount_every, discount_percent").maybeSingle<LoyaltySettings>(),
    supabase.from("loyalty_rewards").select("*").order("points_cost").returns<LoyaltyReward[]>(),
    supabase.from("profiles").select("loyalty_points_balance").gt("loyalty_points_balance", 0).returns<{ loyalty_points_balance: number }[]>(),
    supabase
      .from("loyalty_ledger")
      .select("id, type, points, balance_after, description, created_at, profiles!user_id(full_name, email)")
      .order("created_at", { ascending: false })
      .limit(20)
      .returns<Movement[]>(),
  ]);
  const programme = settings.data;
  const circulating = (balances.data ?? []).reduce((sum, row) => sum + row.loyalty_points_balance, 0);

  return (
    <Shell wide>
      <h1>Fidélité</h1>
      <AdminNav />
      <BookingFlash ok={ok} erreur={erreur} />
      {(settings.error || !programme) && <Alert tone="error">Le programme de fidélité ne peut pas être chargé. La migration « coupons et fidélité » est-elle appliquée ?</Alert>}

      {programme && (
        <>
          <dl className="astats">
            <div><dt>Points en circulation</dt><dd>{new Intl.NumberFormat("fr-FR").format(circulating)}</dd></div>
            <div><dt>Clients avec des points</dt><dd>{balances.data?.length ?? 0}</dd></div>
            <div><dt>Récompenses proposées</dt><dd>{(rewards.data ?? []).filter((r) => r.is_active).length}</dd></div>
            <div><dt>Taux</dt><dd>{programme.points_per_euro} / €</dd></div>
          </dl>

          <section className="apanel" aria-labelledby="gain">
            <h2 id="gain">Gain de points</h2>
            <p>
              Calculé sur le montant réellement réglé, remise déduite. Les points sont crédités quand la réservation passe « payée » (carte ou encaissement sur place),
              et retirés si elle est remboursée. S’applique aux paiements à partir de maintenant.
            </p>
            <form action={saveSettings} className="aform aform--admin">
              <label className="afield">
                <span>Points par euro réglé</span>
                <input name="points_per_euro" inputMode="decimal" required defaultValue={String(programme.points_per_euro).replace(".", ",")} />
                <small>
                  {programme.points_per_euro === 0
                    ? "À 0, plus aucun point n’est gagné."
                    : `Exemple : une réservation de 40,00 € rapporte ${pointsLabel(pointsForTotal(4000, programme.points_per_euro))}.`}
                </small>
              </label>
              <div className="booking__actions">
                <Submit className="btn btn--primary btn--sm">Enregistrer le taux</Submit>
              </div>
            </form>
          </section>

          <section className="apanel" aria-labelledby="nieme">
            <h2 id="nieme">Remise toutes les N réservations</h2>
            <p>
              Quand un client règle sa réservation précédant la N-ième, il reçoit un bon personnel à usage unique pour la suivante. Les bons déjà envoyés gardent leur valeur ;
              un changement s’applique aux prochains. Un client qui n’a pas utilisé son bon n’en reçoit pas un second.
            </p>
            <form action={saveSettings} className="aform aform--admin">
              <div className="aform__pair">
                <label className="afield">
                  <span>Une réservation remisée toutes les (réservations)</span>
                  <input name="discount_every" type="number" min="2" max="100" step="1" required defaultValue={programme.discount_every} />
                </label>
                <label className="afield">
                  <span>Pourcentage de remise (%)</span>
                  <input name="discount_percent" type="number" min="0" max="100" step="1" required defaultValue={programme.discount_percent} />
                  <small>
                    {programme.discount_percent === 0
                      ? "À 0 %, la remise est désactivée : aucun bon n’est envoyé."
                      : `Exemple : -${programme.discount_percent} % sur la ${programme.discount_every}e réservation réglée de chaque client, puis sur la ${2 * programme.discount_every}e, etc.`}
                  </small>
                </label>
              </div>
              <div className="booking__actions">
                <Submit className="btn btn--primary btn--sm">Enregistrer la remise</Submit>
              </div>
            </form>
          </section>

          <section aria-labelledby="recompenses">
            <h2 id="recompenses">Récompenses</h2>
            <p>Chaque échange crée un bon personnel à usage unique, valable pour son propriétaire seulement. Les clients qui n’ont pas assez de points voient ce qu’il leur manque.</p>
            <details className="apanel">
              <summary className="btn btn--primary">Nouvelle récompense</summary>
              <RewardForm />
            </details>
            {(rewards.data ?? []).length === 0 && <p className="empty">Aucune récompense : les clients gagnent des points mais ne peuvent rien échanger.</p>}
            <div className="list list--grid">
              {(rewards.data ?? []).map((reward) => (
                <article className="booking" key={reward.id}>
                  <header>
                    <div>
                      <h3>{reward.name}</h3>
                      <p className="booking__details">{pointsLabel(reward.points_cost)}</p>
                    </div>
                    <strong>{discountLabel(reward.discount_type, reward.discount_value)}</strong>
                  </header>
                  <p className="booking__tags">
                    <span className={`tag ${reward.is_active ? "tag--confirmed" : "tag--cancelled"}`}>{reward.is_active ? "Proposée" : "Masquée"}</span>
                    {reward.discount_type === "fixed" && <span className="tag">Dès {euros(reward.discount_value)} de réservation</span>}
                  </p>
                  <details>
                    <summary className="btn btn--secondary btn--sm">Modifier</summary>
                    <RewardForm reward={reward} />
                  </details>
                  <form action={deleteReward}>
                    <input type="hidden" name="id" value={reward.id} />
                    <Submit className="btn btn--secondary btn--sm" danger confirm={`Supprimer la récompense « ${reward.name} » ? Les bons déjà obtenus restent valables.`}>
                      Supprimer
                    </Submit>
                  </form>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="mouvements">
            <h2 id="mouvements">Derniers mouvements de points</h2>
            {(ledger.data ?? []).length === 0 ? (
              <p className="empty">Aucun mouvement pour le moment.</p>
            ) : (
              <ul className="ledger ledger--open">
                {(ledger.data ?? []).map((entry) => (
                  <li key={entry.id}>
                    <span>
                      <b>{entry.profiles?.full_name || entry.profiles?.email || "Client"}</b>
                      <small>{LEDGER_LABEL[entry.type]} · {entry.description} · {moment(entry.created_at)}</small>
                    </span>
                    <strong className={entry.points > 0 ? "ledger__plus" : "ledger__minus"}>{entry.points > 0 ? "+" : "-"}{Math.abs(entry.points)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Shell>
  );
}
