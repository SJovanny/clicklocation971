"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { message } from "@/lib/errors";
import { notifyAdmins, notifyUser } from "@/lib/push";
import { tooMany } from "@/lib/ratelimit";

export type ChatState = { error?: string; sent?: number };

const PREVIEW = 80;

/** Un message dans la discussion d'une prestation. La base décide qui a le droit d'écrire. */
export async function sendMessage(_: ChatState, form: FormData): Promise<ChatState> {
  const { supabase, user, profile } = await requireUser("/compte");
  if (await tooMany("message", user.id)) return { error: message("rate_limited") };
  const id = String(form.get("booking") ?? "");
  const body = String(form.get("body") ?? "");

  const { error } = await supabase.rpc("send_booking_message", { p_booking: id, p_body: body });
  if (error) return { error: message(error.message) };

  const { data: booking } = await supabase.from("bookings").select("id, user_id").eq("id", id).maybeSingle();
  if (booking) {
    const preview = body.trim().length > PREVIEW ? `${body.trim().slice(0, PREVIEW)}…` : body.trim();
    // Même règle que la base : l'administrateur qui écrit sur sa propre demande écrit en tant que client.
    const fromAdmin = profile?.role === "admin" && booking.user_id !== user.id;
    after(() =>
      fromAdmin
        ? notifyUser(booking.user_id, { title: "Message de Click Location 971", body: preview, url: "/compte", tag: `chat-${id}` })
        : notifyAdmins({ title: `Message de ${profile?.full_name || user.email}`, body: preview, url: "/admin/reservations", tag: `chat-${id}` }),
    );
  }
  revalidatePath("/compte");
  revalidatePath("/admin/reservations");
  return { sent: Date.now() };
}
