import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, businessJsonLd, catalogJsonLd, faqJsonLd, serializeJsonLd, type CatalogMachine, type CatalogOption } from "@/lib/business";
import { FAQ } from "@/lib/data";
import { SITE_URL } from "@/lib/site";

const machines: CatalogMachine[] = [
  { id: "se4001", name: "Kärcher SE 4001", price: 35, use: "Entretien régulier.", img: "/images/se4001.jpg" },
  { id: "puzzi-10", name: "Kärcher Puzzi 10/1", price: 60, use: "", img: "https://exemple.supabase.co/storage/puzzi10.webp" },
];
const options: CatalogOption[] = [
  { id: "vapeur", name: "Appareil vapeur", text: "Décolle la saleté.", price: 49, standalone: true, image: "/images/vapeur.webp" },
  { id: "brosse", name: "Brosse rotative", text: "Frotte les taches.", price: 10, standalone: false, image: null },
];

describe("données structurées", () => {
  it("annonce les machines à la journée, en euros avec un point, avec des images absolues", () => {
    const [first, second] = catalogJsonLd(machines, options).itemListElement as Record<string, any>[];
    expect(first.priceSpecification).toMatchObject({ "@type": "UnitPriceSpecification", price: "35.00", priceCurrency: "EUR", unitCode: "DAY" });
    expect(first.itemOffered.image).toBe(`${SITE_URL}/images/se4001.jpg`);
    expect(first.url).toBe(`${SITE_URL}/reserver?machine=se4001`);
    expect(second.itemOffered.image).toBe("https://exemple.supabase.co/storage/puzzi10.webp");
    expect(second.itemOffered).not.toHaveProperty("description");
  });

  it("ajoute après les machines les options louables seules, pas celles qui complètent une réservation", () => {
    const items = catalogJsonLd(machines, options).itemListElement as Record<string, any>[];
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({ price: "49.00", priceCurrency: "EUR", url: `${SITE_URL}/reserver?machine=aucune&options=vapeur`, itemOffered: { name: "Appareil vapeur" } });
    expect(JSON.stringify(items)).not.toContain("Brosse rotative");
  });

  it("déclare des services de location et jamais un Product, que Google rejette sans offers sur lui (9 erreurs au test des résultats enrichis)", () => {
    const items = catalogJsonLd(machines, options).itemListElement as Record<string, any>[];
    for (const item of items) expect(item.itemOffered["@type"]).toBe("Service");
    expect(JSON.stringify(catalogJsonLd(machines, options))).not.toContain('"Product"');
  });

  it("donne la fourchette de prix réelle de la base, pas une valeur figée", () => {
    expect(businessJsonLd(machines).priceRange).toBe("35 € - 60 €");
    expect(businessJsonLd([machines[0]]).priceRange).toBe("35 €");
    expect(businessJsonLd().priceRange).toBe("€");
  });

  it("annonce les horaires de tous les jours, sans inventer de coordonnées", () => {
    const business = businessJsonLd(machines);
    expect(business.openingHoursSpecification).toMatchObject({ opens: "06:30", closes: "18:00" });
    expect(business).not.toHaveProperty("geo");
    expect(business.hasOfferCatalog).toEqual({ "@id": `${SITE_URL}/#machines` });
  });

  it("reprend la FAQ affichée sur la page, mot pour mot", () => {
    const questions = faqJsonLd().mainEntity;
    expect(questions).toHaveLength(FAQ.length);
    expect(questions[0]).toMatchObject({ name: FAQ[0][0], acceptedAnswer: { text: FAQ[0][1] } });
  });

  it("construit un fil d'Ariane Accueil › page", () => {
    expect(breadcrumbJsonLd("Réserver", "/reserver").itemListElement.map((i) => i.item)).toEqual([SITE_URL, `${SITE_URL}/reserver`]);
  });

  it("ne peut pas refermer sa balise script", () => {
    expect(serializeJsonLd({ name: "</script><script>alert(1)</script>" })).not.toContain("<");
  });
});
