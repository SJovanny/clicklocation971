import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSeen, syncAdminBadge } from "@/lib/badge";

function device({ subscribed = true, shown = [] as { close: () => void }[] } = {}) {
  const setAppBadge = vi.fn(async () => {});
  const clearAppBadge = vi.fn(async () => {});
  const registration = {
    pushManager: { getSubscription: async () => (subscribed ? {} : null) },
    getNotifications: async () => shown,
  };
  vi.stubGlobal("navigator", { setAppBadge, clearAppBadge, serviceWorker: { getRegistration: async () => registration } });
  return { setAppBadge, clearAppBadge };
}

describe("pastille de l'icône (application ouverte)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reprend le nombre de la cloche sur un appareil abonné", async () => {
    const { setAppBadge } = device();
    await syncAdminBadge(2);
    expect(setAppBadge).toHaveBeenCalledWith(2);
  });

  it("reste effacée une fois les notifications désactivées", async () => {
    const { setAppBadge, clearAppBadge } = device({ subscribed: false });
    await syncAdminBadge(2);
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(clearAppBadge).toHaveBeenCalled();
  });

  it("efface et ferme les notifications d'un client", async () => {
    const close = vi.fn();
    const { clearAppBadge } = device({ shown: [{ close }, { close }] });
    await clearSeen();
    expect(clearAppBadge).toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
  });
});
