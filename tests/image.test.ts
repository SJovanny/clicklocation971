import { describe, expect, it } from "vitest";
import { fitWithin, hasTransparency } from "@/lib/image";

describe("fitWithin", () => {
  it("réduit une photo de téléphone en gardant les proportions", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });
  it("n'agrandit jamais une petite image", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
  it("garde au moins un pixel", () => {
    expect(fitWithin(10000, 1, 1600)).toEqual({ width: 1600, height: 1 });
  });
});

describe("hasTransparency", () => {
  it("repère un pixel transparent", () => {
    expect(hasTransparency(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]))).toBe(true);
  });
  it("laisse une photo opaque en JPEG", () => {
    expect(hasTransparency(new Uint8ClampedArray([0, 0, 0, 255, 9, 9, 9, 255]))).toBe(false);
  });
});
