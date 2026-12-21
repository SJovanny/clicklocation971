"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { safeNext } from "@/lib/redirect";
import { siteUrl } from "@/lib/site";
import { parseCoords } from "@/lib/address";
import { message } from "@/lib/errors";
import { formatPhone } from "@/lib/phone";
import { tooMany, tooManyFromIp } from "@/lib/ratelimit";
import { getSession, requireUser } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { EMAIL_LINKS, emailLinkType } from "@/lib/email-link";

export type AuthState = { error?: string; notice?: string; email?: string; name?: string; phone?: string; address?: string };

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

// Même réponse que l'adresse existe ou non (et que la limite soit atteinte ou non) : rien n'est révélé.
const RESET_NOTICE = "Si un compte existe pour cette adresse, un lien vient d’être envoyé.";

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const email = text(form, "email");
  // Supabase ne voit que l'adresse de nos serveurs : le frein par IP et par compte se met ici.
  if ((await tooManyFromIp("signIn", email.toLowerCase())) || (await tooManyFromIp("signInIp"))) {
    return { email, error: message("rate_limited") };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: String(form.get("password") ?? "") });
  if (error) {
    const unconfirmed = error.code === "email_not_confirmed";
    return { email, error: unconfirmed ? "Confirmez d’abord votre adresse : le lien est dans vos e-mails." : "Adresse ou mot de passe incorrect." };
  }
  redirect(safeNext(form.get("next")));
}

// Une cause connue vaut mieux qu'un message unique : l'échec d'envoi (SMTP) est le plus fréquent après un changement de réglages.
function signUpError(error: { code?: string; message?: string; status?: number }) {
  if (error.code === "over_email_send_rate_limit" || error.status === 429) return message("rate_limited");
  if (error.code === "weak_password") return "Ce mot de passe est trop faible. Choisissez-en un plus long ou moins courant.";
  if (error.code === "email_address_invalid") return "Cette adresse e-mail n’est pas valide.";
  if (/sending .*email/i.test(error.message ?? "")) {
    return "L’e-mail de confirmation n’a pas pu partir. Réessayez dans un instant ou appelez-nous.";
  }
  return "Le compte n’a pas pu être créé. Vérifiez l’adresse et le mot de passe.";
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const email = text(form, "email");
  const name = text(form, "full_name");
  const typedPhone = text(form, "phone");
  const address = text(form, "address").slice(0, 300);
  const password = String(form.get("password") ?? "");
  const kept = { email, name, phone: typedPhone, address };
  const phone = formatPhone(typedPhone);
  if (!phone) return { ...kept, error: message("invalid_phone") };
  // Coordonnées présentes seulement si l'adresse a été choisie dans les suggestions.
  const coords = address ? parseCoords(form.get("address_lat"), form.get("address_lon")) : null;
  if (password.length < 8) return { ...kept, error: "Le mot de passe doit faire au moins 8 caractères." };
  if (await tooManyFromIp("signUp")) return { ...kept, error: message("rate_limited") };
  const next = safeNext(form.get("next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: name, phone, address, address_lat: coords?.lat, address_lon: coords?.lon },
      // Le modèle « Confirm signup » ajoute le jeton à cette adresse ({{ .RedirectTo }}) : elle doit figurer dans les Redirect URLs.
      emailRedirectTo: `${siteUrl()}/auth/confirmer?type=email&next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    console.error("[signUp]", error.status, error.code, error.message);
    return { ...kept, error: signUpError(error) };
  }
  if (data.session) redirect(next);
  return { notice: `Un lien de confirmation vient d’être envoyé à ${email}.` };
}

export async function requestPasswordReset(_: AuthState, form: FormData): Promise<AuthState> {
  const email = text(form, "email");
  const byEmail = await tooMany("resetEmail", email.toLowerCase());
  const byIp = !byEmail && (await tooManyFromIp("resetIp"));
  if (byEmail || byIp) {
    // Le visiteur voit la même réponse qu'un envoi réussi : seul ce log distingue un mail bloqué d'un mail parti.
    console.warn("[requestPasswordReset] bloqué par la limite de fréquence :", byEmail ? "même adresse" : "même IP");
    return { notice: RESET_NOTICE };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/auth/callback?next=/nouveau-mot-de-passe` });
  // La réponse reste la même pour le visiteur ; la cause (SMTP, limite d'envoi, adresse refusée) va dans les journaux.
  if (error) console.error("[requestPasswordReset]", error.status, error.code, error.message);
  return { notice: RESET_NOTICE };
}

