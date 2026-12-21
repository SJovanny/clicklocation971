import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  limit: vi.fn(),
  headers: new Map<string, string>(),
  created: [] as unknown[],
}));

vi.mock("next/headers", () => ({ headers: async () => m.headers }));
vi.mock("@upstash/redis", () => ({ Redis: class { constructor(public config: unknown) {} } }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: Object.assign(
    class {
      constructor(config: unknown) {
        m.created.push(config);
      }
      limit = m.limit;
    },
    { slidingWindow: (max: number, window: string) => ({ max, window }) },
  ),
}));

const load = async () => {
  vi.resetModules();
  return import("@/lib/ratelimit");
};

const configure = () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
};

describe("limites de fréquence", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
    vi.clearAllMocks();
    m.created.length = 0;
    m.headers = new Map();
    m.limit.mockResolvedValue({ success: true });
  });

  it("ne limite rien sans Upstash, et ne lit même pas les en-têtes", async () => {
    const { tooMany, tooManyFromIp } = await load();
    expect(await tooMany("signIn", "x")).toBe(false);
    expect(await tooManyFromIp("signUp")).toBe(false);
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("refuse quand la limite est atteinte", async () => {
    configure();
    m.limit.mockResolvedValue({ success: false });
    const { tooMany } = await load();
    expect(await tooMany("createBooking", "user-1")).toBe(true);
  });

  it("laisse passer tant que la limite n’est pas atteinte", async () => {
    configure();
    const { tooMany } = await load();
    expect(await tooMany("createBooking", "user-1")).toBe(false);
    expect(m.limit).toHaveBeenCalledWith("user-1");
  });

  it("laisse passer, en le journalisant, si Upstash tombe", async () => {
    configure();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.limit.mockRejectedValue(new Error("réseau"));
    const { tooMany } = await load();
    expect(await tooMany("signIn", "x")).toBe(false);
    expect(log).toHaveBeenCalled();
  });

  it("accepte les variables de l’intégration Vercel (KV_REST_API_*)", async () => {
    vi.stubEnv("KV_REST_API_URL", "https://example.upstash.io");
    vi.stubEnv("KV_REST_API_TOKEN", "token");
    m.limit.mockResolvedValue({ success: false });
    const { tooMany } = await load();
    expect(await tooMany("signIn", "x")).toBe(true);
  });

  it("prend la première adresse de x-forwarded-for, avec l’e-mail en plus", async () => {
    configure();
    m.headers.set("x-forwarded-for", "203.0.113.7, 10.0.0.1");
    const { tooManyFromIp } = await load();
    await tooManyFromIp("signIn", "marie@example.test");
    expect(m.limit).toHaveBeenCalledWith("203.0.113.7:marie@example.test");
  });

  it("sans IP connue : pas de compteur commun à tous les visiteurs", async () => {
    configure();
    const { tooManyFromIp } = await load();
    expect(await tooManyFromIp("signUp")).toBe(false);
    expect(m.limit).not.toHaveBeenCalled();
    // avec une adresse e-mail, on limite quand même par ce compte
    await tooManyFromIp("signIn", "marie@example.test");
    expect(m.limit).toHaveBeenCalledWith("marie@example.test");
  });

  it("une règle par nom, avec son préfixe", async () => {
    configure();
    const { tooMany } = await load();
    await tooMany("signUp", "a");
    await tooMany("signUp", "b");
    await tooMany("message", "a");
    expect(m.created).toHaveLength(2);
    expect(m.created[0]).toMatchObject({ prefix: "clicklocation971:rl:signUp", limiter: { max: 3, window: "1 h" } });
  });
});
