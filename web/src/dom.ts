import { daysBetween } from "../../bot/dates";
import type { Card, Detail } from "../../bot/types";
import { gain7 } from "./logic";

export type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;

/** Öğe kurar. Metinler her zaman düz yazı olarak eklenir. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

/** Süs simgesi; adı düğmenin aria-label'ından gelir. */
export function icon(path: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  svg.append(p);
  return svg;
}
export const ICONS = {
  "Keşfet": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM15.5 8.5l-2 5-5 2 2-5z",
  "Listemiz": "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  "Arşiv": "M3.5 4.5h17v4h-17zM5 8.5v11h14v-11M10 12.5h4",
  undo: "M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3", filter: "M4 7h16M7 12h10M10 17h4", x: "m6 6 12 12M18 6 6 18", plus: "M12 5v14M5 12h14",
  back: "m15 5-7 7 7 7", out: "M14 4h6v6M20 4l-9 9M18 14v5.5H4.5V6H10", share: "M12 15V4M8 7.5 12 3.5l4 4M6 11.5H5v8.5h14v-8.5h-1",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 20 20", check: "m5 12.5 4.5 4.5L19 7.5",
  minus: "M5 12h14", copy: "M8.5 8.5V4h11.5v11.5h-4.5M4 8.5h11.5V20H4z", warn: "M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.01", next: "m9 5 7 7-7 7",
};

export const number = (n: number) => n.toLocaleString("tr-TR");
export const dayName = (date: string) => new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
/** Saat içeren bir anın Türkiye'deki günü. */
export const momentDay = (at: string) => new Date(at).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });
export const shortName = (name: string) => name.split("/")[1] ?? name;
export const github = (name: string) => ({ href: `https://github.com/${name}`, target: "_blank", rel: "noopener noreferrer" });
export const stars = (card: Card, today: string) => {
  const days = daysBetween(card.createdAt, today);
  return `${number(card.stars)} yıldız, ${days < 1 ? "bugün açıldı" : `${days} günde`}`;
};

/** Görselin baskın renginden kartın üst tonunu verir; renksiz görselde ton olmaz. */
function tint(el: HTMLElement, pixels: Uint8ClampedArray) {
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const rgb = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    const w = ((Math.max(...rgb) - Math.min(...rgb)) / 255) ** 2 * (pixels[i + 3]! / 255);
    rgb.forEach((v, k) => { sum[k]! += v * w; });
    weight += w;
  }
  if (weight > 0.6) el.closest<HTMLElement>("[data-tint]")?.style.setProperty("--tint", `rgb(${sum.map((v) => Math.round(v / weight)).join(" ")})`);
}

/** Saydam logolar ve geniş afişler kırpılmaz; afişin çevresi kendi köşe rengiyle dolar. */
function fit(this: HTMLImageElement): void {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const draw = canvas.getContext("2d")!;
    draw.drawImage(this, 0, 0, 8, 8);
    const pixels = draw.getImageData(0, 0, 8, 8).data;
    tint(this, pixels);
    if (!this.classList.contains("shot")) return;
    const corners = [0, 7, 56, 63].map((i) => [...pixels.slice(i * 4, i * 4 + 4)]);
    if (corners.some((c) => c[3]! < 40)) return this.classList.add("logo");
    if (this.naturalWidth / this.naturalHeight < 2.2) return;
    this.classList.add("wide");
    this.style.backgroundColor = `rgb(${[0, 1, 2].map((k) => Math.round(corners.reduce((sum, c) => sum + c[k]!, 0) / 4)).join(" ")})`;
  } catch { /* ölçülemezse kırpılmış hâliyle kalır */ }
}
const LOCAL_IMAGE = /^img\/[\w-]+\.webp$/;
export const isLocal = (src: string | null | undefined): src is string => LOCAL_IMAGE.test(src ?? "");
type Pictured = { name: string; image?: string | null; avatar?: string | null };

