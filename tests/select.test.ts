import { describe, expect, it } from "vitest";
import { copycats, historyGain, isAdult, isBlockchain, pruneSnapshots, qualifies, snapshotGain } from "../bot/select";
import { daysAgo, repo, TODAY } from "./helpers";

describe("snapshotGain", () => {
  it("7 gün önceki görüntüyle farkı alır", () => {
    expect(snapshotGain(repo(), TODAY, { [daysAgo(7)]: { 1: 1000 }, [daysAgo(1)]: { 1: 3400 } })).toBe(2500);
  });
  it("bot birkaç gün çalışmadıysa 7-10 günlük en yeni görüntüyü kullanır", () => {
    expect(snapshotGain(repo(), TODAY, { [daysAgo(10)]: { 1: 500 }, [daysAgo(9)]: { 1: 1500 } })).toBe(2000);
  });
  it("görüntü çok eskiyse ya da projeyi içermiyorsa geçmiş ister", () => {
    expect(snapshotGain(repo(), TODAY, { [daysAgo(17)]: { 1: 1000 } })).toBeNull();
    expect(snapshotGain(repo(), TODAY, { [daysAgo(7)]: { 2: 1000 } })).toBeNull();
  });
  it("7 günlükten genç projede toplam yıldızı alır", () => {
    expect(snapshotGain(repo({ createdAt: daysAgo(3) }), TODAY, {})).toBe(3500);
  });
});

it("historyGain bugün dahil son 7 günü toplar", () => {
  const days = Array.from({ length: 10 }, (_, i) => ({ date: daysAgo(9 - i), count: i < 3 ? 1000 : 10 }));
  expect(historyGain(days, TODAY)).toBe(70);
});

describe("qualifies", () => {
  const old = { createdAt: daysAgo(15) };
  it.each([
    ["artış 1999", { ...old, stars: 5000 }, 1999, false],
    ["toplam 8000", { ...old, stars: 8000 }, 2000, true],
    ["toplam 8001, 15 günlük", { ...old, stars: 8001 }, 2000, false],
    ["toplam 9000, 14 günlük", { createdAt: daysAgo(14), stars: 9000 }, 2000, true],
    ["180 günlük", { createdAt: daysAgo(180), stars: 5000 }, 2000, true],
    ["181 günlük", { createdAt: daysAgo(181), stars: 5000 }, 2000, false],
    ["blockchain 300", { ...old, stars: 300, topics: ["solana"] }, 300, true],
    ["blockchain 299", { ...old, stars: 400, topics: ["solana"] }, 299, false],
    ["blockchain değil 300", { ...old, stars: 300 }, 300, false],
  ])("%s", (_n, over, gain, want) => expect(qualifies(repo(over), gain, TODAY)).toBe(want));
});

it("isBlockchain yalnızca etikete bakar", () => {
  expect(isBlockchain(repo({ topics: ["web3"] }))).toBe(true);
  expect(isBlockchain(repo({ description: "blockchain" }))).toBe(false);
});

describe("copycats", () => {
  const set = (stars: number[], owner = (i: number) => `hesap${i}`) =>
    stars.map((s, i) => repo({ id: i + 1, name: `${owner(i)}/waves-${i}`, stars: s, createdAt: daysAgo(5) }));
  it("aynı gün, aynı kök, yakın yıldızlı üç projeyi yakalar", () => {
    expect([...copycats(set([438, 439, 441]))]).toEqual([1, 2, 3]);
  });
  it("araya giren farklı yıldızlı proje diziyi gizlemez", () => {
    expect([...copycats(set([438, 439, 441, 5000]))]).toEqual([1, 2, 3]);
  });
  it("aynı gün açılmış, neredeyse aynı yıldızlı kalabalığı adları farklı olsa da yakalar", () => {
    const crowd = (n: number, stars: number) => Array.from({ length: n }, (_, i) => repo({ id: i + 1, name: `h${i}/ad${i}`, stars: stars + (i % 4), createdAt: daysAgo(5) }));
    expect(copycats(crowd(8, 434)).size).toBe(8);
    expect(copycats(crowd(7, 434)).size).toBe(0);
    expect(copycats(crowd(8, 2500)).size).toBe(0);
  });
  it("iki projeyi, farklı yıldızları ve tek sahibi bırakır", () => {
    expect(copycats(set([438, 439])).size).toBe(0);
    expect(copycats(set([400, 900, 5000])).size).toBe(0);
    expect(copycats(set([438, 439, 441], () => "tek")).size).toBe(0);
  });
});

it("isAdult kelimeyi bütün olarak arar", () => {
  expect(isAdult(repo({ name: "x/Hentai-Park" }))).toBe(true);
  expect(isAdult(repo({ description: "跨平台成人内容聚合" }))).toBe(true);
  expect(isAdult(repo({ description: "Tool {nsfw}" }))).toBe(true);
  expect(isAdult(repo({ description: "Generator for adults (18+). Design" }))).toBe(true);
  expect(isAdult(repo({ description: "ansfwer axxxb çxxxç" }))).toBe(false);
  expect(isAdult(repo({ name: "x/essex-maps", description: "Essex" }))).toBe(false);
});

it("pruneSnapshots 14 günden eskileri atar", () => {
  expect(Object.keys(pruneSnapshots({ [daysAgo(15)]: {}, [daysAgo(14)]: {}, [TODAY]: {} }, TODAY))).toEqual([daysAgo(14), TODAY]);
});
