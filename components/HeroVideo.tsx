"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";

const PHONE = "(max-width: 639px)";

/**
 * La boucle du haut de l'accueil (5,5 s, sans son). Une image fixe s'affiche tout de suite, la vidéo prend sa place dès
 * qu'elle joue. Elle s'arrête hors de l'écran et ne démarre pas seule avec « réduire les animations » ou l'économie de données.
 */
export default function HeroVideo() {
  const video = useRef<HTMLVideoElement>(null);
  const stopped = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    stopped.current = !!saveData || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) el.pause();
      else if (!stopped.current) el.play().catch(() => {});
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    stopped.current = !el.paused;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  return (
    <div className="hero__media">
      <picture>
        <source media={PHONE} srcSet="/hero/boucle-mobile.webp" />
        <img src="/hero/boucle.webp" alt="" width={1920} height={1012} fetchPriority="high" />
      </picture>
      <video
        ref={video} data-ready={ready || undefined} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1}
        onPlaying={() => { setPlaying(true); setReady(true); }} onPause={() => setPlaying(false)}
      >
        <source media={PHONE} src="/hero/boucle-mobile.mp4" type="video/mp4" />
        <source src="/hero/boucle.mp4" type="video/mp4" />
      </video>
      <button type="button" className="hero__toggle" onClick={toggle} aria-label={playing ? "Mettre la vidéo en pause" : "Lancer la vidéo"}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={playing ? "M9 5v14M15 5v14" : "M8 5l11 7-11 7Z"} />
        </svg>
      </button>
    </div>
  );
}
