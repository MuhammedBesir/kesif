import { daysBetween } from "../../bot/dates";
import type { Card } from "../../bot/types";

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

/** Saydam logolar ve geniş afişler kırpılmaz; afişin çevresi kendi köşe rengiyle dolar. */
function fit(this: HTMLImageElement): void {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const draw = canvas.getContext("2d")!;
    draw.drawImage(this, 0, 0, 8, 8);
    const pixels = draw.getImageData(0, 0, 8, 8).data;
    const corners = [0, 7, 56, 63].map((i) => [...pixels.slice(i * 4, i * 4 + 4)]);
    if (corners.some((c) => c[3]! < 40)) return this.classList.add("logo");
    if (this.naturalWidth / this.naturalHeight < 2.2) return;
    this.classList.add("wide");
    this.style.backgroundColor = `rgb(${[0, 1, 2].map((k) => Math.round(corners.reduce((sum, c) => sum + c[k]!, 0) / 4)).join(" ")})`;
  } catch { /* ölçülemezse kırpılmış hâliyle kalır */ }
}
/** Projenin görseli; yoksa aynı boyda, adını taşıyan düz bir yüzey. */
export function picture(card: Pick<Card, "name" | "image">, kind: "shot" | "thumb") {
  if (/^img\/\d+\.webp$/.test(card.image ?? "")) return h("img", { class: kind, src: card.image, alt: "", draggable: "false", loading: kind === "thumb" && "lazy", onload: fit });
  const name = shortName(card.name);
  return h("span", { class: `${kind} plate`, "aria-hidden": "true" }, kind === "thumb" ? name[0]!.toUpperCase() : name);
}

/** Destedeki kart; `place` 0 en üsttekidir. Dokunmayı sürükleme kodu, klavyeyi başlıktaki düğme karşılar. */
export function cardView(card: Card, place: number, today: string, open: () => void) {
  const top = place === 0;
  return h("article", { class: `card ${top ? "top" : "next"}`, "aria-hidden": !top && "true", inert: !top },
    picture(card, "shot"),
    h("div", { class: "in" },
      h("p", { class: "small" }, card.name),
      h("h2", {}, h("button", { class: "open", onclick: (e: MouseEvent) => { if (e.detail === 0) open(); } }, card.title)),
      h("p", { class: "why" }, card.why),
      h("p", { class: "small foot" }, h("span", {}, card.platform), h("span", {}, stars(card, today)))),
    top && h("div", { class: "stamp yes" }, "Kaydet"), top && h("div", { class: "stamp no" }, "Geç"));
}

/** Bütün listelerin satırı: küçük görsel, ad, tek açıklama; altında isteğe bağlı bir satır daha. */
export function row(card: Pick<Card, "name" | "image">, text: string, open: (() => void) | null, ...more: Child[]) {
  const label = [h("b", {}, shortName(card.name)), h("span", { class: "small" }, text)];
  return h("li", { class: "row" }, picture(card, "thumb"),
    h("div", { class: "txt" }, open ? h("button", { class: "open", onclick: open }, ...label) : h("a", { class: "open", ...github(card.name) }, ...label), ...more));
}

/** Proje sayfasının değişmeyen bilgileri. */
export function facts(card: Card, today: string): HTMLElement[] {
  const line = (name: string, value: string, note?: string) => h("div", {}, h("dt", {}, name), h("dd", {}, value, note ? h("span", { class: "small" }, note) : null));
  return [
    h("div", {}, h("h2", { id: "proje-adi" }, card.title), h("p", { class: "small" }, stars(card, today))),
    h("p", { class: "why" }, card.why),
    ...(card.image ? [picture(card, "shot")] : []),
    h("dl", {}, line("Kurulum", card.setup.level, card.setup.note), line("Platform", card.platform), line("Lisans", card.license ?? "Belirtilmemiş")),
    h("section", {}, h("h3", {}, "Dikkat"), h("p", { class: "why" }, card.caution)),
  ];
}
