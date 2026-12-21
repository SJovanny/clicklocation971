"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { sendMessage, type ChatState } from "@/app/actions/chat";
import { euros, moment } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { BookingMessage } from "@/lib/types";
import Alert from "@/components/app/Alert";
import Spinner from "@/components/app/Spinner";

const POLL_MS = 8000;

/**
 * Discussion d'une prestation. Pas de temps réel : les messages sont relus toutes les 8 secondes tant que la
 * discussion est visible, et aussitôt après un envoi. `me` dit de quel côté on écrit.
 */
export default function Chat({ bookingId, initial, me, open, accepted }: { bookingId: string; initial: BookingMessage[]; me: "client" | "admin"; open: boolean; accepted: boolean }) {
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [state, action, pending] = useActionState<ChatState, FormData>(sendMessage, {});
  const list = useRef<HTMLOListElement>(null);

  // Un rechargement de la page apporte une discussion plus fraîche que celle qu'on affiche.
  useEffect(() => setMessages(initial), [initial]);

  useEffect(() => {
    let current = true;
    const refresh = async () => {
      const { data } = await createClient().from("booking_messages").select("*").eq("booking_id", bookingId).order("created_at").returns<BookingMessage[]>();
      if (current && data) setMessages((old) => (old.length === data.length && old.at(-1)?.id === data.at(-1)?.id ? old : data));
    };
    const tick = () => {
      // Discussion cachée (fenêtre fermée, onglet en arrière-plan) : on ne dérange pas le serveur.
      if (!document.hidden && list.current && list.current.getClientRects().length > 0) void refresh();
    };
    const timer = setInterval(tick, POLL_MS);
    if (state.sent) {
      setText("");
      void refresh();
    }
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [bookingId, state.sent]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages.length]);

  const mine = (m: BookingMessage) => m.from_admin === (me === "admin");
  // Seul le dernier devis est valable : un devis modifié remplace les précédents.
  const lastQuote = messages.findLast((m) => m.kind === "quote")?.id;
  const quoteState = (m: BookingMessage) => (m.id !== lastQuote ? "Remplacé" : accepted ? "Accepté" : open ? "En attente d’acceptation" : "Non accepté");
  return (
    <section className="chat" aria-label="Discussion">
      {messages.length === 0 ? (
        <p className="chat__empty">{me === "admin" ? "Aucun message. Écrivez au client pour préciser sa demande, puis proposez un prix." : "Écrivez-nous pour préciser votre demande. Nous vous répondons avec un devis."}</p>
      ) : (
        <ol className="chat__list" ref={list} aria-live="polite">
          {messages.map((m) => (
            <li key={m.id} className={`chat__msg${mine(m) ? " chat__msg--me" : ""}${m.kind === "quote" ? " chat__msg--quote" : ""}${m.kind === "quote" && m.id !== lastQuote ? " chat__msg--old" : ""}`}>
              {m.kind === "quote" ? (
                <p>
                  <small>Devis · {quoteState(m)}</small>
                  <strong>{euros(m.amount_cents)}</strong>
                  {m.body !== "Devis" && <span>{m.body}</span>}
                </p>
              ) : (
                <p>{m.body}</p>
              )}
              <small>{m.from_admin ? "Click Location 971" : "Client"} · {moment(m.created_at)}</small>
            </li>
          ))}
        </ol>
      )}
      {open ? (
        <form
          className="chat__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            const data = new FormData(e.currentTarget);
            startTransition(() => action(data));
          }}
        >
          <input type="hidden" name="booking" value={bookingId} />
          <label className="sr-only" htmlFor={`msg-${bookingId}`}>Votre message</label>
          <textarea id={`msg-${bookingId}`} name="body" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Votre message" />
          <button type="submit" className="btn btn--primary btn--sm" disabled={pending || !text.trim()} aria-busy={pending}>{pending && <Spinner />}Envoyer</button>
          {state.error && <Alert tone="error">{state.error}</Alert>}
        </form>
      ) : (
        <p className="chat__empty">Cette demande est terminée : la discussion est fermée.</p>
      )}
    </section>
  );
}
