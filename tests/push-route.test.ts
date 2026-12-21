import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(),
  user: { id: "u1" } as { id: string } | null,
  subs: [] as { endpoint: string }[],
  upsert: vi.fn(),
}));

vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: m.user }) }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({ eq: async () => ({ data: m.subs, error: null }) }),
      upsert: m.upsert,
    }),
  }),
}));

import { POST } from "@/app/api/push/route";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("https://clicklocation971.test/api/push", { method: "POST", headers: { host: "clicklocation971.test", ...headers }, body: JSON.stringify(body) }));
const subscription = (endpoint = ENDPOINT) => ({ endpoint, keys: { p256dh: "abc_DEF-123", auth: "xyz_789" } });

describe("POST /api/push", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.tooMany.mockResolvedValue(false);
    m.user = { id: "u1" };
    m.subs = [];
    m.upsert.mockResolvedValue({ error: null });
  });

  it("enregistre un appareil", async () => {
    expect((await post(subscription())).status).toBe(200);
    expect(m.upsert).toHaveBeenCalled();
  });

  it("refuse au-delà de dix appareils", async () => {
    m.subs = Array.from({ length: 10 }, (_, i) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${i}` }));
    expect((await post(subscription())).status).toBe(400);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("laisse un appareil déjà enregistré se réabonner même au plafond", async () => {
    m.subs = Array.from({ length: 10 }, (_, i) => ({ endpoint: i === 0 ? ENDPOINT : `https://fcm.googleapis.com/fcm/send/${i}` }));
    expect((await post(subscription())).status).toBe(200);
  });

  it("répond 429 quand la limite de fréquence est atteinte", async () => {
    m.tooMany.mockResolvedValue(true);
    expect((await post(subscription())).status).toBe(429);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("refuse une origine illisible ou étrangère sans erreur serveur", async () => {
    expect((await post(subscription(), { origin: "null" })).status).toBe(400);
    expect((await post(subscription(), { origin: "https://evil.test" })).status).toBe(400);
  });

  it("refuse un visiteur non connecté", async () => {
    m.user = null;
    expect((await post(subscription())).status).toBe(400);
  });
});
