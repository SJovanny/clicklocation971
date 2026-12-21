import type { Metadata } from "next";
import LegalPage from "@/components/app/LegalPage";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Confidentialité",
  description: "Les données que Click Location 971 collecte pour vos réservations, pourquoi, combien de temps, et comment exercer vos droits.",
  alternates: { canonical: "/confidentialite" },
};

export default function Page() {
  const contact = LEGAL.email ? `à ${LEGAL.email}` : `par téléphone au ${LEGAL.phone}`;
  return (
    <LegalPage title="Politique de confidentialité">
      <p>
        {LEGAL.brand} est responsable des données collectées sur ce site. Nous n’en demandons que le strict nécessaire
        pour gérer vos réservations.
      </p>

      <h2>Ce que nous collectons</h2>
      <ul>
        <li><b>Votre compte</b> : nom, adresse e-mail, téléphone, adresse postale si vous l’indiquez (avec sa position géographique), et mot de passe (conservé chiffré par notre prestataire, jamais lisible). Si vous vous connectez avec Google, nous recevons votre nom et votre e-mail.</li>
        <li><b>Vos réservations</b> : machine ou prestation, date, téléphone, adresse d’intervention pour un nettoyage à domicile, montant et moyen de paiement.</li>
        <li><b>Les notifications</b> : si vous les activez, l’identifiant technique de votre appareil pour vous envoyer des notifications (réservation confirmée, machine de nouveau disponible).</li>
      </ul>

      <h2>Pourquoi, et sur quelle base</h2>
      <ul>
        <li>Exécuter votre réservation, la payer, la rembourser et vous contacter à son sujet : c’est l’exécution du contrat.</li>
        <li>Vous prévenir quand une machine revient en stock ou vous envoyer des rappels : c’est votre consentement, retiré quand vous le souhaitez.</li>
        <li>Respecter nos obligations comptables : les justificatifs de paiement sont conservés dix ans.</li>
      </ul>

      <h2>Qui y a accès</h2>
      <p>Nous ne vendons pas vos données. Elles sont traitées par nos prestataires, uniquement pour faire fonctionner le service :</p>
      <ul>
        <li>Supabase : base de données et connexion.</li>
        <li>Vercel : hébergement du site.</li>
        <li>Stripe : paiement par carte. Vos numéros de carte ne passent jamais par nos serveurs.</li>
        <li>Géoplateforme (IGN, service public) : propose les adresses pendant la saisie. Elle reçoit le texte tapé dans le champ « Adresse ».</li>
        <li>Google : seulement si vous choisissez de vous connecter avec Google.</li>
      </ul>
      <p>Certains de ces prestataires sont situés hors de l’Union européenne.</p>

      <h2>Combien de temps</h2>
      <p>
        Les données de votre compte et de vos réservations sont conservées tant que votre compte existe, puis supprimées,
        sauf ce que la loi nous oblige à garder (justificatifs de paiement).
      </p>

      <h2>Cookies</h2>
      <p>
        Le site n’utilise que des cookies nécessaires : celui qui vous garde connecté. Nous n’avons ni publicité ni outil
        de suivi, donc aucun bandeau à valider.
      </p>

      <h2>Vos droits</h2>
      <p>
        Vous pouvez accéder à vos données, les corriger, demander leur suppression, vous opposer à leur usage ou les
        récupérer. Vous pouvez supprimer votre compte vous-même depuis la page « Mon compte ». Pour tout le reste, écrivez-nous {contact}. Vous pouvez aussi saisir la CNIL (cnil.fr) si vous estimez que vos droits ne
        sont pas respectés.
      </p>
    </LegalPage>
  );
}
