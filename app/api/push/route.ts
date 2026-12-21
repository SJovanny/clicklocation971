import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { tooMany } from "@/lib/ratelimit";
import { adminClient } from "@/lib/supabase/admin";

// Seuls les services de notification des navigateurs sont acceptés : le serveur n'appelle aucune autre adresse.
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
const KEY = /^[A-Za-z0-9_-]+={0,2}$/;
// Chaque notification est envoyée à tous les appareils du compte : on en limite le nombre.
const MAX_DEVICES = 10;
const refused = (error: string, status: number) => NextResponse.json({ error }, { status });

function isPushUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

async function context(request: Request) {
  // Même origine uniquement.
  const origin = request.headers.get("origin");
  // Une origine illisible (« null » d'une page isolée) est refusée comme une autre origine.
  if (origin && URL.parse(origin)?.host !== request.headers.get("host")) return null;
  const { user } = await getSession();
  const db = adminClient();
  const body = await request.json().catch(() => null);
  return user && db && body && isPushUrl(body.endpoint) ? { user, db, body } : null;
}

export async function POST(request: Request) {
  const ctx = await context(request);
  if (!ctx) return refused("Refusé", 400);
  if (await tooMany("push", ctx.user.id)) return refused("Trop de demandes", 429);
  const { endpoint, keys } = ctx.body;
  if (!KEY.test(keys?.p256dh ?? "") || !KEY.test(keys?.auth ?? "")) return refused("Refusé", 400);
  const { data: mine, error: countError } = await ctx.db.from("push_subscriptions").select("endpoint").eq("user_id", ctx.user.id);
  if (countError) return refused("Échec", 500);
  if (mine.length >= MAX_DEVICES && !mine.some((s) => s.endpoint === endpoint)) return refused("Trop d’appareils enregistrés", 400);
  const { error } = await ctx.db
    .from("push_subscriptions")
    .upsert({ user_id: ctx.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "endpoint" });
  return error ? refused("Échec", 500) : NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const ctx = await context(request);
  if (!ctx) return refused("Refusé", 400);
  if (await tooMany("push", ctx.user.id)) return refused("Trop de demandes", 429);
  await ctx.db.from("push_subscriptions").delete().eq("endpoint", ctx.body.endpoint).eq("user_id", ctx.user.id);
  return NextResponse.json({ ok: true });
}
