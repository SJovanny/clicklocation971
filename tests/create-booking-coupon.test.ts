import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/alerts", () => ({ releaseAlerts: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: async () => false }));
vi.mock("@/lib/push", () => ({ notifyAdmins: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ cardEnabled: () => true, checkoutUrl: vi.fn(), closeCheckout: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({
    user: { id: "client", email: "marie@example.test" },
    profile: { full_name: "Marie" },
    supabase: { rpc: m.rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) },
  }),
}));

import { createBooking } from "@/app/actions/bookings";

const rental = (extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ kind: "rental", payment: "cash", machine: "puzzi", date: "2026-12-30", pickup: "vito", phone: "0690000001", ...extra })) form.set(key, value);
  return form;
};

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({ data: "b1", error: null });
});

describe("createBooking : code promo", () => {
  it("transmet le code saisi à la base, qui calcule la remise", async () => {
    await createBooking({}, rental({ coupon: "  PROMO10 " })).catch(() => {});
    expect(m.rpc).toHaveBeenCalledWith("create_rental", expect.objectContaining({ p_coupon: "PROMO10", p_machine: "puzzi", p_pickup: "vito" }));
  });

  it("sans code, n'envoie aucun paramètre de plus (une base sans la migration ne le connaît pas)", async () => {
    await createBooking({}, rental()).catch(() => {});
    expect(m.rpc.mock.calls[0][1]).not.toHaveProperty("p_coupon");
  });

  it("une location sans point de retrait est refusée avant d'appeler la base", async () => {
    expect(await createBooking({}, rental({ pickup: "ailleurs" }))).toHaveProperty("error");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("une prestation transmet aussi le code : la remise est calculée au devis", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ kind: "service", payment: "cash", date: "2026-12-20", phone: "0696000001", address: "Rue Test", coupon: "PRESTA20", photos: "u/1.jpg" })) form.set(key, value);
    form.append("items", "canape");
    await createBooking({}, form).catch(() => {});
    expect(m.rpc).toHaveBeenCalledWith("create_service", expect.objectContaining({ p_coupon: "PRESTA20" }));
  });

  it("un code refusé par la base s'affiche tel quel au client, sans réservation", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "coupon_limit_reached" } });
    expect(await createBooking({}, rental({ coupon: "UNIQUE" }))).toEqual({ error: "Ce code promo a déjà été utilisé autant de fois que prévu." });
  });
});
