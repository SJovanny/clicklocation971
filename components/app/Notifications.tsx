"use client";
import { useEffect, useState } from "react";
import Spinner from "@/components/app/Spinner";
import { setBadge } from "@/lib/badge";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
type State = "loading" | "unsupported" | "ios" | "denied" | "off" | "on" | "busy" | "failed";

function serverKey(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const send = (method: "POST" | "DELETE", body: unknown) =>
  fetch("/api/push", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// À appeler avant la déconnexion : le prochain compte sur cet appareil ne doit rien recevoir du précédent.
export async function forgetDevice() {
  try {
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!subscription) return;
    await send("DELETE", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  } catch { /* rien à détacher */ }
  // Après le désabonnement, pour qu'une synchronisation en cours ne repose pas la pastille.
  finally { setBadge(0); }
}

export default function Notifications() {
  const [state, setState] = useState<State>("loading");

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY) {
        // iPhone : les notifications n'existent qu'une fois l'application ajoutée à l'écran d'accueil.
        return setState(/iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : "unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const registration = await navigator.serviceWorker.register("/sw.js");
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription || Notification.permission !== "granted") return setState("off");
      setState((await send("POST", subscription.toJSON())).ok ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setState("busy");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey(KEY!) });
      if ((await send("POST", subscription.toJSON())).ok) return setState("on");
      await subscription.unsubscribe();
      setState("failed");
    } catch {
      setState("failed");
    }
  }

  async function disable() {
    setState("busy");
    await forgetDevice();
    setState("off");
  }

  if (state === "loading" || state === "unsupported") return null;
  return (
    <div className="notif">
      <div>
        <strong>Notifications</strong>
        <p>
          {state === "ios" && "Sur iPhone : bouton Partager, puis « Sur l’écran d’accueil ». Ouvrez ensuite l’application pour les activer."}
          {state === "denied" && "Elles sont bloquées dans les réglages de votre navigateur."}
          {state === "on" && "Activées sur cet appareil."}
          {(state === "off" || state === "busy") && "Soyez prévenu de la confirmation, du devis et du rappel de la veille."}
          {state === "failed" && "L’activation n’a pas abouti. Réessayez plus tard."}
        </p>
      </div>
      {(state === "off" || state === "busy" || state === "failed") && (
        <button type="button" className="btn btn--primary btn--sm" onClick={enable} disabled={state === "busy"} aria-busy={state === "busy"}>
          {state === "busy" ? <><Spinner />Patientez…</> : "Activer"}
        </button>
      )}
      {state === "on" && <button type="button" className="btn btn--secondary btn--sm" onClick={disable}>Désactiver</button>}
    </div>
  );
}
