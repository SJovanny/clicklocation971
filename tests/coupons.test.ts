import { describe, expect, it } from "vitest";
import { couponState, couponUses, dayOf, endOfDay, holdsCoupon, parseCoupon, shortDay, startOfDay } from "@/lib/coupons";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const valid = { code: "bienvenue10", discount_type: "percent", discount_value: "10", is_active: "on" };

describe("parseCoupon", () => {
  it("accepte un pourcentage simple et met le code en majuscules", () => {
    expect(parseCoupon(form(valid))).toEqual({
      data: {
        code: "BIENVENUE10", description: null, discount_type: "percent", discount_value: 10, min_order_cents: 0, max_discount_cents: null,
        starts_at: null, expires_at: null, usage_limit: null, is_active: true,
      },
    });
  });

  it("convertit les montants en euros en centimes, virgule ou point", () => {
    const parsed = parseCoupon(form({ ...valid, discount_type: "fixed", discount_value: "5,50", min_order: "40.00", usage_limit: "20" }));
    expect(parsed).toMatchObject({ data: { discount_type: "fixed", discount_value: 550, min_order_cents: 4000, usage_limit: 20 } });
  });

  it("garde le plafond d'un pourcentage seulement", () => {
    expect(parseCoupon(form({ ...valid, max_discount: "15" }))).toMatchObject({ data: { max_discount_cents: 1500 } });
    expect(parseCoupon(form({ ...valid, discount_type: "fixed", discount_value: "5", max_discount: "15" }))).toMatchObject({ data: { max_discount_cents: null } });
  });

  it("un code inactif reste inactif : la case décochée n'est pas envoyée", () => {
    const { is_active: _, ...rest } = valid;
    expect(parseCoupon(form(rest))).toMatchObject({ data: { is_active: false } });
  });

  it.each([
    ["code trop court", { code: "AB" }, "coupon_form_code"],
    ["code avec un espace", { code: "BON 10" }, "coupon_form_code"],
    ["type inconnu", { discount_type: "gratuit" }, "coupon_form_type"],
    ["pourcentage à 0", { discount_value: "0" }, "coupon_form_value"],
    ["pourcentage au-dessus de 100", { discount_value: "101" }, "coupon_form_value"],
    ["pourcentage décimal", { discount_value: "10,5" }, "coupon_form_value"],
    ["montant négatif", { discount_type: "fixed", discount_value: "-5" }, "coupon_form_value"],
    ["montant à trois décimales", { discount_type: "fixed", discount_value: "5,123" }, "coupon_form_value"],
    ["minimum illisible", { min_order: "beaucoup" }, "coupon_form_min"],
    ["plafond à zéro", { max_discount: "0" }, "coupon_form_max"],
    ["date impossible", { starts: "2026-02-31" }, "coupon_form_dates"],
    ["fin avant le début", { starts: "2026-12-20", expires: "2026-12-10" }, "coupon_form_dates"],
    ["limite à zéro", { usage_limit: "0" }, "coupon_form_limit"],
    ["limite décimale", { usage_limit: "1,5" }, "coupon_form_limit"],
    ["description trop longue", { description: "x".repeat(201) }, "coupon_form_description"],
  ])("refuse : %s", (_name, over, error) => {
    expect(parseCoupon(form({ ...valid, ...over }))).toEqual({ error });
  });
});

describe("jours civils de la Guadeloupe", () => {
  it("le début d'un jour est minuit en Guadeloupe, la fin est minuit suivant (jour inclus)", () => {
    expect(startOfDay("2026-12-20")).toBe("2026-12-20T04:00:00.000Z");
    expect(endOfDay("2026-12-20")).toBe("2026-12-21T04:00:00.000Z");
  });

  it("relit le jour saisi, début comme fin", () => {
    expect(dayOf(startOfDay("2026-12-20"))).toBe("2026-12-20");
    expect(dayOf(endOfDay("2026-12-20"), true)).toBe("2026-12-20");
    expect(dayOf(null)).toBe("");
  });

  it("un code valable « jusqu'au 20 » l'est encore le 20 au soir, plus le 21", () => {
    const end = Date.parse(endOfDay("2026-12-20"));
    const state = (now: number) => couponState({ is_active: true, starts_at: null, expires_at: endOfDay("2026-12-20"), usage_limit: null }, 0, now)[0];
    expect(state(end - 60_000)).toBe("Actif");
    expect(state(end)).toBe("Expiré");
  });

  it("affiche la fin de validité comme le jour saisi", () => {
    expect(shortDay(endOfDay("2026-12-20"), true)).toBe("20 déc. 2026");
    expect(shortDay(startOfDay("2026-12-20"))).toBe("20 déc. 2026");
  });
});

describe("utilisations d'un code", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  const use = (over: object) => ({ coupon_id: "c1", status: "pending" as const, payment_status: "unpaid" as const, hold_expires_at: null, ...over });

  it("une réservation en cours, payée ou remboursée retient le code", () => {
    expect(holdsCoupon(use({}), now)).toBe(true);
    expect(holdsCoupon(use({ status: "completed", payment_status: "paid" }), now)).toBe(true);
    expect(holdsCoupon(use({ status: "cancelled", payment_status: "refunded" }), now)).toBe(true);
  });

  it("une réservation annulée libère le code", () => {
    expect(holdsCoupon(use({ status: "cancelled" }), now)).toBe(false);
  });

  it("une carte jamais payée libère le code une fois ses 35 minutes écoulées", () => {
    expect(holdsCoupon(use({ hold_expires_at: "2026-12-16T12:10:00Z" }), now)).toBe(true);
    expect(holdsCoupon(use({ hold_expires_at: "2026-12-16T11:59:00Z" }), now)).toBe(false);
  });

  it("compte par code et ignore les réservations sans code", () => {
    const counts = couponUses([use({}), use({}), use({ coupon_id: "c2" }), use({ coupon_id: null }), use({ status: "cancelled" })], now);
    expect(counts).toEqual({ c1: 2, c2: 1 });
  });
});

describe("couponState", () => {
  const base = { is_active: true, starts_at: null, expires_at: null, usage_limit: null };
  const now = Date.parse("2026-12-16T12:00:00Z");
  it("dit où en est le code", () => {
    expect(couponState(base, 0, now)).toEqual(["Actif", "confirmed"]);
    expect(couponState({ ...base, is_active: false }, 0, now)[0]).toBe("Désactivé");
    expect(couponState({ ...base, starts_at: "2026-12-20T00:00:00Z" }, 0, now)[0]).toBe("Programmé");
    expect(couponState({ ...base, expires_at: "2026-12-10T00:00:00Z" }, 0, now)[0]).toBe("Expiré");
    expect(couponState({ ...base, usage_limit: 3 }, 3, now)[0]).toBe("Épuisé");
    expect(couponState({ ...base, usage_limit: 3 }, 2, now)[0]).toBe("Actif");
  });
});
