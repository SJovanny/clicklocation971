"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseCoords } from "@/lib/address";
import { requireAdmin } from "@/lib/auth";
import { accessOf, isEmail, isPlaceholderEmail, placeholderEmail, UUID } from "@/lib/clients";
import { message } from "@/lib/errors";
import { formatPhone } from "@/lib/phone";
import { verifyPhotos } from "@/lib/photos";
import { tooMany } from "@/lib/ratelimit";
import { safeNext, withParam } from "@/lib/redirect";
import { siteUrl } from "@/lib/site";
import { adminClient } from "@/lib/supabase/admin";

// Fiches clients créées par l'administrateur pour des personnes sans ordinateur ni smartphone, et réservations saisies
// en leur nom. Créer ou modifier un compte demande la clé serveur ; les réservations passent par les fonctions de la base,
// qui vérifient elles-mêmes que l'appelant est administrateur (voir 202612170002_clients_sans_compte.sql).

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const clientId = (form: FormData, key = "id") => {
  const id = text(form, key);
  return UUID.test(id) ? id : "";
};
const clientPage = (id: string) => `/admin/clients/${id}`;

export type ClientState = { error?: string; name?: string; phone?: string; email?: string; address?: string };

// Les champs d'une fiche, vérifiés. Le téléphone est obligatoire : une réservation a toujours besoin d'un numéro.
function readFile(form: FormData) {
  const name = text(form, "full_name").replace(/\s+/g, " ").slice(0, 120);
  const typedPhone = text(form, "phone");
  const address = text(form, "address").slice(0, 300);
  const kept = { name, phone: typedPhone, address };
  if (name.length < 2) return { kept, error: "client_form_name" };
  const phone = formatPhone(typedPhone);
  if (!phone) return { kept, error: "invalid_phone" };
  // Coordonnées présentes seulement si l'adresse a été choisie dans les suggestions.
  const coords = address ? parseCoords(form.get("address_lat"), form.get("address_lon")) : null;
  return { kept, data: { name, phone, address, coords } };
}

export async function createClientFile(_: ClientState, form: FormData): Promise<ClientState> {
  const { user } = await requireAdmin();
  const parsed = readFile(form);
  const email = text(form, "email").toLowerCase();
  const kept = { ...parsed.kept, email };
  if (!parsed.data) return { ...kept, error: message(parsed.error) };
  if (email && !isEmail(email)) return { ...kept, error: message("invalid_email") };
  if (await tooMany("clientFile", user.id)) return { ...kept, error: message("rate_limited") };
  const db = adminClient();
  if (!db) return { ...kept, error: message("server_key_missing") };

  const { name, phone, address, coords } = parsed.data;
  // Sans adresse e-mail : un identifiant technique, que la base ne montre jamais (voir lib/clients.ts).
  const { data, error } = await db.auth.admin.createUser({
    email: email || placeholderEmail(),
    email_confirm: true,
    user_metadata: { full_name: name, phone, address, address_lat: coords?.lat, address_lon: coords?.lon },
  });
  if (error || !data.user) {
    console.error("[createClientFile]", error?.status, error?.code, error?.message);
    return { ...kept, error: message(error?.code === "email_exists" ? "email_taken" : "client_not_created") };
  }
  revalidatePath("/admin/clients");
  redirect(withParam(clientPage(data.user.id), "ok", "client_created"));
}

export async function updateClientFile(form: FormData) {
  const { user } = await requireAdmin();
  const id = clientId(form);
  if (!id) redirect("/admin/clients");
  const back = clientPage(id);
  const parsed = readFile(form);
  if (!parsed.data) redirect(withParam(back, "erreur", parsed.error));
  if (await tooMany("clientFile", user.id)) redirect(withParam(back, "erreur", "rate_limited"));
  const db = adminClient();
  if (!db) redirect(withParam(back, "erreur", "server_key_missing"));

  const { name, phone, address, coords } = parsed.data;
  const { data, error } = await db
    .from("profiles")
    .update({ full_name: name, phone, address: address || null, address_lat: coords?.lat ?? null, address_lon: coords?.lon ?? null })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) {
    console.error("[updateClientFile]", error?.message);
    redirect(withParam(back, "erreur", error ? "client_not_saved" : "profile_not_found"));
  }
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", "client_updated"));
}

export type AccessState = { error?: string; ok?: string; link?: string };

/**
 * Donne un accès au client : son adresse e-mail devient son identifiant de connexion.
 *   « enregistrer » : l'adresse est notée sur la fiche ; le client peut alors faire « Mot de passe oublié » depuis son appareil ;
 *   « lien »        : en plus, un lien à transmettre (SMS, WhatsApp, en main propre) lui fait choisir son mot de passe tout de suite.
 * Un client qui s'est déjà connecté garde la main sur son compte : l'adresse ne se change plus d'ici.
 */
