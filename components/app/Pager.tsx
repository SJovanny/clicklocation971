import Link from "next/link";
import LinkLoader from "@/components/app/LinkLoader";

// Précédent / Suivant. `href(p)` construit l'adresse de la page p (filtres conservés par l'appelant).
export default function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      {page > 1 ? <Link className="btn btn--secondary btn--sm" href={href(page - 1)} rel="prev">Précédent<LinkLoader /></Link> : <span />}
      <span aria-current="page">Page {page} sur {pages}</span>
      {page < pages ? <Link className="btn btn--secondary btn--sm" href={href(page + 1)} rel="next">Suivant<LinkLoader /></Link> : <span />}
    </nav>
  );
}
