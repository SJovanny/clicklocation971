import { describe, expect, it } from "vitest";
import { bookingsBeforeDiscount, discountLabel, nextReward, parseAdjustment, parseCents, parseRate, parseReward, parseSettings, pointsForTotal, pointsLabel, rateLabel } from "@/lib/loyalty";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe("pointsForTotal", () => {
  it("1 point par euro, arrondi à l'entier inférieur", () => {
    expect(pointsForTotal(3150, 1)).toBe(31);
    expect(pointsForTotal(99, 1)).toBe(0);
  });
  it("taux à deux décimales, sans erreur d'arrondi flottant", () => {
    expect(pointsForTotal(1000, 1.5)).toBe(15);
    expect(pointsForTotal(1000, 0.07)).toBe(0);
    expect(pointsForTotal(10_000, 0.07)).toBe(7);
    expect(pointsForTotal(2900, 0.1)).toBe(2);
  });
  it("rien à gagner sans montant ou sans taux", () => {
    expect(pointsForTotal(0, 1)).toBe(0);
    expect(pointsForTotal(-500, 1)).toBe(0);
    expect(pointsForTotal(3000, 0)).toBe(0);
    expect(pointsForTotal(Number.NaN, 1)).toBe(0);
  });
});

describe("libellés", () => {
  it("accorde point et points", () => {
    expect(pointsLabel(1)).toBe("1 point");
    expect(pointsLabel(0)).toBe("0 point");
    expect(pointsLabel(2)).toBe("2 points");
    expect(rateLabel(1)).toBe("1 point par euro réglé");
    expect(rateLabel(1.5)).toMatch(/^1,5 points par euro/);
  });
  it("affiche une remise en pourcentage ou en euros", () => {
    expect(discountLabel("percent", 15)).toBe("15 %");
    expect(discountLabel("fixed", 500)).toMatch(/^5,00\s€$/);
  });
});

describe("nextReward", () => {
  const rewards = [{ points_cost: 200 }, { points_cost: 100 }];
  it("la moins chère encore hors de portée", () => {
    expect(nextReward(rewards, 0)).toEqual({ points_cost: 100 });
    expect(nextReward(rewards, 100)).toEqual({ points_cost: 200 });
    expect(nextReward(rewards, 200)).toBeNull();
    expect(nextReward([], 10)).toBeNull();
  });
});

describe("bookingsBeforeDiscount", () => {
  it("compte les réservations à régler avant le bon", () => {
    expect(bookingsBeforeDiscount(0, 10)).toBe(9);
    expect(bookingsBeforeDiscount(8, 10)).toBe(1);
    expect(bookingsBeforeDiscount(9, 10)).toBe(0);
    expect(bookingsBeforeDiscount(10, 10)).toBe(9);
    expect(bookingsBeforeDiscount(1, 2)).toBe(0);
  });
});

describe("parseCents et parseRate", () => {
  it("lit un montant en euros", () => {
    expect(parseCents("5")).toBe(500);
    expect(parseCents("5,5")).toBe(550);
    expect(parseCents("12.34")).toBe(1234);
    expect(parseCents("0,29")).toBe(29);
    expect(parseCents("5,123")).toBeNull();
    expect(parseCents("-5")).toBeNull();
    expect(parseCents("")).toBeNull();
  });
  it("lit un taux de points entre 0 et 100", () => {
    expect(parseRate("1")).toBe(1);
    expect(parseRate("0,5")).toBe(0.5);
    expect(parseRate("100")).toBe(100);
    expect(parseRate("101")).toBeNull();
    expect(parseRate("1,234")).toBeNull();
    expect(parseRate("")).toBeNull();
  });
});

describe("parseReward", () => {
  const base = { name: "5 € de réduction", points_cost: "100", discount_type: "fixed", discount_value: "5,00", is_active: "on" };
  it("accepte une récompense en montant fixe", () => {
    expect(parseReward(form(base))).toEqual({ data: { name: "5 € de réduction", points_cost: 100, discount_type: "fixed", discount_value: 500, is_active: true } });
  });
  it("accepte un pourcentage", () => {
    expect(parseReward(form({ ...base, discount_type: "percent", discount_value: "10" }))).toMatchObject({ data: { discount_type: "percent", discount_value: 10 } });
  });
  it.each([
    ["nom trop court", { name: "a" }, "reward_form_name"],
    ["coût nul", { points_cost: "0" }, "reward_form_points"],
    ["coût décimal", { points_cost: "10,5" }, "reward_form_points"],
    ["pourcentage au-dessus de 100", { discount_type: "percent", discount_value: "150" }, "reward_form_value"],
    ["type inconnu", { discount_type: "offert" }, "reward_form_value"],
    ["montant nul", { discount_value: "0" }, "reward_form_value"],
  ])("refuse : %s", (_name, over, error) => {
    expect(parseReward(form({ ...base, ...over }))).toEqual({ error });
  });
});

describe("parseSettings", () => {
  it("ne modifie que le taux quand seul le taux est envoyé", () => {
    expect(parseSettings(form({ points_per_euro: "1,5" }))).toEqual({ data: { points_per_euro: 1.5 } });
  });
  it("ne modifie que la remise N-ième quand seule elle est envoyée", () => {
    expect(parseSettings(form({ discount_every: "10", discount_percent: "0" }))).toEqual({ data: { discount_every: 10, discount_percent: 0 } });
  });
  it.each([
    ["taux hors limites", { points_per_euro: "500" }, "settings_form_rate"],
    ["N trop petit", { discount_every: "1", discount_percent: "10" }, "settings_form_every"],
    ["pourcentage trop grand", { discount_every: "10", discount_percent: "101" }, "settings_form_percent"],
    ["rien d'envoyé", {}, "settings_form_rate"],
  ])("refuse : %s", (_name, fields, error) => {
    expect(parseSettings(form(fields))).toEqual({ error });
  });
});

describe("parseAdjustment", () => {
  it("accepte un ajout ou un retrait avec un motif", () => {
    expect(parseAdjustment(form({ points: "20", reason: " Geste  commercial " }))).toEqual({ data: { points: 20, reason: "Geste commercial" } });
    expect(parseAdjustment(form({ points: "-10", reason: "Erreur" }))).toEqual({ data: { points: -10, reason: "Erreur" } });
  });
  it.each([
    ["zéro", { points: "0", reason: "Rien" }, "invalid_points"],
    ["décimal", { points: "2,5", reason: "Rien" }, "invalid_points"],
    ["trop grand", { points: "100001", reason: "Rien" }, "invalid_points"],
    ["sans motif", { points: "5", reason: " " }, "invalid_reason"],
  ])("refuse : %s", (_name, fields, error) => {
    expect(parseAdjustment(form(fields))).toEqual({ error });
  });
});