export async function giveAccess(_: AccessState, form: FormData): Promise<AccessState> {
  const { user } = await requireAdmin();
  const id = clientId(form);
  if (!id) return { error: message("profile_not_found") };
  const wantsLink = text(form, "intent") === "link";
  const typed = text(form, "email").toLowerCase();
  if (typed && !isEmail(typed)) return { error: message("invalid_email") };
  if (await tooMany(wantsLink ? "invite" : "clientFile", user.id)) return { error: message("rate_limited") };
  const db = adminClient();
  if (!db) return { error: message("server_key_missing") };

  const found = await db.auth.admin.getUserById(id);
  if (found.error || !found.data.user) return { error: message("profile_not_found") };
  const account = found.data.user;
  if (accessOf(account) === "active") return { error: message("client_has_login") };

  const known = isPlaceholderEmail(account.email) ? "" : (account.email ?? "").toLowerCase();
  const email = typed || known;
  if (!email) return { error: message("invalid_email") };

  if (email !== known) {
    const { error } = await db.auth.admin.updateUserById(id, { email, email_confirm: true });
    if (error) {
      console.error("[giveAccess]", error.status, error.code, error.message);
      return { error: message(error.code === "email_exists" ? "email_taken" : error.code === "email_address_invalid" ? "invalid_email" : "client_not_saved") };
    }
  }
  revalidatePath("/admin", "layout");
  if (!wantsLink) return { ok: "email_saved" };

  const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email });
  const token = data?.properties?.hashed_token;
  if (error || !token) {
    console.error("[giveAccess] lien", error?.status, error?.code, error?.message);
    return { ok: "email_saved", error: message("link_failed") };
  }
  // Le lien passe par la même page de retour que les e-mails de Supabase : elle ouvre la session, puis le client choisit son mot de passe.
  const link = `${siteUrl()}/auth/callback?token_hash=${encodeURIComponent(token)}&type=recovery&next=${encodeURIComponent("/nouveau-mot-de-passe")}`;
  return { ok: "link", link };
}

// ---------------------------------------------------------------- réservations saisies au nom du client
export type BookingState = { error?: string };

// Le client ne peut pas être « vous » : ces deux erreurs ont un message à la troisième personne.
const forClient = (code: string) => message(code === "booking_in_progress" ? "client_in_progress" : code === "too_many_pending" ? "client_too_many_pending" : code);

/**
 * Location ou prestation prise par l'administrateur pour un client (par téléphone, au comptoir). Toujours « paiement sur place » :
 * l'administrateur enregistre ensuite l'encaissement. Le code promo et les points sont ceux du client.
 */
export async function createBookingForClient(_: BookingState, form: FormData): Promise<BookingState> {
  const { supabase, user } = await requireAdmin();
  const id = clientId(form, "client");
  if (!id) return { error: message("profile_not_found") };
  const rental = text(form, "kind") === "rental";
  if (await tooMany("createBooking", user.id)) return { error: message("rate_limited") };

  // Les photos, facultatives ici, sont celles que l'administrateur vient de déposer dans son propre dossier.
  const photos = rental ? [] : form.getAll("photos").map(String);
  const db = adminClient();
  if (photos.length > 0 && db && !(await verifyPhotos(db, user.id, photos))) return { error: message("invalid_photos") };

  const coupon = text(form, "coupon").slice(0, 40);
  const common = {
    p_user: id,
    p_date: text(form, "date") || null,
    p_phone: text(form, "phone"),
    p_details: text(form, "details"),
    ...(coupon ? { p_coupon: coupon } : {}),
  };
  const { error } = rental
    ? await supabase.rpc("admin_create_rental", { ...common, p_machine: text(form, "machine"), p_options: form.getAll("options").map(String), p_pickup: text(form, "pickup") || null })
    : await supabase.rpc("admin_create_service", { ...common, p_items: form.getAll("items").map(String), p_address: text(form, "address"), p_photos: photos });
  if (error) return { error: forClient(error.message) };

  revalidatePath("/admin", "layout");
  redirect(withParam(clientPage(id), "ok", "booking_created"));
}

/** Le client a donné son accord au devis (téléphone, sur place) : l'administrateur l'enregistre. Devis réglé sur place seulement. */
export async function acceptQuoteForClient(form: FormData) {
  const { supabase } = await requireAdmin();
  const back = safeNext(form.get("back"), "/admin/reservations");
  const { error } = await supabase.rpc("admin_accept_quote", { p_booking: text(form, "id") });
  if (error) redirect(withParam(back, "erreur", error.message));
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", "accepted"));
}

/** Échange de points contre un bon, au nom d'un client qui n'a pas l'application. Le bon rejoint ses bons personnels. */
export async function redeemRewardForClient(form: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = clientId(form, "client");
  if (!id) redirect("/admin/clients");
  const back = clientPage(id);
  if (await tooMany("redeem", user.id)) redirect(withParam(back, "erreur", "rate_limited"));
  const { error } = await supabase.rpc("loyalty_redeem_reward", { p_reward: text(form, "reward"), p_user: id });
  if (error) redirect(withParam(back, "erreur", error.message));
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", "redeemed_for_client"));
}
