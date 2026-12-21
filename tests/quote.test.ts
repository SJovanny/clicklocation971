import { describe, expect, it } from "vitest";
import { paymentLabel, statusLabel } from "@/lib/format";
import { awaitsQuote } from "@/lib/quote";
import type { Booking } from "@/lib/types";

const service = (over: Partial<Booking> = {}) =>
  ({
    kind: "service",
    status: "pending",
    total_cents: 12000,
    payment_method: "cash",
    payment_status: "unpaid",
    quote_accepted_at: null,
    ...over,
  }) as Booking;

describe("awaitsQuote", () => {
  it("vrai : devis posé, pas accepté, rien payé, demande ouverte (en attente ou confirmée avant la reprise)", () => {
    expect(awaitsQuote(service())).toBe(true);
    expect(awaitsQuote(service({ status: "confirmed" }))).toBe(true);
  });

  it("faux : pas encore de devis", () => {
    expect(awaitsQuote(service({ total_cents: null }))).toBe(false);
  });

  it("faux : devis accepté", () => {
    expect(awaitsQuote(service({ quote_accepted_at: "2026-12-10T10:00:00Z" }))).toBe(false);
  });

  it("faux : payée, remboursée, annulée ou terminée", () => {
    expect(awaitsQuote(service({ payment_status: "paid" }))).toBe(false);
    expect(awaitsQuote(service({ payment_status: "refunded" }))).toBe(false);
    expect(awaitsQuote(service({ status: "cancelled" }))).toBe(false);
    expect(awaitsQuote(service({ status: "completed" }))).toBe(false);
  });

  it("faux : une location n'a pas de devis à accepter", () => {
    expect(awaitsQuote(service({ kind: "rental" }))).toBe(false);
  });
});

describe("libellés d'une prestation avec devis", () => {
  it("devis à accepter", () => {
    expect(statusLabel(service())).toBe("Devis à accepter");
    expect(paymentLabel(service())).toBe("Devis non accepté");
  });

  it("devis accepté : espèces ou carte à régler, statut ordinaire", () => {
    const accepted = { quote_accepted_at: "2026-12-10T10:00:00Z" };
    expect(statusLabel(service(accepted))).toBe("En attente");
    expect(paymentLabel(service(accepted))).toBe("À régler sur place");
    expect(paymentLabel(service({ ...accepted, payment_method: "card" }))).toBe("Paiement par carte à faire");
  });

  it("annulée : « Non payée », pas « Devis non accepté »", () => {
    expect(paymentLabel(service({ status: "cancelled" }))).toBe("Non payée");
  });

  it("sans devis : « Devis à venir »", () => {
    expect(paymentLabel(service({ total_cents: null }))).toBe("Devis à venir");
  });
});
