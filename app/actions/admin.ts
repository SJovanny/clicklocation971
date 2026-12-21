"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { releaseAlerts } from "@/lib/alerts";
import { requireAdmin } from "@/lib/auth";
import { day, euros, title, todayLocal } from "@/lib/format";
import { purgePhotos } from "@/lib/photos";
import { notifyUser } from "@/lib/push";
import { tooMany } from "@/lib/ratelimit";
import { safeNext, withParam } from "@/lib/redirect";
import { closeCheckout, markRefunded, refundCard } from "@/lib/stripe";
import { adminClient } from "@/lib/supabase/admin";
import type { Booking } from "@/lib/types";
import { DESCRIPTION_MAX } from "@/lib/products";
import { productImage } from "@/lib/product-image";

const NEWS: Record<string, string> = {
  quote: "Votre devis est prêt : à accepter",
  confirm: "Réservation confirmée",
  complete: "Merci, c’est terminé",
  cancel: "Réservation annulée",
};

const cents = (value: FormDataEntryValue | null) => {
  const amount = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
};

export async function updateBooking(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(form.get("id"));
  const action = String(form.get("action"));
  const back = safeNext(form.get("back"), "/admin/reservations");
  const { error } = await supabase.rpc("admin_update_booking", {
    p_booking: id,
    p_action: action,
    p_total_cents: action === "quote" ? cents(form.get("amount")) : null,
    p_details: action === "quote" ? String(form.get("details") ?? "").replace(/\s+/g, " ").trim().slice(0, 250) || null : null,
  });
  if (error) redirect(withParam(back, "erreur", error.message));

  // Un devis modifié, une annulation ou un encaissement ferment la page de paiement encore ouverte.
  if (action === "cancel" || action === "cash_paid" || action === "quote") {
    const { data } = await supabase.from("bookings").select("stripe_session_id").eq("id", id).maybeSingle();
    await closeCheckout(data?.stripe_session_id);
  }

  if (NEWS[action]) {
    const { data: b } = await supabase.from("bookings").select("*").eq("id", id).maybeSingle<Booking>();
    if (b) {
      // Une location annulée libère une machine pour ceux qui attendaient.
      if (action === "cancel" && b.kind === "rental") after(releaseAlerts);
      // Prestation terminée : les photos ne servent plus, on les efface du stockage (le rappel quotidien rattrape un échec).
      if (action === "complete" && b.kind === "service") {
        const db = adminClient();
        if (db) after(() => purgePhotos(db, [b]));
      }
      after(() =>
        notifyUser(b.user_id, {
          title: NEWS[action],
          body: `${title(b)} · ${day(b.date)}${action === "quote" ? ` · ${euros(b.total_cents)}` : ""}`,
          url: "/compte",
          tag: `booking-${b.id}`,
        }),
      );
    }
  }
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", action));
}

// Rembourse une réservation payée. Carte : remboursement total chez Stripe. Espèces : l'admin a rendu l'argent.
// L'annulation reste une action à part : on peut rembourser sans annuler, et l'inverse.
export async function refundBooking(form: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(form.get("id"));
  const back = safeNext(form.get("back"), "/admin/reservations");
  const fail = (code: string): never => redirect(withParam(back, "erreur", code));
  if (await tooMany("refund", user.id)) return fail("rate_limited");

  const { data: b } = await supabase.from("bookings").select("*").eq("id", id).maybeSingle<Booking>();
  if (!b) return fail("not_found");
  if (b.payment_status !== "paid") return fail("not_refundable");

  // Les réservations ne se modifient que par la clé serveur (ou les fonctions de la base).
  const db = adminClient();
  if (!db) return fail("server_key_missing");

  const byCard = b.payment_method === "card";
  if (byCard && !(b.stripe_payment_intent && (await refundCard(b.stripe_payment_intent, b.id)))) return fail("refund_failed");

  let recorded: boolean;
  try {
    recorded = await markRefunded(db, { id });
  } catch (error) {
    console.error("Remboursement non enregistré", id, error instanceof Error ? error.message : error);
    // Pour une carte, l'argent est déjà rendu : le webhook rattrapera, ou un nouvel essai ne rembourse pas deux fois.
    return fail(byCard ? "refund_unrecorded" : "refund_failed");
  }
  // Déjà enregistrée par un autre clic ou par le webhook : rien à refaire, ni à notifier une seconde fois.
  if (!recorded) return fail("already_refunded");

  after(() =>
    notifyUser(b.user_id, {
      title: "Remboursement effectué",
      body: `${title(b)} · ${day(b.date)} · ${euros(b.total_cents)}`,
      url: "/compte",
      tag: `booking-${b.id}`,
    }),
  );
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", "refund"));
}

