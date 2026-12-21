"use client";
import { useActionState } from "react";
import { createClientFile, type ClientState } from "@/app/actions/clients";
import Alert from "@/components/app/Alert";
import AddressField from "@/components/app/AddressField";
import PhoneField from "@/components/app/PhoneField";
import Submit from "@/components/app/Submit";

/** Fiche d'un client sans compte : nom et téléphone suffisent, l'adresse e-mail viendra si le client veut son accès. */
export default function NewClientForm() {
  const [state, action] = useActionState<ClientState, FormData>(createClientFile, {});
  return (
    <form action={action} className="aform">
      <label className="afield">
        <span>Prénom et nom</span>
        <input name="full_name" autoComplete="off" required minLength={2} maxLength={120} defaultValue={state.name} />
      </label>
      <PhoneField required defaultValue={state.phone} />
      <AddressField label="Adresse (facultatif)" defaultValue={state.address} />
      <label className="afield">
        <span>Adresse e-mail (facultatif)</span>
        <input name="email" type="email" autoComplete="off" maxLength={254} defaultValue={state.email} />
        <small>Inutile si le client n’a pas d’e-mail : vous réservez pour lui et vous pourrez la noter plus tard, s’il veut son propre accès.</small>
      </label>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div className="booking__actions">
        <Submit className="btn btn--primary">Créer la fiche</Submit>
      </div>
    </form>
  );
}
