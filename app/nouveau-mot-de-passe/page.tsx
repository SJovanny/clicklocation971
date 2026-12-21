import type { Metadata } from "next";
import Shell from "@/components/app/Shell";
import AuthForm from "@/components/app/AuthForm";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Nouveau mot de passe", robots: { index: false } };

export default async function Page() {
  await requireUser("/nouveau-mot-de-passe");
  return (
    <Shell>
      <div className="auth">
        <h1>Nouveau mot de passe</h1>
        <AuthForm mode="nouveau" />
      </div>
    </Shell>
  );
}
