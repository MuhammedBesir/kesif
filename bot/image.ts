import sharp from "sharp";
import type { Repo } from "./types";

const ALLOWED = new Set(["raw.githubusercontent.com", "user-images.githubusercontent.com", "github.com"]);
const MAX_BYTES = 10_000_000;

export function imageUrls(readme: string, repo: Repo): string[] {
  const root = `https://raw.githubusercontent.com/${repo.name}/${repo.branch}/`;
  const urls: string[] = [];
  // Tekrarlar sınırlı: kötü niyetli bir README eşleştirmeyi kilitleyemesin.
  const pattern = /!\[[^\]\n]{0,300}\]\([ \t]{0,5}<?([^\s)>]{1,1000})|<img\b[^>]{0,500}?\ssrc\s{0,5}=\s{0,5}["']([^"']{1,1000})["']/gi;
  for (const m of readme.slice(0, 100_000).matchAll(pattern)) {
    let url: URL;
    try {
      const src = (m[1] ?? m[2])!;
      url = new URL(/^\/(?!\/)/.test(src) ? src.slice(1) : src, root);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || !ALLOWED.has(url.hostname) || /\.svg$|badge/i.test(url.pathname)) continue;
    const blob = url.hostname === "github.com" && url.pathname.match(/^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/);
    urls.push(blob ? `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}` : url.href);
  }
  return [...new Set(urls)];
}

const trusted = (url: string) => {
  if (!url) return true; // sahte fetch
  const host = new URL(url).hostname;
  return host === "github.com" || host.endsWith(".githubusercontent.com") || host.endsWith(".githubassets.com");
};

async function download(url: string, fetchFn: typeof fetch): Promise<Buffer | null> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !res.body || !trusted(res.url)) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function toWebp(raw: Buffer): Promise<Buffer | null> {
  try {
    const img = sharp(raw, { limitInputPixels: 50_000_000 });
    const { width = 0, height = 0 } = await img.metadata();
    if (width < 300 || height < 80) return null;
    const small = await img.resize({ width: 720, height: 900, fit: "inside", withoutEnlargement: true }).webp({ quality: 65 }).toBuffer();
    return small.length < 3000 ? null : small; // ayırıcı çizgi ya da düz renk
  } catch {
    return null;
  }
}

/** README sırasıyla en çok `max` görseli 720 piksellik webp olarak döndürür; küçükleri, bozukları ve yinelenenleri atlar. */
export async function fetchImages(urls: string[], max: number, fetchFn: typeof fetch = fetch): Promise<Buffer[]> {
  const found: Buffer[] = [];
  for (const url of urls.slice(0, 12)) {
    if (found.length >= max) break;
    try {
      const raw = await download(url, fetchFn);
      const small = raw && await toWebp(raw);
      if (small && !found.some((f) => f.equals(small))) found.push(small);
    } catch {
      // bozuk ya da ulaşılamayan görsel: sıradakine geç
    }
  }
  return found;
}

/** README'de görsel yoksa deponun GitHub sayfasındaki sosyal önizleme (og:image). */
export async function socialImage(name: string, fetchFn: typeof fetch = fetch): Promise<Buffer | null> {
  try {
    const res = await fetchFn(`https://github.com/${name}`, {
      headers: { "user-agent": "kesif" }, signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok || !res.body) return null;
    const html = await res.text();
    const src = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1]
      ?? html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:image"/i)?.[1];
    if (!src) return null;
    const host = new URL(src).hostname;
    // opengraph.githubassets.com, GitHub'ın ad ve sayılardan ürettiği beyaz karttır; görsel yerine geçmez.
    if (host !== "repository-images.githubusercontent.com") return null;
    const raw = await download(src, fetchFn);
    return raw && await toWebp(raw);
  } catch {
    return null;
  }
}

/** Proje sahibinin GitHub resmi, 144 piksel. */
export async function fetchAvatar(name: string, fetchFn: typeof fetch = fetch): Promise<Buffer | null> {
  try {
    const raw = await download(`https://github.com/${name.split("/")[0]}.png?size=200`, fetchFn);
    return raw && await sharp(raw).resize(144, 144).webp({ quality: 75 }).toBuffer();
  } catch {
    return null;
  }
}
