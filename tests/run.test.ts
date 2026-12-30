import { describe, expect, it, vi } from "vitest";
import { crossingDate } from "../bot/club";
import { runDaily, emptyData, type Deps } from "../bot/run";
import type { Data, Repo } from "../bot/types";
import { addDays } from "../bot/dates";
import { daysAgo, repo, TODAY } from "./helpers";

const good = { title: "Başlık", why: "Neden.", topic: "Veri", platform: "Web", setupLevel: "Kolay", setupNote: "n", caution: "d", unsuitable: false, summary: "Özet.",
  what: "w", features: ["f"], audience: "a", example: "e", steps: ["s"], command: "", pros: ["p"], cons: ["c"] };
const hot = (id: number, over: Partial<Repo> = {}) => repo({ id, name: `s${id}/p${id}`, createdAt: daysAgo(3), stars: 3000 + id, ...over });

function setup(repos: Repo[], over: Partial<Deps> = {}, club: Repo[] = []) {
  const gh = {
    search: vi.fn(async (q: string) => (q.startsWith("stars:>=20000") ? club : q.startsWith("topic:") ? [] : repos)),
    history: vi.fn(async () => [{ date: TODAY, count: 5 }]),
    readme: vi.fn(async (_n: string): Promise<string | null> => "oku"),
    repo: vi.fn(async (id: number): Promise<Repo | null> => repos.find((r) => r.id === id) ?? null),
  };
  const ai = { parse: vi.fn(async (_p: any): Promise<any> => ({ stop_reason: "end_turn", parsed_output: good })) };
  const deps: Deps = { gh, ai, pictures: async () => ({ shots: [Buffer.from("x"), Buffer.from("y")], avatar: Buffer.from("z") }), avatar: async (name) => (name === "b/k9" ? null : Buffer.from("k")), today: TODAY, maxCards: 15, maxHistory: 600, log: () => {}, ...over };
  return { gh, ai, deps };
}
const filled = (over: Partial<Data["state"]> = {}): Data => { const d = emptyData(); return { ...d, state: { ...d.state, clubSeen: [], ...over } }; };

