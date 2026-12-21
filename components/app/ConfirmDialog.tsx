"use client";
import { ToneIcon } from "@/components/app/Alert";

/** Fenêtre de confirmation de l'application, à la place de la boîte du navigateur. */
export default function ConfirmDialog({ ref, message, danger, onConfirm }: {
  ref: React.RefObject<HTMLDialogElement | null>; message: string; danger?: boolean; onConfirm: () => void;
}) {
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} className={`confirm${danger ? " confirm--danger" : ""}`} aria-label="Confirmation" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="confirm__box">
        <ToneIcon tone="warning" />
        <p>{message}</p>
        <div className="confirm__btns">
          <button type="button" className="btn btn--secondary" onClick={close} autoFocus>Retour</button>
          <button type="button" className="btn btn--primary" onClick={() => { close(); onConfirm(); }}>Confirmer</button>
        </div>
      </div>
    </dialog>
  );
}
