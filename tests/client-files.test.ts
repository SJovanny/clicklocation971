import { beforeEach, describe, expect, it, vi } from "vitest";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  rpc: vi.fn(),
  createUser: vi.fn(),
  getUserById: vi.fn(),
  updateUserById: vi.fn(),
  generateLink: vi.fn(),
  profileUpdate: vi.fn(),
  verifyPhotos: vi.fn(async () => true),
  hasKey: true,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdmin: async () => ({ user: { id: ADMIN }, supabase: { rpc: m.rpc } }) }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/photos", () => ({ verifyPhotos: m.verifyPhotos }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://clicklocation971.test" }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () =>
    m.hasKey
      ? {
          auth: { admin: { createUser: m.createUser, getUserById: m.getUserById, updateUserById: m.updateUserById, generateLink: m.generateLink } },
          from: () => ({ update: (row: unknown) => ({ eq: () => ({ select: async () => m.profileUpdate(row) }) }) }),
        }
      : null,
}));

import { acceptQuoteForClient, createBookingForClient, createClientFile, giveAccess, redeemRewardForClient, updateClientFile } from "@/app/actions/clients";
import { accessOf, isEmail, isPlaceholderEmail } from "@/lib/clients";

const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const v of Array.isArray(value) ? value : [value]) data.append(key, v);
  return data;
};

// Une action qui redirige lève une erreur : on rend l'adresse visée.
const redirected = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return (error as Error).message;
  }
  return "no redirect";
};

beforeEach(() => {
  vi.clearAllMocks();
  m.tooMany.mockResolvedValue(false);
  m.hasKey = true;
  m.createUser.mockResolvedValue({ data: { user: { id: CLIENT } }, error: null });
  m.rpc.mockResolvedValue({ data: "b1", error: null });
  m.verifyPhotos.mockResolvedValue(true);
});

describe("lib/clients", () => {
  it("reconnaît l'identifiant technique, sans le confondre avec une vraie adresse", () => {
    expect(isPlaceholderEmail("client-abc@clients.clicklocation971.invalid")).toBe(true);
    expect(isPlaceholderEmail("CLIENT-ABC@CLIENTS.CLICKLOCATION971.INVALID")).toBe(true);
    expect(isPlaceholderEmail("marie@gmail.com")).toBe(false);
    expect(isPlaceholderEmail(null)).toBe(false);
  });

  it("dit où en est l'accès du client", () => {
    expect(accessOf({ email: "client-abc@clients.clicklocation971.invalid" })).toBe("none");
    expect(accessOf({ email: null })).toBe("none");
    expect(accessOf({ email: "marie@gmail.com" })).toBe("invited");
    expect(accessOf({ email: "marie@gmail.com", last_sign_in_at: "2026-12-17T10:00:00Z" })).toBe("active");
  });

  it("vérifie la forme d'une adresse", () => {
    expect(isEmail("marie@gmail.com")).toBe(true);
    expect(isEmail("marie@gmail")).toBe(false);
    expect(isEmail("marie @gmail.com")).toBe(false);
  });
});

