import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  booking: null as unknown,
  rpc: vi.fn(),
  cardEnabled: vi.fn(),
  checkoutUrl: vi.fn(),
  notifyAdmins: vi.fn(),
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
vi.mock("@/lib/alerts", () => ({ releaseAlerts: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/push", () => ({ notifyAdmins: m.notifyAdmins }));
vi.mock("@/lib/stripe", () => ({ cardEnabled: m.cardEnabled, checkoutUrl: m.checkoutUrl, closeCheckout: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({
    user: { id: "client", email: "marie@example.test" },
    profile: { full_name: "Marie" },
    supabase: {
      rpc: m.rpc,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking }) }) }) }),
    },
  }),
}));

import { acceptQuote, cancelBooking, createBooking, payBooking, updateProfile } from "@/app/actions/bookings";

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  user_id: "client",
  kind: "service",
  status: "pending",
  date: "2026-12-20",
  total_cents: 12000,
  payment_method: "cash",
  payment_status: "unpaid",
  quote_accepted_at: null,
  ...over,
});

async function run() {
  const form = new FormData();
  form.set("id", "b1");
  try {
    await acceptQuote(form);
  } catch (error) {
    return (error as Error).message;
  }
  return "no redirect";
}

const attempt = async (action: (form: FormData) => Promise<unknown>) => {
  const form = new FormData();
  form.set("id", "b1");
  try {
    await action(form);
  } catch (error) {
    return (error as Error).message;
  }
  return "no redirect";
};

describe("limites de fréquence des actions de réservation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.booking = booking();
    m.rpc.mockResolvedValue({ data: null, error: null });
  });

  it.each([
    ["acceptQuote", acceptQuote, "payment"],
    ["payBooking", payBooking, "payment"],
    ["cancelBooking", cancelBooking, "cancelBooking"],
    ["updateProfile", updateProfile, "updateProfile"],
  ] as const)("%s : limite atteinte, retour au compte sans rien toucher", async (_name, action, rule) => {
    m.tooMany.mockResolvedValueOnce(true);
    expect(await attempt(action)).toBe("REDIRECT /compte?erreur=rate_limited");
    expect(m.tooMany).toHaveBeenCalledWith(rule, "client");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("createBooking : limite atteinte, message affiché et aucune réservation créée", async () => {
    m.tooMany.mockResolvedValueOnce(true);
    const form = new FormData();
    form.set("kind", "rental");
    form.set("payment", "cash");
    const result = await createBooking({}, form);
    expect(m.tooMany).toHaveBeenCalledWith("createBooking", "client");
    expect(result.error).toMatch(/Trop de demandes/);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("acceptQuote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.booking = booking();
    m.rpc.mockImplementation(async (name: string) => (name === "accept_quote" ? { data: true, error: null } : { data: null, error: null }));
    m.cardEnabled.mockReturnValue(true);
    m.checkoutUrl.mockResolvedValue("https://checkout.stripe.test/session");
  });

  it("espèces : accepte, prévient l'administrateur et ne passe pas par Stripe", async () => {
    expect(await run()).toBe("REDIRECT /compte?devis=accepte");
    expect(m.rpc).toHaveBeenCalledWith("accept_quote", { p_booking: "b1" });
    expect(m.notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ title: "Devis accepté" }));
    expect(m.checkoutUrl).not.toHaveBeenCalled();
  });

  it("carte : accepte puis envoie le client payer chez Stripe", async () => {
    m.booking = booking({ payment_method: "card" });
    expect(await run()).toBe("REDIRECT https://checkout.stripe.test/session");
    expect(m.rpc).toHaveBeenCalledWith("accept_quote", { p_booking: "b1" });
    expect(m.rpc).toHaveBeenCalledWith("prepare_card_payment", { p_booking: "b1" });
    expect(m.checkoutUrl).toHaveBeenCalledOnce();
  });

  it("carte sans Stripe : n'accepte pas à moitié", async () => {
    m.booking = booking({ payment_method: "card" });
    m.cardEnabled.mockReturnValue(false);
    expect(await run()).toBe("REDIRECT /compte?erreur=card_unavailable");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("devis déjà accepté (double clic) : pas de second message à l'administrateur", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await run()).toBe("REDIRECT /compte?devis=accepte");
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("carte, devis déjà accepté : reprend le paiement sans prévenir de nouveau", async () => {
    m.booking = booking({ payment_method: "card", quote_accepted_at: "2026-12-10T10:00:00Z" });
    m.rpc.mockImplementation(async (name: string) => (name === "accept_quote" ? { data: false, error: null } : { data: null, error: null }));
    expect(await run()).toBe("REDIRECT https://checkout.stripe.test/session");
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("refus de la base : renvoie son code d'erreur, rien d'autre", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "invalid_action" } });
    expect(await run()).toBe("REDIRECT /compte?erreur=invalid_action");
    expect(m.notifyAdmins).not.toHaveBeenCalled();
    expect(m.checkoutUrl).not.toHaveBeenCalled();
  });

  it("réservation introuvable", async () => {
    m.booking = null;
    expect(await run()).toBe("REDIRECT /compte?erreur=not_found");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("carte, Stripe en panne après acceptation : le devis reste accepté, le client peut repayer", async () => {
    m.booking = booking({ payment_method: "card" });
    m.checkoutUrl.mockRejectedValue(new Error("stripe down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await run()).toBe("REDIRECT /compte?erreur=card_unavailable");
    expect(m.notifyAdmins).toHaveBeenCalledOnce();
  });
});
