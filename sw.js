// Service worker: makes the hub installable as a desktop app and shows its desktop alerts.
// It doesn't cache anything, so every visit loads the latest version of the site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// clicking an alert brings the hub forward and opens the thing it was about
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const ref = e.notification.data || null;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find(w => w.url.startsWith(self.registration.scope)) || wins[0];
    if (win){ await win.focus(); if (ref) win.postMessage({ type: "hub-open", ref }); return; }
    await self.clients.openWindow(self.registration.scope);
  })());
});
