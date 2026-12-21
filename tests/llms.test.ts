import { describe, expect, it } from "vitest";
import { buildLlmsTxt, type PublicCatalog } from "@/lib/llms";
import { SITE_URL } from "@/lib/site";

const catalog: PublicCatalog = {
  machines: [
    { id: "se4001", name: "Kärcher SE 4001", price: 35, use: "Pour l’entretien\n régulier.", img: "/images/se4001.jpg" },
    { id: "puzzi", name: "Kärcher Puzzi 8/1", price: 45.5, use: "", img: "/images/puzzi.jpg" },
  ],
  options: [
    { id: "vapeur", name: "Appareil vapeur", text: "Décolle la saleté.", price: 49, standalone: true, image: null },
    { id: "brosse", name: "Brosse rotative", text: "", price: 10, standalone: false, image: null },
  ],
};

describe("buildLlmsTxt", () => {
  const text = buildLlmsTxt(catalog);

  it("commence par le titre et le résumé de llms.txt", () => {
    const lines = text.split("\n");
    expect(lines[0]).toBe("# Click Location 971");
    expect(lines[2]).toMatch(/^> /);
  });

  it("liste chaque machine avec son prix, sur une seule ligne", () => {
    expect(text).toMatch(/- Kärcher SE 4001 : 35,00\s€ — Pour l’entretien régulier\.\n/);
    expect(text).toMatch(/- Kärcher Puzzi 8\/1 : 45,50\s€\n/);
  });

  it("marque les options louables seules", () => {
    expect(text).toMatch(/- Appareil vapeur : 49,00\s€ \(louable seul\) — Décolle la saleté\./);
    expect(text).toMatch(/- Brosse rotative : 10,00\s€\n/);
  });

  it("garde l'adresse, la FAQ et les pages quand le catalogue n'a pas pu être lu", () => {
    const outage = buildLlmsTxt({ machines: [], options: [] });
    expect(outage).toContain("Résidence Les Pépinières");
    expect(outage).toContain("### Quand est-ce que je retire la machine ?");
    expect(outage).toContain(`${SITE_URL}/reserver`);
    // Aucune machine ni option annoncée si on ne connaît pas les prix : on renvoie vers le site.
    expect(outage).not.toContain("Prix à la journée");
    expect(outage).not.toContain("Options, ajoutées");
    expect(outage).not.toMatch(/^- .+ : \d+,\d{2}\s€/m);
    expect(outage).toContain(`sont sur ${SITE_URL}/`);
  });

  it("reste du Markdown propre : pas de ligne vide en trop ni de sections vides", () => {
    expect(text).not.toMatch(/\n{3,}/);
    expect(text.endsWith("\n")).toBe(true);
    expect(text).toContain("## Optional");
  });
});
