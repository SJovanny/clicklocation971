/** Dimensions d'une image réduite pour tenir dans un carré de `max` pixels, sans jamais l'agrandir. */
export function fitWithin(width: number, height: number, max: number) {
  const ratio = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** Vrai si au moins un pixel (RGBA) laisse voir à travers. */
export function hasTransparency(pixels: Uint8ClampedArray) {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true;
  return false;
}

/**
 * Réduit une photo de téléphone (plusieurs Mo) en image légère avant l'envoi : un JPEG, sauf pour une image
 * détourée quand `keepAlpha` est demandé. Lève une erreur si le fichier n'est pas une image lisible.
 */
export async function compress(file: File, max = 1600, { quality = 0.82, keepAlpha = false } = {}): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const transparent = keepAlpha && hasTransparency(context.getImageData(0, 0, width, height).data);
  if (!transparent) {
    // Le JPEG n'a pas de transparence : sans fond blanc, un PNG détouré ressort sur fond noir.
    // « destination-over » peint derrière l'image déjà dessinée.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
  }
  // Un navigateur qui n'écrit pas le WebP (Safari) rend un PNG : le type réel est dans blob.type.
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, transparent ? "image/webp" : "image/jpeg", quality));
  if (!blob) throw new Error("Image illisible");
  return blob;
}

/** Poids maximal d'une photo déposée (après réduction). Le même plafond est posé sur l'espace de stockage. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
/** Poids maximal d'une photo choisie avant réduction : au-delà, le téléphone ou le navigateur sature. */
export const MAX_PICKED_BYTES = 25 * 1024 * 1024;

/**
 * Type réel d'un fichier d'après ses premiers octets, jamais d'après son nom ni le type annoncé par le navigateur
 * (tous deux falsifiables). Renvoie null si ce n'est ni un JPEG, ni un PNG, ni un WebP.
 */
export function imageKind(head: Uint8Array): "jpeg" | "png" | "webp" | null {
  const at = (offset: number, bytes: number[]) => bytes.every((byte, i) => head[offset + i] === byte);
  if (at(0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  return null;
}
