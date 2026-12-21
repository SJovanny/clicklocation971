import { describe, expect, it } from "vitest";
import { optionFits, OPTIONS, PICKUP_POINTS, pickupPoint } from "@/lib/data";
import { firstRentalDay } from "@/lib/format";

// La Guadeloupe est à UTC-4 toute l'année.
const at = (local: string) => Date.parse(`${local}-04:00`);

describe("firstRentalDay : le retrait se fait la veille, jusqu'à 19h30", () => {
  it.each([
    ["2026-12-21T08:00", "2026-12-22"],
    ["2026-12-21T19:29", "2026-12-22"],
    ["2026-12-21T19:30", "2026-12-23"],
    ["2026-12-31T23:00", "2027-01-02"],
  ])("à %s, le premier jour est le %s", (now, day) => {
    expect(firstRentalDay(at(now))).toBe(day);
  });
});

describe("optionFits : chaque accessoire va avec sa machine", () => {
  const fitting = (machine: string) => OPTIONS.filter((o) => optionFits(o.id, machine)).map((o) => o.id);

  it("le manche ne se propose qu'avec la Puzzi", () => {
    expect(fitting("puzzi")).toContain("manche-puzzi");
    expect(fitting("se")).not.toContain("manche-puzzi");
  });

  it("la perche et la rallonge vont avec la haute pression, pas avec une shampouineuse", () => {
    expect(fitting("hp-thermique")).toEqual(expect.arrayContaining(["perche", "rallonge-hp", "produit-hp"]));
    expect(fitting("puzzi")).not.toContain("perche");
  });

  it("un accessoire ajouté dans la gestion se propose partout", () => {
    expect(optionFits("nouveau", "sc4")).toBe(true);
  });
});

it("connaît les deux points de retrait et refuse les autres", () => {
  expect(PICKUP_POINTS.map((p) => pickupPoint(p.id)?.name)).toEqual(["Résidence Les Pépinières", "Station Vito de Calvaire"]);
  expect(pickupPoint("ailleurs")).toBeUndefined();
});
