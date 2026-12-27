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
export const UNDO = "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3", INFO = "M12 10.5V18M12 6v.01", CLOSE = "M6 6l12 12M18 6 6 18";

export const number = (n: number) => n.toLocaleString("tr-TR");
export const dayName = (date: string) => new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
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
const grow = (card: Card, today: string, small: boolean) =>
  h("div", { class: "grow" }, h("strong", {}, number(card.stars)), h("span", {}, "yıldız", h("br"), age(card, today)), small && chart(card));

/** Destedeki kart; `place` 0 en üsttekidir. */
export function cardView(card: Card, place: number, today: string) {
  const top = place === 0;
  const image = imageOf(card);
  return h("article", { class: `card ${["top", "b1", "b2"][place]}`, "data-topic": card.topic, "aria-hidden": !top && "true", inert: !top },
    h("div", { class: "body" },
      h("p", { class: "name" }, card.name), h("h2", {}, card.title), h("p", { class: "why" }, card.why),
      h("div", { class: "frame" }, image ? h("img", { src: image, alt: "", draggable: "false" }) : chart(card)),
      grow(card, today, !!image)),
    top && h("div", { class: "stamp yes" }, "Kaydet"), top && h("div", { class: "stamp no" }, "Geç"));
}

/** Proje sayfasının değişmeyen bilgileri. */
export function facts(card: Card, today: string): HTMLElement[] {
  const image = imageOf(card);
  const rows: [string, string][] = [
    ["Platform", card.platform], ["Kurulum", `${card.setup.level}. ${card.setup.note}`],
    ["Lisans", card.license ?? "Belirtilmemiş"], ["Dikkat", card.caution]];
  return [
    h("p", { class: "name" }, link(card.name)), h("h2", { id: "proje-adi" }, card.title), h("p", {}, card.why),
    ...(image ? [h("img", { src: image, alt: "" })] : []), grow(card, today, true),
    h("dl", {}, ...rows.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v))))];
}
