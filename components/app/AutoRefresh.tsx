"use client";
import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

const POLL_MS = 30_000;
// Les pages qui affichent des données (et dont proxy.ts tient la session à jour) : les pages légales ne bougent pas.
const LIVE = /^\/(compte|admin|reserver)(\/|$)/;

// Une saisie en cours n'est pas dérangée : un rechargement complet (réseau instable, mise en ligne) la perdrait.
const typing = () => Boolean(document.activeElement?.matches("textarea, select, input:not([type=checkbox], [type=radio]), [contenteditable]"));

/**
 * Relit la page affichée sans la recharger : à l'arrivée d'une notification (voir sw.js), au retour dans
 * l'application ou sur le réseau, et toutes les 30 secondes pour les changements qui ne sont pas notifiés.
 */
export default function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.hidden || !navigator.onLine || !LIVE.test(window.location.pathname) || typing()) return;
      startTransition(() => router.refresh());
    };
    const pushed = (e: MessageEvent) => {
      if (e.data?.type === "push") refresh();
    };
    const timer = setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    navigator.serviceWorker?.addEventListener("message", pushed);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      navigator.serviceWorker?.removeEventListener("message", pushed);
    };
  }, [router]);
  return null;
}