// La cloche a été ouverte : tout ce qu'elle contenait est lu. La date de lecture est propre à chaque administrateur.
export async function markNotificationsSeen() {
  const { user } = await requireAdmin();
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("profiles").update({ notifications_seen_at: new Date().toISOString() }).eq("id", user.id);
  if (error) console.error("Cloche non marquée lue", error.message);
  revalidatePath("/admin", "layout");
}

// Le journal de la cloche est commun à tous les administrateurs. Seule la clé serveur peut y écrire.
export async function deleteNotification(form: FormData) {
  await requireAdmin();
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("admin_notifications").delete().eq("id", String(form.get("id")));
  if (error) console.error("Notification non supprimée", error.message);
  revalidatePath("/admin", "layout");
}

// « Tout supprimer » : jusqu'à la plus récente affichée, pour ne pas effacer une arrivée que personne n'a vue.
export async function clearNotifications(form: FormData) {
  await requireAdmin();
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("admin_notifications").delete().lte("created_at", String(form.get("until")));
  if (error) console.error("Notifications non supprimées", error.message);
  revalidatePath("/admin", "layout");
}

// La description n'est écrite que si elle a changé : enregistrer un prix ne fige pas le texte d'origine.
async function saveDescription(supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"], table: "machines" | "options", form: FormData) {
  const read = (key: string) => String(form.get(key) ?? "").replace(/\r\n/g, "\n").trim();
  const text = read("description");
  if (text === read("description_initiale")) return null;
  const { error } = await supabase.from(table).update({ description: text.slice(0, DESCRIPTION_MAX) || null }).eq("id", String(form.get("id")));
  if (error) console.error("Description non enregistrée", table, error.message);
  return error;
}

export async function updateMachine(form: FormData) {
  const { supabase } = await requireAdmin();
  const price = cents(form.get("price"));
  const stock = Number(form.get("stock"));
  if (price === null || !Number.isInteger(stock) || stock < 0) redirect("/admin/tarifs?erreur=1");
  const { error } = await supabase
    .from("machines")
    .update({ price_cents: price, stock, active: form.get("active") === "on" })
    .eq("id", String(form.get("id")));
  if (!error) after(releaseAlerts);
  const failed = error ? null : await saveDescription(supabase, "machines", form);
  revalidatePath("/admin", "layout");
  redirect(error ? "/admin/tarifs?erreur=1" : failed ? "/admin/tarifs?erreur=description" : "/admin/tarifs?ok=1");
}

export async function updateOption(form: FormData) {
  const { supabase } = await requireAdmin();
  const price = cents(form.get("price"));
  const stock = Number(form.get("stock"));
  if (price === null || !Number.isInteger(stock) || stock < 0) redirect("/admin/tarifs?erreur=1");
  const { error } = await supabase
    .from("options")
    // « standalone » n'est envoyé que si la case était affichée, donc si la colonne existe.
    .update({ price_cents: price, stock, active: form.get("active") === "on", ...(form.has("standalone_initiale") && { standalone: form.get("standalone") === "on" }) })
    .eq("id", String(form.get("id")));
  const failed = error ? null : await saveDescription(supabase, "options", form);
  revalidatePath("/admin", "layout");
  revalidatePath("/reserver");
  revalidatePath("/");
  redirect(error ? "/admin/tarifs?erreur=1" : failed ? "/admin/tarifs?erreur=description" : "/admin/tarifs?ok=1");
}

// ---------------------------------------------------------------- disponibilités
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AVAILABILITY = "/admin/disponibilites";

// Redirige vers la page de disponibilités en gardant le mois et le jour affichés.
const backTo = (form: FormData, flag: "ok" | "erreur") => {
  const params = new URLSearchParams();
  for (const key of ["mois", "jour"]) {
    const value = String(form.get(key) ?? "");
    if (/^\d{4}-\d{2}(-\d{2})?$/.test(value)) params.set(key, value);
  }
  params.set(flag, "1");
  return `${AVAILABILITY}?${params}`;
};

// Stock d'une machine ou d'une option, sans toucher au prix. À 0, plus aucune réservation n'est possible.
export async function setStock(form: FormData) {
  const { supabase } = await requireAdmin();
  const table = form.get("kind") === "option" ? "options" : "machines";
  const stock = Number(form.get("stock"));
  if (!Number.isInteger(stock) || stock < 0 || stock > 99) redirect(backTo(form, "erreur"));
  const { error } = await supabase.from(table).update({ stock }).eq("id", String(form.get("id")));
  if (!error && table === "machines") after(releaseAlerts);
  revalidatePath("/admin", "layout");
  redirect(backTo(form, error ? "erreur" : "ok"));
}

type Scope = "all" | "machine" | "option";
const scopeOf = (value: FormDataEntryValue | null): Scope => (value === "machine" || value === "option" ? value : "all");

