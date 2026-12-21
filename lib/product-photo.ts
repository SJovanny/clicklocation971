import { compress } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";

/** Réduit la photo d'un produit, la dépose dans l'espace « produits » et renvoie son adresse publique. */
export async function uploadProductPhoto(file: File) {
  const supabase = createClient();
  const blob = await compress(file, 1000, { keepAlpha: true });
  const path = `${crypto.randomUUID()}.${blob.type === "image/jpeg" ? "jpg" : blob.type.slice(6)}`;
  const { error } = await supabase.storage.from("produits").upload(path, blob, { contentType: blob.type });
  if (error) throw error;
  return supabase.storage.from("produits").getPublicUrl(path).data.publicUrl;
}
