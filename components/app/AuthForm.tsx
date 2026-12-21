"use client";
import { useActionState } from "react";
import Link from "next/link";
import { requestPasswordReset, signIn, signUp, updatePassword, type AuthState } from "@/app/actions/auth";
import Submit from "@/components/app/Submit";
import Alert from "@/components/app/Alert";
import AddressField from "@/components/app/AddressField";
import PhoneField from "@/components/app/PhoneField";

const ACTIONS = { connexion: signIn, inscription: signUp, oubli: requestPasswordReset, nouveau: updatePassword };
const LABELS = { connexion: "Se connecter", inscription: "Créer mon compte", oubli: "Recevoir le lien", nouveau: "Enregistrer" };

export default function AuthForm({ mode, next = "/compte" }: { mode: keyof typeof ACTIONS; next?: string }) {
  const [state, action] = useActionState<AuthState, FormData>(ACTIONS[mode], {});
  if (state.notice) {
    return (
      <>
        <Alert tone="success">{state.notice}</Alert>
        {mode === "nouveau" && <Link href="/compte" className="btn btn--primary btn--block">Aller à mon compte</Link>}
      </>
    );
  }
  return (
    <form action={action} className="aform">
      <input type="hidden" name="next" value={next} />
      {mode === "inscription" && (
        <>
          <label className="afield">
            <span>Prénom et nom</span>
            <input name="full_name" autoComplete="name" required maxLength={120} defaultValue={state.name} />
          </label>
          <PhoneField required defaultValue={state.phone} />
          <AddressField label="Adresse (facultatif)" defaultValue={state.address} />
        </>
      )}
      {mode !== "nouveau" && (
        <label className="afield">
          <span>Adresse e-mail</span>
          <input name="email" type="email" autoComplete="email" required defaultValue={state.email} />
        </label>
      )}
      {mode !== "oubli" && (
        <label className="afield">
          <span>{mode === "nouveau" ? "Nouveau mot de passe" : "Mot de passe"}</span>
          <input
            name="password"
            type="password"
            autoComplete={mode === "connexion" ? "current-password" : "new-password"}
            required
            minLength={mode === "connexion" ? undefined : 8}
          />
          {mode !== "connexion" && <small>8 caractères au minimum.</small>}
        </label>
      )}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Submit className="btn btn--primary btn--block">{LABELS[mode]}</Submit>
    </form>
  );
}
