// SpendItWise app-shell Service Worker (Phase 3E / Mobile Readiness)
// SECURITY: NEVER caches Supabase auth, REST API responses, server functions,
// OAuth callback URLs, private headers, or authenticated SSR route payloads.
const CACHE_NAME = "spenditwise-shell-v5";
const SHELL_ASSETS = [
  "/",
  "/offline.html",
  "/manifest.webmanifest",
  "/spenditwise-icon.svg",
  "/favicon.ico",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/fonts/inter-latin-wght.woff2",
  "/fonts/inter-latin-ext-wght.woff2",
];

const STATIC_EXT_RE = /\.(?:js|mjs|css|png|svg|ico|webp|woff2?|webmanifest)$/i;
const SENSITIVE_QUERY_RE = /(?:^|[?&])(?:code|token|access_token|refresh_token|error|state)=/i;

function isPrivateOrAuthRequest(url, req) {
  if (req.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (req.headers.has("authorization")) return true;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_server") ||
    url.pathname.startsWith("/auth") ||
    url.pathname.startsWith("/rest/") ||
    url.pathname.startsWith("/functions/") ||
    url.pathname.startsWith("/storage/")
  ) {
    return true;
  }
  if (SENSITIVE_QUERY_RE.test(url.search)) return true;
  return false;
}

function isSafeToCacheResponse(res) {
  if (!res || !res.ok || res.type !== "basic") return false;
  if (res.headers.has("set-cookie")) return false;
  const cc = (res.headers.get("cache-control") || "").toLowerCase();
  if (cc.includes("no-store") || cc.includes("private")) return false;
  return true;
}

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/fonts/") ||
    STATIC_EXT_RE.test(pathname)
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_SHELL_NAV") {
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.delete("/")));
  } else if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (isPrivateOrAuthRequest(url, req)) return;

  // Navigation requests: network-first, ONLY cache bare "/" shell (never per-route SSR HTML)
  // Offline fallback: cached "/" SPA shell for in-app routes, then static /offline.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (url.pathname === "/" && !url.search && isSafeToCacheResponse(res)) {
            const copy = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put("/", copy))
              .catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches
            .match("/")
            .then(
              (hit) => hit || caches.match("/offline.html").then((fb) => fb || Response.error()),
            ),
        ),
    );
    return;
  }

  // Static versioned/public assets only
  if (!isStaticAssetPath(url.pathname)) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (isSafeToCacheResponse(res)) {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Response.error())),
  );
});
