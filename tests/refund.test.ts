import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, FakeStripeError } = vi.hoisted(() => ({
  create: vi.fn(),
  FakeStripeError: class extends Error {
    constructor(message: string, public code?: string) {
      super(message);
    }
  },
}));

// Faux SDK : seul ce que refundCard utilise (refunds.create et le type d'erreur).
vi.mock("stripe", () => ({
  default: class {
    static errors = { StripeError: FakeStripeError };
    refunds = { create };
  },
}));

import { markRefunded, refundCard } from "@/lib/stripe";

describe("refundCard", () => {
  beforeEach(() => {
    create.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("refuse sans clé Stripe", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect(await refundCard("pi_1", "b1")).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  describe("avec une clé", () => {
    beforeEach(() => vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x"));

    it("rembourse avec une clé d'idempotence propre à la réservation", async () => {
      create.mockResolvedValue({});
      expect(await refundCard("pi_1", "b1")).toBe(true);
      expect(create).toHaveBeenCalledWith({ payment_intent: "pi_1" }, { idempotencyKey: "refund-b1" });
    });

    it("considère un paiement déjà remboursé comme réussi", async () => {
      create.mockRejectedValue(new FakeStripeError("déjà", "charge_already_refunded"));
      expect(await refundCard("pi_1", "b1")).toBe(true);
    });

    it("échoue sur une autre erreur Stripe", async () => {
      create.mockRejectedValue(new FakeStripeError("carte refusée", "card_declined"));
      expect(await refundCard("pi_1", "b1")).toBe(false);
      expect(console.error).toHaveBeenCalled();
    });

    it("échoue et journalise pour toute autre erreur", async () => {
      create.mockRejectedValue(new Error("réseau"));
      expect(await refundCard("pi_1", "b1")).toBe(false);
      expect(console.error).toHaveBeenCalled();
    });
  });
});

// Faux client Supabase : mémorise les filtres de l'update et renvoie les lignes demandées.
function fakeDb({ rows = [{ id: "b1" }], error = null as unknown } = {}) {
  const calls: Array<[string, unknown]> = [];
  const query: Record<string, unknown> = {
    eq: (column: string, value: unknown) => {
      calls.push([column, value]);
      return query;
    },
    select: () => Promise.resolve({ data: rows, error }),
  };
  const update = vi.fn(() => query);
  return { db: { from: () => ({ update }) } as never, update, calls };
}

describe("markRefunded", () => {
  it("ne touche qu'une réservation payée, retrouvée par son id", async () => {
    const { db, update, calls } = fakeDb();
    expect(await markRefunded(db, { id: "b1" })).toBe(true);
    expect(update).toHaveBeenCalledWith({ payment_status: "refunded" });
    expect(calls).toEqual([["payment_status", "paid"], ["id", "b1"]]);
  });

  it("retrouve la réservation par son paiement Stripe", async () => {
    const { db, calls } = fakeDb();
    await markRefunded(db, { paymentIntent: "pi_1" });
    expect(calls).toEqual([["payment_status", "paid"], ["stripe_payment_intent", "pi_1"]]);
  });

  it("renvoie false quand aucune ligne n'a changé", async () => {
    const { db } = fakeDb({ rows: [] });
    expect(await markRefunded(db, { id: "b1" })).toBe(false);
  });

  it("propage l'erreur de la base", async () => {
    const { db } = fakeDb({ error: new Error("base") });
    await expect(markRefunded(db, { id: "b1" })).rejects.toThrow("base");
  });
});
