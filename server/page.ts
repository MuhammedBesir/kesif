const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** /p/<proje>: mesajlaşma uygulamalarına başlık ve görsel verir, insanı projeye götürür. Başka adreslerde null. */
export async function sharePage(req: Request, request: typeof fetch): Promise<Response | null> {
  const url = new URL(req.url);
  const id = url.pathname.match(/^\/p\/([^/]+)$/)?.[1] ?? (url.searchParams.get("route") === "p" ? url.searchParams.get("id") : null);
  if (req.method !== "GET" || id === null) return null;
  const home = () => new Response(null, { status: 302, headers: { location: "/" } });
  if (!/^\d{1,15}$/.test(id)) return home();
  const cards = await request(`${url.origin}/data/cards.json`).then((r) => (r.ok ? r.json() : []), () => []) as { id: number; title: string; why: string; image: string | null }[];
  const card = cards.find((c) => c.id === Number(id));
  if (!card) return home();
  const image = `${url.origin}/${card.image && /^img\/\d+\.webp$/.test(card.image) ? card.image : "og.png"}`;
  const [title, why] = [escape(card.title), escape(card.why)];
  return new Response(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${title}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<meta property="og:title" content="${title}"><meta property="og:description" content="${why}"><meta property="og:image" content="${image}">
<meta property="og:site_name" content="Keşif"><meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url=/#proje/${id}"></head><body><a href="/#proje/${id}">${title}</a></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
