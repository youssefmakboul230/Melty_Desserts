// Shows "new order" notifications on staff devices. It is registered only from the admin and never touches page loads.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* shown with the default text */ }
  event.waitUntil(self.registration.showNotification(m.title || "Melty Desserts", {
    body: m.body || "", tag: m.tag || undefined, renotify: Boolean(m.tag), lang: "ar", dir: "rtl",
    icon: "/brand/app-192.png", badge: "/brand/badge-96.png", vibrate: [300, 150, 300, 150, 300], data: { url: m.url || "/ar/admin" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/ar/admin", self.location.origin);
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});
