import { describe, expect, it } from "vitest";
import { browserOf, isInApp, platformOf } from "@/lib/install";

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const android = "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko)";

const browsers = {
  safari: `${iphone} Version/18.0 Mobile/15E148 Safari/604.1`,
  chromeIos: `${iphone} CriOS/130.0 Mobile/15E148 Safari/604.1`,
  firefoxIos: `${iphone} FxiOS/130.0 Mobile/15E148 Safari/605.1.15`,
  chrome: `${android} Chrome/130.0 Mobile Safari/537.36`,
  samsung: `${android} SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36`,
  firefox: "Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0",
};

describe("installation de l'application", () => {
  it("reconnaît le téléphone quel que soit le navigateur", () => {
    for (const ua of [browsers.safari, browsers.chromeIos, browsers.firefoxIos]) expect(platformOf(ua, 5)).toBe("ios");
    for (const ua of [browsers.chrome, browsers.samsung, browsers.firefox]) expect(platformOf(ua, 5)).toBe("android");
    expect(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 5)).toBe("ios");
    expect(platformOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0", 0)).toBe("other");
  });

  it("choisit la consigne selon le navigateur", () => {
    expect(Object.fromEntries(Object.entries(browsers).map(([name, ua]) => [name, browserOf(ua)]))).toEqual({
      safari: "safari", chromeIos: "chrome", firefoxIos: "other", chrome: "chrome", samsung: "samsung", firefox: "other",
    });
  });

  it("distingue les navigateurs intégrés des vrais navigateurs", () => {
    for (const ua of Object.values(browsers)) expect(isInApp(ua)).toBe(false);
    expect(isInApp(`${iphone} Mobile/15E148 Instagram 350.0`)).toBe(true);
    expect(isInApp(`${iphone} Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]`)).toBe(true);
    expect(isInApp("Mozilla/5.0 (Linux; Android 14; SM-S921B; wv) AppleWebKit/537.36 Chrome/130.0 Mobile")).toBe(true);
  });
});
