"use client";

import { useEffect } from "react";

/**
 * Fait apparaître chaque produit (machine, option) quand on l'atteint en défilant : les éléments marqués `data-reveal`
 * sont masqués par la feuille de style, puis reçoivent `data-in`. Sans JavaScript, ou avec « réduire les animations »,
 * rien n'est masqué. Ce qui est déjà à l'écran au chargement reste en place, sans clignoter.
 */
export default function Reveal() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    const items = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.in = "";
          seen.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 },
    );
    for (const el of items) {
      const { top, bottom } = el.getBoundingClientRect();
      if (bottom > 0 && top < innerHeight * 0.9) el.dataset.in = "";
      else seen.observe(el);
    }
    root.dataset.revealOn = "";
    return () => {
      seen.disconnect();
      delete root.dataset.revealOn;
      for (const el of items) delete el.dataset.in;
    };
  }, []);
  return null;
}
