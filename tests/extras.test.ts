import { describe, expect, it, vi } from "vitest";
import { awaitsReply, loadExtras } from "@/lib/extras";
import type { BookingMessage } from "@/lib/types";

const msg = (over: Partial<BookingMessage>): BookingMessage => ({
  id: "m", booking_id: "b1", sender_id: "u", from_admin: false, kind: "text", body: "x", amount_cents: null, created_at: "2026-12-10T10:00:00Z", ...over,
});

describe("awaitsReply", () => {
  it("attend une réponse quand le client a écrit en dernier", () => {
    expect(awaitsReply([msg({ from_admin: true }), msg({ from_admin: false })])).toBe(true);
  });
  it("n'attend rien quand l'administrateur a répondu, ou sans message", () => {
    expect(awaitsReply([msg({ from_admin: false }), msg({ from_admin: true })])).toBe(false);
    expect(awaitsReply([])).toBe(false);
    expect(awaitsReply(undefined)).toBe(false);
  });
});

function fakeSupabase({ messages = [] as BookingMessage[], signed = [] as Array<{ path: string; signedUrl: string }> } = {}) {
  const createSignedUrls = vi.fn(async () => ({ data: signed }));
  const inIds = vi.fn();
  const supabase = {
    storage: { from: () => ({ createSignedUrls }) },
    from: () => ({
      select: () => ({
        in: (...args: unknown[]) => {
          inIds(...args);
          return { order: () => ({ returns: async () => ({ data: messages }) }) };
        },
      }),
    }),
  };
  return { supabase: supabase as never, createSignedUrls, inIds };
}

describe("loadExtras", () => {
  it("ne demande rien quand il n'y a ni photo ni prestation", async () => {
    const { supabase, createSignedUrls, inIds } = fakeSupabase();
    const out = await loadExtras(supabase, [{ id: "r1", kind: "rental", photos: [] }]);
    expect(out).toEqual({ urls: {}, messages: {} });
    expect(createSignedUrls).not.toHaveBeenCalled();
    expect(inIds).not.toHaveBeenCalled();
  });

  it("signe toutes les photos en une fois et groupe les messages par demande", async () => {
    const { supabase, createSignedUrls, inIds } = fakeSupabase({
      signed: [{ path: "u/a.jpg", signedUrl: "https://x/a" }, { path: "u/b.jpg", signedUrl: "https://x/b" }],
      messages: [msg({ id: "1", booking_id: "s1" }), msg({ id: "2", booking_id: "s2" }), msg({ id: "3", booking_id: "s1" })],
    });
    const out = await loadExtras(supabase, [
      { id: "s1", kind: "service", photos: ["u/a.jpg"] },
      { id: "s2", kind: "service", photos: ["u/b.jpg"] },
      { id: "r1", kind: "rental", photos: [] },
    ]);
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(inIds).toHaveBeenCalledWith("booking_id", ["s1", "s2"]);
    expect(out.urls).toEqual({ "u/a.jpg": "https://x/a", "u/b.jpg": "https://x/b" });
    expect(out.messages.s1.map((m) => m.id)).toEqual(["1", "3"]);
    expect(out.messages.r1).toBeUndefined();
  });

  it("ignore une photo dont l'adresse n'a pas pu être signée", async () => {
    const { supabase } = fakeSupabase({ signed: [{ path: "u/a.jpg", signedUrl: "" }] });
    const out = await loadExtras(supabase, [{ id: "s1", kind: "service", photos: ["u/a.jpg"] }]);
    expect(out.urls).toEqual({});
  });
});
