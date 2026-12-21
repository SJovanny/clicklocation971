import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  user: { id: "client" } as { id: string } | null,
  rpc: vi.fn(),
  revalidatePath: vi.fn(),
  // Résultat de la prochaine écriture dans une table de l'administration, et ce qu'elle a reçu.
  write: { data: [{ id: "x" }] as unknown, error: null as { code?: string } | null },
  written: [] as { table: string; op: string; values?: unknown }[],
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));

// Un constructeur de requêtes minimal : chaque maillon renvoie le même objet, et l'attendre donne le résultat programmé.
function query(table: string, op: string, values?: unknown) {
  m.written.push({ table, op, values });
  const chain: Record<string, unknown> = {};
  for (const name of ["eq", "is", "select"]) chain[name] = () => chain;
  chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: m.write.data, error: m.write.error });
  return chain;
}
const supabase = {
  rpc: (...args: unknown[]) => m.rpc(...args),
  from: (table: string) => ({
    insert: (values: unknown) => query(table, "insert", values),
    update: (values: unknown) => query(table, "update", values),
    delete: () => query(table, "delete"),
  }),
};
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ supabase, user: m.user, profile: null }),
  requireUser: async () => ({ supabase, user: m.user }),
  requireAdmin: async () => ({ supabase, user: { id: "admin" } }),
}));

import { checkCoupon, redeemReward } from "@/app/actions/loyalty";
import { adjustPoints, deleteCoupon, deleteReward, saveCoupon, saveReward, saveSettings } from "@/app/actions/promotions";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const redirectOf = async (action: () => Promise<unknown>) => {
  try {
    await action();
  } catch (error) {
    return (error as Error).message;
  }
  return "no redirect";
};
const UUID = "5b0d1f0e-6c3a-4a56-9d7e-0c2b9a1f3e44";

beforeEach(() => {
  vi.clearAllMocks();
  m.tooMany.mockResolvedValue(false);
  m.user = { id: "client" };
  m.write = { data: [{ id: "x" }], error: null };
  m.written = [];
});

