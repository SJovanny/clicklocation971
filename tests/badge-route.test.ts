import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  session: {} as { user: { id: string } | null; profile: { role: string; notifications_seen_at?: string } | null },
  count: 0,
}));

vi.mock("@/lib/auth", () => ({ getSession: async () => m.session }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({ from: () => ({ select: () => ({ gt: async () => ({ count: m.count }) }) }) }),
}));

import { GET } from "@/app/api/badge/route";

const body = async () => (await GET()).json();

describe("GET /api/badge", () => {
  beforeEach(() => {
    m.session = { user: { id: "a1" }, profile: { role: "admin", notifications_seen_at: "2026-12-01T00:00:00Z" } };
    m.count = 3;
  });

  it("donne à un administrateur ses non lus, plafonnés comme la cloche", async () => {
    expect(await body()).toEqual({ count: 3 });
    m.count = 42;
    expect(await body()).toEqual({ count: 30 });
  });

  it("ne dit rien à un client ni à un visiteur", async () => {
    m.session = { user: { id: "u1" }, profile: { role: "client" } };
    expect(await body()).toEqual({});
    m.session = { user: null, profile: null };
    expect(await body()).toEqual({});
  });
});
