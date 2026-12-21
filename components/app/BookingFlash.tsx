import { Flash } from "@/components/app/Sheet";
import { done, message } from "@/lib/errors";

/** Message bref après une action sur une réservation : succès (ok) ou refus (erreur). */
export default function BookingFlash({ ok, erreur }: { ok?: string; erreur?: string }) {
  if (erreur) return <Flash key={`e${erreur}${Date.now()}`} error>{message(erreur)}</Flash>;
  if (ok) return <Flash key={`o${ok}${Date.now()}`}>{done(ok)}</Flash>;
  return null;
}