/** Büyük görsel; yoksa projenin logosu ve adı. */
export function cover(card: Pictured) {
  if (isLocal(card.image)) return h("img", { class: "shot", src: card.image, alt: "", draggable: "false", onload: fit });
  return h("div", { class: "shot plate" }, isLocal(card.avatar) && h("img", { class: "glow", src: card.avatar, alt: "", draggable: "false" }), logo(card));
}
/** Uygulama simgesi gibi duran proje logosu. */
export function logo(card: Pictured) {
  return isLocal(card.avatar) ? h("img", { class: "logo-icon", src: card.avatar, alt: "", loading: "lazy", draggable: "false", onload: fit })
    : h("span", { class: "logo-icon letter", "aria-hidden": "true" }, shortName(card.name)[0]!.toUpperCase());
}

/** Yan yana kısa bilgiler: üstte değer, altta adı. */
const strip = (items: [string, string][]) => h("dl", { class: "strip" }, ...items.map(([name, value]) => h("div", {}, h("dt", {}, name), h("dd", {}, value))));

/** Destedeki kart; `place` 0 en üsttekidir. Dokunmayı sürükleme kodu, klavyeyi başlıktaki düğme karşılar. */
export function cardView(card: Card, place: number, today: string, open: () => void) {
  const top = place === 0;
  return h("article", { class: `card ${top ? "top" : "next"}`, "data-tint": true, "aria-hidden": !top && "true", inert: !top },
    cover(card),
    h("div", { class: "in" },
      h("div", { class: "who" }, logo(card), h("div", {}, h("b", {}, shortName(card.name)), h("span", { class: "small" }, card.topic))),
      h("h2", {}, h("button", { class: "open", onclick: (e: MouseEvent) => { if (e.detail === 0) open(); } }, card.title)),
      h("p", { class: "why" }, card.why),
      strip([["Yıldız", number(card.stars)], ["Son 7 gün", `+${number(gain7(card, today))}`], ["Kurulum", card.setup.level]])),
    top && h("div", { class: "stamp yes" }, "Kaydet"), top && h("div", { class: "stamp no" }, "Geç"));
}

/** Öne çıkanlar şeridindeki büyük görselli kart. */
export function feature(card: Card, note: string, open: () => void) {
  return h("div", { class: "feature", role: "listitem" }, cover(card),
    h("div", { class: "who" }, logo(card), h("div", {}, h("button", { class: "open", onclick: open }, h("b", {}, card.title)), h("span", { class: "small" }, note))));
}

/** Bütün listelerin satırı: logo, ad, açıklama; altında isteğe bağlı satırlar. */
export function row(card: Pictured, text: string, open: (() => void) | null, ...more: Child[]) {
  const label = [h("b", {}, shortName(card.name)), h("span", { class: "about" }, text)];
  return h("li", { class: "row" }, logo(card),
    h("div", { class: "txt" }, open ? h("button", { class: "open", onclick: open }, ...label) : h("a", { class: "open", ...github(card.name) }, ...label), ...more));
}

const section = (title: string, ...body: Child[]) => h("section", {}, h("h3", {}, title), ...body);
const bullets = (items: string[], mark: string, kind = "") => h("ul", { class: `bullets ${kind}` }, ...items.map((t) => h("li", {}, icon(mark), h("span", {}, t))));

/** Son günlerin yıldızı: tek seri, yalnızca en yüksek gün etiketli, diğerleri üzerine gelince. */
function growth(card: Card) {
  if (card.days.length < 5) return null;
  const peak = card.days.reduce((a, b) => (b.count > a.count ? b : a));
  return section("Nasıl yükseldi?", h("figure", { class: "growth" },
    h("p", { class: "small" }, `En çok ${dayName(peak.date)} günü: ${number(peak.count)} yıldız`),
    h("div", { class: "bars", role: "img", "aria-label": `${dayName(card.days[0]!.date)} ile ${dayName(card.days.at(-1)!.date)} arasında günlük yeni yıldızlar. En yüksek gün ${dayName(peak.date)}, ${number(peak.count)} yıldız.` },
      ...card.days.map((d) => h("span", { class: d === peak && "peak", title: `${dayName(d.date)}: ${number(d.count)} yıldız` }, h("i", { style: `height:${(100 * d.count) / Math.max(1, peak.count)}%` })))),
    h("figcaption", { class: "small" }, h("span", {}, dayName(card.days[0]!.date)), h("span", {}, dayName(card.days.at(-1)!.date)))));
}

