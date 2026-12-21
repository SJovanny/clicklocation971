import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/redirect";
import { tooManyFromIp } from "@/lib/ratelimit";

// Retour de Google (code) et des liens envoyés par e-mail (code ou token_hash).
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNext(params.get("next"));
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  if (await tooManyFromIp("callback")) {
    return NextResponse.redirect(new URL(`/connexion?erreur=rate_limited&next=${encodeURIComponent(next)}`, request.url));
  }
  const supabase = await createClient();
  let ok = false;
  let failure: { status?: number; code?: string; message?: string } | null = null;
  if (code) failure = (await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash) {
    const type = (params.get("type") ?? "email") as EmailOtpType;
    failure = (await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  } else {
    failure = { message: "ni code ni token_hash dans le lien" };
  }
  ok = !failure;
  // Le visiteur voit un message unique ; la vraie cause (verifier PKCE absent, lien déjà consommé…) va dans les journaux.
  if (failure) console.error("[auth/callback]", failure.status, failure.code, failure.message);
  const target = ok ? next : `/connexion?erreur=lien&next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(new URL(target, request.url));
}
