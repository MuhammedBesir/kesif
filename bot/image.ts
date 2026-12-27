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
  return host === "github.com" || host.endsWith(".githubusercontent.com");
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

/** İlk uygun görseli 720 piksellik webp olarak döndürür. */
export async function fetchImage(urls: string[], fetchFn: typeof fetch = fetch): Promise<Buffer | null> {
  for (const url of urls.slice(0, 6)) {
    try {
      const raw = await download(url, fetchFn);
      if (!raw) continue;
      const img = sharp(raw, { limitInputPixels: 50_000_000 });
      if (((await img.metadata()).width ?? 0) < 300) continue;
      return await img.resize({ width: 720, height: 720, fit: "inside", withoutEnlargement: true }).webp({ quality: 65 }).toBuffer();
    } catch {
      // bozuk ya da ulaşılamayan görsel: sıradakine geç
    }
  }
  return null;
}
