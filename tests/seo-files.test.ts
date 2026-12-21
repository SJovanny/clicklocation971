import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/site";

// Les pages qui demandent une connexion ou n'ont rien à faire dans un moteur de recherche.
const PRIVATE = ["/admin", "/compte", "/connexion", "/nouveau-mot-de-passe", "/api", "/auth"];

describe("sitemap.xml", () => {
  const urls = sitemap().map((entry) => entry.url);

  it("ne liste que des adresses absolues du site", () => {
    for (const url of urls) expect(url.startsWith(SITE_URL)).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("contient les pages publiques et aucune page privée", () => {
    expect(urls).toEqual(expect.arrayContaining([SITE_URL, `${SITE_URL}/reserver`, `${SITE_URL}/questions`, `${SITE_URL}/conditions`]));
    for (const path of PRIVATE) expect(urls.some((url) => url.startsWith(`${SITE_URL}${path}`))).toBe(false);
  });

  it("ne date que les textes légaux", () => {
    const dated = sitemap().filter((entry) => entry.lastModified);
    expect(dated.map((entry) => entry.url).sort()).toEqual([`${SITE_URL}/conditions`, `${SITE_URL}/confidentialite`, `${SITE_URL}/mentions-legales`]);
    for (const entry of dated) expect(new Date(entry.lastModified as Date).getTime()).not.toBeNaN();
  });
});

describe("robots.txt", () => {
  const { rules, sitemap: sitemapUrl } = robots();
  const rule = Array.isArray(rules) ? rules[0] : rules;

  it("autorise le site et pointe vers le sitemap", () => {
    expect(rule.allow).toBe("/");
    expect(sitemapUrl).toBe(`${SITE_URL}/sitemap.xml`);
  });

  it("interdit l'espace connecté, l'administration et les routes techniques", () => {
    expect(rule.disallow).toEqual(expect.arrayContaining(["/admin", "/compte", "/api/", "/auth/"]));
  });

  it("laisse /reserver et les pages d'information ouvertes", () => {
    const blocked = ([] as string[]).concat(rule.disallow ?? []);
    for (const path of ["/", "/reserver", "/questions", "/conditions"]) expect(blocked.some((rule) => path.startsWith(rule))).toBe(false);
  });
});
