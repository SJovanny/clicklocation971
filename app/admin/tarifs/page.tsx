import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import ChangePhoto from "@/components/app/ChangePhoto";
import NewProduct from "@/components/app/NewProduct";
import Submit from "@/components/app/Submit";
import { deleteProduct, updateMachine, updateOption } from "@/app/actions/admin";
import { requireAdmin } from "@/lib/auth";
import type { Machine, Option } from "@/lib/types";
import { DESCRIPTION_MAX, machineDescription, optionDescription } from "@/lib/products";
import Alert from "@/components/app/Alert";

export const metadata: Metadata = { title: "Tarifs et stock", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { ok, erreur } = await searchParams;
  const { supabase } = await requireAdmin();
  const [machines, options] = await Promise.all([
    supabase.from("machines").select("*").order("position").returns<Machine[]>(),
    supabase.from("options").select("*").order("position").returns<Option[]>(),
  ]);

  const row = (kind: "machine" | "option", item: Machine | Option, action: (form: FormData) => Promise<void>, stock?: number) => {
    const text = kind === "machine" ? machineDescription(item) : optionDescription(item);
    return (
    <form action={action} className="rate" key={item.id}>
      <input type="hidden" name="id" value={item.id} />
      <ChangePhoto kind={kind} id={item.id} image={item.image} />
      <h3>{item.name}</h3>
      <label className="afield">
        <span>Description</span>
        <textarea name="description" rows={3} maxLength={DESCRIPTION_MAX} defaultValue={text} />
        <input type="hidden" name="description_initiale" value={text} />
      </label>
      <label className="afield">
        <span>Prix (€)</span>
        <input name="price" type="number" min="0" step="0.01" required defaultValue={item.price_cents / 100} />
      </label>
      {stock !== undefined && (
        <label className="afield">
          <span>Exemplaires</span>
          <input name="stock" type="number" min="0" step="1" required defaultValue={stock} />
        </label>
      )}
      <label className="check"><input type="checkbox" name="active" defaultChecked={item.active} /> Proposé à la réservation</label>
      {"standalone" in item && (
        <label className="check">
          <input type="checkbox" name="standalone" defaultChecked={item.standalone} /> Louable sans machine
          <input type="hidden" name="standalone_initiale" value={String(item.standalone)} />
        </label>
      )}
      <Submit className="btn btn--primary btn--sm">Enregistrer</Submit>
      <Submit
        className="btn btn--secondary btn--sm btn--danger"
        formAction={deleteProduct}
        formNoValidate
        danger
        confirm={`Supprimer « ${item.name} » ? Cette action est définitive.`}
      >
        Supprimer
      </Submit>
      <input type="hidden" name="kind" value={kind} />
    </form>
    );
  };

  return (
    <Shell wide>
      <h1>Tarifs et stock</h1>
      <AdminNav />
      {ok && <Alert tone="success">{ok === "supprime" ? "Produit supprimé." : "Enregistré."}</Alert>}
      {erreur && (
        <Alert tone="error">
          {erreur === "description" ? "Prix et stock enregistrés, mais pas la description." : erreur === "lie" ? "Cette machine a déjà été réservée : elle ne peut pas être supprimée. Décochez « Proposé à la réservation » pour la retirer." : "Modification refusée."}
        </Alert>
      )}
      <Alert>Ces tarifs et descriptions servent à la réservation et s’affichent aussi sur la page d’accueil.</Alert>
      <h2>Ajouter un produit</h2>
      <NewProduct />
      <h2>Machines</h2>
      <div className="list list--grid">{machines.data?.map((m) => row("machine", m, updateMachine, m.stock))}</div>
      <h2>Options</h2>
      <div className="list list--grid">{options.data?.map((o) => row("option", o, updateOption, o.stock))}</div>
    </Shell>
  );
}
