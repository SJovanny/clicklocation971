"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Brand from "@/components/Brand";

type Props = { nav: string[][]; booking: string; cta: string };

const Arrow = () => (
  <svg className="top__arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/**
 * En-tête de la vitrine : se teinte au défilement, une pastille glisse d'un lien à l'autre,
 * la section visible est repérée, un trait suit la lecture de la page, et le menu se déplie sur mobile.
 */
export default function TopBar({ nav, booking, cta }: Props) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const links = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  // Défilement : état de l'en-tête et section en cours de lecture, au plus une fois par image.
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
      let current: string | null = null;
      for (const [href] of nav) {
        const el = document.querySelector(href);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= 140 && r.bottom > 140) current = href;
      }
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [nav]);

  // La pastille va sur le lien survolé, sinon sur la section active.
  const place = useCallback(() => {
    const el = pill.current;
    const bar = links.current;
    if (!el || !bar) return;
    const target = hover ?? active;
    const link = target ? bar.querySelector<HTMLElement>(`a[data-href="${target}"]`) : null;
    if (!link) { el.dataset.on = "false"; return; }
    if (!el.dataset.placed) {
      // Première pose : sans transition, sinon la pastille arrive depuis la gauche.
      el.style.transition = "none";
      el.style.transform = `translateX(${link.offsetLeft}px)`;
      el.style.width = `${link.offsetWidth}px`;
      void el.offsetWidth;
      el.style.transition = "";
      el.dataset.placed = "1";
    } else {
      el.style.transform = `translateX(${link.offsetLeft}px)`;
      el.style.width = `${link.offsetWidth}px`;
    }
    el.dataset.on = "true";
  }, [hover, active]);

  useEffect(() => {
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [place]);

  // Menu mobile : Échap le ferme.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="top" data-scrolled={scrolled || undefined} data-open={open || undefined}>
      <div className="wrap top__bar">
        <Brand href="/" />
        <nav className="top__nav" aria-label="Principal" ref={links} onMouseLeave={() => setHover(null)}>
          <span className="top__pill" ref={pill} data-on="false" aria-hidden="true" />
          {nav.map(([href, label], i) => (
            <a
              key={href}
              href={href}
              data-href={href}
              style={{ "--i": i } as React.CSSProperties}
              aria-current={active === href ? "location" : undefined}
              onMouseEnter={() => setHover(href)}
              onFocus={() => setHover(href)}
              onBlur={() => setHover(null)}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="top__actions">
          <a className="top__account" href="/compte">Mon compte</a>
          <a className="btn btn--primary btn--sm top__cta" href={booking}>{cta}<Arrow /></a>
          <button
            type="button"
            className="top__burger"
            aria-expanded={open}
            aria-controls="top-menu"
            aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
            onClick={() => setOpen((o) => !o)}
          >
            <span /><span />
          </button>
        </div>
      </div>
      <div className="top__menu" id="top-menu" inert={!open}>
        <div className="wrap top__menu-in">
          {nav.map(([href, label], i) => (
            <a key={href} href={href} style={{ "--i": i } as React.CSSProperties} onClick={() => setOpen(false)}>{label}</a>
          ))}
          <a href="/compte" style={{ "--i": nav.length } as React.CSSProperties} onClick={() => setOpen(false)}>Mon compte</a>
          <a className="btn btn--primary" href={booking} style={{ "--i": nav.length + 1 } as React.CSSProperties}>{cta}<Arrow /></a>
        </div>
      </div>
      <span className="top__progress" aria-hidden="true" />
    </header>
  );
}