describe("createClientFile", () => {
  const valid = { full_name: "Marie  Dupont", phone: "0690 81 74 72", address: "", email: "" };

  it("crée un compte avec un identifiant technique quand il n'y a pas d'e-mail", async () => {
    expect(await redirected(() => createClientFile({}, form(valid)))).toBe(`REDIRECT /admin/clients/${CLIENT}?ok=client_created`);
    const arg = m.createUser.mock.calls[0][0];
    expect(arg.email).toMatch(/^client-[0-9a-f-]{36}@clients\.clicklocation971\.invalid$/);
    expect(arg.email_confirm).toBe(true);
    expect(arg.user_metadata).toMatchObject({ full_name: "Marie Dupont", phone: "+590 690 81 74 72" });
  });

  it("garde la vraie adresse quand elle est donnée", async () => {
    await redirected(() => createClientFile({}, form({ ...valid, email: " Marie@Gmail.com " })));
    expect(m.createUser.mock.calls[0][0].email).toBe("marie@gmail.com");
  });

  it("refuse un nom trop court, un téléphone invalide ou une adresse mal formée, sans rien créer", async () => {
    expect((await createClientFile({}, form({ ...valid, full_name: "M" }))).error).toMatch(/nom du client/);
    expect((await createClientFile({}, form({ ...valid, phone: "123" }))).error).toMatch(/téléphone valide/);
    expect((await createClientFile({}, form({ ...valid, email: "pas-une-adresse" }))).error).toMatch(/pas valide/);
    expect(m.createUser).not.toHaveBeenCalled();
  });

  it("rend les champs saisis pour ne pas les perdre", async () => {
    const state = await createClientFile({}, form({ ...valid, phone: "123" }));
    expect(state).toMatchObject({ name: "Marie Dupont", phone: "123" });
  });

  it("dit quand l'adresse appartient déjà à un compte", async () => {
    m.createUser.mockResolvedValue({ data: { user: null }, error: { status: 422, code: "email_exists", message: "exists" } });
    expect((await createClientFile({}, form({ ...valid, email: "marie@gmail.com" }))).error).toMatch(/déjà utilisée/);
  });

  it("n'invente pas de succès quand le compte n'est pas créé", async () => {
    m.createUser.mockResolvedValue({ data: { user: null }, error: { status: 500, code: "unexpected", message: "boom" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await createClientFile({}, form(valid))).error).toMatch(/n’a pas pu être créée/);
  });

  it("demande la clé serveur quand elle manque, et respecte la limite de fréquence", async () => {
    m.hasKey = false;
    expect((await createClientFile({}, form(valid))).error).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    m.hasKey = true;
    m.tooMany.mockResolvedValue(true);
    expect((await createClientFile({}, form(valid))).error).toMatch(/Trop de demandes/);
    expect(m.createUser).not.toHaveBeenCalled();
  });
});

describe("updateClientFile", () => {
  it("enregistre la fiche et revient dessus", async () => {
    m.profileUpdate.mockResolvedValue({ data: [{ id: CLIENT }], error: null });
    expect(await redirected(() => updateClientFile(form({ id: CLIENT, full_name: "Marie Dupont", phone: "0690817472", address: "" })))).toBe(
      `REDIRECT /admin/clients/${CLIENT}?ok=client_updated`,
    );
    expect(m.profileUpdate.mock.calls[0][0]).toMatchObject({ full_name: "Marie Dupont", phone: "+590 690 81 74 72", address: null });
  });

  it("signale une fiche introuvable plutôt qu'un succès", async () => {
    m.profileUpdate.mockResolvedValue({ data: [], error: null });
    expect(await redirected(() => updateClientFile(form({ id: CLIENT, full_name: "Marie", phone: "0690817472" })))).toBe(`REDIRECT /admin/clients/${CLIENT}?erreur=profile_not_found`);
  });
});

describe("giveAccess", () => {
  const placeholder = { id: CLIENT, email: "client-abc@clients.clicklocation971.invalid", last_sign_in_at: null };

  beforeEach(() => {
    m.getUserById.mockResolvedValue({ data: { user: placeholder }, error: null });
    m.updateUserById.mockResolvedValue({ data: {}, error: null });
    m.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "tok/en+1" } }, error: null });
  });

  it("note l'adresse sans envoyer de lien", async () => {
    const state = await giveAccess({}, form({ id: CLIENT, intent: "email", email: "Marie@Gmail.com" }));
    expect(state).toEqual({ ok: "email_saved" });
    expect(m.updateUserById).toHaveBeenCalledWith(CLIENT, { email: "marie@gmail.com", email_confirm: true });
    expect(m.generateLink).not.toHaveBeenCalled();
  });

  it("crée un lien de connexion qui passe par la page de retour, avec le jeton encodé", async () => {
    const state = await giveAccess({}, form({ id: CLIENT, intent: "link", email: "marie@gmail.com" }));
    expect(state.link).toBe("https://clicklocation971.test/auth/callback?token_hash=tok%2Fen%2B1&type=recovery&next=%2Fnouveau-mot-de-passe");
    expect(m.generateLink).toHaveBeenCalledWith({ type: "recovery", email: "marie@gmail.com" });
  });

  it("ne change pas l'adresse quand elle est déjà celle du compte", async () => {
    m.getUserById.mockResolvedValue({ data: { user: { ...placeholder, email: "marie@gmail.com" } }, error: null });
    await giveAccess({}, form({ id: CLIENT, intent: "link", email: "marie@gmail.com" }));
    expect(m.updateUserById).not.toHaveBeenCalled();
    expect(m.generateLink).toHaveBeenCalled();
  });

  it("laisse un client déjà connecté maître de son compte", async () => {
    m.getUserById.mockResolvedValue({ data: { user: { ...placeholder, email: "marie@gmail.com", last_sign_in_at: "2026-12-17T10:00:00Z" } }, error: null });
    expect((await giveAccess({}, form({ id: CLIENT, intent: "link", email: "autre@gmail.com" }))).error).toMatch(/déjà connecté/);
    expect(m.updateUserById).not.toHaveBeenCalled();
    expect(m.generateLink).not.toHaveBeenCalled();
  });

  it("exige une vraie adresse : l'identifiant technique ne sert pas de connexion", async () => {
    expect((await giveAccess({}, form({ id: CLIENT, intent: "link" }))).error).toMatch(/pas valide/);
    expect(m.generateLink).not.toHaveBeenCalled();
  });

  it("refuse une adresse déjà prise par un autre compte", async () => {
    m.updateUserById.mockResolvedValue({ data: {}, error: { status: 422, code: "email_exists", message: "exists" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await giveAccess({}, form({ id: CLIENT, intent: "link", email: "prise@gmail.com" }));
    expect(state.error).toMatch(/déjà utilisée/);
    expect(state.link).toBeUndefined();
  });

  it("garde l'adresse enregistrée quand le lien ne peut pas être créé", async () => {
    m.generateLink.mockResolvedValue({ data: null, error: { status: 500, code: "unexpected", message: "boom" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await giveAccess({}, form({ id: CLIENT, intent: "link", email: "marie@gmail.com" }));
    expect(state).toMatchObject({ ok: "email_saved", error: expect.stringMatching(/lien n’a pas pu/) });
    expect(state.link).toBeUndefined();
  });
});

describe("createBookingForClient", () => {
  const rental = { client: CLIENT, kind: "rental", machine: "puzzi", date: "2026-12-20", phone: "0690817472", details: "", options: ["detachant"], coupon: "" };

  it("réserve une location au nom du client, sans code quand il n'y en a pas", async () => {
    expect(await redirected(() => createBookingForClient({}, form(rental)))).toBe(`REDIRECT /admin/clients/${CLIENT}?ok=booking_created`);
    expect(m.rpc).toHaveBeenCalledWith("admin_create_rental", {
      p_user: CLIENT, p_date: "2026-12-20", p_phone: "0690817472", p_details: "", p_machine: "puzzi", p_options: ["detachant"], p_pickup: null,
    });
  });

  it("transmet le code promo du client", async () => {
    await redirected(() => createBookingForClient({}, form({ ...rental, coupon: "FID-1234" })));
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ p_user: CLIENT, p_coupon: "FID-1234" });
  });

  it("réserve une prestation, photos facultatives vérifiées dans le dossier de l'administrateur", async () => {
    const service = { client: CLIENT, kind: "service", date: "2026-12-20", phone: "0690817472", details: "", items: ["canape"], address: "Rue du Test, Fort-de-France", photos: [`${ADMIN}/a.jpg`] };
    await redirected(() => createBookingForClient({}, form(service)));
    expect(m.verifyPhotos).toHaveBeenCalledWith(expect.anything(), ADMIN, [`${ADMIN}/a.jpg`]);
    expect(m.rpc).toHaveBeenCalledWith("admin_create_service", expect.objectContaining({ p_user: CLIENT, p_items: ["canape"], p_photos: [`${ADMIN}/a.jpg`] }));
  });

  it("accepte une prestation sans photo", async () => {
    const service = { client: CLIENT, kind: "service", date: "2026-12-20", phone: "0690817472", details: "", items: ["canape"], address: "Rue du Test" };
    await redirected(() => createBookingForClient({}, form(service)));
    expect(m.verifyPhotos).not.toHaveBeenCalled();
    expect(m.rpc).toHaveBeenCalledWith("admin_create_service", expect.objectContaining({ p_photos: [] }));
  });

  it("parle du client, pas de « vous », quand une réservation est déjà en cours", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "booking_in_progress" } });
    expect((await createBookingForClient({}, form(rental))).error).toMatch(/Ce client a déjà une réservation en cours/);
    m.rpc.mockResolvedValue({ data: null, error: { message: "unavailable" } });
    expect((await createBookingForClient({}, form(rental))).error).toMatch(/déjà réservée/);
  });

  it("refuse une photo qui n'est pas une image", async () => {
    m.verifyPhotos.mockResolvedValue(false);
    const state = await createBookingForClient({}, form({ client: CLIENT, kind: "service", date: "2026-12-20", phone: "0690817472", items: ["canape"], address: "Rue du Test", photos: ["x/y.jpg"] }));
    expect(state.error).toMatch(/photo/);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuse un identifiant de client invalide", async () => {
    expect((await createBookingForClient({}, form({ ...rental, client: "nimporte-quoi" }))).error).toMatch(/introuvable/);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("accord et points", () => {
  it("enregistre l'accord du client sur le devis et revient où l'on était", async () => {
    expect(await redirected(() => acceptQuoteForClient(form({ id: "b1", back: "/admin/reservations?vue=devis" })))).toBe("REDIRECT /admin/reservations?vue=devis&ok=accepted");
    expect(m.rpc).toHaveBeenCalledWith("admin_accept_quote", { p_booking: "b1" });
  });

  it("rend le refus de la base (devis par carte, déjà payé…)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "invalid_action" } });
    expect(await redirected(() => acceptQuoteForClient(form({ id: "b1", back: "/admin/clients/x" })))).toBe("REDIRECT /admin/clients/x?erreur=invalid_action");
  });

  it("échange les points du client, pas ceux de l'administrateur", async () => {
    expect(await redirected(() => redeemRewardForClient(form({ client: CLIENT, reward: "r1" })))).toBe(`REDIRECT /admin/clients/${CLIENT}?ok=redeemed_for_client`);
    expect(m.rpc).toHaveBeenCalledWith("loyalty_redeem_reward", { p_reward: "r1", p_user: CLIENT });
  });

  it("rend un solde insuffisant", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "insufficient_points" } });
    expect(await redirected(() => redeemRewardForClient(form({ client: CLIENT, reward: "r1" })))).toBe(`REDIRECT /admin/clients/${CLIENT}?erreur=insufficient_points`);
  });
});
