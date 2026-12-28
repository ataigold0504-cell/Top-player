/* Top Player service worker: app shell cache for install + offline court use.
   Navigations are network-first so updates arrive immediately; cache is only
   a fallback when offline. Cross-origin (Firebase etc.) is never cached. */
var CACHE = "top-player-v3";
var SHELL = ["./", "./index.html", "./manifest.webmanifest",
  "./icons/icon.svg", "./icons/maskable.svg"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put("./index.html", copy); });
      return res;
    }).catch(function () {
      return caches.match("./index.html", { ignoreSearch: true });
    }));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(e.request).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});

/* Training reminder: clicking the notification opens today's workout.
   No push server exists, so this only handles notifications the page
   already showed or locally scheduled where the browser supports it. */
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || "./?workout=today";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if ("focus" in client) {
          client.postMessage({ type: "open-workout" });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});

/* Firebase Cloud Messaging background messages (app closed/background).
   The web config below is the public Firebase web identifier already
   shipped in index.html, not a private key. Dormant until a sender with
   a private credential actually sends a push. */
try {
  importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
  firebase.initializeApp({"apiKey": "AIzaSyBQrMR8BBsIZ9NAv2pX0ai8ydwf5vd1ibU", "authDomain": "top-player-9180a.firebaseapp.com", "projectId": "top-player-9180a", "storageBucket": "top-player-9180a.firebasestorage.app", "messagingSenderId": "558155504394", "appId": "1:558155504394:web:b8c6df0e413e561034b8f3"});
  var messaging = firebase.messaging();
  messaging.onBackgroundMessage(function (payload) {
    var title = (payload.notification && payload.notification.title) || "Top Player";
    var body = (payload.notification && payload.notification.body) ||
      "היום יש לך אימון! היכנס כדי להתחיל!";
    self.registration.showNotification(title, {
      body: body, icon: "icons/icon.svg", badge: "icons/icon.svg",
      tag: "top-player-training", data: { url: "./?workout=today" }
    });
  });
} catch (e) {}
