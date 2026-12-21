import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { imageKind, MAX_PHOTO_BYTES } from "@/lib/image";
import { purgeOrphans, purgePhotos, verifyPhotos } from "@/lib/photos";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const HTML = Array.from(new TextEncoder().encode("<script>alert(1)</script>"));

const blob = (bytes: number[]) => new Blob([new Uint8Array(bytes)]);

describe("imageKind", () => {
  it("reconnaît JPEG, PNG et WebP d'après le contenu", () => {
    expect(imageKind(new Uint8Array(JPEG))).toBe("jpeg");
    expect(imageKind(new Uint8Array(PNG))).toBe("png");
    expect(imageKind(new Uint8Array(WEBP))).toBe("webp");
  });

  it("refuse tout le reste : HTML, SVG, PDF, fichier vide", () => {
    expect(imageKind(new Uint8Array(HTML))).toBeNull();
    expect(imageKind(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(imageKind(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(imageKind(new Uint8Array())).toBeNull();
  });
});

const user = "e250cc61-abb5-4da6-94c5-be04905849c2";
const good = `${user}/04ad32fa-f82e-4d95-86a8-0df521987406.jpg`;

const m = vi.hoisted(() => ({
  files: {} as Record<string, Blob>,
  removed: [] as string[][],
  removeError: null as { message: string } | null,
  updates: [] as { values: unknown; id: string }[],
  orphans: [] as string[],
}));

const db = {
  storage: {
    from: () => ({
      download: async (path: string) => (m.files[path] ? { data: m.files[path], error: null } : { data: null, error: { message: "absent" } }),
      remove: async (paths: string[]) => {
        m.removed.push(paths);
        return { error: m.removeError };
      },
    }),
  },
  from: () => ({
    update: (values: unknown) => ({
      eq: async (_: string, id: string) => {
        m.updates.push({ values, id });
        return { error: null };
      },
    }),
  }),
  rpc: async () => ({ data: m.orphans, error: null }),
} as unknown as SupabaseClient;

beforeEach(() => {
  m.files = {};
  m.removed = [];
  m.removeError = null;
  m.updates = [];
  m.orphans = [];
});

describe("verifyPhotos", () => {
  it("accepte une vraie image du client", async () => {
    m.files[good] = blob(JPEG);
    expect(await verifyPhotos(db, user, [good])).toBe(true);
    expect(m.removed).toEqual([]);
  });

  it("refuse et supprime un fichier qui n'est pas une image, même nommé .jpg", async () => {
    m.files[good] = blob(HTML);
    expect(await verifyPhotos(db, user, [good])).toBe(false);
    expect(m.removed).toEqual([[good]]);
  });

  it("refuse et supprime un fichier trop lourd", async () => {
    m.files[good] = new Blob([new Uint8Array(JPEG), new Uint8Array(MAX_PHOTO_BYTES)]);
    expect(await verifyPhotos(db, user, [good])).toBe(false);
    expect(m.removed).toEqual([[good]]);
  });

  it("refuse et supprime un nom que l'application ne génère pas", async () => {
    const odd = `${user}/shell.svg`;
    m.files[odd] = blob(JPEG);
    expect(await verifyPhotos(db, user, [odd])).toBe(false);
    expect(m.removed).toEqual([[odd]]);
  });

  it("refuse sans toucher un fichier d'un autre dossier ou un chemin détourné", async () => {
    const other = "11111111-1111-1111-1111-111111111111/04ad32fa-f82e-4d95-86a8-0df521987406.jpg";
    m.files[other] = blob(JPEG);
    expect(await verifyPhotos(db, user, [other])).toBe(false);
    expect(await verifyPhotos(db, user, [`${user}/../x/a.jpg`])).toBe(false);
    expect(m.removed).toEqual([]);
  });

  it("refuse un fichier introuvable", async () => {
    expect(await verifyPhotos(db, user, [good])).toBe(false);
  });
});

describe("purgePhotos", () => {
  it("supprime les fichiers puis vide la liste de la réservation", async () => {
    const removed = await purgePhotos(db, [{ id: "b1", photos: ["a.jpg", "b.jpg"] }, { id: "b2", photos: [] }, { id: "b3", photos: null }]);
    expect(removed).toBe(2);
    expect(m.removed).toEqual([["a.jpg", "b.jpg"]]);
    expect(m.updates).toEqual([{ values: { photos: [] }, id: "b1" }]);
  });

  it("garde la liste si la suppression échoue, pour réessayer plus tard", async () => {
    m.removeError = { message: "panne" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await purgePhotos(db, [{ id: "b1", photos: ["a.jpg"] }])).toBe(0);
    expect(m.updates).toEqual([]);
  });
});

describe("purgeOrphans", () => {
  it("supprime les fichiers jamais liés à une demande", async () => {
    m.orphans = ["u/x.jpg", "u/y.jpg"];
    expect(await purgeOrphans(db)).toBe(2);
    expect(m.removed).toEqual([["u/x.jpg", "u/y.jpg"]]);
  });

  it("ne fait rien s'il n'y en a pas", async () => {
    expect(await purgeOrphans(db)).toBe(0);
    expect(m.removed).toEqual([]);
  });
});
