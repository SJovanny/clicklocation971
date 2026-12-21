import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/app/Shell";
import Submit from "@/components/app/Submit";
import { confirmEmailLink } from "@/app/actions/auth";
import { EMAIL_LINKS, emailLinkType } from "@/lib/email-link";
import { safeNext } from "@/lib/redirect";

export const metadata: Metadata = { title: "Confirmation", robots: { index: false } };

type Search = Promise<{ token_hash?: string; type?: string; next?: string }>;

// Page d'arrivée des liens envoyés par e-mail (mot de passe oublié, confirmation d'inscription).
// L'ouvrir ne fait rien : le jeton n'est utilisé qu'au clic.
export default async function Page({ searchParams }: { searchParams: Search }) {
  const { token_hash: tokenHash, type: rawType, next } = await searchParams;
  const type = emailLinkType(rawType);
  const copy = EMAIL_LINKS[type];
  return (
    <Shell>
      <div className="auth">
        <h1>{copy.title}</h1>
        {tokenHash ? (
          <form action={confirmEmailLink} className="aform">
            <input type="hidden" name="token_hash" value={tokenHash} />
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="next" value={safeNext(next, copy.next)} />
            <p>{copy.text}</p>
            <Submit className="btn btn--primary btn--block">{copy.button}</Submit>
          </form>
        ) : (
          <p className="auth__links">
            <Link href="/connexion">Ce lien est incomplet : redemandez-en un depuis la page de connexion.</Link>
          </p>
        )}
      </div>
    </Shell>
  );
}
