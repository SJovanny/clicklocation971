import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ signUp: vi.fn(), update: vi.fn() }));

// redirect() de Next interrompt l'action en levant une exception : on la reproduit avec l'adresse visée.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/alerts", () => ({ releaseAlerts: vi.fn() }));
vi.mock("@/lib/push", () => ({ notifyAdmins: vi.fn() }));
// Sans ce mock, un environnement où Upstash est configuré (Vercel) lit les en-têtes hors requête et appelle le vrai Redis.
vi.mock("@/lib/ratelimit", () => ({ tooMany: vi.fn(async () => false), tooManyFromIp: vi.fn(async () => false) }));
vi.mock("@/lib/stripe", () => ({ cardEnabled: vi.fn(), checkoutUrl: vi.fn(), closeCheckout: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signUp: m.signUp } }) }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({
    user: { id: "client" },
    supabase: {
      from: () => ({
        update: (values: unknown) => ({
          eq: async () => {
            m.update(values);
            return { error: null };
          },
        }),
      }),
    },
  }),
}));

import { signUp } from "@/app/actions/auth";
import { updateProfile } from "@/app/actions/bookings";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const account = { full_name: "Marie", email: "marie@example.test", password: "motdepasse", phone: "0690 81 74 72" };

beforeEach(() => {
  m.signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
  m.update.mockReset();
});

describe("inscription", () => {
  it("transmet le numéro mis au format, l’adresse et ses coordonnées", async () => {
    await signUp({}, form({ ...account, address: "Palmiste 97232 Le Lamentin", address_lat: "14.64", address_lon: "-61.02" }));
    expect(m.signUp.mock.calls[0][0].options.data).toEqual({
      full_name: "Marie", phone: "+590 690 81 74 72", address: "Palmiste 97232 Le Lamentin", address_lat: 14.64, address_lon: -61.02,
    });
  });

  it("accepte une adresse tapée à la main, sans coordonnées", async () => {
    await signUp({}, form({ ...account, address: "Chemin sans nom", address_lat: "", address_lon: "" }));
    expect(m.signUp.mock.calls[0][0].options.data).toMatchObject({ address: "Chemin sans nom", address_lat: undefined });
  });

  it("ne crée pas le compte avec un numéro invalide, et garde la saisie", async () => {
    const state = await signUp({}, form({ ...account, phone: "12", address: "Palmiste" }));
    expect(state).toMatchObject({ error: "Indiquez un numéro de téléphone valide.", phone: "12", address: "Palmiste" });
    expect(m.signUp).not.toHaveBeenCalled();
  });
});

describe("profil", () => {
  it("enregistre le numéro et l’adresse", async () => {
    await expect(updateProfile(form({ full_name: "Marie", phone: "0690817472", address: "Palmiste", address_lat: "14.64", address_lon: "-61.02" })))
      .rejects.toThrow("REDIRECT /compte?profil=ok");
    expect(m.update.mock.calls).toEqual([
      [{ full_name: "Marie", phone: "+590 690 81 74 72" }],
      [{ address: "Palmiste", address_lat: 14.64, address_lon: -61.02 }],
    ]);
  });

  it("efface l’adresse et ses coordonnées quand le champ est vidé", async () => {
    await expect(updateProfile(form({ full_name: "Marie", phone: "", address: "", address_lat: "14", address_lon: "-61" })))
      .rejects.toThrow("REDIRECT /compte?profil=ok");
    expect(m.update.mock.calls[1]).toEqual([{ address: null, address_lat: null, address_lon: null }]);
  });

  it("refuse un numéro invalide sans rien écrire", async () => {
    await expect(updateProfile(form({ full_name: "Marie", phone: "12" }))).rejects.toThrow("REDIRECT /compte?erreur=invalid_phone");
    expect(m.update).not.toHaveBeenCalled();
  });
});
