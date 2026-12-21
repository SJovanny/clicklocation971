import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(),
  tooManyFromIp: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  exchange: vi.fn(),
  verify: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany, tooManyFromIp: m.tooManyFromIp }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: null }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { signInWithPassword: m.signIn, signUp: m.signUp, resetPasswordForEmail: m.reset, exchangeCodeForSession: m.exchange, verifyOtp: m.verify },
  }),
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseConfig: () => ({ url: "https://x.test", key: "k" }) }));

import { NextRequest } from "next/server";
import { confirmEmailLink, requestPasswordReset, signIn, signUp } from "@/app/actions/auth";
import { GET as callback } from "@/app/auth/callback/route";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe("limites sur les actions d’authentification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.tooMany.mockResolvedValue(false);
    m.tooManyFromIp.mockResolvedValue(false);
    m.signIn.mockResolvedValue({ error: { code: "invalid_credentials" } });
    m.signUp.mockResolvedValue({ data: { session: null }, error: null });
    m.reset.mockResolvedValue({});
  });

  it("signIn : la clé combine l’IP et l’adresse en minuscules, et Supabase n’est pas appelé une fois bloqué", async () => {
    m.tooManyFromIp.mockResolvedValueOnce(true);
    const state = await signIn({}, form({ email: "Marie@Example.test", password: "x" }));
    expect(m.tooManyFromIp).toHaveBeenCalledWith("signIn", "marie@example.test");
    expect(state.error).toMatch(/Trop de demandes/);
    expect(state.email).toBe("Marie@Example.test");
    expect(m.signIn).not.toHaveBeenCalled();
  });

  it("signIn : passe quand rien n’est dépassé", async () => {
    const state = await signIn({}, form({ email: "a@b.test", password: "x" }));
    expect(m.signIn).toHaveBeenCalled();
    expect(state.error).toMatch(/incorrect/);
  });

  it("signUp : bloqué avant tout envoi d’e-mail", async () => {
    m.tooManyFromIp.mockResolvedValue(true);
    const state = await signUp({}, form({ email: "a@b.test", full_name: "A", phone: "0690 81 74 72", password: "motdepasse" }));
    expect(state.error).toMatch(/Trop de demandes/);
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it("signUp : un échec d’envoi d’e-mail (SMTP) est nommé et journalisé", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.signUp.mockResolvedValue({ data: {}, error: { status: 500, code: "unexpected_failure", message: "Error sending confirmation email" } });
    const state = await signUp({}, form({ email: "a@b.test", full_name: "A", phone: "0690 81 74 72", password: "motdepasse" }));
    expect(state.error).toMatch(/e-mail de confirmation n’a pas pu partir/);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("réinitialisation : même réponse bloquée ou non, et aucun e-mail une fois bloquée", async () => {
    const ok = await requestPasswordReset({}, form({ email: "a@b.test" }));
    expect(m.reset).toHaveBeenCalledTimes(1);
    m.tooMany.mockResolvedValue(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const blocked = await requestPasswordReset({}, form({ email: "a@b.test" }));
    expect(blocked).toEqual(ok);
    expect(m.reset).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("limite de fréquence"), "même adresse");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("a@b.test");
    warn.mockRestore();
  });

  it("retour de connexion : bloqué, le code n’est pas échangé et le visiteur revient à la connexion", async () => {
    m.tooManyFromIp.mockResolvedValueOnce(true);
    const res = await callback(new NextRequest("https://clicklocation971.test/auth/callback?code=abc&next=/compte"));
    expect(m.tooManyFromIp).toHaveBeenCalledWith("callback");
    expect(res.headers.get("location")).toBe("https://clicklocation971.test/connexion?erreur=rate_limited&next=%2Fcompte");
    expect(m.exchange).not.toHaveBeenCalled();
  });

  it("retour de connexion : passe quand rien n’est dépassé", async () => {
    m.exchange.mockResolvedValue({ error: null });
    const res = await callback(new NextRequest("https://clicklocation971.test/auth/callback?code=abc&next=/compte"));
    expect(m.exchange).toHaveBeenCalledWith("abc");
    expect(res.headers.get("location")).toBe("https://clicklocation971.test/compte");
  });

  const redirectOf = (run: () => Promise<unknown>) => run().then(() => "", (e: Error) => e.message);

  it("lien de réinitialisation : le jeton n’est vérifié qu’à l’envoi du formulaire, puis on va choisir le mot de passe", async () => {
    m.verify.mockResolvedValue({ error: null });
    const to = await redirectOf(() => confirmEmailLink(form({ token_hash: "h", next: "/nouveau-mot-de-passe" })));
    expect(m.verify).toHaveBeenCalledWith({ token_hash: "h", type: "recovery" });
    expect(to).toBe("REDIRECT /nouveau-mot-de-passe");
  });

  it("lien de réinitialisation : jeton refusé, retour à la connexion avec l’erreur journalisée", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.verify.mockResolvedValue({ error: { status: 403, code: "otp_expired", message: "expired" } });
    const to = await redirectOf(() => confirmEmailLink(form({ token_hash: "h", next: "/nouveau-mot-de-passe" })));
    expect(to).toBe("REDIRECT /connexion?erreur=lien&next=%2Fnouveau-mot-de-passe");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("lien de réinitialisation : destination externe ignorée, sans jeton rien n’est vérifié, limite respectée", async () => {
    m.verify.mockResolvedValue({ error: null });
    expect(await redirectOf(() => confirmEmailLink(form({ token_hash: "h", next: "//pirate.test" })))).toBe("REDIRECT /nouveau-mot-de-passe");
    m.verify.mockClear();
    expect(await redirectOf(() => confirmEmailLink(form({ next: "/nouveau-mot-de-passe" })))).toMatch(/erreur=lien/);
    m.tooManyFromIp.mockResolvedValueOnce(true);
    expect(await redirectOf(() => confirmEmailLink(form({ token_hash: "h" })))).toMatch(/erreur=rate_limited/);
    expect(m.verify).not.toHaveBeenCalled();
  });

  it("lien de confirmation d’inscription : type « email » vérifié, retour par défaut sur le compte, type inconnu ramené à la réinitialisation", async () => {
    m.verify.mockResolvedValue({ error: null });
    expect(await redirectOf(() => confirmEmailLink(form({ token_hash: "h", type: "email" })))).toBe("REDIRECT /compte");
    expect(m.verify).toHaveBeenLastCalledWith({ token_hash: "h", type: "email" });
    expect(await redirectOf(() => confirmEmailLink(form({ token_hash: "h", type: "magiclink", next: "/reserver" })))).toBe("REDIRECT /reserver");
    expect(m.verify).toHaveBeenLastCalledWith({ token_hash: "h", type: "recovery" });
  });
});
