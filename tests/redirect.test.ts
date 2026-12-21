import { describe, expect, it } from "vitest";
import { safeNext, withParam } from "@/lib/redirect";

describe("withParam", () => {
  it("ouvre la chaîne de paramètres", () => {
    expect(withParam("/admin/reservations", "ok", "refund")).toBe("/admin/reservations?ok=refund");
  });
  it("complète une chaîne existante", () => {
    expect(withParam("/admin/reservations?page=2", "erreur", "refund_failed")).toBe("/admin/reservations?page=2&erreur=refund_failed");
  });
  it("encode la valeur", () => {
    expect(withParam("/a", "erreur", "a b&c")).toBe("/a?erreur=a%20b%26c");
  });
});

describe("safeNext", () => {
  it("garde une adresse du site", () => {
    expect(safeNext("/admin/reservations?page=2")).toBe("/admin/reservations?page=2");
    expect(safeNext("/reserver?type=location&date=2026-12-20")).toBe("/reserver?type=location&date=2026-12-20");
  });
  it("renvoie vers le compte sinon", () => {
    expect(safeNext(null)).toBe("/compte");
    expect(safeNext("https://evil.com")).toBe("/compte");
    expect(safeNext("evil.com")).toBe("/compte");
    expect(safeNext("//evil.com")).toBe("/compte");
    expect(safeNext("/\\evil.com")).toBe("/compte");
  });
  it("refuse les caractères que le navigateur retire avant de lire l’adresse", () => {
    for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\u0000/evil.com", "/ /evil.com", "/\u0085/evil.com"]) {
      expect(safeNext(bad)).toBe("/compte");
    }
  });
  it("accepte la valeur de repli donnée", () => {
    expect(safeNext("/\t/evil.com", "/admin/reservations")).toBe("/admin/reservations");
  });
});