describe("kartlar", () => {
  it("uygun projeyi kart yapar, ertesi gün yinelemez", async () => {
    const { deps, ai } = setup([hot(1), repo({ id: 2, stars: 1200, createdAt: daysAgo(3) })]);
    const a = await runDaily(deps, filled());
    expect(a.data.cards).toMatchObject([{ id: 1, title: "Başlık", image: "img/1.webp", days: [{ date: TODAY, count: 5 }] }]);
    expect([...a.images.keys()]).toEqual(["1.webp", "1-2.webp", "1-a.webp"]);
    expect(a.data.cards[0]).toMatchObject({ avatar: "img/1-a.webp", detail: true, deck: true });
    expect(a.details.get(1)).toMatchObject({ what: "w", images: ["img/1.webp", "img/1-2.webp"] });
    expect(a.data.state.snapshots[TODAY]).toEqual({ 1: 3001, 2: 1200 });
    const calls = ai.parse.mock.calls.length;
    const b = await runDaily({ ...deps, today: addDays(TODAY, 0) }, a.data);
    expect(b.data.cards).toHaveLength(1);
    expect(ai.parse.mock.calls.length).toBe(calls);
  });
  it("15'ten fazlası kuyrukta bekler, artışı düşse de yazılır", async () => {
    const repos = Array.from({ length: 17 }, (_, i) => hot(i + 1));
    const { deps } = setup(repos);
    const a = await runDaily(deps, filled());
    expect([a.data.cards.length, a.data.state.queue.length]).toEqual([15, 2]);
    const b = await runDaily({ ...deps, gh: { ...deps.gh, search: async () => [] } }, a.data);
    expect([b.data.cards.length, b.data.state.queue.length]).toEqual([17, 0]);
  });
  it("silinmiş projeyi düşürür, diğerini yazar", async () => {
    const { deps, gh } = setup([hot(1), hot(2)]);
    gh.repo.mockImplementation(async (id) => (id === 2 ? null : hot(1)));
    const { data } = await runDaily(deps, filled());
    expect(data.cards.map((c) => c.id)).toEqual([1]);
    expect(data.state.queue).toEqual([]);
  });
  it("yazılamayan kartı 3. denemede yedek kartla yayınlar", async () => {
    const { deps, ai } = setup([hot(1)]);
    ai.parse.mockResolvedValue({ stop_reason: "refusal", parsed_output: null });
    let data = filled();
    for (const n of [0, 0, 1]) {
      data = (await runDaily(deps, data)).data;
      expect(data.cards).toHaveLength(n);
    }
    expect(data.cards[0]!.fallback).toBe(true);
    expect(data.state.queue).toEqual([]);
  });
  it("bütün kartlar başarısızsa durur, deneme hakkı yakmaz", async () => {
    const { deps, ai } = setup([hot(1), hot(2)]);
    ai.parse.mockRejectedValue(new Error("bakiye yok"));
    await expect(runDaily(deps, filled())).rejects.toThrow("bakiye yok");
  });
  it("tek projenin geçici hatası diğerlerini ve eski kartları durdurmaz", async () => {
    const { deps, gh } = setup([hot(1), hot(2)]);
    const a = (await runDaily(deps, filled())).data;
    gh.history.mockRejectedValue(new Error("502"));
    gh.search.mockImplementation(async (q: string) => (q.startsWith("stars:>=1000") ? [hot(1, { stars: 7000 }), hot(3), hot(4)] : []));
    gh.repo.mockImplementation(async (id) => { if (id === 3) throw new Error("502"); return hot(id); });
    const b = (await runDaily(deps, a)).data;
    expect(b.cards.map((c) => c.id).sort()).toEqual([1, 2, 4]);
    expect(b.cards.find((c) => c.id === 1)).toMatchObject({ stars: 7000, days: [{ date: TODAY, count: 5 }] });
    expect([b.state.queue.map((r) => r.id), b.state.attempts]).toEqual([[3], {}]);
  });
  it("kota ya da bağlantı hatası deneme hakkı yakmaz, geçersiz istek yakar", async () => {
    const { deps, ai } = setup([hot(1), hot(2), hot(3), hot(4)]);
    ai.parse.mockImplementation(async (p: any) => {
      const text = JSON.stringify(p.messages);
      if (text.includes("s2/p2")) throw Object.assign(new Error("yoğun"), { status: 429 });
      if (text.includes("s3/p3")) throw new Error("bağlantı koptu");
      if (text.includes("s4/p4")) throw Object.assign(new Error("geçersiz"), { status: 400 });
      return { stop_reason: "end_turn", parsed_output: good };
    });
    const { data } = await runDaily(deps, filled());
    expect(data.state.attempts).toEqual({ 4: 1 });
    expect(data.state.queue.map((q) => q.id).sort()).toEqual([2, 3, 4]);
  });
  it("uygunsuz projeyi gizler ve bir daha sormaz", async () => {
    const { deps, ai } = setup([hot(1)]);
    ai.parse.mockResolvedValue({ stop_reason: "end_turn", parsed_output: { ...good, unsuitable: true } });
    const { data } = await runDaily(deps, filled());
    expect([data.cards.length, data.state.seen]).toEqual([0, [1]]);
  });
  it("arama bozulursa hata verir, girdiye dokunmaz", async () => {
    const { deps, gh } = setup([]);
    gh.search.mockRejectedValue(new Error("arama"));
    const input = filled();
    const before = structuredClone(input);
    await expect(runDaily(deps, input)).rejects.toThrow("arama");
    expect(input).toEqual(before);
  });
  it("görüntü yoksa geçmişe bakar, sınırı aşmaz", async () => {
    const { deps, gh } = setup([1, 2, 3].map((id) => hot(id, { createdAt: daysAgo(30) })), { maxHistory: 2 });
    gh.history.mockResolvedValue([{ date: TODAY, count: 2500 }]);
    const { data } = await runDaily({ ...deps, maxCards: 0 }, filled());
    expect(gh.history).toHaveBeenCalledTimes(2);
    expect(data.state.queue.map((r) => r.id).sort()).toEqual([2, 3]);
  });
  it("maxCards 0 iken yapay zekâyı hiç çağırmaz", async () => {
    const { deps, ai } = setup([hot(1)], { maxCards: 0 });
    const { data } = await runDaily(deps, filled());
    expect(ai.parse).not.toHaveBeenCalled();
    expect(data.state.queue).toHaveLength(1);
  });
  it("son 30 günün kartlarında yıldızı yeniler", async () => {
    const { deps } = setup([hot(1)]);
    const a = await runDaily(deps, filled());
    const b = await runDaily({ ...deps, gh: { ...deps.gh, search: async (q: string) => (q.startsWith("stars:>=1000") ? [hot(1, { stars: 9999 })] : []) } }, a.data);
    expect(b.data.cards[0]!.stars).toBe(9999);
  });
});

