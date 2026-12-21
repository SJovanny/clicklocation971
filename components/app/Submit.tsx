"use client";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import ConfirmDialog from "@/components/app/ConfirmDialog";
import Spinner from "@/components/app/Spinner";

type Props = {
  children: React.ReactNode;
  className?: string;
  // Question posée avant l'envoi ; danger : l'action détruit ou rembourse.
  confirm?: string;
  danger?: boolean;
  formAction?: (form: FormData) => void | Promise<void>;
  formNoValidate?: boolean;
  name?: string;
  value?: string;
};

// Bouton d'envoi : désactivé pendant le traitement, avec un loader sur le bouton cliqué.
export default function Submit({ children, className = "btn btn--primary", confirm, danger, formAction, formNoValidate, name, value }: Props) {
  const { pending } = useFormStatus();
  // Un formulaire peut avoir plusieurs boutons : seul celui qu'on a utilisé tourne.
  const [clicked, setClicked] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  useEffect(() => {
    if (!pending) setClicked(false);
  }, [pending]);
  const busy = pending && clicked;

  return (
    <>
      <button
        ref={button}
        type="submit"
        name={name}
        value={value}
        formAction={formAction}
        formNoValidate={formNoValidate}
        className={className}
        disabled={pending}
        aria-busy={busy}
        onClick={(e) => {
          const form = e.currentTarget.form;
          // Champ manquant : on laisse le navigateur le signaler, sans loader ni question.
          if (!formNoValidate && form && !form.checkValidity()) return;
          if (confirm && !confirmed.current) {
            e.preventDefault();
            dialog.current?.showModal();
            return;
          }
          setClicked(true);
        }}
      >
        {busy && <Spinner />}
        {children}
      </button>
      {confirm && (
        <ConfirmDialog
          ref={dialog}
          message={confirm}
          danger={danger}
          onConfirm={() => {
            confirmed.current = true;
            // click() plutôt que requestSubmit() : même chemin qu'un envoi direct.
            button.current?.click();
            confirmed.current = false;
          }}
        />
      )}
    </>
  );
}
