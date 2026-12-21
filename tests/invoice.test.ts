import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  session: {} as Record<string, unknown>,
  created: [] as Record<string, unknown>[],
  booking: null as Record<string, unknown> | null,
  user: { user: { id: "u1" }, supabase: null as unknown, profile: { role: "customer" } as { role: string } | null },
  invoice: vi.fn(),
}));

vi.mock("stripe", () => ({
  default: class {
    static errors = { StripeError: class extends Error {} };
    checkout = {
      sessions: {
        retrieve: async () => m.session,
        create: async (params: Record<string, unknown>) => {
          m.created.push(params);
          return { id: "cs_new", url: "https://pay.test/cs_new" };
        },
        expire: async () => ({}),
      },
    };
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/push", () => ({ notifyAdmins: vi.fn(), notifyUser: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({ from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) }),
}));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => m.user }));

import { checkoutUrl, invoiceUrl } from "@/lib/stripe";
import { GET } from "@/app/api/facture/[id]/route";

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  user_id: "u1",
  kind: "service",
  status: "confirmed",
  date: "2026-12-20",
  items: ["canape"],
  total_cents: 12000,
  payment_method: "card",
  payment_status: "paid",
  stripe_session_id: "cs_1",
  quote_details: "Canapé 3 places : shampoing et détachage",
  ...over,
});

describe("facture Stripe", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    m.created = [];
    m.session = {};
    m.user = { user: { id: "u1" }, supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking }) }) }) }) }, profile: { role: "customer" } };
  });

  it("la page de paiement demande une facture et reprend le détail du devis", async () => {
    const url = await checkoutUrl(booking({ stripe_session_id: null }) as never, "client@test.fr");
    expect(url).toBe("https://pay.test/cs_new");
    const params = m.created[0] as { invoice_creation: { enabled: boolean; invoice_data: { metadata: unknown } }; line_items: { price_data: { product_data: { name: string; description: string } } }[] };
    expect(params.invoice_creation.enabled).toBe(true);
    expect(params.invoice_creation.invoice_data.metadata).toEqual({ booking_id: "b1" });
    // le libellé de l'admin est l'intitulé de la ligne, donc celui de la facture
    expect(params.line_items[0].price_data.product_data.name).toBe("Canapé 3 places : shampoing et détachage");
    expect(params.line_items[0].price_data.product_data.description).toContain("20");
  });

  it("sans libellé : l'intitulé de la ligne reste celui de la réservation", async () => {
    await checkoutUrl(booking({ stripe_session_id: null, quote_details: null }) as never, "client@test.fr");
    const params = m.created[0] as { line_items: { price_data: { product_data: { name: string } } }[] };
    expect(params.line_items[0].price_data.product_data.name).not.toContain("shampoing");
  });

  it("invoiceUrl : PDF prêt, en préparation ou absent", async () => {
    m.session = { invoice: { invoice_pdf: "https://files.stripe.test/i.pdf" } };
    expect(await invoiceUrl("cs_1")).toEqual({ status: "ready", url: "https://files.stripe.test/i.pdf" });
    m.session = { invoice: { invoice_pdf: null } };
    expect(await invoiceUrl("cs_1")).toEqual({ status: "pending" });
    m.session = { invoice: null };
    expect(await invoiceUrl("cs_1")).toEqual({ status: "none" });
  });

  const get = () => GET(new Request("http://localhost:3000/api/facture/b1"), { params: Promise.resolve({ id: "b1" }) } as never);

  it("route : limite de fréquence atteinte, Stripe n'est pas interrogé", async () => {
    m.booking = booking();
    m.session = { invoice: { invoice_pdf: "https://files.stripe.test/i.pdf" } };
    m.tooMany.mockResolvedValueOnce(true);
    expect((await get()).headers.get("location")).toContain("/compte?erreur=rate_limited");
    expect(m.tooMany).toHaveBeenCalledWith("invoice", "u1");
  });

  it("route : redirige vers le PDF d'une réservation payée par carte", async () => {
    m.booking = booking();
    m.session = { invoice: { invoice_pdf: "https://files.stripe.test/i.pdf" } };
    const res = await get();
    expect(res.headers.get("location")).toBe("https://files.stripe.test/i.pdf");
  });

  it("route : réservation introuvable (autre client, masquée par la base) ou payée en espèces", async () => {
    m.booking = null;
    expect((await get()).headers.get("location")).toContain("/compte?erreur=not_found");
    m.booking = booking({ payment_method: "cash", stripe_session_id: null });
    expect((await get()).headers.get("location")).toContain("erreur=no_invoice");
    m.booking = booking({ payment_status: "unpaid" });
    expect((await get()).headers.get("location")).toContain("erreur=no_invoice");
  });

  it("route : facture pas encore finalisée, et retour de l'administrateur vers ses réservations", async () => {
    m.booking = booking();
    m.session = { invoice: { invoice_pdf: null } };
    m.user.profile = { role: "admin" };
    expect((await get()).headers.get("location")).toContain("/admin/reservations?erreur=invoice_pending");
  });
});
