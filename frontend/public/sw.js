/* Folio service worker. Hand-written, no build step.
 * - Immutable static assets: cache first.
 * - Page navigations: network first, cached copy when the network fails.
 * - /api/ and anything not a GET: never touched, never cached.
 * Downloaded course files live in a separate cache (folio-docs-v1) that this
 * worker never writes to or deletes. */
const VERSION = "v1";
const STATIC_CACHE = "folio-static-" + VERSION;
const PAGE_CACHE = "folio-pages-" + VERSION;
const KEEP = [STATIC_CACHE, PAGE_CACHE, "folio-docs-v1"];
const NETWORK_WAIT_MS = 6000;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("folio-") && !KEEP.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "clear-pages") event.waitUntil(caches.delete(PAGE_CACHE));
});

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") ||
  url.pathname.startsWith("/fonts/") ||
  url.pathname === "/pdf.worker.min.mjs" ||
  url.pathname === "/icon.svg" ||
  url.pathname === "/manifest.webmanifest";

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => {});
  return response;
}

function offlinePage() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>' +
      '<body style="font:16px system-ui;background:#F0ECE2;color:#222624;padding:2rem;max-width:32rem;margin:auto">' +
      "<h1 style=\"font-weight:400\">You are offline</h1>" +
      "<p>This page was not saved on this device. Open a page you have visited before, or reconnect and try again.</p>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);
  const key = new URL(request.url).pathname + new URL(request.url).search;
  const live = fetch(request).then((response) => {
    // Redirects (for example to the sign-in page) are not worth keeping.
    if (response.ok && !response.redirected) cache.put(key, response.clone()).catch(() => {});
    return response;
  });
  try {
    return await Promise.race([
      live,
      new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), NETWORK_WAIT_MS)),
    ]);
  } catch {
    const hit = await cache.match(key);
    if (hit) {
      live.catch(() => {});
      return hit;
    }
    // Nothing saved: a slow connection is still better than an offline notice.
    return live.catch(() => offlinePage());
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin")) return;
  if (isStatic(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  }
});
