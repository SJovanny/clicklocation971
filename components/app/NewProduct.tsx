"use client";
import { useRef, useState } from "react";
import ProductImage from "@/components/app/ProductImage";
import Submit from "@/components/app/Submit";
import { createProduct } from "@/app/actions/admin";
import Spinner from "@/components/app/Spinner";
import { DESCRIPTION_MAX } from "@/lib/products";

/** Formulaire d'ajout d'une machine ou d'une option. */
export default function NewProduct() {
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<"machine" | "option">("machine");
  const form = useRef<HTMLFormElement>(null);
  return (
    <form action={createProduct} ref={form} className="newp">
      <div className="newp__media"><ProductImage onBusy={setBusy} /></div>
      <div className="newp__fields">
        <fieldset className="switch">
          <legend className="sr-only">Type de produit</legend>
          <label>
            <input type="radio" name="kind" value="machine" checked={kind === "machine"} onChange={() => setKind("machine")} />
            <span><b>Machine</b><small>Louée à la journée</small></span>
          </label>
          <label>
            <input type="radio" name="kind" value="option" checked={kind === "option"} onChange={() => setKind("option")} />
            <span><b>Option</b><small>Ajouté à une location</small></span>
          </label>
        </fieldset>
        <label className="afield"><span>Nom</span><input name="name" required maxLength={80} placeholder={kind === "machine" ? "Aspirateur eau et poussière" : "Embout pour escaliers"} /></label>
        <label className="afield"><span>Description (facultatif)</span><textarea name="description" rows={3} maxLength={DESCRIPTION_MAX} /></label>
        <div className="newp__row">
          <label className="afield"><span>Prix (€)</span><input name="price" type="number" min="0" step="0.01" required inputMode="decimal" /></label>
          <label className="afield"><span>Exemplaires</span><input name="stock" type="number" min="0" step="1" required defaultValue={1} inputMode="numeric" /></label>
        </div>
        <label className="check"><input type="checkbox" name="active" defaultChecked /> Proposé à la réservation</label>
        {kind === "option" && <label className="check"><input type="checkbox" name="standalone" /> Louable sans machine</label>}
        {busy ? <button type="button" className="btn btn--primary" disabled><Spinner />Envoi de la photo…</button> : <Submit className="btn btn--primary">Ajouter le produit</Submit>}
      </div>
    </form>
  );
}
