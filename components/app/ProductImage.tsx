"use client";
/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from "react";
import { uploadProductPhoto } from "@/lib/product-photo";
import Alert from "@/components/app/Alert";
import Spinner from "@/components/app/Spinner";

/**
 * Photo d'un nouveau produit : réduite, envoyée tout de suite dans l'espace « produits », puis son adresse
 * est transmise au formulaire (champ « image »).
 */
export default function ProductImage({ onBusy }: { onBusy?: (busy: boolean) => void }) {
  const [src, setSrc] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError("");
    setSending(true);
    onBusy?.(true);
    try {
      setSrc(await uploadProductPhoto(file));
    } catch {
      setError("Cette photo n’a pas pu être ajoutée (JPEG, PNG ou WebP).");
    } finally {
      if (input.current) input.current.value = "";
      setSending(false);
      onBusy?.(false);
    }
  }

  return (
    <div className="drop">
      <input type="hidden" name="image" value={src} />
      <label className={`drop__zone${src ? " has-image" : ""}`} aria-busy={sending}>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => upload(e.target.files?.[0])} disabled={sending} />
        {src ? (
          <img src={src} alt="Photo du produit" />
        ) : (
          <span className="drop__hint">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V5m0 0-4 4m4-4 4 4M5 15v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" /></svg>
            {sending && <Spinner />}
            <b>{sending ? "Envoi…" : "Ajouter une photo"}</b>
            <small>JPEG, PNG ou WebP</small>
          </span>
        )}
        {src && <span className="drop__change">{sending && <Spinner />}{sending ? "Envoi…" : "Changer la photo"}</span>}
      </label>
      {src && <button type="button" className="btn btn--sm drop__remove" onClick={() => setSrc("")}>Retirer</button>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
