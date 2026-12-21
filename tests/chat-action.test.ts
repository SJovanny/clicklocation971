import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tooMany: vi.fn(async () => false),
  rpc: vi.fn(),
  booking: { id: "b1", user_id: "client" } as unknown,
  profile: { role: "client", full_name: "Marie" } as unknown,
  user: { id: "client", email: "marie@example.test" },
  notifyUser: vi.fn(),
  notifyAdmins: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("@/lib/ratelimit", () => ({ tooMany: m.tooMany }));
vi.mock("@/lib/push", () => ({ notifyUser: m.notifyUser, notifyAdmins: m.notifyAdmins }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({
    user: m.user,
    profile: m.profile,
    supabase: {
      rpc: m.rpc,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.booking }) }) }) }),
    },
  }),
}));

import { sendMessage } from "@/app/actions/chat";

const form = (body: string) => {
  const f = new FormData();
  f.set("booking", "b1");
  f.set("body", body);
  return f;
};

describe("sendMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.rpc.mockResolvedValue({ data: "m1", error: null });
    m.booking = { id: "b1", user_id: "client" };
    m.profile = { role: "client", full_name: "Marie" };
    m.user = { id: "client", email: "marie@example.test" };
  });

  it("limite de fréquence atteinte : rien n'est écrit ni notifié", async () => {
    m.tooMany.mockResolvedValueOnce(true);
    const result = await sendMessage({}, form("Bonjour"));
    expect(m.tooMany).toHaveBeenCalledWith("message", "client");
    expect(result.error).toMatch(/Trop de demandes/);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("envoie le texte à la base et prévient les administrateurs quand le client écrit", async () => {
    const result = await sendMessage({}, form("  Bonjour  "));
    expect(m.rpc).toHaveBeenCalledWith("send_booking_message", { p_booking: "b1", p_body: "  Bonjour  " });
    expect(result.sent).toBeTypeOf("number");
    expect(m.notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ title: "Message de Marie", body: "Bonjour" }));
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("prévient le client quand l'administrateur répond", async () => {
    m.profile = { role: "admin", full_name: "SY" };
    m.user = { id: "admin", email: "a@example.test" };
    await sendMessage({}, form("Envoyez une photo"));
    expect(m.notifyUser).toHaveBeenCalledWith("client", expect.objectContaining({ title: "Message de Click Location 971" }));
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });

  it("traite un administrateur qui écrit sur sa propre demande comme un client", async () => {
    m.profile = { role: "admin", full_name: "SY" };
    m.user = { id: "client", email: "a@example.test" };
    await sendMessage({}, form("test"));
    expect(m.notifyAdmins).toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });

  it("coupe l'aperçu des longs messages", async () => {
    await sendMessage({}, form("a".repeat(300)));
    const { body } = m.notifyAdmins.mock.calls[0][0] as { body: string };
    expect(body).toHaveLength(81);
    expect(body.endsWith("…")).toBe(true);
  });

  it("traduit le refus de la base et ne notifie personne", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "chat_closed" } });
    const result = await sendMessage({}, form("encore"));
    expect(result).toEqual({ error: "Cette demande est terminée : la discussion est fermée." });
    expect(m.notifyAdmins).not.toHaveBeenCalled();
    expect(m.notifyUser).not.toHaveBeenCalled();
  });
});
