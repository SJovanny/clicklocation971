import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  booking: null as Record<string, unknown> | null,
  charge: { refunded: false },
  updates: [] as Record<string, unknown>[],
  notifyAdmins: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock("stripe", () => ({
  default: class {
    static errors = { StripeError: class extends Error {} };
    charges = { retrieve: async () => m.charge };
  },
}));
vi.mock("@/lib/push", () => ({ notifyAdmins: m.notifyAdmins, notifyUser: m.notifyUser }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking, error: null }) }) }),
      update: (values: Record<string, unknown>) => {
        m.updates.push(values);
        return { eq: () => ({ eq: async () => ({ error: null }) }) };
      },
    }),
  }),
}));

import { disputeOpened, paymentFailed, refundFailed } from "@/lib/stripe";
import type Stripe from "stripe";

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  user_id: "u1",
  kind: "service",
  status: "pending",
  date: "2026-12-20",
  total_cents: 12000,
  payment_status: "unpaid",
  ...over,
});

const failedIntent = (over: Record<string, unknown> = {}) =>
  ({ id: "pi_1", metadata: { booking_id: "b1" }, last_payment_error: { decline_code: "insufficient_funds", code: "card_declined" }, ...over }) as unknown as Stripe.PaymentIntent;

const refund = { id: "re_1", payment_intent: "pi_1", charge: "ch_1", amount: 12000, failure_reason: "expired_or_canceled_card" } as unknown as Stripe.Refund;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  m.booking = booking();
  m.charge = { refunded: false };
  m.updates = [];
});

describe("paymentFailed", () => {
  it("prévient le client et l'administrateur d'un paiement refusé", async () => {
    await paymentFailed(failedIntent());
    expect(m.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(m.notifyAdmins.mock.calls[0][0].title).toBe("Paiement refusé");
    expect(m.notifyAdmins.mock.calls[0][0].body).toContain("insufficient_funds");
    expect(m.notifyUser).toHaveBeenCalledWith("u1", expect.objectContaining({ title: "Paiement refusé", url: "/compte" }));
    expect(m.updates).toEqual([]);
  });

  it.each([
    ["déjà payée", { payment_status: "paid" }],
    ["annulée", { status: "cancelled" }],
  ])("ne dit rien si la réservation est %s", async (_name, over) => {
    m.booking = booking(over);
    await paymentFailed(failedIntent());
    expect(m.notifyAdmins).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("ignore un paiement sans réservation", async () => {
    await paymentFailed(failedIntent({ metadata: {} }));
    m.booking = null;
    await paymentFailed(failedIntent());
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });
});

describe("refundFailed", () => {
  it("remet la réservation « remboursée » à « payée » et prévient", async () => {
    m.booking = booking({ payment_status: "refunded", stripe_payment_intent: "pi_1" });
    await refundFailed(refund);
    expect(m.updates).toEqual([{ payment_status: "paid" }]);
    expect(m.notifyAdmins.mock.calls[0][0].title).toBe("Remboursement refusé");
    expect(m.notifyAdmins.mock.calls[0][0].body).toContain("expired_or_canceled_card");
    expect(m.notifyUser).toHaveBeenCalledWith("u1", expect.objectContaining({ title: "Remboursement en échec" }));
  });

  it("laisse « payée » une réservation dont le remboursement n'avait pas été enregistré, mais prévient", async () => {
    m.booking = booking({ payment_status: "paid" });
    await refundFailed(refund);
    expect(m.updates).toEqual([]);
    expect(m.notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it("ne fait rien si un autre remboursement a rendu l'argent", async () => {
    m.booking = booking({ payment_status: "refunded" });
    m.charge = { refunded: true };
    await refundFailed(refund);
    expect(m.updates).toEqual([]);
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("ignore un paiement inconnu", async () => {
    m.booking = null;
    await refundFailed(refund);
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });
});

describe("disputeOpened", () => {
  const dispute = { payment_intent: "pi_1", amount: 12000, reason: "fraudulent", evidence_details: { due_by: 1_798_000_000 } } as unknown as Stripe.Dispute;

  it("prévient l'administrateur sans modifier la réservation", async () => {
    m.booking = booking({ payment_status: "paid" });
    await disputeOpened(dispute);
    expect(m.updates).toEqual([]);
    const sent = m.notifyAdmins.mock.calls[0][0];
    expect(sent.title).toBe("Litige ouvert");
    expect(sent.body).toContain("fraudulent");
    expect(sent.body).toContain("Réponse avant le");
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("ignore un litige sans réservation connue", async () => {
    m.booking = null;
    await disputeOpened(dispute);
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });
});
