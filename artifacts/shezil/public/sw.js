const CACHE_PREFIX = "shezil-pwa-";
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const APP_SHELL = [
  "/",
  "/manifest.json",
  "/favicon.svg",
  "/apple-touch-icon-180.png",
  "/apple-touch-icon-152.png",
  "/icon-192.png",
  "/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};
      try {
        payload = event.data ? event.data.json() : {};
      } catch {
        payload = { body: event.data?.text() ?? "" };
      }
      const title =
        typeof payload.title === "string" && payload.title.trim()
          ? payload.title.slice(0, 120)
          : "Shezil reminder";
      const body =
        typeof payload.body === "string" && payload.body.trim()
          ? payload.body.slice(0, 240)
          : "Your scheduled reminder is due.";
      if (typeof payload.expiresAt === "number" && Date.now() > payload.expiresAt) return;
      await self.registration.showNotification(title, {
        body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: typeof payload.tag === "string" ? payload.tag.slice(0, 120) : "shezil-reminder",
        data: { url: typeof payload.url === "string" ? payload.url : "/" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requested = new URL(
    typeof event.notification.data?.url === "string"
      ? event.notification.data.url
      : "/",
    self.location.origin,
  );
  const target = requested.origin === self.location.origin ? requested.href : `${self.location.origin}/`;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        if ("navigate" in existing) void existing.navigate(target);
        return existing.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            await caches.open(CACHE_NAME).then((cache) =>
              cache.put("/", response.clone()),
            );
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match("/");
          return cached || Response.error();
        }),
    );
    return;
  }

  if (
    url.pathname.startsWith("/assets/") ||
    APP_SHELL.some((path) => url.pathname === path)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then(async (response) => {
            if (response.ok) {
              await caches.open(CACHE_NAME).then((cache) =>
                cache.put(request, response.clone()),
              );
            }
            return response;
          }),
      ),
    );
  }
});