describe("checkCoupon", () => {
  const preview = (row: Record<string, unknown>) => m.rpc.mockResolvedValue({ data: [row], error: null });

  it("refuse un visiteur", async () => {
    m.user = null;
    expect(await checkCoupon("PROMO", 3500)).toMatchObject({ ok: false, error: expect.stringMatching(/Connectez-vous/) });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("limite les essais pour qu'on ne devine pas les codes", async () => {
    m.tooMany.mockResolvedValue(true);
    expect(await checkCoupon("PROMO", 3500)).toMatchObject({ ok: false, error: expect.stringMatching(/Trop de demandes/) });
    expect(m.tooMany).toHaveBeenCalledWith("coupon", "client");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("n'interroge pas la base pour un code vide", async () => {
    expect(await checkCoupon("   ", 3500)).toMatchObject({ ok: false });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("renvoie la remise calculée par la base", async () => {
    preview({ out_discount_cents: 350, out_discount_type: "percent", out_discount_value: 10, out_error: null });
    expect(await checkCoupon(" promo10 ", 3500)).toEqual({ ok: true, discountCents: 350, type: "percent", value: 10 });
    expect(m.rpc).toHaveBeenCalledWith("preview_coupon", { p_code: "promo10", p_subtotal_cents: 3500 });
  });

  it("pour un client servi par l'administrateur, demande l'aperçu de ce client", async () => {
    m.rpc.mockResolvedValue({ data: [{ out_discount_cents: 100, out_discount_type: "fixed", out_discount_value: 100, out_error: null }], error: null });
    const client = "22222222-2222-4222-8222-222222222222";
    await checkCoupon("FID-1", 3500, client);
    expect(m.rpc).toHaveBeenCalledWith("preview_coupon", { p_code: "FID-1", p_subtotal_cents: 3500, p_user: client });
    // Un identifiant qui n'en est pas un n'est jamais transmis.
    await checkCoupon("FID-1", 3500, "pas-un-uuid");
    expect(m.rpc).toHaveBeenLastCalledWith("preview_coupon", { p_code: "FID-1", p_subtotal_cents: 3500 });
  });

  it("traduit l'erreur de la base", async () => {
    preview({ out_discount_cents: 0, out_discount_type: null, out_discount_value: null, out_error: "coupon_expired" });
    expect(await checkCoupon("VIEUX", 3500)).toEqual({ ok: false, error: "Ce code promo a expiré." });
  });

  it("une prestation n'a pas de prix : le sous-total est vide", async () => {
    preview({ out_discount_cents: 0, out_discount_type: "percent", out_discount_value: 20, out_error: null });
    await checkCoupon("PRESTA", null);
    expect(m.rpc).toHaveBeenCalledWith("preview_coupon", { p_code: "PRESTA", p_subtotal_cents: null });
    // un sous-total absurde venu du navigateur est ignoré plutôt que transmis
    await checkCoupon("PRESTA", -5);
    expect(m.rpc).toHaveBeenLastCalledWith("preview_coupon", { p_code: "PRESTA", p_subtotal_cents: null });
  });

  it("une panne de la base ne passe pas pour un code inconnu", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await checkCoupon("PROMO", 3500)).toMatchObject({ ok: false, error: expect.stringMatching(/erreur est survenue/) });
  });
});

describe("redeemReward", () => {
  it("échange et revient au compte", async () => {
    m.rpc.mockResolvedValue({ data: [{ out_coupon_code: "FID-X" }], error: null });
    expect(await redirectOf(() => redeemReward(form({ reward: UUID })))).toBe("REDIRECT /compte?ok=redeemed#fidelite");
    expect(m.rpc).toHaveBeenCalledWith("loyalty_redeem_reward", { p_reward: UUID });
  });

  it("points insuffisants : le code d'erreur de la base arrive au compte", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "insufficient_points" } });
    expect(await redirectOf(() => redeemReward(form({ reward: UUID })))).toBe("REDIRECT /compte?erreur=insufficient_points#fidelite");
  });

  it("trop d'échanges : rien n'est demandé à la base", async () => {
    m.tooMany.mockResolvedValue(true);
    expect(await redirectOf(() => redeemReward(form({ reward: UUID })))).toBe("REDIRECT /compte?erreur=rate_limited#fidelite");
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("codes promo (administration)", () => {
  const coupon = { code: "ete10", discount_type: "percent", discount_value: "10", is_active: "on" };

  it("crée un code attribué à l'administrateur", async () => {
    expect(await redirectOf(() => saveCoupon(form(coupon)))).toBe("REDIRECT /admin/promotions?ok=coupon_saved");
    expect(m.written[0]).toMatchObject({ table: "coupons", op: "insert", values: { code: "ETE10", created_by: "admin", discount_value: 10 } });
  });

  it("modifie un code existant sans toucher aux bons personnels", async () => {
    expect(await redirectOf(() => saveCoupon(form({ ...coupon, id: UUID })))).toBe("REDIRECT /admin/promotions?ok=coupon_saved");
    expect(m.written[0]).toMatchObject({ table: "coupons", op: "update" });
  });

  it("refuse une saisie invalide sans rien écrire", async () => {
    expect(await redirectOf(() => saveCoupon(form({ ...coupon, discount_value: "150" })))).toBe("REDIRECT /admin/promotions?erreur=coupon_form_value");
    expect(m.written).toEqual([]);
  });

  it("signale un code déjà pris", async () => {
    m.write = { data: null, error: { code: "23505" } };
    expect(await redirectOf(() => saveCoupon(form(coupon)))).toBe("REDIRECT /admin/promotions?erreur=coupon_exists");
  });

  it("un code introuvable n'est pas annoncé comme enregistré", async () => {
    m.write = { data: [], error: null };
    expect(await redirectOf(() => saveCoupon(form({ ...coupon, id: UUID })))).toBe("REDIRECT /admin/promotions?erreur=not_found");
  });

  it("supprime un code, sauf s'il a déjà servi", async () => {
    expect(await redirectOf(() => deleteCoupon(form({ id: UUID })))).toBe("REDIRECT /admin/promotions?ok=coupon_deleted");
    m.write = { data: null, error: { code: "23503" } };
    expect(await redirectOf(() => deleteCoupon(form({ id: UUID })))).toBe("REDIRECT /admin/promotions?erreur=coupon_in_use");
  });
});

describe("fidélité (administration)", () => {
  it("enregistre le taux de points seul", async () => {
    expect(await redirectOf(() => saveSettings(form({ points_per_euro: "2" })))).toBe("REDIRECT /admin/fidelite?ok=settings_saved");
    expect(m.written[0]).toMatchObject({ table: "loyalty_settings", op: "update", values: { points_per_euro: 2 } });
    expect(m.written[0].values).not.toHaveProperty("discount_every");
  });

  it("refuse un réglage invalide sans rien écrire", async () => {
    expect(await redirectOf(() => saveSettings(form({ discount_every: "1", discount_percent: "10" })))).toBe("REDIRECT /admin/fidelite?erreur=settings_form_every");
    expect(m.written).toEqual([]);
  });

  it("crée, modifie et supprime une récompense", async () => {
    const reward = { name: "5 € de réduction", points_cost: "100", discount_type: "fixed", discount_value: "5" };
    expect(await redirectOf(() => saveReward(form(reward)))).toBe("REDIRECT /admin/fidelite?ok=reward_saved");
    expect(m.written[0]).toMatchObject({ table: "loyalty_rewards", op: "insert", values: { discount_value: 500, is_active: false } });
    expect(await redirectOf(() => saveReward(form({ ...reward, id: UUID, is_active: "on" })))).toBe("REDIRECT /admin/fidelite?ok=reward_saved");
    expect(m.written[1]).toMatchObject({ op: "update", values: { is_active: true } });
    expect(await redirectOf(() => deleteReward(form({ id: UUID })))).toBe("REDIRECT /admin/fidelite?ok=reward_deleted");
  });

  it("ajuste les points d'un client et renvoie à sa fiche", async () => {
    m.rpc.mockResolvedValue({ data: 51, error: null });
    expect(await redirectOf(() => adjustPoints(form({ id: UUID, points: "20", reason: "Geste commercial" })))).toBe(`REDIRECT /admin/clients/${UUID}?ok=points_adjusted`);
    expect(m.rpc).toHaveBeenCalledWith("admin_adjust_loyalty_points", { p_user: UUID, p_points: 20, p_reason: "Geste commercial" });
  });

  it("un solde qui deviendrait négatif est refusé par la base", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "insufficient_points" } });
    expect(await redirectOf(() => adjustPoints(form({ id: UUID, points: "-500", reason: "Erreur" })))).toBe(`REDIRECT /admin/clients/${UUID}?erreur=insufficient_points`);
  });

  it("refuse un identifiant qui n'est pas un client, et un ajustement sans motif", async () => {
    expect(await redirectOf(() => adjustPoints(form({ id: "../../x", points: "5", reason: "ok ok" })))).toBe("REDIRECT /admin/clients?erreur=profile_not_found");
    expect(await redirectOf(() => adjustPoints(form({ id: UUID, points: "5", reason: " " })))).toBe(`REDIRECT /admin/clients/${UUID}?erreur=invalid_reason`);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
