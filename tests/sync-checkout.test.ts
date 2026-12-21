import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  session: {} as Record<string, unknown>,
  booking: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  updated: [{ id: "b1" }] as { id: string }[],
  notifyAdmins: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock("stripe", () => ({
  default: class {
    static errors = { StripeError: class extends Error {} };
    checkout = { sessions: { retrieve: async () => m.session } };
  },
}));
vi.mock("@/lib/push", () => ({ notifyAdmins: m.notifyAdmins, notifyUser: m.notifyUser }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking, error: null }) }) }),
      update: (values: Record<string, unknown>) => {
        m.updates.push(values);
        return { eq: () => ({ eq: () => ({ select: async () => ({ data: m.updated, error: null }) }) }) };
      },
    }),
  }),
}));

import { syncCheckout } from "@/lib/stripe";

const session = (over: Record<string, unknown> = {}) => ({
  id: "cs_1",
  metadata: { booking_id: "b1" },
  payment_status: "paid",
  currency: "eur",
  amount_total: 12000,
  payment_intent: "pi_1",
  ...over,
});

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  user_id: "u1",
  kind: "service",
  status: "pending",
  date: "2026-12-20",
  total_cents: 12000,
  payment_status: "unpaid",
  quote_accepted_at: null,
  ...over,
});

describe("syncCheckout : prestations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    m.session = session();
    m.booking = booking();
    m.updates = [];
    m.updated = [{ id: "b1" }];
  });

  it("devis accepté, payé au bon montant : la prestation est confirmée", async () => {
    m.booking = booking({ quote_accepted_at: "2026-12-10T10:00:00Z" });
    expect(await syncCheckout("cs_1")).toBe(true);
    expect(m.updates[0]).toMatchObject({ payment_status: "paid", payment_method: "card", status: "confirmed", stripe_payment_intent: "pi_1" });
    expect(m.updates[0]).not.toHaveProperty("quote_accepted_at");
    expect(m.notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ title: "Paiement reçu" }));
  });

  it("payer le montant du devis vaut acceptation quand elle manquait", async () => {
    expect(await syncCheckout("cs_1")).toBe(true);
    expect(m.updates[0]).toMatchObject({ status: "confirmed", quote_accepted_at: expect.any(String) });
  });

  it("montant différent : l'argent est noté, mais ni confirmation ni acceptation, et l'admin est alerté", async () => {
    m.session = session({ amount_total: 9000 });
    await syncCheckout("cs_1");
    expect(m.updates[0]).toMatchObject({ payment_status: "paid" });
    expect(m.updates[0]).not.toHaveProperty("status");
    expect(m.updates[0]).not.toHaveProperty("quote_accepted_at");
    expect(m.notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ title: "Paiement à vérifier" }));
  });

  it("prestation annulée entre-temps : pas de confirmation ni d'acceptation", async () => {
    m.booking = booking({ status: "cancelled" });
    await syncCheckout("cs_1");
    expect(m.updates[0]).not.toHaveProperty("status");
    expect(m.updates[0]).not.toHaveProperty("quote_accepted_at");
  });

  it("location : aucune acceptation de devis n'est écrite", async () => {
    m.booking = booking({ kind: "rental" });
    await syncCheckout("cs_1");
    expect(m.updates[0]).toMatchObject({ status: "confirmed" });
    expect(m.updates[0]).not.toHaveProperty("quote_accepted_at");
  });

  it("déjà payée : rien n'est réécrit", async () => {
    m.booking = booking({ payment_status: "paid" });
    expect(await syncCheckout("cs_1")).toBe(true);
    expect(m.updates).toHaveLength(0);
  });

  it("page de paiement non payée : rien n'est écrit", async () => {
    m.session = session({ payment_status: "unpaid" });
    expect(await syncCheckout("cs_1")).toBe(false);
    expect(m.updates).toHaveLength(0);
  });

  it("une autre requête a déjà enregistré le paiement : pas de seconde notification", async () => {
    m.updated = [];
    expect(await syncCheckout("cs_1")).toBe(true);
    expect(m.notifyAdmins).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });
});
