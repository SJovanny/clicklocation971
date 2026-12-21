import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./config";

// Clé secrète : contourne RLS. Uniquement pour le webhook Stripe, les notifications et le rappel quotidien.
export function adminClient() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  return createClient(supabaseConfig().url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
