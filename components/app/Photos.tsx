"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";

// Les adresses signées valent une heure et changent à chaque relecture de la page : la première est gardée
// 50 minutes, sans quoi les photos seraient retéléchargées à chaque rafraîchissement.
const KEEP_MS = 50 * 60_000;

/** Photos jointes à une demande : miniatures qui s'ouvrent en grand dans un nouvel onglet. */
export default function Photos({ paths, urls }: { paths: string[]; urls: Record<string, string> }) {
  const [kept, setKept] = useState(() => ({ urls, at: Date.now() }));
  if (Date.now() - kept.at > KEEP_MS || paths.some((p) => urls[p] && !kept.urls[p])) setKept({ urls, at: Date.now() });
  const shown = paths.filter((p) => urls[p]);
  if (shown.length === 0) return null;
  return (
    <ul className="photos" aria-label="Photos jointes">
      {shown.map((p, i) => (
        <li key={p}>
          <a href={kept.urls[p] ?? urls[p]} target="_blank" rel="noopener noreferrer">
            <img src={kept.urls[p] ?? urls[p]} alt={`Photo ${i + 1}`} loading="lazy" />
          </a>
        </li>
      ))}
    </ul>
  );
}
