import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCoords, searchAddresses } from "@/lib/address";

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, ok = true) => vi.fn(async (_url: string) => ({ ok, json: async () => body }));

describe("searchAddresses", () => {
  it("rend le libellé et les coordonnées (le service donne longitude puis latitude)", async () => {
    const fetch = answer({ features: [{ geometry: { coordinates: [-61.0, 14.61] }, properties: { label: "Palmiste 97232 Le Lamentin" } }] });
    vi.stubGlobal("fetch", fetch);
    expect(await searchAddresses("palmiste")).toEqual([{ label: "Palmiste 97232 Le Lamentin", lat: 14.61, lon: -61.0 }]);
    expect(fetch.mock.calls[0][0]).toContain("https://data.geopf.fr/geocodage/search?q=palmiste&autocomplete=1");
  });

  it("n’interroge pas le service sous trois caractères utiles", async () => {
    const fetch = answer({ features: [] });
    vi.stubGlobal("fetch", fetch);
    expect(await searchAddresses("  , ru")).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rend une liste vide si le service est en panne", async () => {
    vi.stubGlobal("fetch", answer({}, false));
    expect(await searchAddresses("palmiste")).toEqual([]);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("réseau"))));
    expect(await searchAddresses("palmiste")).toEqual([]);
  });
});

describe("parseCoords", () => {
  it("lit deux nombres", () => expect(parseCoords("14.61", "-61.02")).toEqual({ lat: 14.61, lon: -61.02 }));
  it.each([["", ""], ["14.61", ""], ["abc", "-61"], ["91", "0"], ["0", "181"], [null, null]])("refuse %s / %s", (lat, lon) => {
    expect(parseCoords(lat, lon)).toBeNull();
  });
});