// Le lien du mail mène à une page avec un bouton : l'ouvrir ne consomme rien, ce qui protège le jeton des
// scanners de messagerie et des réécritures de liens (Brevo). Le jeton n'est vérifié qu'ici, au clic,
// et ne dépend d'aucun cookie : le lien marche depuis n'importe quel appareil ou navigateur
// (une PWA et Safari n'ont pas les mêmes cookies).
export async function confirmEmailLink(form: FormData) {
  const type = emailLinkType(form.get("type"));
  const next = safeNext(form.get("next"), EMAIL_LINKS[type].next);
  const failed = `/connexion?erreur=lien&next=${encodeURIComponent(next)}`;
  if (await tooManyFromIp("callback")) redirect(`/connexion?erreur=rate_limited&next=${encodeURIComponent(next)}`);
  const tokenHash = text(form, "token_hash");
  if (!tokenHash) redirect(failed);
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error("[confirmEmailLink]", type, error.status, error.code, error.message);
    redirect(failed);
  }
  redirect(next);
}

export async function updatePassword(_: AuthState, form: FormData): Promise<AuthState> {
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Le mot de passe doit faire au moins 8 caractères." };
  const { user } = await getSession();
  if (user && (await tooMany("updatePassword", user.id))) return { error: message("rate_limited") };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "Le mot de passe n’a pas été modifié. Redemandez un lien." };
  // Le lien s'ouvre souvent dans Safari alors que la demande venait de l'application installée : on le dit.
  return { notice: "Mot de passe modifié. Si vous utilisez l’application, retournez-y et connectez-vous avec votre nouveau mot de passe." };
}

async function googleEnabled() {
  const { url, key } = supabaseConfig();
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, cache: "no-store" });
    return Boolean((await res.json())?.external?.google);
  } catch {
    return false;
  }
}

export async function signInWithGoogle(form: FormData) {
  const next = safeNext(form.get("next"));
  const back = `/connexion?next=${encodeURIComponent(next)}`;
  if (await tooManyFromIp("google")) redirect(`${back}&erreur=rate_limited`);
  if (!(await googleEnabled())) redirect(`${back}&erreur=google_indisponible`);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`, skipBrowserRedirect: true },
  });
  if (error || !data.url) redirect(`${back}&erreur=google`);
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

// Supprime le compte du client connecté. La base efface ses données personnelles et ses réservations non réglées,
// mais garde les réservations réglées (justificatifs de paiement, dix ans) sur une fiche anonyme ; elle refuse tant
// qu'une réservation est en cours. Rejouable : si la connexion n'a pas pu être supprimée, un nouvel essai reprend là.
export async function deleteAccount(): Promise<{ error: string }> {
  const { supabase, user, profile } = await requireUser("/compte");
  if (profile?.role === "admin") return { error: message("account_admin") };
  if (await tooMany("deleteAccount", user.id)) return { error: message("rate_limited") };
  const db = adminClient();
  if (!db) return { error: message("server_key_missing") };

  const { data: photos, error } = await db.rpc("erase_account", { p_user: user.id });
  if (error) {
    if (error.message !== "booking_in_progress") console.error("[deleteAccount]", error.code, error.message);
    return { error: message(error.message === "booking_in_progress" ? "account_blocked" : "account_not_deleted") };
  }
  // Les photos des demandes supprimées ; en cas d'échec, le rappel quotidien retire les fichiers orphelins.
  if (Array.isArray(photos) && photos.length > 0) {
    const removed = await db.storage.from("prestations").remove(photos);
    if (removed.error) console.error("[deleteAccount] photos", removed.error.message);
  }
  const deleted = await db.auth.admin.deleteUser(user.id);
  if (deleted.error) {
    console.error("[deleteAccount] connexion", deleted.error.status, deleted.error.code, deleted.error.message);
    return { error: message("account_not_deleted") };
  }
  // La session n'existe plus côté serveur : on ne fait que vider les cookies.
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  redirect("/connexion?compte=supprime");
}
