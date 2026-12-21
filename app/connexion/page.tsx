import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/components/app/Shell";
import AuthForm from "@/components/app/AuthForm";
import Submit from "@/components/app/Submit";
import { signInWithGoogle } from "@/app/actions/auth";
import { getSession } from "@/lib/auth";
import { message } from "@/lib/errors";
import { safeNext } from "@/lib/redirect";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";

export const metadata: Metadata = { title: "Connexion", robots: { index: false } };

const ERRORS: Record<string, string> = {
  google_indisponible: "La connexion Google n’est pas encore activée. Utilisez votre adresse e-mail.",
  google: "La connexion Google n’a pas abouti. Réessayez.",
  rate_limited: message("rate_limited"),
  lien: "Ce lien a expiré ou a déjà servi. Connectez-vous ou redemandez un lien.",
};

type Search = Promise<{ mode?: string; next?: string; erreur?: string; compte?: string }>;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const { mode: raw, next: rawNext, erreur, compte } = await searchParams;
  const mode = raw === "inscription" || raw === "oubli" ? raw : "connexion";
  const next = safeNext(rawNext);
  if ((await getSession()).user) redirect(next);
  const to = (m: string) => `/connexion?mode=${m}&next=${encodeURIComponent(next)}`;

  return (
    <Shell>
      <div className="auth">
        <h1>{mode === "inscription" ? "Créer un compte" : mode === "oubli" ? "Mot de passe oublié" : "Connexion"}</h1>
        {compte === "supprime" && <Alert tone="success">Votre compte a été supprimé. Merci d’avoir fait confiance à Click Location 971.</Alert>}
        {erreur && ERRORS[erreur] && <Alert tone="error">{ERRORS[erreur]}</Alert>}

        {mode !== "oubli" && (
          <>
            <form action={signInWithGoogle}>
              <input type="hidden" name="next" value={next} />
              <Submit className="btn btn--secondary btn--block">
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                  <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62Z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.8.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
                  <path fill="#FBBC05" d="M3.96 10.71a5.4 5.4 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z" />
                  <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
                </svg>
                Continuer avec Google
              </Submit>
            </form>
            <p className="auth__or"><span>ou</span></p>
          </>
        )}

        <AuthForm key={mode} mode={mode} next={next} />

        <p className="auth__links">
          {mode === "connexion" ? (
            <>
              <Link href={to("inscription")}>Créer un compte<LinkLoader /></Link>
              <Link href={to("oubli")}>Mot de passe oublié<LinkLoader /></Link>
            </>
          ) : (
            <Link href={to("connexion")}>J’ai déjà un compte<LinkLoader /></Link>
          )}
        </p>
      </div>
    </Shell>
  );
}
