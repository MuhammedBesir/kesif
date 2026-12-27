import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fetchImage, imageUrls } from "../bot/image";
import { repo } from "./helpers";

const RAW = "https://raw.githubusercontent.com/ada/lamba/main/";
const png = (w: number) => sharp({ create: { width: w, height: 100, channels: 3, background: "red" } }).png().toBuffer();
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

describe("fetchImage", () => {
  it("küçük ve bozuk olanı atlar, büyüğü 720'ye indirir", async () => {
    const b = await fetchImage(["a", "b", "c"], serve({ a: await png(200), b: "bozuk", c: await png(1000) }));
    const m = await sharp(b!).metadata();
    expect([m.width, m.format]).toEqual([720, "webp"]);
  });
  it("uygun görsel yoksa null", async () => {
    expect(await fetchImage(["yok"], serve({}))).toBeNull();
  });
});
