/* Fantasy Forensics service worker (Dec 19, 2026).
   Conservative by design: the board bakes into index.html and fresh
   HTML ships daily (injury sync) and weekly (refresh), so HTML is
   NETWORK-FIRST — the cache is only an offline fallback and can never
   pin a visitor to a stale board. Same-origin static assets (icons,
   manifest, images) are stale-while-revalidate. Cross-origin requests
   (Sleeper/ESPN APIs, Firebase, GA, fonts, headshot CDNs) are never
   intercepted or cached. No skipWaiting: a new worker activates when
   all tabs close, so an update never yanks a page mid-session. */
"use strict";

var CACHE = "ff-pwa-v1";
var SHELL = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png",
             "/icon-maskable-512.png", "/favicon.png", "/favicon-512.png"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* Best-effort precache; a missing asset must not fail install. */
      return Promise.all(SHELL.map(function (url) {
        return cache.add(url).catch(function () { /* optional */ });
      }));
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function offlinePage() {
  var html = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<title>Fantasy Forensics — offline</title></head>" +
    "<body style=\"margin:0;background:#0a0a1a;color:#f2f2f5;font-family:system-ui,sans-serif;" +
    "display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px\">" +
    "<div><p style=\"color:#c6ff00;font-weight:700;letter-spacing:.08em\">FANTASY FORENSICS</p>" +
    "<p>You're offline, and this page hasn't been saved on this device yet.</p>" +
    "<p><a href=\"/\" style=\"color:#c6ff00\">Try again</a></p></div></body></html>";
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; /* APIs/CDNs untouched */

  var isNav = req.mode === "navigate";
  var isHtml = isNav || /\.html?$/.test(url.pathname) || url.pathname.endsWith("/");
  var isData = /\.(csv|txt|xml|json|webmanifest)$/.test(url.pathname);

  if (isHtml || isData) {
    /* Network-first: fresh board/values whenever online; cache only
       as the offline fallback. */
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: isNav }).then(function (hit) {
          if (hit) return hit;
          if (isNav) {
            return caches.match("/").then(function (shell) {
              return shell || offlinePage();
            });
          }
          return offlinePage();
        });
      })
    );
    return;
  }

  /* Static assets (icons/images): stale-while-revalidate. */
  event.respondWith(
    caches.match(req).then(function (hit) {
      var refresh = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || refresh;
    })
  );
});
