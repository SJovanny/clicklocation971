/* eslint-disable @next/next/no-img-element */
import { SheetButton } from "@/components/app/Sheet";
import { euros } from "@/lib/format";

/** Pastille « Voir la description » d'un choix de la réservation, et la fiche qu'elle ouvre. */
export default function ProductInfo({ name, price_cents, image, children }: {
  name: string; price_cents: number; image: string | null; children: React.ReactNode;
}) {
  return (
    <SheetButton
      title={name}
      className="choice__info"
      label={
        <>
          <span className="choice__i" aria-hidden="true">i</span>
          Voir la description
          <span className="sr-only"> de {name}</span>
          <span aria-hidden="true">›</span>
        </>
      }
    >
      {image && <img className="rate__img" src={image} alt="" />}
      <p className="total"><span>Prix à la journée</span><strong>{euros(price_cents)}</strong></p>
      {children}
    </SheetButton>
  );
}
