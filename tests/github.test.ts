import { describe, expect, it, vi } from "vitest";
import { GitHub } from "../bot/github";

const node = (id: number) => ({
  databaseId: id, nameWithOwner: `a/${id}`, description: null, stargazerCount: 1000, createdAt: "2026-12-01T10:00:00Z",
  homepageUrl: "", primaryLanguage: { name: "Go" }, licenseInfo: { spdxId: "NOASSERTION" }, defaultBranchRef: { name: "dev" },
  repositoryTopics: { nodes: [{ topic: { name: "cli" } }] },
});
const page = (count: number, nodes: unknown[], endCursor: string | null = null) =>
  Response.json({ data: { search: { repositoryCount: count, pageInfo: { hasNextPage: !!endCursor, endCursor }, nodes } } });
const make = (f: (url: string, init: RequestInit) => Response) => {
  const fetchFn = vi.fn(async (u: any, i: any) => f(String(u), i ?? {}));
  const sleep = vi.fn(async (_ms: number) => {});
  return { gh: new GitHub("t", fetchFn as any, sleep), fetchFn, sleep };
};
const vars = (init: RequestInit) => JSON.parse(String(init.body)).variables as { q: string; c: string | null };

describe("search", () => {
  it("1000'i aşan aralığı böler, tekrarları atar", async () => {
    const { gh } = make((_u, i) => {
      const q = vars(i).q;
      if (q.includes("2026-12-01..2026-12-04")) return page(1500, []);
      return q.includes("2026-12-01..2026-12-02") ? page(2, [node(1), node(2)]) : page(2, [node(2), node(3)]);
    });
    const r = await gh.search("stars:>=1000", "2026-12-01", "2026-12-04");
    expect(r.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(r[0]).toEqual({ id: 1, name: "a/1", description: "", stars: 1000, createdAt: "2026-12-01", language: "Go",
      license: null, topics: ["cli"], homepage: null, branch: "dev" });
  });
  it("sayfaları sürdürür", async () => {
    const { gh } = make((_u, i) => (vars(i).c === "n" ? page(2, [node(2)]) : page(2, [node(1)], "n")));
    expect(await gh.search("x", "2026-12-01", "2026-12-01")).toHaveLength(2);
  });
  it("GraphQL hatasını bildirir", async () => {
    const { gh } = make(() => Response.json({ errors: [{ message: "olmadı" }] }));
    await expect(gh.search("x", "2026-12-01", "2026-12-01")).rejects.toThrow("olmadı");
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
  it("502 sonrası yeniden dener", async () => {
    let n = 0;
    expect(await make(() => (n++ ? new Response("oku") : new Response("", { status: 502 }))).gh.readme("a/b")).toBe("oku");
  });
  it("429'da istenen süre kadar bekler", async () => {
    let n = 0;
    const { gh, sleep } = make(() => (n++ ? new Response("oku") : new Response("", { status: 429, headers: { "retry-after": "2" } })));
    await gh.readme("a/b");
    expect(sleep).toHaveBeenCalledWith(2000);
  });
  it("401'de hemen durur", async () => {
    const { gh, fetchFn } = make(() => new Response("", { status: 401 }));
    await expect(gh.readme("a/b")).rejects.toThrow("401");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