type PageTools = { copy: (text: string) => void; zoom: (src: string) => void };
/** Proje sayfası. `detail`: henüz gelmediyse undefined, gelemediyse null. */
export function projectPage(card: Card, detail: Detail | null | undefined, today: string, { copy, zoom }: PageTools): Child[] {
  const line = (name: string, value: Child) => h("div", {}, h("dt", {}, name), h("dd", {}, value));
  const images = (detail?.images ?? [card.image]).filter(isLocal);
  return [
    h("div", { class: "hero" }, logo(card), h("div", {}, h("h2", { id: "proje-adi" }, card.title), h("a", { class: "small", ...github(card.name) }, card.name))),
    strip([["Yıldız", number(card.stars)], ["Son 7 gün", `+${number(gain7(card, today))}`], ["Yaşı", `${number(daysBetween(card.createdAt, today))} gün`], ["Kurulum", card.setup.level]]),
    images.length > 0 && h("div", { class: "gallery", tabindex: "0", role: "group", "aria-label": "Görseller" },
      ...images.map((src, i) => h("button", { "aria-label": `${i + 1}. görseli büyüt`, onclick: () => zoom(src) }, h("img", { src, alt: "", draggable: "false" })))),
    section("Nedir?", h("p", { class: "why" }, detail?.what || card.why)),
    detail === undefined && card.detail && h("p", { class: "small loading", role: "status" }, "Ayrıntılar yükleniyor"),
    detail === null && card.detail && h("p", { class: "small" }, "Ayrıntılar yüklenemedi. İnternetini kontrol edip sayfayı yeniden aç."),
    detail && detail.features.length > 0 && section("Neler yapabiliyor?", bullets(detail.features, ICONS.check)),
    detail?.example && section("Örnek kullanım", h("p", { class: "box why" }, detail.example)),
    detail && detail.pros.length + detail.cons.length > 0 && h("div", { class: "versus" },
      section("Artıları", bullets(detail.pros, ICONS.plus, "good")), section("Eksileri", bullets(detail.cons, ICONS.minus))),
    detail?.audience && section("Sana göre mi?", h("p", { class: "why" }, detail.audience)),
    section("Nasıl denersin?", h("p", { class: "why" }, card.setup.note),
      detail && detail.steps.length > 0 && h("ol", { class: "steps" }, ...detail.steps.map((t) => h("li", {}, h("span", {}, t)))),
      detail?.command && h("div", { class: "command" }, h("code", {}, detail.command), h("button", { class: "icon", "aria-label": "Komutu kopyala", onclick: () => copy(detail.command!) }, icon(ICONS.copy))),
      detail?.command && h("p", { class: "small" }, "Komut projenin kendi README'sinden alındı. Çalıştırmadan önce projeye göz at.")),
    h("section", { class: "box caution" }, h("h3", {}, icon(ICONS.warn), "Dikkat"), h("p", { class: "why" }, card.caution)),
    growth(card),
    section("Künye", h("dl", { class: "facts" }, line("Platform", card.platform), line("Lisans", card.license ?? "Belirtilmemiş"), card.language && line("Yazıldığı dil", card.language),
      line("Açılış", `${dayName(card.createdAt)} ${card.createdAt.slice(0, 4)}`), detail && line("Son güncelleme", dayName(detail.stats.pushedAt)),
      detail && line("Kopyalayan", number(detail.stats.forks)), detail && line("Açık konu", number(detail.stats.issues)))),
  ];
}
