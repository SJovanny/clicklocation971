import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { imageKind, MAX_PHOTO_BYTES } from "@/lib/image";

const BUCKET = "prestations";
// Nom que donne l'application à chaque photo : <id du client>/<uuid>.jpg
const NAME = /^[0-9a-f-]{36}\.jpg$/;

/**
 * Vérifie, avant d'enregistrer une demande, que chaque photo est bien une image du client : bon dossier, bon nom,
 * poids raisonnable, et surtout contenu réel d'image. Le type annoncé à l'envoi est falsifiable : un fichier HTML ou SVG
 * pourrait s'y faire passer. Un fichier refusé est supprimé. Renvoie false si une photo est refusée.
 */
export async function verifyPhotos(db: SupabaseClient, userId: string, paths: string[]) {
  const files = db.storage.from(BUCKET);
  for (const path of paths) {
    const [folder, name, ...rest] = path.split("/");
    // Hors du dossier du client : ce n'est pas à lui, on n'y touche pas.
    if (folder !== userId || rest.length || !name) return false;
    let valid = false;
    if (NAME.test(name)) {
      const { data } = await files.download(path);
      valid = Boolean(data) && data!.size <= MAX_PHOTO_BYTES && imageKind(new Uint8Array(await data!.slice(0, 12).arrayBuffer())) !== null;
    }
    if (!valid) {
      await files.remove([path]);
      return false;
    }
  }
  return true;
}

/**
 * Supprime les photos de ces prestations de l'espace de stockage, puis vide la liste dans la réservation.
 * Si la suppression échoue, la liste reste : un prochain passage (rappel quotidien) réessaie.
 */
export async function purgePhotos(db: SupabaseClient, bookings: { id: string; photos: string[] | null }[]) {
  let removed = 0;
  for (const { id, photos } of bookings) {
    if (!photos?.length) continue;
    const { error } = await db.storage.from(BUCKET).remove(photos);
    if (error) {
      console.error("Photos non supprimées", id, error.message);
      continue;
    }
    const { error: update } = await db.from("bookings").update({ photos: [] }).eq("id", id);
    if (update) console.error("Photos non retirées de la réservation", id, update.message);
    else removed += photos.length;
  }
  return removed;
}

/** Fichiers déposés mais jamais liés à une demande (formulaire abandonné, réservation supprimée), vieux d'un jour au moins. */
export async function purgeOrphans(db: SupabaseClient) {
  const { data, error } = await db.rpc("orphan_prestation_files");
  if (error) {
    console.error("Photos orphelines illisibles", error.message);
    return 0;
  }
  const names = (data as string[] | null) ?? [];
  if (!names.length) return 0;
  const { error: failed } = await db.storage.from(BUCKET).remove(names);
  if (failed) {
    console.error("Photos orphelines non supprimées", failed.message);
    return 0;
  }
  return names.length;
}
