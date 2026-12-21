import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  inserted: [] as Record<string, unknown>[],
  insertError: null as { message: string } | null,
  admins: [] as { id: string; notifications_seen_at?: string }[],
  subscriptions: vi.fn(),
  unread: 0,
  devices: [] as Record<string, string>[],
  profile: null as { role: string; notifications_seen_at?: string } | null,
}));

vi.mock("web-push", () => ({ sendNotification: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: (table: string) => {
      if (table === "admin_notifications") {
        return {
          insert: async (row: Record<string, unknown>) => (m.insertError ? { error: m.insertError } : (m.inserted.push(row), { error: null })),
          select: () => ({ gt: async () => ({ count: m.unread }) }),
        };
      }
      if (table === "profiles") {
        return { select: () => ({ eq: () => Object.assign(Promise.resolve({ data: m.admins }), { maybeSingle: async () => ({ data: m.profile }) }) }) };
      }
      m.subscriptions(table);
      return { select: () => ({ in: async () => ({ data: m.devices }) }) };
    },
  }),
}));

import { sendNotification } from "web-push";
import { notifyAdmins, notifyUser } from "@/lib/push";

const payload = { title: "Paiement reçu", body: "Canapé · 12,00 €", url: "/admin/reservations", tag: "paid-b1" };

describe("notifyAdmins", () => {
  beforeEach(() => {
    m.inserted.length = 0;
    m.insertError = null;
    m.admins = [{ id: "a1" }];
    m.devices = [];
  });

  it("inscrit la notification dans la cloche, sans l'étiquette technique", async () => {
    await notifyAdmins(payload);
    expect(m.inserted).toEqual([{ title: "Paiement reçu", body: "Canapé · 12,00 €", url: "/admin/reservations" }]);
  });

  it("n'échoue pas et envoie quand même si la cloche ne s'écrit pas (migration absente)", async () => {
    m.insertError = { message: "relation does not exist" };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(notifyAdmins(payload)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  describe("pastille de l'icône", () => {
    const admin = { role: "admin", notifications_seen_at: "2026-12-01T00:00:00Z" };
    const sent = () => JSON.parse(vi.mocked(sendNotification).mock.calls[0][1] as string);

    beforeEach(() => {
      vi.mocked(sendNotification).mockClear();
      vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "publique");
      vi.stubEnv("VAPID_PRIVATE_KEY", "privee");
      vi.stubEnv("VAPID_SUBJECT", "mailto:test@example.com");
      m.admins = [{ id: "a1", notifications_seen_at: admin.notifications_seen_at }];
      m.devices = [{ id: "s1", endpoint: "https://push.example.com/1", p256dh: "p", auth: "a" }];
      m.unread = 3;
    });
    afterEach(() => vi.unstubAllEnvs());

    it("joint le nombre de non lus de l'administrateur", async () => {
      await notifyAdmins(payload);
      expect(sent()).toEqual({ ...payload, count: 3 });
    });

    it("le plafonne comme la cloche", async () => {
      m.unread = 42;
      await notifyAdmins(payload);
      expect(sent().count).toBe(30);
    });

    it("le joint aussi quand l'administrateur est prévenu pour son propre compte", async () => {
      m.profile = admin;
      await notifyUser("a1", payload);
      expect(sent().count).toBe(3);
    });

    it("n'envoie aucun nombre à un client", async () => {
      m.profile = { role: "client" };
      await notifyUser("u1", payload);
      expect(sent()).toEqual(payload);
    });
  });
});
