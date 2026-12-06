const CACHE_NAME = "dcds-shell-v6";
const CACHE_PREFIX = "dcds-";
const APP_SCOPE_PATH = new URL(self.registration.scope).pathname;
const OFFLINE_URL = new URL("./offline.html", self.location.href).href;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.mode !== "navigate" ||
    !url.pathname.startsWith(APP_SCOPE_PATH)
  ) return;

  event.respondWith(
    fetch(request, { cache: "no-cache" }).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error())
  );
});


/* Background DCDS push delivery.
 * A backend sender must publish Web Push payloads to a registered subscription.
 */
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      payload = event.data ? event.data.json() : {};
    } catch (_) {
      payload = { title: "DCDS", body: event.data ? event.data.text() : "You have a new update." };
    }

    const kind = String(payload.kind || payload.type || "message");
    const isCall = kind === "call";
    const title = String(payload.title || (isCall ? "Incoming DCDS call" : "New DCDS group message"));
    const body = String(payload.body || (isCall ? "A DCDS group call is waiting for you." : "A group has a new message."));
    const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
    const openWindows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (openWindows.some(client => client.visibilityState === "visible")) return;
    const actions = isCall
      ? [
          { action: "answer", title: "Answer" },
          { action: "dismiss", title: "Dismiss" }
        ]
      : [{ action: "open", title: "Open chat" }];

    await self.registration.showNotification(title, {
      body,
      icon: new URL("./assets/dcds-splash-icon-v4-192.png", self.registration.scope).href,
      badge: new URL("./assets/dcds-splash-icon-v4-192.png", self.registration.scope).href,
      tag: String(payload.tag || (isCall ? "dcds-call-" + (data.callId || Date.now()) : "dcds-message-" + Date.now())),
      renotify: isCall,
      requireInteraction: isCall,
      vibrate: isCall ? [220, 90, 220, 90, 220] : [90, 45, 90],
      actions,
      data: {
        kind,
        url: String(data.url || payload.url || ""),
        roomId: String(data.roomId || payload.roomId || ""),
        callId: String(data.callId || payload.callId || "")
      }
    });
  })());
});

self.addEventListener("notificationclick", event => {
  const notification = event.notification;
  const data = notification && notification.data ? notification.data : {};
  notification?.close();
  if (event.action === "dismiss") return;

  event.waitUntil((async () => {
    let target;
    try {
      target = data.url
        ? new URL(data.url, self.registration.scope)
        : new URL("./student-community.html?tab=chat", self.registration.scope);
    } catch (_) {
      target = new URL("./student-community.html?tab=chat", self.registration.scope);
    }

    // Never let notification payloads navigate outside the DCDS app origin/scope.
    const scope = new URL(self.registration.scope);
    if (target.origin !== scope.origin || !target.pathname.startsWith(scope.pathname)) {
      target = new URL("./student-community.html?tab=chat", scope);
    }

    if (data.kind === "call" && event.action === "answer" && data.callId && data.roomId) {
      target.searchParams.set("tab", "chat");
      target.searchParams.set("room", data.roomId);
      target.searchParams.set("open", "group");
      target.searchParams.set("answerCall", data.callId);
    }

    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(scope.origin + scope.pathname));
    if (existing) {
      await existing.navigate(target.href);
      await existing.focus();
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
