"use client";
import { useActionState, useState } from "react";
import { giveAccess, type AccessState } from "@/app/actions/clients";
import Alert from "@/components/app/Alert";
import Submit from "@/components/app/Submit";
import type { Access } from "@/lib/clients";

/**
 * Accès du client à son propre compte. Sans adresse e-mail, il n'a que sa fiche ; avec elle, il peut faire « Mot de passe
 * oublié » depuis son appareil, ou recevoir de votre part un lien qui lui fait choisir son mot de passe tout de suite.
 */
export default function AccessPanel({ id, email, access }: { id: string; email: string; access: Access }) {
  const [state, action] = useActionState<AccessState, FormData>(giveAccess, {});
  const [copied, setCopied] = useState(false);

  if (access === "active") {
    return <p className="booking__details">Ce client a son propre compte : il se connecte lui-même{email ? ` avec ${email}` : ""}.</p>;
  }
  return (
    <form action={action} className="aform aform--admin">
      <input type="hidden" name="id" value={id} />
      <p className="booking__details">
        {access === "invited"
          ? "Son adresse est notée. Il peut faire « Mot de passe oublié » sur la page de connexion, ou vous lui transmettez un lien."
          : "Cette fiche n’a pas de compte : vous réservez pour lui. S’il veut un jour son accès, notez son adresse e-mail (c’est son identifiant)."}
      </p>
      <label className="afield">
        <span>Adresse e-mail du client</span>
        <input name="email" type="email" autoComplete="off" maxLength={254} defaultValue={email} required />
      </label>
      <div className="booking__actions">
        <Submit className="btn btn--secondary btn--sm" name="intent" value="email">Enregistrer l’adresse</Submit>
        <Submit className="btn btn--primary btn--sm" name="intent" value="link">Créer un lien de connexion</Submit>
      </div>
      {state.ok === "email_saved" && !state.error && <Alert tone="success">Adresse enregistrée.</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.link && (
        <div className="afield">
          <span>Lien à transmettre au client (SMS, WhatsApp, en main propre)</span>
          <input readOnly value={state.link} onFocus={(e) => e.currentTarget.select()} aria-label="Lien de connexion" />
          <small>Valable une heure, pour un seul usage : il permet de choisir son mot de passe. Ne le publiez nulle part.</small>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={async () => {
              await navigator.clipboard?.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? "Lien copié" : "Copier le lien"}
          </button>
        </div>
      )}
    </form>
  );
}
