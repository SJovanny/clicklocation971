"use client";
import { useRef, useState } from "react";
import { deleteAccount } from "@/app/actions/auth";
import Alert from "@/components/app/Alert";
import ConfirmDialog from "@/components/app/ConfirmDialog";
import { forgetDevice } from "@/components/app/Notifications";
import Spinner from "@/components/app/Spinner";

// Suppression du compte : bouton rouge, confirmation, puis retour à la page de connexion.
export default function DeleteAccount() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    await forgetDevice();
    // En cas de succès l'action redirige : on ne revient ici qu'avec une erreur.
    const res = await deleteAccount();
    if (res?.error) setError(res.error);
    setBusy(false);
  }

  return (
    <div className="delete-account">
      {error && <Alert tone="error">{error}</Alert>}
      <p>
        Supprimer votre compte efface votre profil, vos points de fidélité et vos réservations non réglées. Les
        justificatifs de paiement sont conservés dix ans, comme la loi l’exige.
      </p>
      <button
        type="button"
        className="btn btn--primary btn--sm btn--danger-solid"
        disabled={busy}
        aria-busy={busy}
        onClick={() => dialog.current?.showModal()}
      >
        {busy && <Spinner />}
        Supprimer mon compte
      </button>
      <ConfirmDialog
        ref={dialog}
        danger
        message="Supprimer définitivement votre compte ? Cette action est irréversible : vous ne pourrez plus vous connecter avec cette adresse ni récupérer vos points."
        onConfirm={run}
      />
    </div>
  );
}
