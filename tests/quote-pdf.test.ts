import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  booking: null as Record<string, unknown> | null,
  user: { user: { id: "u1" }, supabase: null as unknown, profile: { role: "customer" } as { role: string } | null },
}));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => m.user }));

import { quotePdf, quoteValidUntil, type QuotePdfData } from "@/lib/quote-pdf";
import { quoteRef } from "@/lib/quote";
import { GET } from "@/app/api/devis/[id]/route";

const data = (over: Partial<QuotePdfData> = {}): QuotePdfData => ({
  number: "DEV-2026-0003",
  sentAt: "2026-12-10T15:00:00Z",
  client: { name: "Marie Dupont", email: "marie@test.fr", phone: "0696 00 00 00" },
  address: "12 rue des Flamboyants, Fort-de-France",
  date: "2026-12-20",
  items: "Canapé, Matelas",
  request: "Taches de café sur le canapé 3 places.",
  label: "Canapé 3 places : shampoing et détachage",
  totalCents: 12000,
  payment: "card",
  acceptedAt: null,
  ...over,
});

describe("référence du devis", () => {
  it("année d'envoi à l'heure de la Guadeloupe, numéro sur quatre chiffres", () => {
    expect(quoteRef({ quote_number: 3, quote_sent_at: "2026-12-10T15:00:00Z" })).toBe("DEV-2026-0003");
    // 31 décembre 22h en Guadeloupe = 1er janvier 02h UTC : c'est encore 2026 chez le client
    expect(quoteRef({ quote_number: 12, quote_sent_at: "2027-01-01T02:00:00Z" })).toBe("DEV-2026-0012");
  });
  it("pas de devis envoyé : pas de référence", () => {
    expect(quoteRef({ quote_number: null, quote_sent_at: null })).toBeNull();
  });
  it("valable trente jours", () => {
    expect(quoteValidUntil("2026-12-10T15:00:00Z")).toBe("2027-01-09T15:00:00.000Z");
  });
});

describe("quotePdf", () => {
  it("produit un PDF d'une page", async () => {
    const bytes = await quotePdf(data());
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Devis DEV-2026-0003");
  });

  it("accepté ou non, carte ou espèces, sans libellé ni demande : toujours un PDF", async () => {
    for (const over of [
      { acceptedAt: "2026-12-11T10:00:00Z" },
      { payment: "cash" as const },
      { label: null, request: null, address: null, items: "", client: { name: "Client", email: null, phone: "0696" } },
    ]) {
      const doc = await PDFDocument.load(await quotePdf(data(over)));
      expect(doc.getPageCount()).toBe(1);
    }
  });

  it("caractères hors du jeu des polices, mot interminable et texte très long : pas d'erreur", async () => {
    const long = "x".repeat(400);
    const bytes = await quotePdf(
      data({ label: `Canapé 😀 ${long} œuvre`, request: `${"Très long ".repeat(300)}`, address: long, client: { name: "Zoë Łukasz", email: null, phone: "0696" } }),
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

describe("route /api/devis/[id]", () => {
  const booking = (over: Record<string, unknown> = {}) => ({
    id: "b1",
    user_id: "u1",
    kind: "service",
    date: "2026-12-20",
    contact_phone: "0696000000",
    items: ["canape"],
    options: [],
    address: "12 rue test",
    details: null,
    total_cents: 12000,
    payment_method: "card",
    quote_details: "Canapé 3 places",
    quote_number: 3,
    quote_sent_at: "2026-12-10T15:00:00Z",
    quote_accepted_at: null,
    ...over,
  });
  const get = () => GET(new Request("http://localhost:3000/api/devis/b1"), { params: Promise.resolve({ id: "b1" }) } as never);

  beforeEach(() => {
    m.user = {
      user: { id: "u1" },
      supabase: {
        from: (table: string) => ({
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "bookings" ? m.booking : { full_name: "Marie Dupont", email: "marie@test.fr" } }) }) }),
        }),
      },
      profile: { role: "customer" },
    };
  });

  it("limite de fréquence atteinte : pas de PDF généré", async () => {
    m.booking = booking();
    m.tooMany.mockResolvedValueOnce(true);
    const res = await get();
    expect(res.headers.get("content-type")).not.toBe("application/pdf");
    expect(res.headers.get("location")).toContain("/compte?erreur=rate_limited");
    expect(m.tooMany).toHaveBeenCalledWith("quotePdf", "u1");
  });

  it("renvoie le PDF du devis en cours", async () => {
    m.booking = booking();
    const res = await get();
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("Devis-DEV-2026-0003.pdf");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("réservation masquée par la base, location ou devis pas encore envoyé : retour avec un message", async () => {
    m.booking = null;
    expect((await get()).headers.get("location")).toContain("/compte?erreur=not_found");
    m.booking = booking({ kind: "rental" });
    expect((await get()).headers.get("location")).toContain("erreur=no_quote");
    m.booking = booking({ total_cents: null, quote_number: null, quote_sent_at: null });
    expect((await get()).headers.get("location")).toContain("erreur=no_quote");
    m.user.profile = { role: "admin" };
    expect((await get()).headers.get("location")).toContain("/admin/reservations?erreur=no_quote");
  });
});
