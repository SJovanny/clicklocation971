"use client";
import { useEffect } from "react";
import { clearSeen, syncAdminBadge } from "@/lib/badge";

async function refreshAdminBadge() {
  const { count } = await (await fetch("/api/badge", { cache: "no-store" })).json();
  if (typeof count === "number") await syncAdminBadge(count);
}

export default function RegisterSW({ admin = false }: { admin?: boolean }) {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  // À l'ouverture et à chaque retour : la pastille d'un administrateur reprend sa cloche, celle d'un client s'efface.
  useEffect(() => {
    const changed = () => {
      if (!document.hidden) (admin ? refreshAdminBadge() : clearSeen()).catch(() => {});
    };
    changed();
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, [admin]);
  return null;
}
