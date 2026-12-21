import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type Shown = { tag: string; data?: { seen?: boolean } };

// Le service worker est exécuté tel quel, avec un « self » factice.
async function push(data: Record<string, unknown>, { shown = [] as Shown[], badge = true, visible = false } = {}) {
  const handlers: Record<string, (event: unknown) => void> = {};
  const setAppBadge = vi.fn(async () => {});
  const clearAppBadge = vi.fn(async () => {});
  const showNotification = vi.fn(async () => {});
  const postMessage = vi.fn();
  const self = {
    addEventListener: (name: string, handler: (event: unknown) => void) => (handlers[name] = handler),
    navigator: badge ? { setAppBadge, clearAppBadge } : {},
    clients: { matchAll: async () => [{ visibilityState: visible ? "visible" : "hidden", postMessage }] },
    registration: { showNotification, getNotifications: async () => shown },
  };
  new Function("self", readFileSync("public/sw.js", "utf8"))(self);
  let done: Promise<unknown> = Promise.resolve();
  handlers.push({ data: { json: () => data }, waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  return { setAppBadge, clearAppBadge, showNotification, postMessage };
}

describe("pastille de l'icône (service worker)", () => {
  it("affiche le nombre envoyé par le serveur, même application ouverte", async () => {
    expect((await push({ tag: "a", count: 4 }, { visible: true })).setAppBadge).toHaveBeenCalledWith(4);
  });

  it("efface quand le serveur annonce zéro non lu", async () => {
    const { setAppBadge, clearAppBadge } = await push({ tag: "a", count: 0 }, { shown: [{ tag: "b" }] });
    expect(clearAppBadge).toHaveBeenCalled();
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it("compte sinon les notifications non vues, sans doubler celle qui en remplace une", async () => {
    const shown = [{ tag: "a" }, { tag: "b" }, { tag: "c", data: { seen: true } }];
    expect((await push({ tag: "a" }, { shown })).setAppBadge).toHaveBeenCalledWith(2);
    expect((await push({ tag: "d" })).setAppBadge).toHaveBeenCalledWith(1);
  });

  it("ne pose rien chez un client qui a l'application sous les yeux, et retient que c'est vu", async () => {
    const { setAppBadge, showNotification } = await push({ tag: "a" }, { visible: true });
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledWith("Click Location 971", expect.objectContaining({ data: { url: "/compte", seen: true } }));
  });

  it("demande aux pages ouvertes de se relire", async () => {
    expect((await push({ tag: "a" })).postMessage).toHaveBeenCalledWith({ type: "push" });
  });

  it("affiche quand même la notification sans pastille disponible", async () => {
    expect((await push({ tag: "a" }, { badge: false })).showNotification).toHaveBeenCalledOnce();
  });
});
