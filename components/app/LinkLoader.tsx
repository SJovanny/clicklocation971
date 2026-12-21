"use client";
import { useEffect, useRef } from "react";
import { useLinkStatus } from "next/link";
import Spinner from "@/components/app/Spinner";

export function LoadingPill() {
  const ref = useRef<HTMLSpanElement>(null);
  // popover : au-dessus des modales, et sans hériter de l'opacité du lien.
  useEffect(() => ref.current?.showPopover?.(), []);
  return (
    <span ref={ref} popover="manual" className="linkload" role="status">
      <Spinner /> Chargement…
    </span>
  );
}

/** À placer dans un <Link> : indicateur affiché entre le clic et l'arrivée de la page. */
export default function LinkLoader() {
  const { pending } = useLinkStatus();
  return pending ? <LoadingPill /> : null;
}
