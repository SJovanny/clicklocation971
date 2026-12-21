import Shell from "@/components/app/Shell";

/** Page de texte légal : titre puis sections. */
export default function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Shell>
      <article className="legal">
        <h1>{title}</h1>
        {children}
      </article>
    </Shell>
  );
}

/** Une ligne « libellé : valeur », omise si la valeur est vide. */
export function Fact({ label, value }: { label: string; value: string }) {
  return value ? (
    <li>
      <b>{label} :</b> {value}
    </li>
  ) : null;
}
