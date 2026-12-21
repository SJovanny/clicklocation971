import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/app/Shell";
import AdminNav from "@/components/app/AdminNav";
import NewClientForm from "@/components/app/NewClientForm";
import LinkLoader from "@/components/app/LinkLoader";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Nouveau client", robots: { index: false } };

export default async function Page() {
  await requireAdmin();
  return (
    <Shell wide>
      <p><Link href="/admin/clients">Tous les clients<LinkLoader /></Link></p>
      <h1>Nouveau client</h1>
      <AdminNav />
      <p>Pour un client sans ordinateur ni smartphone : vous créez sa fiche, puis vous réservez en son nom. Ses codes promo et ses points de fidélité lui restent acquis.</p>
      <NewClientForm />
    </Shell>
  );
}
