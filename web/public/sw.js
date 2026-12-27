// Sayfa ve veriler önce ağdan, olmazsa son kopyadan; adı içeriğine göre değişen dosyalar önce kopyadan.
// /api ve /p hiç saklanmaz: kişiye özel cevaplar cihazda kalmasın.
const CACHE = "kesif-2";
const KEEP = { "/img/": 150, "/assets/": 60 }; // en eskiler silinir; sayfa ve veriler hep durur

/** İlk ziyarette sayfa, sw'den önce yüklenir; internetsiz açılış için gerekenleri baştan alır. */
async function prepare() {
  const cache = await caches.open(CACHE);
  const page = await fetch("/", { cache: "no-cache" });
  const html = await page.clone().text();
  await cache.put("/", page);
  const assets = [...html.matchAll(/(?:src|href)="\.?(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  for (const css of assets.filter((a) => a.endsWith(".css"))) {
    const text = await (await fetch(css)).text();
    assets.push(...[...text.matchAll(/url\(["']?([^"')]*inter-latin(?:-ext)?-wght[^"')]*)/g)].map((m) => new URL(m[1], new URL(css, location.origin)).pathname));
  }
  await cache.addAll([...new Set([...assets, "/data/cards.json", "/data/club.json", "/data/week.json", "/data/meta.json", "/icon.svg", "/manifest.webmanifest"])]);
}

self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(prepare()); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

async function keep(path, res) {
  if (!res.ok || /no-store/.test(res.headers.get("cache-control") ?? "")) return res;
  const cache = await caches.open(CACHE);
  await cache.put(path, res.clone());
  for (const [folder, limit] of Object.entries(KEEP)) {
    if (!path.startsWith(folder)) continue;
    const old = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith(folder));
    await Promise.all(old.slice(0, Math.max(0, old.length - limit)).map((k) => cache.delete(k)));
  }
  return res;
}
const fresh = (req, path) => fetch(req).then((res) => keep(path, res)).catch(async (e) => (await caches.match(path)) ?? Promise.reject(e));

self.addEventListener("fetch", (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== "GET" || origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    if (pathname === "/") e.respondWith(fresh(e.request, "/"));
  } else if (pathname.startsWith("/data/")) {
    e.respondWith(fresh(e.request, pathname));
  } else if (/^\/(assets|img)\/|^\/(icon|manifest|apple)/.test(pathname)) {
    e.respondWith(caches.match(pathname).then((hit) => hit ?? fetch(e.request).then((res) => keep(pathname, res))));
  }
});
