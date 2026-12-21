"use client";
import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { browserOf, isInApp, platformOf, type Browser, type Platform } from "@/lib/install";

const KEY = "clicklocation971-install-dismissed";
type InstallPrompt = Event & { prompt: () => Promise<void> };
type State = { platform: Platform; browser: Browser; inApp: boolean; installed: boolean; dismissed: boolean; prompt: InstallPrompt | null };

// État commun à l'encart et à la page compte : « beforeinstallprompt » n'est émis qu'une fois par chargement.
let state: State | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...read(), ...patch };
  listeners.forEach((notify) => notify());
}

function read(): State {
  if (state) return state;
  const ua = navigator.userAgent;
  let dismissed = false;
  try { dismissed = localStorage.getItem(KEY) !== null; } catch { /* stockage indisponible */ }
  return (state = {
    platform: platformOf(ua, navigator.maxTouchPoints),
    browser: browserOf(ua),
    inApp: isInApp(ua),
    installed: matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true,
    dismissed,
    prompt: null,
  });
}

if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); set({ prompt: e as InstallPrompt }); });
  addEventListener("appinstalled", () => set({ installed: true, prompt: null }));
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

const useInstall = () => useSyncExternalStore(subscribe, read, () => null);

async function install(prompt: InstallPrompt) {
  await prompt.prompt();
  set({ prompt: null });
}

const share = <><b>Partager</b> <span aria-hidden="true">(un carré avec une flèche vers le haut)</span></>;

// Une seule consigne par téléphone et par navigateur : le client n'a rien à choisir.
function Steps({ platform, browser, inApp, oneTap }: { platform: "ios" | "android"; browser: Browser; inApp: boolean; oneTap: boolean }) {
  if (inApp) return (
    <ol>
      <li>Touchez les <b>trois points</b> en haut de l’écran.</li>
      <li>Choisissez <b>« Ouvrir dans le navigateur »</b>.</li>
      <li>Suivez alors les consignes affichées.</li>
    </ol>
  );
  const activate = <li>Ouvrez Click Location 971 depuis votre écran d’accueil, puis dans <b>« Mon compte »</b> touchez <b>« Activer »</b>.</li>;
  if (platform === "ios") return (
    <ol>
      {browser === "safari" && <li>Touchez le bouton {share}. S’il n’est pas visible, touchez d’abord <b>⋯</b>.</li>}
      {browser === "chrome" && <li>Touchez le bouton {share} en haut à droite.</li>}
      {browser !== "safari" && browser !== "chrome" && <li>Ouvrez le menu de votre navigateur, puis touchez {share}.</li>}
      <li>Choisissez <b>« Sur l’écran d’accueil »</b>, puis <b>Ajouter</b>.</li>
      {activate}
    </ol>
  );
  // Le navigateur sait installer lui-même : un bouton suffit.
  if (oneTap) return (
    <ol>
      <li>Touchez <b>« Ajouter maintenant »</b> ci-dessous.</li>
      {activate}
    </ol>
  );
  return (
    <ol>
      {browser === "samsung" ? (
        <>
          <li>Touchez le menu <b>☰</b> en bas à droite.</li>
          <li>Choisissez <b>« Ajouter la page à »</b>, puis <b>« Écran d’accueil »</b>.</li>
        </>
      ) : browser === "chrome" ? (
        <>
          <li>Touchez le menu <b>⋮</b> en haut à droite.</li>
          <li>Choisissez <b>« Ajouter à l’écran d’accueil »</b>, puis <b>Installer</b>.</li>
        </>
      ) : (
        <>
          <li>Ouvrez le menu de votre navigateur.</li>
          <li>Choisissez <b>« Ajouter à l’écran d’accueil »</b>.</li>
        </>
      )}
      {activate}
    </ol>
  );
}

// À quoi sert l'ajout à l'écran d'accueil. On évite « installer », qui fait craindre un manque de place. Sur iPhone, sans elle, aucune notification n'arrive.
function Why({ platform }: { platform: Platform }) {
  return (
    <p>
      Soyez prévenu pour vos réservations : confirmation, devis et rappel de la veille.
      {" "}Rien à télécharger, presque aucune place occupée.
      {platform === "ios" && <b> Sur iPhone, c’est le seul moyen de recevoir ces notifications.</b>}
    </p>
  );
}

function InstallButton({ prompt }: { prompt: InstallPrompt | null }) {
  return prompt && <button type="button" className="btn btn--primary btn--sm" onClick={() => install(prompt)}>Ajouter maintenant</button>;
}

// Encart qui s'ouvre à l'arrivée sur téléphone. Masqué une fois l'application installée ou l'encart fermé.
export default function InstallHint() {
  const app = useInstall();
  const path = usePathname();
  // La page compte a sa propre section, permanente.
  if (!app || app.installed || app.dismissed || app.platform === "other" || path === "/compte") return null;

  function close() {
    try { localStorage.setItem(KEY, "1"); } catch { /* tant pis */ }
    set({ dismissed: true });
  }

  return (
    <aside className="install install--popup" aria-labelledby="install-title">
      <div className="install__head">
        <strong id="install-title">Ajoutez Click Location 971 à votre écran d’accueil</strong>
        <button type="button" className="install__close" onClick={close} aria-label="Fermer">×</button>
      </div>
      <Why platform={app.platform} />
      <Steps platform={app.platform} browser={app.browser} inApp={app.inApp} oneTap={app.prompt !== null} />
      <InstallButton prompt={app.prompt} />
    </aside>
  );
}

// Explications toujours disponibles dans « Mon compte », même après avoir fermé l'encart.
export function InstallSection() {
  const app = useInstall();
  if (!app || app.installed) return null;
  return (
    <section aria-labelledby="application">
      <h2 id="application">Recevoir les notifications de vos réservations</h2>
      <p>Ajoutez Click Location 971 à l’écran d’accueil de votre téléphone pour être prévenu : confirmation, devis et rappel de la veille. Rien à télécharger, presque aucune place occupée.{app.platform === "other" && " Depuis votre téléphone, ouvrez ce site puis suivez ces étapes."}</p>
      {(["ios", "android"] as const).filter((p) => app.platform === "other" || app.platform === p).map((p) => (
        <div className="install" key={p}>
          <strong>{p === "ios" ? "Sur iPhone et iPad" : "Sur Android"}</strong>
          {p === "ios" && <p><b>C’est le seul moyen de recevoir les notifications sur iPhone.</b></p>}
          <Steps
            platform={p}
            // Depuis un ordinateur, on montre le navigateur habituel de chaque téléphone.
            browser={p === app.platform ? app.browser : p === "ios" ? "safari" : "chrome"}
            inApp={p === app.platform && app.inApp}
            oneTap={p === app.platform && app.prompt !== null}
          />
          {p === app.platform && <InstallButton prompt={app.prompt} />}
        </div>
      ))}
    </section>
  );
}
