import { describe, expect, it, vi } from "vitest";
import { GitHub } from "../bot/github";

const item = (id: number) => ({
  id, full_name: `a/${id}`, description: null, stargazers_count: 1000, created_at: "2026-12-01T10:00:00Z", homepage: "",
  language: "Go", license: { spdx_id: "NOASSERTION" }, default_branch: "dev", topics: ["cli"], forks_count: 7, open_issues_count: 3, pushed_at: "2026-12-20T10:00:00Z",
});
const page = (total: number, items: unknown[], incomplete = false) => Response.json({ total_count: total, incomplete_results: incomplete, items });
const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => item(from + i));
const make = (f: (url: string, init: RequestInit) => Response) => {
  const fetchFn = vi.fn(async (u: any, i: any) => f(String(u), i ?? {}));
  const sleep = vi.fn(async (_ms: number) => {});
  return { gh: new GitHub("t", fetchFn as any, sleep), fetchFn, sleep };
};
const param = (url: string, name: string) => new URL(url).searchParams.get(name)!;

describe("search", () => {
  it("1000'i aşan aralığı böler, tekrarları atar", async () => {
    const { gh } = make((u) => {
      const q = param(u, "q");
      if (q.includes("2026-12-01..2026-12-04")) return page(1500, ids(1, 100));
      return q.includes("2026-12-01..2026-12-02") ? page(2, ids(1, 2)) : page(2, ids(2, 2));
    });
    const r = await gh.search("stars:>=1000", "2026-12-01", "2026-12-04");
    expect(r.map((x) => x.id).sort()).toEqual([1, 2, 3]);
    expect(r[0]).toEqual({ id: 1, name: "a/1", description: "", stars: 1000, createdAt: "2026-12-01", language: "Go",
      license: null, topics: ["cli"], homepage: null, branch: "dev", forks: 7, issues: 3, pushedAt: "2026-12-20" });
  });
  it("bütün sayfaları alır", async () => {
    const { gh, fetchFn } = make((u) => { const n = Number(param(u, "page")); return page(250, ids(n * 100, n === 3 ? 50 : 100)); });
    expect(await gh.search("x", "2026-12-01", "2026-12-01")).toHaveLength(250);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it("eksik sonucu yeniden dener, düzelmezse hata verir", async () => {
    let n = 0;
    expect(await make(() => page(1, ids(1, 1), n++ < 1)).gh.search("x", "2026-12-01", "2026-12-01")).toHaveLength(1);
    await expect(make(() => page(1, ids(1, 1), true)).gh.search("x", "2026-12-01", "2026-12-01")).rejects.toThrow("eksik");
  });
  it("dakikada 30 arama sınırına uyar", async () => {
    const { gh, sleep } = make((u) => page(300, ids(Number(param(u, "page")) * 100, 100)));
    await gh.search("x", "2026-12-01", "2026-12-01");
    expect(Math.max(...sleep.mock.calls.map((c) => c[0]))).toBeGreaterThan(4000);
  });
});

it("history haftaları günlere açar, geleceği atar", async () => {
  const w = (d: string) => Date.parse(d) / 1000;
  const { gh } = make(() => Response.json([
    { week: w("2026-12-20"), total: 0, days: [8, 9, 0, 0, 0, 0, 0] }, { week: w("2026-12-13"), total: 28, days: [1, 2, 3, 4, 5, 6, 7] }]));
  const d = await gh.history("a/b", 1, "2026-12-21");
  expect(d).toHaveLength(9);
  expect(d[0]).toEqual({ date: "2026-12-13", count: 1 });
  expect(d.at(-1)).toEqual({ date: "2026-12-21", count: 9 });
});

describe("istek kuralları", () => {
  it("README yoksa null", async () => {
    expect(await make(() => new Response("", { status: 404 })).gh.readme("a/b")).toBeNull();
  });
  it("silinmiş proje null", async () => {
    expect(await make(() => new Response("", { status: 404 })).gh.repo(5)).toBeNull();
  });
  it("yasal nedenle kapatılmış ya da engellenmiş projeyi yok sayar", async () => {
    expect(await make(() => new Response("{}", { status: 451 })).gh.history("a/b")).toEqual([]);
    expect(await make(() => Response.json({ message: "Repository access blocked" }, { status: 403 })).gh.repo(5)).toBeNull();
    await expect(make(() => Response.json({ message: "Resource not accessible" }, { status: 403 })).gh.repo(5)).rejects.toThrow("403");
  });
  it("502 sonrası yeniden dener", async () => {
    let n = 0;
    expect(await make(() => (n++ ? new Response("oku") : new Response("", { status: 502 }))).gh.readme("a/b")).toBe("oku");
  });
  it("boş gelen cevabı yeniden dener", async () => {
    let n = 0;
    const { gh } = make(() => (n++ ? Response.json([]) : new Response("", { status: 200 })));
    expect(await gh.history("a/b")).toEqual([]);
    expect(n).toBe(2);
  });
  it("429'da istenen süre kadar bekler", async () => {
    let n = 0;
    const { gh, sleep } = make(() => (n++ ? new Response("oku") : new Response("", { status: 429, headers: { "retry-after": "2" } })));
    await gh.readme("a/b");
    expect(sleep).toHaveBeenCalledWith(2000);
  });
  it("arama sınırı dolunca açılmasını bekler", async () => {
    let n = 0;
    const reset = String(Math.ceil(Date.now() / 1000) + 20);
    const { gh, sleep } = make(() => (n++ ? new Response("oku") : new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } })));
    expect(await gh.readme("a/b")).toBe("oku");
    const longest = Math.max(...sleep.mock.calls.map((c) => c[0]));
    expect(longest).toBeGreaterThan(18_000);
    expect(longest).toBeLessThan(25_000);
  });
  it("saatlik sınır dolduysa uzun uzun beklemez, hata verir", async () => {
    const reset = String(Math.ceil(Date.now() / 1000) + 3000);
    await expect(make(() => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } })).gh.readme("a/b")).rejects.toThrow("403");
  });
  it("401'de hemen durur", async () => {
    const { gh, fetchFn } = make(() => new Response("", { status: 401 }));
    await expect(gh.readme("a/b")).rejects.toThrow("401");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
