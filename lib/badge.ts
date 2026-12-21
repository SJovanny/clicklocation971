// Pastille sur l'icône de l'application installée ; sans effet là où le navigateur ne la gère pas.

// La cloche ne charge que les dernières notifications : la pastille s'arrête au même nombre.
export const BELL_KEPT = 30;

export function setBadge(count: number) {
  (count > 0 ? navigator.setAppBadge?.(count) : navigator.clearAppBadge?.())?.catch(() => {});
}

const registration = () => navigator.serviceWorker?.getRegistration();

// Administrateur : la pastille n'est posée que sur un appareil abonné, pour que « Désactiver » l'enlève vraiment.
export async function syncAdminBadge(count: number) {
  const subscription = await (await registration())?.pushManager?.getSubscription();
  setBadge(subscription ? count : 0);
}

// Client : ouvrir l'application vaut lecture. Les notifications sont fermées pour ne pas être recomptées ensuite.
export async function clearSeen() {
  setBadge(0);
  (await (await registration())?.getNotifications())?.forEach((n) => n.close());
}