describe("20 bin kulübü", () => {
  const big = (id: number, over: Partial<Repo> = {}) => repo({ id, name: `b/k${id}`, stars: 20_100, createdAt: "2020-01-01", ...over });
  it("crossingDate geçilen günü bulur", () => {
    const days = [{ date: "2026-12-24", count: 90 }, { date: "2026-12-25", count: 150 }, { date: "2026-12-26", count: 60 }];
    expect(crossingDate(20_100, days)).toBe("2026-12-25");
    expect(crossingDate(30_000, days)).toBeNull();
  });
  it("yalnızca yeni geçenleri ekler, yetişkin içeriği eklemez", async () => {
    const { deps } = setup([], {}, [big(1), big(2), big(3, { name: "x/Hentai-Park" })]);
    const { data } = await runDaily(deps, filled({ clubSeen: [1] }));
    expect(data.club.map((c) => [c.id, c.date])).toEqual([[2, TODAY]]);
    expect((await runDaily(deps, data)).data.club).toHaveLength(1);
  });
  it("ilk çalışmada son 90 günü doldurur", async () => {
    const { deps, gh } = setup([], {}, [big(1), big(2, { stars: 90_000 })]);
    gh.history.mockResolvedValue([{ date: daysAgo(91), count: 0 }, { date: daysAgo(5), count: 200 }]);
    const { data } = await runDaily(deps, emptyData());
    expect(data.club.map((c) => [c.id, c.date])).toEqual([[1, daysAgo(5)]]);
    expect(data.state.clubSeen).toEqual([1, 2]);
  });
});

