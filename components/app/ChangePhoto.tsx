"use client";
/* eslint-disable @next/next/no-img-element */
import { useRef, useState, useTransition } from "react";
import { changeProductPhoto } from "@/app/actions/admin";
import Alert from "@/components/app/Alert";
import Spinner from "@/components/app/Spinner";
import { uploadProductPhoto } from "@/lib/product-photo";

/** Photo d'un produit existant, remplacée et enregistrée dès que le fichier est choisi. */
export default function ChangePhoto({ kind, id, image }: { kind: "machine" | "option"; id: string; image: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, start] = useTransition();

  function change(file: File | undefined) {
    if (!file) return;
    setError("");
    setDone(false);
    start(async () => {
      try {
        const result = await changeProductPhoto(kind, id, await uploadProductPhoto(file));
        if (result.error) setError(result.error);
        else setDone(true);
      } catch {
        setError("Cette photo n’a pas pu être ajoutée (JPEG, PNG ou WebP).");
      }
    });
    // Le même fichier peut être choisi de nouveau après un échec.
    if (input.current) input.current.value = "";
  }

  return (
    <div className="rate__photo">
      {image && <img className="rate__img" src={image} alt="" width={96} height={96} />}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => change(e.target.files?.[0])} />
      <button type="button" className="btn btn--secondary btn--sm" onClick={() => input.current?.click()} disabled={busy} aria-busy={busy}>
        {busy && <Spinner />}
        {busy ? "Envoi de la photo…" : image ? "Changer la photo" : "Ajouter une photo"}
      </button>
      {done && <Alert tone="success">Photo enregistrée.</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
