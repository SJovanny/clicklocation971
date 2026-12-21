"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { compress, MAX_PHOTO_BYTES, MAX_PICKED_BYTES } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import Alert from "@/components/app/Alert";
import Spinner from "@/components/app/Spinner";

export const MAX_PHOTOS = 3;

type Photo = { path: string; preview: string };

/**
 * Dépôt de photos (3 au plus) pour une demande de prestation. Chaque photo est réduite puis envoyée tout de suite
 * dans le dossier du client ; le formulaire ne transmet que les chemins (champs « photos »).
 */
export default function PhotoPicker({ onBusy, optional }: { onBusy: (busy: boolean) => void; /** Saisie par l'administrateur : les photos aident au devis mais ne sont pas exigées. */ optional?: boolean }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [sending, setSending] = useState(0);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => onBusy(sending > 0), [sending, onBusy]);

  async function add(files: FileList | null) {
    setError("");
    const free = MAX_PHOTOS - photos.length - sending;
    const picked = Array.from(files ?? []);
    const chosen = picked.slice(0, Math.max(0, free));
    // Vider le champ vide aussi la liste `files` : on a déjà tout copié.
    if (input.current) input.current.value = "";
    if (picked.length > chosen.length) setError("Trois photos au maximum.");
    if (!chosen.length) return;

    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user.id;
    if (!user) return setError("Reconnectez-vous pour ajouter des photos.");

    setSending((n) => n + chosen.length);
    // Une à une, pour garder l'ordre dans lequel le client les a choisies.
    for (const file of chosen) {
      try {
        if (file.size > MAX_PICKED_BYTES) throw new Error("trop lourde");
        const blob = await compress(file);
        if (blob.size > MAX_PHOTO_BYTES) throw new Error("trop lourde");
        const path = `${user}/${crypto.randomUUID()}.jpg`;
        const { error: failed } = await supabase.storage.from("prestations").upload(path, blob, { contentType: "image/jpeg" });
        if (failed) throw failed;
        setPhotos((list) => [...list, { path, preview: URL.createObjectURL(blob) }]);
      } catch {
        setError("Une photo n’a pas pu être ajoutée. Essayez-en une autre (JPEG, PNG ou WebP, moins de 25 Mo).");
      } finally {
        setSending((n) => n - 1);
      }
    }
  }

  async function remove(photo: Photo) {
    setPhotos((list) => list.filter((p) => p.path !== photo.path));
    URL.revokeObjectURL(photo.preview);
    // Au mieux : un fichier resté sur place n'est lié à aucune demande et reste invisible.
    await createClient().storage.from("prestations").remove([photo.path]);
  }

  const full = photos.length + sending >= MAX_PHOTOS;
  return (
    <fieldset className="afield picker">
      <legend>{optional ? "Photos (facultatif, 3 au plus)" : "Photos (obligatoire, 1 à 3)"}</legend>
      <small>{optional ? "Celles que le client vous a transmises : elles servent à chiffrer le devis." : "Une photo du textile à nettoyer nous permet de chiffrer : le prix dépend du bien et de son état."}</small>
      <ul className="photos">
        {photos.map((p, i) => (
          <li key={p.path}>
            <img src={p.preview} alt={`Photo ${i + 1}`} />
            <button type="button" className="photos__x" onClick={() => remove(p)} aria-label={`Retirer la photo ${i + 1}`}>×</button>
            <input type="hidden" name="photos" value={p.path} />
          </li>
        ))}
        {Array.from({ length: sending }, (_, i) => (
          <li key={`s${i}`} className="photos__wait" aria-busy="true"><Spinner /><span>Envoi…</span></li>
        ))}
        {!full && (
          <li>
            <label className="photos__add">
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => add(e.target.files)} />
              <span aria-hidden="true">+</span>
              <span className="sr-only">Ajouter une photo</span>
            </label>
          </li>
        )}
      </ul>
      {error && <Alert tone="error">{error}</Alert>}
    </fieldset>
  );
}
