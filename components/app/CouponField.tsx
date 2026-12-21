"use client";
import { useEffect, useRef, useState } from "react";
import { checkCoupon, type CouponCheck } from "@/app/actions/loyalty";
import { euros } from "@/lib/format";
import { discountLabel } from "@/lib/loyalty";
import type { AvailableCoupon } from "@/lib/types";

export type AppliedCoupon = { code: string; discountCents: number } | null;

type Props = {
  /** Prix de la réservation avant remise ; vide pour une prestation (le prix n'est connu qu'au devis). */
  subtotalCents: number | null;
  /** Bons personnels du client (échanges de points, N-ième réservation), à toucher plutôt qu'à saisir. */
  coupons: AvailableCoupon[];
  onChange: (applied: AppliedCoupon) => void;
  /** Réservation saisie par l'administrateur : le code est vérifié pour ce client (ses bons personnels comptent). */
  clientId?: string;
};

type Result = { code: string; check: CouponCheck };

/**
 * Champ « code promo » du formulaire de réservation. Le code est vérifié par le serveur (aperçu seulement) ;
 * la remise définitive est calculée par la base à l'envoi du formulaire. Le champ est envoyé sous le nom « coupon ».
 */
export default function CouponField({ subtotalCents, coupons, onChange, clientId }: Props) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  // Seule la réponse à la dernière demande compte (le client peut changer de machine pendant qu'on vérifie).
  const latest = useRef(0);
  const report = useRef(onChange);
  useEffect(() => {
    report.current = onChange;
  }, [onChange]);

  async function apply(typed: string) {
    const wanted = typed.trim().toUpperCase();
    const turn = ++latest.current;
    if (!wanted) {
      setResult(null);
      report.current(null);
      return;
    }
    setBusy(true);
    const check = await checkCoupon(wanted, subtotalCents, clientId);
    if (turn !== latest.current) return;
    setBusy(false);
    setResult({ code: wanted, check });
    report.current(check.ok ? { code: wanted, discountCents: check.discountCents } : null);
  }

  // Le prix change (autre machine, autre option) : la remise d'un code déjà accepté est recalculée.
  const applied = result?.check.ok ? result.code : null;
  const appliedRef = useRef(applied);
  useEffect(() => {
    appliedRef.current = applied;
  }, [applied]);
  useEffect(() => {
    if (appliedRef.current) void apply(appliedRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotalCents]);

  const check = result?.check;
  return (
    <fieldset className="afield coupon">
      <legend>Code promo</legend>
      <div className="coupon__row">
        <input
          name="coupon"
          value={code}
          maxLength={40}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder={clientId ? "Code du client" : "Votre code"}
          aria-label="Code promo"
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            // Un code modifié n'est plus celui qui a été vérifié.
            if (result) {
              latest.current++;
              setResult(null);
              report.current(null);
            }
          }}
          // Entrée valide le code, pas toute la réservation.
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void apply(code);
            }
          }}
        />
        <button type="button" className="btn btn--secondary" disabled={busy || !code.trim()} aria-busy={busy} onClick={() => void apply(code)}>
          {busy ? "Vérification…" : "Appliquer"}
        </button>
      </div>

      {coupons.length > 0 && (
        <div className="coupon__mine">
          <small>{clientId ? "Bons du client :" : "Mes bons :"}</small>
          {coupons.map((c) => (
            <button
              type="button"
              key={c.out_id}
              className="coupon__chip"
              title={c.out_description ?? undefined}
              onClick={() => {
                setCode(c.out_code);
                void apply(c.out_code);
              }}
            >
              <b>{discountLabel(c.out_discount_type, c.out_discount_value)}</b>
              <span>{c.out_code}</span>
            </button>
          ))}
        </div>
      )}

      {result && check?.ok && (
        <small className="coupon__ok" role="status">
          {subtotalCents === null
            ? `Code ${result.code} retenu : ${discountLabel(check.type, check.value)} seront déduits du devis.`
            : `Code ${result.code} appliqué : -${euros(check.discountCents)}.`}
        </small>
      )}
      {check && !check.ok && (
        <small className="coupon__error" role="alert">
          {check.error}
        </small>
      )}
    </fieldset>
  );
}
