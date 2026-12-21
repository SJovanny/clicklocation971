import "server-only";
import { sendNotification } from "web-push";
import { BELL_KEPT } from "@/lib/badge";
import { adminClient } from "@/lib/supabase/admin";

export type Push = { title: string; body: string; url: string; tag: string };

function keys() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

// Envoi au mieux : une notification qui échoue ne doit jamais faire échouer une réservation ou un paiement.
async function send(userIds: string[], payload: Push & { count?: number }) {
  const vapid = keys();
  const db = adminClient();
  if (!vapid || !db || userIds.length === 0) return;
  try {
    const { data } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", userIds);
    const gone: string[] = [];
    await Promise.all(
      (data ?? []).map(async (s) => {
        try {
          await sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(payload),
            { vapidDetails: vapid, TTL: 12 * 3600, urgency: "high", timeout: 10_000 },
          );
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.push(s.id);
          else console.error("Notification non envoyée", status);
        }
      }),
    );
    if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
  } catch (error) {
    console.error("Notifications indisponibles", error instanceof Error ? error.message : error);
  }
}

export async function notifyUser(userId: string, payload: Push) {
  const db = adminClient();
  if (!db) return;
  // Un administrateur prévenu pour son propre compte garde sur son icône le nombre de sa cloche.
  const { data } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
  await send([userId], data?.role === "admin" ? { ...payload, count: await unreadCount(db, data.notifications_seen_at) } : payload);
}

// Journal de la cloche d'administration : écrit même quand les notifications du téléphone ne sont pas activées.
async function record(payload: Push) {
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("admin_notifications").insert({ title: payload.title, body: payload.body, url: payload.url });
  if (error) console.error("Cloche non alimentée", error.message);
}

// Nombre affiché sur l'icône de l'application : les non lus de la cloche, propres à chaque administrateur.
export async function unreadCount(db: NonNullable<ReturnType<typeof adminClient>>, seen?: string) {
  if (!seen) return undefined;
  const { count } = await db.from("admin_notifications").select("id", { count: "exact", head: true }).gt("created_at", seen);
  return typeof count === "number" ? Math.min(count, BELL_KEPT) : undefined;
}

export async function notifyAdmins(payload: Push) {
  const db = adminClient();
  if (!db) return;
  await record(payload);
  // « * » : l'envoi continue même si la colonne de lecture de la cloche n'existe pas encore.
  const { data } = await db.from("profiles").select("*").eq("role", "admin");
  await Promise.all((data ?? []).map(async (p) => send([p.id], { ...payload, count: await unreadCount(db, p.notifications_seen_at) })));
}
