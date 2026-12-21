import type { SupabaseClient } from "@supabase/supabase-js";
import type { Booking, BookingMessage } from "@/lib/types";

export type Extras = {
  /** Adresse temporaire de chaque photo, par chemin. */
  urls: Record<string, string>;
  /** Discussion de chaque prestation, du plus ancien au plus récent. */
  messages: Record<string, BookingMessage[]>;
};

const HOUR = 3600;

/** Photos (adresses signées) et discussions des réservations affichées, en deux requêtes pour toute la page. */
export async function loadExtras(supabase: SupabaseClient, bookings: Pick<Booking, "id" | "kind" | "photos">[]): Promise<Extras> {
  const paths = bookings.flatMap((b) => b.photos ?? []);
  const services = bookings.filter((b) => b.kind === "service").map((b) => b.id);

  const [signed, rows] = await Promise.all([
    paths.length ? supabase.storage.from("prestations").createSignedUrls(paths, HOUR) : null,
    services.length
      ? supabase.from("booking_messages").select("*").in("booking_id", services).order("created_at").returns<BookingMessage[]>()
      : null,
  ]);

  const urls: Extras["urls"] = {};
  for (const item of signed?.data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  const messages: Extras["messages"] = {};
  for (const m of rows?.data ?? []) (messages[m.booking_id] ??= []).push(m);
  return { urls, messages };
}

/** Le dernier mot est au client : l'administrateur a une réponse à donner. */
export const awaitsReply = (messages: BookingMessage[] | undefined) => {
  const last = messages?.[messages.length - 1];
  return Boolean(last && !last.from_admin);
};
