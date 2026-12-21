import Link from "next/link";
import Submit from "@/components/app/Submit";
import LinkLoader from "@/components/app/LinkLoader";
import { redeemReward } from "@/app/actions/loyalty";
import { euros, moment } from "@/lib/format";
import { bookingsBeforeDiscount, discountLabel, LEDGER_LABEL, nextReward, pointsLabel, rateLabel } from "@/lib/loyalty";
import type { LoyaltyData } from "@/lib/loyalty-data";

// Rien à montrer : pas de points, pas de récompense, pas de bon, pas d'historique et un programme éteint.
const empty = ({ settings, rewards, coupons, ledger }: LoyaltyData) =>
  settings.points_per_euro <= 0 && settings.discount_percent <= 0 && rewards.length === 0 && coupons.length === 0 && ledger.length === 0;

/** Bandeau « Fidélité » en tête du compte : solde, avancée vers la prochaine récompense, remise sur la N-ième réservation. */
export function LoyaltyHero({ balance, data }: { balance: number; data: LoyaltyData }) {
  if (empty(data)) return null;
  const { settings, rewards, paid } = data;
  const next = nextReward(rewards, balance);
  const earning = settings.points_per_euro > 0;
  const nth = settings.discount_percent > 0;
  const before = bookingsBeforeDiscount(paid, settings.discount_every);
  const progress = next ? Math.min(100, Math.max(0, Math.round((balance / next.points_cost) * 100))) : 100;
  const hasGoal = next !== null || rewards.length > 0;

  return (
    <section className="points" aria-labelledby="fidelite-titre" id="fidelite">
      <div className="points__main">
        <h2 id="fidelite-titre">Mes points de fidélité</h2>
        <p className="points__balance">
          <strong>{new Intl.NumberFormat("fr-FR").format(balance)}</strong> {Math.abs(balance) > 1 ? "points" : "point"}
        </p>
        {earning && <p className="points__rate">{rateLabel(settings.points_per_euro)}. Crédités une fois la réservation réglée.</p>}
      </div>
      {(hasGoal || nth) && (
        <div className="points__goals">
          {hasGoal && (
            <div className="points__goal">
              {next ? (
                <>
                  <p>Encore <strong>{pointsLabel(next.points_cost - balance)}</strong> pour « {next.name} »</p>
                  <div className="points__bar" role="progressbar" aria-label={`Avancée vers « ${next.name} »`} aria-valuemin={0} aria-valuemax={next.points_cost} aria-valuenow={Math.max(0, balance)}>
                    <span style={{ width: `${progress}%` }} />
                  </div>
                </>
              ) : (
                <p>Toutes les récompenses sont à votre portée.</p>
              )}
              <a href="#recompenses" className="points__link">Voir les récompenses</a>
            </div>
          )}
          {nth && (
            <div className="points__goal">
              <p>
                {before === 0
                  ? <>Votre prochaine réservation est à <strong>-{settings.discount_percent} %</strong> : votre bon vous attend.</>
                  : <><strong>-{settings.discount_percent} %</strong> sur votre {settings.discount_every}e réservation : encore {before} réservation{before > 1 ? "s" : ""} à régler.</>}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Récompenses à échanger, bons personnels et historique des points. */
export default function Loyalty({ balance, data }: { balance: number; data: LoyaltyData }) {
  const { rewards, coupons, ledger } = data;
  if (empty(data)) return null;

  return (
    <section aria-labelledby="recompenses-titre" id="recompenses">
      <h2 id="recompenses-titre">Récompenses et bons</h2>

      {rewards.length > 0 && (
        <>
          <h3>Échanger mes points</h3>
          <div className="list list--grid">
            {rewards.map((reward) => {
              const reachable = balance >= reward.points_cost;
              return (
                <article className={`booking reward${reachable ? " reward--reachable" : ""}`} key={reward.id}>
                  <header>
                    <div>
                      <h3>{reward.name}</h3>
                      <p className="booking__details">{pointsLabel(reward.points_cost)}</p>
                    </div>
                    <strong>{discountLabel(reward.discount_type, reward.discount_value)}</strong>
                  </header>
                  {reward.discount_type === "fixed" && <p className="booking__details">Pour une réservation d’au moins {euros(reward.discount_value)}.</p>}
                  {reachable ? (
                    <form action={redeemReward}>
                      <input type="hidden" name="reward" value={reward.id} />
                      <Submit className="btn btn--primary btn--sm" confirm={`Échanger ${pointsLabel(reward.points_cost)} contre « ${reward.name} » ?`}>
                        Échanger
                      </Submit>
                    </form>
                  ) : (
                    <button type="button" className="btn btn--secondary btn--sm" disabled>
                      Encore {pointsLabel(reward.points_cost - balance)}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      <h3>Mes bons</h3>
      {coupons.length === 0 ? (
        <p className="empty">Vos bons de réduction apparaîtront ici. Ils s’appliquent sur une prochaine réservation, un seul par réservation.</p>
      ) : (
        <div className="list list--grid">
          {coupons.map((coupon) => (
            <article className="booking" key={coupon.out_id}>
              <header>
                <div>
                  <h3 className="coupon-code">{coupon.out_code}</h3>
                  {coupon.out_description && <p className="booking__details">{coupon.out_description}</p>}
                </div>
                <strong>{discountLabel(coupon.out_discount_type, coupon.out_discount_value)}</strong>
              </header>
              <p className="booking__details">
                {coupon.out_min_order_cents > 0 ? `Dès ${euros(coupon.out_min_order_cents)} de réservation. ` : ""}
                {coupon.out_max_discount_cents ? `Remise plafonnée à ${euros(coupon.out_max_discount_cents)}. ` : ""}
                {coupon.out_expires_at ? `Valable jusqu’au ${moment(coupon.out_expires_at)}.` : ""}
              </p>
              <div className="booking__actions">
                <Link href="/reserver" className="btn btn--secondary btn--sm">Utiliser ce bon<LinkLoader /></Link>
              </div>
            </article>
          ))}
        </div>
      )}

      {ledger.length > 0 && (
        <details className="ledger">
          <summary>Historique de mes points</summary>
          <ul>
            {ledger.map((entry) => (
              <li key={entry.id}>
                <span>
                  <b>{entry.description}</b>
                  <small>{LEDGER_LABEL[entry.type]} · {moment(entry.created_at)}</small>
                </span>
                <strong className={entry.points > 0 ? "ledger__plus" : "ledger__minus"}>{entry.points > 0 ? "+" : "-"}{Math.abs(entry.points)}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
