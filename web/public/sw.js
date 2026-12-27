// Sayfa ve veriler önce ağdan, olmazsa son kopyadan; adı değişmeyen dosyalar önce kopyadan. /api hiç saklanmaz.
const CACHE = "kesif-1";
const LIMIT = 200;

self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.add("/"))); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

async function keep(key, res) {
  if (!res.ok) return res;
  const cache = await caches.open(CACHE);
  await cache.put(key, res.clone());
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - LIMIT))) if (new URL(old.url).pathname !== "/") await cache.delete(old);
  return res;
}
const fresh = (req, key) => fetch(req).then((res) => keep(key, res)).catch(async (e) => (await caches.match(key)) ?? Promise.reject(e));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || /^\/(api|p)\//.test(url.pathname)) return;
  if (e.request.mode === "navigate") return e.respondWith(fresh(e.request, "/"));
  if (url.pathname.startsWith("/data/")) return e.respondWith(fresh(e.request, url.pathname));
  e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => keep(e.request, res))));
});
