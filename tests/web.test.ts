import { describe, expect, it } from "vitest";
import { fallbackCard } from "../bot/card";
import type { Card } from "../bot/types";
import { deck, matches, rank, search } from "../web/src/logic";
import { daysAgo, repo, TODAY } from "./helpers";

const card = (id: number, over: Partial<Card> = {}): Card => ({ ...fallbackCard(repo({ id, name: `s/p${id}` }), TODAY), ...over });

describe("deck", () => {
  it("30 günden eskiyi ve kaydırılanı almaz, yeniyi öne koyar", () => {
    const cards = [card(1, { addedAt: daysAgo(31) }), card(2, { addedAt: daysAgo(30) }), card(3), card(4)];
    expect(deck(cards, new Set([4]), null, TODAY).map((c) => c.id)).toEqual([3, 2]);
  });
  it("konuya göre süzer", () => {
    expect(deck([card(1), card(2, { topic: "Blockchain" })], new Set(), "Blockchain", TODAY).map((c) => c.id)).toEqual([2]);
  });
});

it("matches iki kaydeden ister, geçenleri saymaz", () => {
  const s = (userId: string, repoId: number, saved: boolean) => ({ userId, repoId, saved });
  const m = matches([s("a", 1, true), s("b", 1, true), s("a", 2, true), s("b", 2, false), s("c", 3, true)]);
  expect([...m]).toEqual([[1, ["a", "b"]]]);
});

describe("rank", () => {
  const s = (repoId: number, saved: boolean, userId = "a") => ({ userId, repoId, saved });
  const past = [1, 2, 3, 4, 5, 6].map((id) => card(id, { topic: id <= 3 ? "Oyun" : "Veri" }));
  const fresh = [card(10, { topic: "Veri" }), card(11, { topic: "Oyun" }), card(12, { topic: "Masaüstü" })];
  const order = (swipes: ReturnType<typeof s>[], cards = fresh) => {
    const r = rank([...past, ...cards], swipes, "a", TODAY);
    return cards.map((c) => c.id).sort((x, y) => r.get(x)! - r.get(y)!);
  };
  it("5 kaydırmadan önce yalnızca yeniliğe bakar", () => {
    expect(order([s(1, true), s(2, true)], [card(10, { topic: "Veri", addedAt: daysAgo(1) }), card(11, { topic: "Masaüstü" }), card(12, { topic: "Oyun", addedAt: daysAgo(2) })])).toEqual([11, 10, 12]);
  });
  it("sevilen konuyu öne, geçileni sona alır", () => {
    expect(order([1, 2, 3].map((i) => s(i, true)).concat([4, 5, 6].map((i) => s(i, false))))).toEqual([11, 12, 10]);
  });
  it("arkadaşının kaydettiğini öne alır, başkasının geçtiğine bakmaz", () => {
    expect(order([s(12, true, "b"), s(10, false, "b")])[0]).toBe(12);
  });
});

it("search Türkçe harfe ve büyüklüğe takılmaz, bütün kelimeleri arar", () => {
  const cards = [card(1, { title: "Işığı açan araç", platform: "Windows 11" }), card(2, { title: "Çizim" })];
  const ids = (q: string) => search(cards, q).map((c) => c.id);
  expect(ids("isigi")).toEqual([1]);
  expect(ids("IŞIĞI windows")).toEqual([1]);
  expect(ids("cizim")).toEqual([2]);
  expect(ids("isigi linux")).toEqual([]);
  expect(ids("  ")).toEqual([1, 2]);
});
