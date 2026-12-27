import { describe, expect, it } from "vitest";
import { fallbackCard } from "../bot/card";
import type { Card } from "../bot/types";
import { allRows, deck, matches, takeInvite } from "../web/src/logic";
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

it("takeInvite kodu adresten okur", () => {
  expect(takeInvite("#davet=abc-1")).toBe("abc-1");
  expect(takeInvite("#davet=")).toBeNull();
  expect(takeInvite("")).toBeNull();
});

it("allRows 1000 satır sınırını sayfalayarak aşar", async () => {
  const rows = Array.from({ length: 2300 }, (_, i) => i);
  expect(await allRows(async (from, to) => ({ data: rows.slice(from, to + 1), error: null }))).toHaveLength(2300);
  await expect(allRows(async () => ({ data: null, error: { message: "yetki yok" } }))).rejects.toThrow("yetki yok");
});
