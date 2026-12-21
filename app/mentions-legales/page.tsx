import type { Metadata } from "next";
import LegalPage, { Fact } from "@/components/app/LegalPage";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Mentions légales",
  description: "Éditeur, hébergeur et informations légales du site Click Location 971.",
  alternates: { canonical: "/mentions-legales" },
};

export default function Page() {
  return (
    <LegalPage title="Mentions légales">
      <h2>Éditeur du site</h2>
      <ul>
        <Fact label="Nom commercial" value={LEGAL.brand} />
        <Fact label="Exploitant" value={LEGAL.owner} />
        <Fact label="Statut" value={LEGAL.status} />
        <Fact label="SIRET" value={LEGAL.siret} />
        <Fact label="TVA" value={LEGAL.vat} />
        <Fact label="Adresse" value={LEGAL.address} />
        <Fact label="Téléphone" value={LEGAL.phone} />
        <Fact label="E-mail" value={LEGAL.email} />
        <Fact label="Directeur de la publication" value={LEGAL.director} />
      </ul>

      <h2>Hébergement</h2>
      <p>Le site est hébergé par {LEGAL.host}. Les données de l’application sont stockées chez Supabase.</p>

      <h2>Paiement en ligne</h2>
      <p>
        Les paiements par carte sont traités par Stripe. {LEGAL.brand} ne reçoit ni ne conserve les numéros de carte.
      </p>

      <h2>Propriété intellectuelle</h2>
      <p>
        Les textes, logos et photographies du site appartiennent à {LEGAL.brand} ou sont utilisés avec l’accord de leurs
        titulaires. Toute reproduction sans autorisation est interdite.
      </p>

      <h2>Responsabilité</h2>
      <p>
        Nous faisons au mieux pour que les informations du site (tarifs, disponibilités, horaires) soient exactes. En cas
        de doute, appelez-nous : la confirmation de votre réservation fait foi.
      </p>
    </LegalPage>
  );
}
