"use client";
import Link from "next/link";
import { useState } from "react";
import Notifications from "@/components/app/Notifications";
import { message } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";
import Alert from "@/components/app/Alert";
import LinkLoader from "@/components/app/LinkLoader";
import Spinner from "@/components/app/Spinner";

type Props = {
  signedIn: boolean;
  machine: string | null;
  date: string | null;
  // Ce qui manque, et ce que le client demande : « Aucune machine n'est libre le jeudi 4 décembre. »
  text: string;
  button: string;
  login: string;
};

// « Prévenez-moi » : enregistre une alerte, que le serveur enverra dès que le matériel revient.
// À utiliser avec une key (machine + date) : l'état repart de zéro quand la demande change.
export default function StockAlert({ signedIn, machine, date, text, button, login }: Props) {
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [error, setError] = useState("");

  async function watch() {
    setStatus("busy");
    const { error } = await createClient().rpc("watch_stock", { p_machine: machine, p_date: date });
    if (error) {
      setError(message(error.message));
      return setStatus("error");
    }
    setStatus("done");
  }

  return (
    <Alert tone={status === "done" ? "success" : "warning"}>
      <div className="alertbox">
      <p>{text}</p>
      {status === "done" ? (
        <>
          <p><strong>C’est noté.</strong> Nous vous prévenons dès que c’est possible. Retrouvez vos alertes dans votre compte.</p>
          <Notifications />
        </>
      ) : signedIn ? (
        <button type="button" className="btn btn--secondary btn--sm" onClick={watch} disabled={status === "busy"} aria-busy={status === "busy"}>
          {status === "busy" && <Spinner />}
          {button}
        </button>
      ) : (
        <Link className="btn btn--secondary btn--sm" href={login}>Se connecter pour être prévenu<LinkLoader /></Link>
      )}
      {status === "error" && <Alert tone="error">{error}</Alert>}
      </div>
    </Alert>
  );
}
