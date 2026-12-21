import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));

describe("favicon", () => {
  it("le PNG déclaré est carré et sa taille est un multiple de 48, comme Google l'exige", () => {
    const png = file("icons/favicon-192.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    // Dimensions dans l'en-tête IHDR : largeur puis hauteur, 4 octets chacune, à partir de l'octet 16.
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(width).toBe(height);
    expect(width % 48).toBe(0);
  });

  it("favicon.ico contient les tailles 16, 32 et 48 que les navigateurs réclament", () => {
    const ico = file("favicon.ico");
    // En-tête ICO : 0, 0, 1, 0 (type icône) puis le nombre d'images ; chaque entrée de 16 octets commence par la largeur.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + i * 16] || 256).sort((a, b) => a - b);
    expect(sizes).toEqual([16, 32, 48]);
  });
});