// Ferme ou rouvre un jour : tout l'atelier, ou une machine, ou une option.
export async function toggleBlock(form: FormData) {
  const { supabase } = await requireAdmin();
  const date = String(form.get("date"));
  const scope = scopeOf(form.get("scope"));
  const item = scope === "all" ? "" : String(form.get("item"));
  if (!DATE.test(date) || (scope !== "all" && !item)) redirect(backTo(form, "erreur"));
  const reason = String(form.get("reason") ?? "").trim().slice(0, 120) || null;
  const block = form.get("op") === "block";
  const { error } = block
    ? await supabase.from("day_blocks").upsert({ date, scope, item_id: item, reason }, { onConflict: "date,scope,item_id", ignoreDuplicates: true })
    : await supabase.from("day_blocks").delete().eq("date", date).eq("scope", scope).eq("item_id", item);
  if (!error && !block) after(releaseAlerts);
  revalidatePath("/admin", "layout");
  redirect(backTo(form, error ? "erreur" : "ok"));
}

// Ferme ou rouvre tout l'atelier sur une période (vacances, jours fériés).
export async function blockRange(form: FormData) {
  const { supabase } = await requireAdmin();
  const today = todayLocal();
  const from = String(form.get("from"));
  const to = String(form.get("to") || from);
  if (!DATE.test(from) || !DATE.test(to) || to < from || to < today) redirect(backTo(form, "erreur"));
  const first = from < today ? today : from;
  const days: string[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && days.length < 200; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  const reason = String(form.get("reason") ?? "").trim().slice(0, 120) || null;
  const block = form.get("op") === "block";
  const { error } = block
    ? await supabase.from("day_blocks").upsert(days.map((date) => ({ date, scope: "all", item_id: "", reason })), { onConflict: "date,scope,item_id", ignoreDuplicates: true })
    : await supabase.from("day_blocks").delete().eq("scope", "all").gte("date", first).lte("date", days[days.length - 1]);
  if (!error && !block) after(releaseAlerts);
  revalidatePath("/admin", "layout");
  redirect(backTo(form, error ? "erreur" : "ok"));
}

// ---------------------------------------------------------------- nouveaux produits
const slug = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export async function createProduct(form: FormData) {
  const { supabase } = await requireAdmin();
  const table = form.get("kind") === "option" ? "options" : "machines";
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const price = cents(form.get("price"));
  const stock = Number(form.get("stock"));
  const base = slug(name);
  if (!name || !base || price === null || !Number.isInteger(stock) || stock < 0) redirect("/admin/tarifs?erreur=1");

  const { data: last } = await supabase.from(table).select("position").order("position", { ascending: false }).limit(1);
  const position = (last?.[0]?.position ?? 0) + 1;
  // Si l'identifiant existe déjà, on ajoute un suffixe plutôt que d'écraser quoi que ce soit.
  const id = (await supabase.from(table).select("id").eq("id", base).maybeSingle()).data ? `${base}-${Date.now().toString(36)}` : base;
  const description = String(form.get("description") ?? "").trim().slice(0, DESCRIPTION_MAX);
  const { error } = await supabase
    .from(table)
    .insert({ id, name, price_cents: price, stock, active: form.get("active") === "on", position, image: productImage(form.get("image")), ...(description && { description }), ...(table === "options" && form.get("standalone") === "on" && { standalone: true }) });
  revalidatePath("/admin", "layout");
  revalidatePath("/reserver");
  redirect(error ? "/admin/tarifs?erreur=1" : "/admin/tarifs?ok=1");
}

// Remplace la photo d'un produit existant. Renvoie le message à afficher en cas de refus.
export async function changeProductPhoto(kind: "machine" | "option", id: string, url: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  const image = productImage(url);
  const table = kind === "option" ? "options" : "machines";
  const refused = { error: "La photo n’a pas pu être enregistrée." };
  if (!image) return refused;
  const { error, count } = await supabase.from(table).update({ image }, { count: "exact" }).eq("id", String(id));
  if (error || !count) {
    console.error("Photo non enregistrée", table, id, error?.message);
    return refused;
  }
  revalidatePath("/admin", "layout");
  revalidatePath("/reserver");
  revalidatePath("/");
  return {};
}

// Supprime une machine ou une option. Une machine déjà réservée est refusée par la base : il faut la désactiver.
export async function deleteProduct(form: FormData) {
  const { supabase } = await requireAdmin();
  const table = form.get("kind") === "option" ? "options" : "machines";
  const { error, count } = await supabase.from(table).delete({ count: "exact" }).eq("id", String(form.get("id")));
  revalidatePath("/admin", "layout");
  revalidatePath("/reserver");
  revalidatePath("/");
  if (error?.code === "23503") redirect("/admin/tarifs?erreur=lie");
  redirect(error || !count ? "/admin/tarifs?erreur=1" : "/admin/tarifs?ok=supprime");
}
