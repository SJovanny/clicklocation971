// Service worker Click Location 971 : notifications et page de secours hors connexion.
const CACHE = "clicklocation971-v1";
const OFFLINE = "/hors-ligne.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
// Rien d'autre n'est mis en cache : réservations et comptes viennent toujours du serveur.
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});

// Pastille sur l'icône de l'application (ignorée là où elle n'existe pas, comme Android qui met son propre point).
// Le serveur donne à un administrateur les non lus de sa cloche. Pour un client, on compte les notifications
// affichées qu'il n'a pas vues, et rien tant qu'il a l'application sous les yeux.
async function iconBadge(count, tag, watching) {
  if (!self.navigator.setAppBadge) return;
  if (count === undefined) {
    if (watching) return;
    const shown = await self.registration.getNotifications();
    count = shown.filter((n) => n.tag !== tag && !n.data?.seen).length + 1;
  }
  await (count ? self.navigator.setAppBadge(count) : self.navigator.clearAppBadge());
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* message illisible : notification générique */ }
  const tag = data.tag || "clicklocation971";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true }).catch(() => []);
    const watching = windows.some((w) => w.visibilityState === "visible");
    await self.registration.showNotification(data.title || "Click Location 971", {
      body: data.body || "Votre réservation a été mise à jour.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag,
      renotify: true,
      data: { url: data.url || "/compte", seen: watching },
    });
    // Les pages ouvertes se relisent aussitôt (AutoRefresh).
    windows.forEach((w) => w.postMessage({ type: "push" }));
    await iconBadge(data.count, tag, watching).catch(() => {});
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/compte", self.location.origin).href;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (open) {
      await open.focus();
      await open.navigate(target).catch(() => {});
    } else await self.clients.openWindow(target);
  })());
});