describe("ayrıntı tamamlama", () => {
  const big = (id: number) => repo({ id, name: `b/k${id}`, stars: 20_100, createdAt: "2020-01-01" });
  const entry = (id: number, date: string) => ({ id, name: `b/k${id}`, description: "", language: null, stars: 20_100, date });
  it("yeni kartlardan artan hakla önce eski kartları, sonra en yeni kulüp projelerini yazar", async () => {
    const { deps, gh } = setup([hot(1)], { maxCards: 3 }, [big(8), big(9)]);
    gh.repo.mockImplementation(async (id) => (id === 1 ? hot(1) : big(id)));
    const old = { ...(await runDaily(setup([hot(5)]).deps, filled())).data.cards[0]!, detail: undefined, addedAt: daysAgo(4), title: "Eski" };
    const input = { ...filled({ seen: [5], clubSeen: [8, 9] }), cards: [old as any], club: [entry(8, daysAgo(9)), entry(9, daysAgo(2))] };
    const { data, details } = await runDaily(deps, input);
    expect(data.cards.map((c) => [c.id, c.deck, c.addedAt]).sort()).toEqual([[1, true, TODAY], [5, true, daysAgo(4)], [9, false, TODAY]]);
    expect(data.cards.find((c) => c.id === 5)!.title).toBe("Başlık");
    expect(gh.history).toHaveBeenCalled();
    expect([...details.keys()].sort()).toEqual([1, 5, 9]);
  });
  it("kulüpteki her projeye bir kez logo arar", async () => {
    const { deps } = setup([], { maxCards: 0 }, [big(8), big(9)]);
    const avatar = vi.fn(deps.avatar);
    const a = await runDaily({ ...deps, avatar }, { ...filled({ clubSeen: [8, 9] }), club: [entry(8, TODAY), entry(9, TODAY)] });
    expect(a.data.club.map((c) => c.avatar).sort()).toEqual(["img/8-a.webp", null]);
    expect(a.images.has("8-a.webp")).toBe(true);
    await runDaily({ ...deps, avatar }, a.data);
    expect(avatar).toHaveBeenCalledTimes(2);
  });
  it("uygunsuz kulüp projesini listeden çıkarır, geri eklemez", async () => {
    const { deps, ai, gh } = setup([], {}, [big(8)]);
    gh.repo.mockResolvedValue(big(8));
    ai.parse.mockResolvedValue({ stop_reason: "end_turn", parsed_output: { ...good, unsuitable: true } });
    const a = await runDaily(deps, { ...filled({ clubSeen: [8] }), club: [entry(8, TODAY)] });
    expect([a.data.club, a.data.cards]).toEqual([[], []]);
    expect((await runDaily(deps, a.data)).data.club).toEqual([]);
  });
  it("detailsOnly tarama yapmaz", async () => {
    const { deps, gh } = setup([]);
    gh.repo.mockResolvedValue(big(8));
    const { data } = await runDaily({ ...deps, detailsOnly: true }, { ...filled({ clubSeen: [8] }), club: [entry(8, TODAY)] });
    expect(gh.search).not.toHaveBeenCalled();
    expect(data.cards.map((c) => c.id)).toEqual([8]);
    expect(data.cards[0]!.days).toEqual([{ date: TODAY, count: 5 }]);
  });
  it("yeniden yazarken günlük yıldızları korur", async () => {
    const { deps, gh } = setup([]);
    const old = { ...(await runDaily(setup([hot(5)]).deps, filled())).data.cards[0]!, detail: undefined, addedAt: daysAgo(60), days: [{ date: daysAgo(61), count: 9 }] };
    gh.repo.mockResolvedValue(hot(5));
    const { data } = await runDaily(deps, { ...filled({ seen: [5] }), cards: [old as any] });
    expect(data.cards[0]).toMatchObject({ detail: true, days: [{ date: daysAgo(61), count: 9 }] });
  });
  it("tamamlanamayan eski kart bozulmaz", async () => {
    const { deps, ai } = setup([]);
    const old = { ...(await runDaily(setup([hot(5)]).deps, filled())).data.cards[0]!, detail: undefined, title: "Eski" };
    ai.parse.mockResolvedValue({ stop_reason: "refusal", parsed_output: null });
    let data: Data = { ...filled({ seen: [5] }), cards: [old as any] };
    for (let i = 0; i < 4; i++) data = (await runDaily({ ...deps, gh: { ...deps.gh, repo: async () => hot(5) } }, data)).data;
    expect(data.cards).toHaveLength(1);
    expect(data.cards[0]).toMatchObject({ title: "Eski", fallback: false });
    expect(ai.parse.mock.calls.filter((c) => JSON.stringify(c[0].messages).includes("s5/p5"))).toHaveLength(3);
  });
});

describe("haftalık özet", () => {
  it("yoksa yazar, haftası dolmadan ve pazartesi değilken yenilemez", async () => {
    const { deps } = setup([hot(1)]); // 27 Aralık 2026 pazar
    const a = await runDaily(deps, filled());
    expect(a.data.week).toEqual({ from: TODAY, text: "Özet." });
    const monday = addDays(TODAY, 1);
    expect((await runDaily({ ...deps, today: monday }, a.data)).data.week!.from).toBe(monday);
    const wednesday = await runDaily({ ...deps, today: addDays(TODAY, 3) }, { ...a.data, week: { from: monday, text: "Eski" } });
    expect(wednesday.data.week!.text).toBe("Eski");
  });
});
