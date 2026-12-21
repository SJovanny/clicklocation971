import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { supabase, user: null, profile: null };
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", data.user.id).maybeSingle<Profile>();
  return { supabase, user: data.user, profile };
});

export async function requireUser(next: string) {
  const session = await getSession();
  if (!session.user) redirect(`/connexion?next=${encodeURIComponent(next)}`);
  return { ...session, user: session.user };
}

export async function requireAdmin() {
  const session = await requireUser("/admin");
  if (session.profile?.role !== "admin") redirect("/compte");
  return session;
}
