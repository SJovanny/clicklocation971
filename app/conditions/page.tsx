import type { Metadata } from "next";
import Link from "next/link";
import LegalPage from "@/components/app/LegalPage";
import { HOURS } from "@/lib/data";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Conditions de réservation",
  description: "Location à la journée, nettoyage à domicile, paiement, annulation et remboursement chez Click Location 971.",
  alternates: { canonical: "/conditions" },
};

export default function Page() {
  return (
    <LegalPage title="Conditions de réservation">
      <h2>1. Objet</h2>
      <p>
        Ces conditions s’appliquent aux réservations faites sur ce site auprès de {LEGAL.brand} : la location de
        matériel à la journée et le nettoyage de textiles à domicile. Réserver suppose de les avoir lues et
        acceptées.
      </p>

      <h2>2. Location de machines</h2>
      <ul>
        <li>La machine se retire la veille du jour loué, de {HOURS.pickup}, au point de retrait choisi à la réservation. Elle se rend le jour loué, avant {HOURS.back}. La soirée de la veille n’est pas facturée.</li>
        <li>Les prix sont ceux affichés au moment de la réservation, en euros. Les options choisies sont comprises dans le total.</li>
        <li>Le stock est limité : une machine est réservée pour vous une fois la réservation confirmée, ou pendant 35 minutes le temps du paiement par carte.</li>
        <li>Vous utilisez la machine selon sa notice et vous la rendez complète le jour convenu. Une machine non rendue reste indisponible pour les autres clients.</li>
      </ul>

      <h2>3. Nettoyage à domicile</h2>
      <p>
        Vous décrivez ce qu’il y a à nettoyer, l’adresse, et vous joignez une à trois photos. Nous vous envoyons un devis : la prestation n’est confirmée
        qu’une fois ce devis accepté et la réservation validée. Le résultat dépend de l’état du textile (taches anciennes,
        matières fragiles).
      </p>

      <h2>4. Paiement</h2>
      <p>
        Vous payez par carte en ligne (via Stripe) ou sur place. Une réservation payée sur place est confirmée par nos
        soins ; une réservation payée par carte est confirmée au paiement. Le règlement sur place se fait le
        jour de la récupération ou de la prestation.
      </p>

      <h2>5. Annulation et remboursement</h2>
      <ul>
        <li>Vous annulez en ligne, depuis <Link href="/compte">votre compte</Link>, tant que rien n’a été payé.</li>
        <li>Une fois payée, une réservation s’annule en nous appelant au {LEGAL.phone}. Si l’annulation est acceptée, le remboursement est fait par le même moyen que le paiement : sur la carte, ou sur place. Le délai pour le voir sur votre relevé dépend de votre banque.</li>
        <li>Si nous devons annuler (panne, fermeture, indisponibilité), vous êtes remboursé intégralement ou vous choisissez une autre date.</li>
      </ul>

      <h2>6. Droit de rétractation</h2>
      <p>
        Le Code de la consommation prévoit un droit de rétractation pour les achats à distance, avec des exceptions,
        notamment pour une prestation fixée à une date précise ou déjà exécutée à votre demande. Pour savoir ce qui
        s’applique à votre réservation, contactez-nous avant la date prévue : nous cherchons toujours une solution.
      </p>

      <h2>7. Réclamations et médiation</h2>
      <p>
        Pour toute réclamation, écrivez-nous ou appelez-nous : {LEGAL.phone}
        {LEGAL.email ? `, ${LEGAL.email}` : ""}. Si le désaccord persiste, vous pouvez saisir gratuitement un médiateur de
        la consommation{LEGAL.mediator ? ` : ${LEGAL.mediator}` : ""}.
      </p>

      <h2>8. Données personnelles</h2>
      <p>
        L’usage de vos données est expliqué dans la <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>

      <h2>9. Droit applicable</h2>
      <p>Ces conditions sont soumises au droit français.</p>
    </LegalPage>
  );
}
