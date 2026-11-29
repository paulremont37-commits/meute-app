// Service worker de l'app La Meute : cache de l'appli + notifications
const VERSION = "meute-v10";
const COQUILLE = ["./", "./index.html", "./app.css", "./app.js", "./manifest.webmanifest", "./icons/logo.png", "./icons/logo-beige.png", "./icons/patte.svg", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./rapport.html"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Réseau d'abord pour l'appli (toujours la dernière version), cache si hors ligne
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(
    // no-cache : on redemande toujours au serveur s'il y a une nouvelle version (GitHub Pages garde 10 min en cache sinon)
    fetch(e.request, { cache: "no-cache" })
      .then((r) => {
        const copie = r.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copie));
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("./index.html"))),
  );
});

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "La Meute", body: e.data ? e.data.text() : "" };
  }
  const taches = [
    self.registration.showNotification(d.title || "La Meute", {
      body: d.body || "",
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: d.tag,
      data: { url: d.url || "./" },
    }),
  ];
  if (typeof d.badge === "number" && self.navigator.setAppBadge) {
    taches.push(d.badge > 0 ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge());
  }
  e.waitUntil(Promise.all(taches).catch(() => {}));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const cible = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      for (const f of fenetres) {
        if (f.url.startsWith(self.registration.scope)) {
          f.postMessage({ type: "aller", url: cible });
          return f.focus();
        }
      }
      return self.clients.openWindow(cible);
    }),
  );
});
