"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ToneIcon } from "@/components/app/Alert";

function Body({ title, subtitle, onClose, children }: { title: string; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="sheet__box">
      <div className="sheet__grip" aria-hidden="true" />
      <header className="sheet__head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="sheet__x" onClick={onClose} aria-label="Fermer">×</button>
      </header>
      <div className="sheet__body">{children}</div>
    </div>
  );
}

const outside = (e: React.MouseEvent<HTMLDialogElement>) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};

/** Bouton qui ouvre une modale (feuille en bas sur mobile, fenêtre centrée sur grand écran). */
export function SheetButton({ label, title, className = "btn btn--secondary", closeOnNavigate, onOpen, children }: {
  label: React.ReactNode; title: string; className?: string; closeOnNavigate?: boolean; onOpen?: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const here = `${usePathname()}?${useSearchParams()}`;
  const last = useRef(here);
  useEffect(() => {
    if (closeOnNavigate && last.current !== here) ref.current?.close();
    last.current = here;
  }, [here, closeOnNavigate]);
  return (
    <>
      <button type="button" className={className} onClick={() => { ref.current?.showModal(); onOpen?.(); }} aria-haspopup="dialog">{label}</button>
      <dialog ref={ref} className="sheet" aria-label={title} onClick={outside}>
        <Body title={title} onClose={() => ref.current?.close()}>{children}</Body>
      </dialog>
    </>
  );
}

/** Modale pilotée par l'adresse : ouverte tant que le jour est dans l'URL, fermer = retirer le jour. */
export function DaySheet({ title, subtitle, closeHref, children }: {
  title: string; subtitle?: React.ReactNode; closeHref: string; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClick={outside} // Une confirmation ouverte dans la modale se ferme sans fermer le jour.
      onClose={(e) => { if (e.target === e.currentTarget) router.replace(closeHref, { scroll: false }); }}>
      <Body title={title} subtitle={subtitle} onClose={() => ref.current?.close()}>{children}</Body>
    </dialog>
  );
}

/** Message bref affiché au-dessus des modales (couche supérieure). */
export function Flash({ error, children }: { error?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showPopover();
    const t = setTimeout(() => el.hidePopover(), 3500);
    return () => { clearTimeout(t); if (el.matches(":popover-open")) el.hidePopover(); };
  }, []);
  return (
    <div ref={ref} popover="manual" className={`flash${error ? " flash--error" : ""}`} role={error ? "alert" : "status"}>
      <ToneIcon tone={error ? "error" : "success"} />
      {children}
    </div>
  );
}
