import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fetchImages, imageUrls, socialImage } from "../bot/image";
import { repo } from "./helpers";

const RAW = "https://raw.githubusercontent.com/ada/lamba/main/";
const png = (w: number, plain = false) => sharp({ create: { width: w, height: 100, channels: 3, background: "red", ...(plain ? {} : { noise: { type: "gaussian", mean: 128, sigma: 60 } }) } as any }).png().toBuffer();
const serve = (m: Record<string, Buffer | string>) => (async (u: any) => (u in m ? new Response(m[u] as any) : new Response("", { status: 404 }))) as typeof fetch;

describe("imageUrls", () => {
  it("adresleri bulur ve ham adrese çevirir", () => {
    const md = `![a](docs/a.png) <img width="9" src='./b.webp'> ![c](https://github.com/ada/lamba/blob/main/c.jpg?raw=true "t") ![d](/d.gif)`;
    expect(imageUrls(md, repo())).toEqual([RAW + "docs/a.png", RAW + "b.webp", RAW + "c.jpg", RAW + "d.gif"]);
  });
  it("rozet, svg, http ve yabancı alan adlarını atlar", () => {
    const md = "![x](https://img.shields.io/a.png) ![x](docs/badge.png) ![x](a.svg) ![x](http://github.com/a.png) ![x](https://izle.example/a.png) ![x](https://github.com.kotu.example/a.png)";
    expect(imageUrls(md, repo())).toEqual([]);
  });
});

it("kötü niyetli README'de takılmaz", () => {
  const start = performance.now();
  for (const piece of ["![", "<img ", "<img src", "![](", "![]( "]) imageUrls(piece.repeat(200_000), repo());
  expect(performance.now() - start).toBeLessThan(2000);
});

describe("fetchImages", () => {
  it("küçük ve bozuk olanı atlar, büyüğü 720'ye indirir", async () => {
    const found = await fetchImages(["a", "b", "c"], 4, serve({ a: await png(200), b: "bozuk", c: await png(1000) }));
    expect(found).toHaveLength(1);
    const m = await sharp(found[0]!).metadata();
    expect([m.width, m.format]).toEqual([720, "webp"]);
  });
  it("düz renkli görseli atlar", async () => {
    expect(await fetchImages(["a"], 3, serve({ a: await png(900, true) }))).toEqual([]);
  });
  it("istenen kadar alır, aynı görseli yinelemez", async () => {
    const one = await png(800), files = serve({ a: one, b: one, c: await png(900), d: await png(1000), e: await png(1100) });
    expect(await fetchImages(["a", "b", "c", "d", "e"], 3, files)).toHaveLength(3);
    expect(await fetchImages(["a", "b"], 3, files)).toHaveLength(1);
  });
  it("uygun görsel yoksa boş döner", async () => {
    expect(await fetchImages(["yok"], 3, serve({}))).toEqual([]);
  });
});

describe("socialImage", () => {
  const page = (src: string) => new Response(`<html><head><meta property="og:image" content="${src}"></head></html>`);
  it("proje sahibinin yüklediği kapağı indirir", async () => {
    const img = await png(1200);
    const f = (async (u: any) => String(u).startsWith("https://github.com/")
      ? page("https://repository-images.githubusercontent.com/1/kapak") : new Response(img)) as typeof fetch;
    const out = await socialImage("ada/lamba", f);
    expect(out).not.toBeNull();
    expect((await sharp(out!).metadata()).format).toBe("webp");
  });
  it("GitHub'ın otomatik ürettiği kartı almaz", async () => {
    const f = (async (u: any) => String(u).startsWith("https://github.com/")
      ? page("https://opengraph.githubassets.com/x/ada/lamba") : new Response(await png(1200))) as typeof fetch;
    expect(await socialImage("ada/lamba", f)).toBeNull();
  });
  it("yabancı alan adını ve görseli olmayan sayfayı reddeder", async () => {
    const disari = (async () => page("https://izle.example/a.png")) as typeof fetch;
    expect(await socialImage("ada/lamba", disari)).toBeNull();
    const bos = (async () => new Response("<html></html>")) as typeof fetch;
    expect(await socialImage("ada/lamba", bos)).toBeNull();
  });
});
