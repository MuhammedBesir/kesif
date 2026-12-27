import { daysBetween } from "../../bot/dates";
import type { Card } from "../../bot/types";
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
export const UNDO = "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3", INFO = "M12 10.5V18M12 6v.01", CLOSE = "M6 6l12 12M18 6 6 18", PLUS = "M12 5v14M5 12h14";

export const number = (n: number) => n.toLocaleString("tr-TR");
export const dayName = (date: string) => new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
/** Saat içeren bir anın Türkiye'deki günü. */
export const momentDay = (at: string) => new Date(at).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });
export const link = (name: string, label = name) => h("a", { href: `https://github.com/${name}`, target: "_blank", rel: "noopener noreferrer" }, label);
export const age = (card: Card, today: string) => {
  const n = daysBetween(card.createdAt, today);
  return n < 1 ? "Bugün açıldı" : `${n} günlük proje`;
};

const imageOf = (card: Card) => (/^img\/\d+\.webp$/.test(card.image ?? "") ? card.image : null);

export function chart(card: Card) {
  const max = Math.max(1, ...card.days.map((d) => d.count));
  return h("div", { class: "bars", role: "img", "aria-label": "Son günlerde eklenen yıldızlar" },
    ...card.days.map((d) => h("span", { style: `height:${(100 * d.count) / max}%`, title: `${dayName(d.date)}: ${number(d.count)} yıldız` })));
}

/** Destedeki kart; `place` 0 en üsttekidir. */
export function cardView(card: Card, place: number, today: string) {
  const top = place === 0;
  const image = imageOf(card);
  return h("article", { class: `card block ${["top", "b1", "b2"][place]}`, "data-topic": card.topic, "aria-hidden": !top && "true", inert: !top },
    h("div", { class: "body" },
      h("div", { class: "ends" }, h("span", {}, card.topic), h("span", {}, age(card, today))),
      h("h2", {}, card.title), h("p", { class: "why" }, card.why),
      h("div", { class: "frame" }, image ? h("img", { src: image, alt: "", draggable: "false" }) : chart(card)),
      h("div", { class: "ends foot" }, h("strong", {}, number(card.stars)), h("div", {}, h("p", {}, "yıldız"), h("p", {}, card.name)), image && chart(card))),
    top && h("div", { class: "stamp yes" }, "Kaydet"), top && h("div", { class: "stamp no" }, "Geç"));
}

/** Not duvarındaki renkli kare. */
export function tile(card: Card, saved: boolean, onclick: () => void) {
  const image = imageOf(card);
  return h("li", { class: "tile block", "data-topic": card.topic },
    h("h3", {}, h("button", { class: "open", onclick }, card.title)),
    image && h("img", { src: image, alt: "", loading: "lazy" }),
    h("div", { class: "ends" }, h("span", {}, number(card.stars)), saved && h("span", {}, "Kaydettin")));
}

/** Proje sayfasının değişmeyen bilgileri. */
export function facts(card: Card, today: string): HTMLElement[] {
  const image = imageOf(card);
  const cell = (name: string, value: string, more?: string) => h("div", {}, h("dt", {}, name), h("dd", {}, value, more ? h("small", {}, more) : null));
  const peak = card.days.reduce((a, b) => (b.count > a.count ? b : a), card.days[0] ?? { date: today, count: 0 });
  return [
    h("header", {}, h("p", {}, link(card.name)), h("h2", { id: "proje-adi" }, card.title), h("p", { class: "why" }, card.why)),
    ...(image ? [h("img", { class: "hero", src: image, alt: "" })] : []),
    h("dl", { class: "stats" }, cell("Yıldız", number(card.stars)), cell("Son 7 günde", `+${number(gain7(card, today))}`), cell("Yaşı", `${daysBetween(card.createdAt, today)} gün`)),
    ...(card.days.length > 4 ? [h("figure", { class: "daily" }, chart(card),
      h("figcaption", { class: "ends" }, h("span", {}, dayName(card.days[0]!.date)), h("span", {}, `En çok ${dayName(peak.date)}: ${number(peak.count)}`), h("span", {}, dayName(card.days.at(-1)!.date))))] : []),
    h("p", { class: "caution" }, h("strong", {}, "Dikkat"), card.caution),
    h("dl", { class: "facts" }, cell("Kurulum", card.setup.level, card.setup.note), cell("Platform", card.platform), cell("Lisans", card.license ?? "Belirtilmemiş"))];
}
