import { beforeEach, describe, expect, it, vi } from "vitest";
import { productImage } from "@/lib/product-image";

describe("productImage", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  });

  it("accepte une image du site", () => {
    expect(productImage("/machines/puzzi.webp")).toBe("/machines/puzzi.webp");
    expect(productImage("  /images/vapeur.webp ")).toBe("/images/vapeur.webp");
  });

  it("accepte une photo de l’espace « produits » de notre projet", () => {
    const url = "https://abc.supabase.co/storage/v1/object/public/produits/1234.jpg";
    expect(productImage(url)).toBe(url);
  });

  it("refuse une adresse protocole-relative, qui désigne un autre site", () => {
    expect(productImage("//evil.com/x.jpg")).toBeNull();
    expect(productImage("//abc.supabase.co/storage/v1/object/public/produits/a.jpg")).toBeNull();
  });

  it("refuse le même chemin sur un autre hôte, ou un autre espace de stockage", () => {
    expect(productImage("https://evil.com/storage/v1/object/public/produits/a.jpg")).toBeNull();
    expect(productImage("https://abc.supabase.co.evil.com/storage/v1/object/public/produits/a.jpg")).toBeNull();
    expect(productImage("https://abc.supabase.co/storage/v1/object/public/prestations/a.jpg")).toBeNull();
    expect(productImage("https://abc.supabase.co/storage/v1/object/authenticated/produits/a.jpg")).toBeNull();
  });

  it("refuse paramètres, ancre, autres protocoles et valeurs vides", () => {
    expect(productImage("https://abc.supabase.co/storage/v1/object/public/produits/a.jpg?x=1")).toBeNull();
    expect(productImage("https://abc.supabase.co/storage/v1/object/public/produits/a.jpg#x")).toBeNull();
    expect(productImage("http://abc.supabase.co/storage/v1/object/public/produits/a.jpg")).toBeNull();
    expect(productImage("javascript:alert(1)")).toBeNull();
    expect(productImage("data:image/png;base64,AAAA")).toBeNull();
    expect(productImage("")).toBeNull();
    expect(productImage(null)).toBeNull();
  });
});
