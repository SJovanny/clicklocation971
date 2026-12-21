/* eslint-disable @next/next/no-img-element */
/** Le cercle du logo et le nom, en tête de la vitrine et de l'application. */
export default function Brand({ href }: { href: string }) {
  return (
    <a className="brand" href={href}>
      <img src="/logo.png" alt="" width={56} height={56} />
      Click Location 971
    </a>
  );
}
