import Submit from "@/components/app/Submit";
import { dayOf } from "@/lib/coupons";
import type { Coupon } from "@/lib/types";

const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Formulaire d'un code promo (création, ou modification quand `coupon` est donné). Validé par le serveur : voir lib/coupons.ts. */
export default function CouponForm({ coupon, action }: { coupon?: Coupon; action: (form: FormData) => void | Promise<void> }) {
  const percent = !coupon || coupon.discount_type === "percent";
  return (
    <form action={action} className="aform aform--admin">
      {coupon && <input type="hidden" name="id" value={coupon.id} />}
      <label className="afield">
        <span>Code</span>
        <input name="code" defaultValue={coupon?.code ?? ""} required minLength={3} maxLength={32} pattern="[A-Za-z0-9_\-]+" autoCapitalize="characters" autoComplete="off" placeholder="BIENVENUE10" />
        <small>Lettres, chiffres, tirets et underscores. Le client le saisit en réservant, sans tenir compte des majuscules.</small>
      </label>
      <div className="aform__pair">
        <label className="afield">
          <span>Type de remise</span>
          <select name="discount_type" defaultValue={coupon?.discount_type ?? "percent"}>
            <option value="percent">Pourcentage</option>
            <option value="fixed">Montant fixe</option>
          </select>
        </label>
        <label className="afield">
          <span>Valeur</span>
          <input name="discount_value" inputMode="decimal" required defaultValue={coupon ? (percent ? String(coupon.discount_value) : euroInput(coupon.discount_value)) : "10"} />
          <small>Pourcentage entier (10), ou montant en euros (5,00).</small>
        </label>
      </div>
      <div className="aform__pair">
        <label className="afield">
          <span>Réservation minimum (€)</span>
          <input name="min_order" inputMode="decimal" defaultValue={coupon && coupon.min_order_cents > 0 ? euroInput(coupon.min_order_cents) : ""} placeholder="Aucun" />
        </label>
        <label className="afield">
          <span>Plafond de remise (€)</span>
          <input name="max_discount" inputMode="decimal" defaultValue={coupon?.max_discount_cents ? euroInput(coupon.max_discount_cents) : ""} placeholder="Aucun" />
          <small>Pour un pourcentage seulement.</small>
        </label>
      </div>
      <div className="aform__pair">
        <label className="afield">
          <span>Valable à partir du</span>
          <input type="date" name="starts" defaultValue={dayOf(coupon?.starts_at ?? null)} />
        </label>
        <label className="afield">
          <span>Valable jusqu’au (inclus)</span>
          <input type="date" name="expires" defaultValue={dayOf(coupon?.expires_at ?? null, true)} />
        </label>
      </div>
      <label className="afield">
        <span>Nombre d’utilisations maximum</span>
        <input name="usage_limit" type="number" min="1" max="100000" step="1" defaultValue={coupon?.usage_limit ?? ""} placeholder="Illimité" />
        <small>Une réservation annulée libère le code.</small>
      </label>
      <label className="afield">
        <span>Description interne</span>
        <input name="description" maxLength={200} defaultValue={coupon?.description ?? ""} placeholder="Opération de rentrée" />
      </label>
      <label className="check">
        <input type="checkbox" name="is_active" defaultChecked={coupon?.is_active ?? true} />
        <span>Code actif</span>
      </label>
      <div className="booking__actions">
        <Submit className="btn btn--primary btn--sm">{coupon ? "Enregistrer" : "Créer le code"}</Submit>
      </div>
    </form>
  );
}
