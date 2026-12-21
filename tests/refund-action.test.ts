import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  booking: null as unknown,
  adminDb: {} as unknown,
  refundCard: vi.fn(),
  markRefunded: vi.fn(),
  notifyUser: vi.fn(),
  revalidatePath: vi.fn(),
}));

// redirect() de Next interrompt l'action en levant une exception : on la reproduit avec l'adresse visée.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("@/lib/auth", () => ({
  requireAdmin: async () => ({
    user: { id: "admin-1" },
    supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking }) }) }) }) },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => m.adminDb }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/push", () => ({ notifyUser: m.notifyUser }));
vi.mock("@/lib/alerts", () => ({ releaseAlerts: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ closeCheckout: vi.fn(), refundCard: m.refundCard, markRefunded: m.markRefunded }));

import { refundBooking } from "@/app/actions/admin";

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  user_id: "u1",
  kind: "rental",
  machine_name: "Kärcher SE 4001",
  date: "2026-12-20",
  total_cents: 3500,
  payment_status: "paid",
  payment_method: "card",
  stripe_payment_intent: "pi_1",
  ...over,
});

async function run() {
  const form = new FormData();
  form.set("id", "b1");
  form.set("back", "/admin/reservations?page=2");
  try {
    await refundBooking(form);
  } catch (error) {
    return (error as Error).message;
  }
  return "no redirect";
}

describe("refundBooking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.booking = booking();
    m.adminDb = {};
    m.refundCard.mockResolvedValue(true);
    m.markRefunded.mockResolvedValue(true);
  });

  it("limite de fréquence atteinte : ni Stripe ni base", async () => {
    m.tooMany.mockResolvedValueOnce(true);
    expect(await run()).toBe("REDIRECT /admin/reservations?page=2&erreur=rate_limited");
    expect(m.tooMany).toHaveBeenCalledWith("refund", "admin-1");
    expect(m.refundCard).not.toHaveBeenCalled();
    expect(m.markRefunded).not.toHaveBeenCalled();
  });

  it("refuse une réservation introuvable", async () => {
    m.booking = null;
    expect(await run()).toBe("REDIRECT /admin/reservations?page=2&erreur=not_found");
  });

  it("refuse une réservation non payée, sans rien rembourser", async () => {
    m.booking = booking({ payment_status: "unpaid" });
    expect(await run()).toContain("erreur=not_refundable");
    expect(m.refundCard).not.toHaveBeenCalled();
  });

  it("refuse sans clé serveur, avant tout remboursement", async () => {
    m.adminDb = null;
    expect(await run()).toContain("erreur=server_key_missing");
    expect(m.refundCard).not.toHaveBeenCalled();
  });

  it("échoue si une carte n'a pas de paiement Stripe", async () => {
    m.booking = booking({ stripe_payment_intent: null });
    expect(await run()).toContain("erreur=refund_failed");
    expect(m.refundCard).not.toHaveBeenCalled();
    expect(m.markRefunded).not.toHaveBeenCalled();
  });

  it("n'enregistre rien si Stripe refuse", async () => {
    m.refundCard.mockResolvedValue(false);
    expect(await run()).toContain("erreur=refund_failed");
    expect(m.markRefunded).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("rembourse une carte, l'enregistre et prévient le client", async () => {
    expect(await run()).toBe("REDIRECT /admin/reservations?page=2&ok=refund");
    expect(m.refundCard).toHaveBeenCalledWith("pi_1", "b1");
    expect(m.markRefunded).toHaveBeenCalledWith(m.adminDb, { id: "b1" });
    expect(m.notifyUser).toHaveBeenCalledWith("u1", expect.objectContaining({ title: "Remboursement effectué" }));
  });

  it("n'appelle pas Stripe pour des espèces", async () => {
    m.booking = booking({ payment_method: "cash", stripe_payment_intent: null });
    expect(await run()).toContain("ok=refund");
    expect(m.refundCard).not.toHaveBeenCalled();
    expect(m.markRefunded).toHaveBeenCalled();
  });

  it("signale que la carte est remboursée mais non enregistrée", async () => {
    m.markRefunded.mockRejectedValue(new Error("base"));
    expect(await run()).toContain("erreur=refund_unrecorded");
    expect(console.error).toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("signale un échec d'enregistrement pour des espèces", async () => {
    m.booking = booking({ payment_method: "cash", stripe_payment_intent: null });
    m.markRefunded.mockRejectedValue(new Error("base"));
    expect(await run()).toContain("erreur=refund_failed");
  });

  it("ne prévient pas deux fois quand un autre clic a déjà enregistré", async () => {
    m.markRefunded.mockResolvedValue(false);
    expect(await run()).toContain("erreur=already_refunded");
    expect(m.notifyUser).not.toHaveBeenCalled();
  });
});
