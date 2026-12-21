import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { unreadCount } from "@/lib/push";
import { adminClient } from "@/lib/supabase/admin";

// Nombre de non lus de la cloche, pour la pastille d'un administrateur. Rien pour les autres comptes.
export async function GET() {
  const { user, profile } = await getSession();
  const db = adminClient();
  if (!user || !db || profile?.role !== "admin") return NextResponse.json({});
  return NextResponse.json({ count: await unreadCount(db, profile.notifications_seen_at) });
}
