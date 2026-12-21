"use client";
import { useEffect, useState } from "react";
import { LoadingPill } from "@/components/app/LinkLoader";

/** Vrai si ce clic va charger une autre page du site (et non une ancre, un fichier ou un autre onglet). */
function leavesPage(e: MouseEvent) {
  // defaultPrevented : un <Link> de Next gère lui-même la navigation et affiche son propre loader.
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element).closest?.("a[href]");
  if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download") || (a.target && a.target !== "_self")) return false;
  const to = new URL(a.href, window.location.href);
  if (to.origin !== window.location.origin || to.pathname.startsWith("/api/")) return false;
  return to.pathname !== window.location.pathname || to.search !== window.location.search;
}

/** Loader des liens classiques (ceux de l'accueil), affiché jusqu'à l'arrivée de la page suivante. */
export default function PageLoader() {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (leavesPage(e)) setLoading(true);
    };
    const reset = () => setLoading(false);
    window.addEventListener("click", click);
    // Retour arrière : le navigateur peut rendre la page telle qu'on l'a quittée.
    window.addEventListener("pageshow", reset);
    return () => {
      window.removeEventListener("click", click);
      window.removeEventListener("pageshow", reset);
    };
  }, []);
  // Chargement interrompu : la pastille ne reste pas indéfiniment.
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLoading(false), 15_000);
    return () => clearTimeout(timer);
  }, [loading]);
  return loading ? <LoadingPill /> : null;
}
