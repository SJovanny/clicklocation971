"use client";
import Link from "next/link";
import { startTransition, useEffect, useState } from "react";
import { clearNotifications, deleteNotification, markNotificationsSeen } from "@/app/actions/admin";
import { SheetButton } from "@/components/app/Sheet";
import type { AdminNotification } from "@/lib/types";
import LinkLoader from "@/components/app/LinkLoader";
import Submit from "@/components/app/Submit";
import { syncAdminBadge } from "@/lib/badge";

export type BellItem = AdminNotification & { unread: boolean; when: string };

/**
 * Cloche de l'administration : les derniers événements à traiter, avec le nombre de non lus.
 * La liste suit les relectures de la page (AutoRefresh).
 * Ouvrir la cloche marque tout comme lu, mais les lignes nouvelles restent en évidence tant qu'elle est ouverte.
 */
export default function AdminBell({ items }: { items: BellItem[] }) {
  const [fresh, setFresh] = useState<string[]>([]);
  const unread = items.filter((i) => i.unread).length;

  // La pastille de l'icône suit la cloche, y compris quand la lecture a eu lieu sur un autre appareil (d'où « items »).
  useEffect(() => {
    syncAdminBadge(unread).catch(() => {});
  }, [items, unread]);

  const open = () => {
    setFresh(items.filter((i) => i.unread).map((i) => i.id));
    if (unread > 0) startTransition(() => void markNotificationsSeen());
  };

  const label = unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications";
  return (
    <SheetButton
      title="Notifications"
      className="bell"
      closeOnNavigate
      onOpen={open}
      label={
        <>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" />
            <path d="M10 19a2 2 0 0 0 4 0" />
          </svg>
          {unread > 0 && <span className="bell__count" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
          <span className="sr-only">{label}</span>
        </>
      }
    >
      {items.length === 0 ? (
        <p>Rien pour le moment. Les nouvelles demandes, devis acceptés, paiements et messages apparaîtront ici.</p>
      ) : (
        <>
        <form action={clearNotifications} className="bell__clear">
          <input type="hidden" name="until" value={items[0].created_at} />
          <Submit className="btn btn--secondary btn--sm btn--danger" confirm="Supprimer toutes les notifications ? Elles disparaîtront pour tous les administrateurs." danger>
            Tout supprimer
          </Submit>
        </form>
        <ul className="bell__list">
          {items.map((i) => (
            <li key={i.id} className="bell__row">
              <Link href={i.url} className={fresh.includes(i.id) || i.unread ? "bell__item bell__item--new" : "bell__item"} onClick={(e) => {
                // Vers une autre page, la modale se ferme à l’arrivée (closeOnNavigate) : le loader reste visible.
                if (e.currentTarget.href === window.location.href) e.currentTarget.closest("dialog")?.close();
              }}>
                <strong>{i.title}</strong>
                <span>{i.body}</span>
                <time dateTime={i.created_at}>{i.when}</time>
                <LinkLoader />
              </Link>
              <form action={deleteNotification}>
                <input type="hidden" name="id" value={i.id} />
                <Submit className="sheet__x bell__del"><span aria-hidden="true">×</span><span className="sr-only">Supprimer « {i.title} »</span></Submit>
              </form>
            </li>
          ))}
        </ul>
        </>
      )}
    </SheetButton>
  );
}
