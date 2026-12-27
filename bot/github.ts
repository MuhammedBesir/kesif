import { addDays, daysBetween, toDate } from "./dates";
import type { Day, Repo } from "./types";

const toRepo = (r: any): Repo => ({
  id: r.id, name: r.full_name, description: r.description ?? "", stars: r.stargazers_count, createdAt: r.created_at.slice(0, 10),
  language: r.language ?? null, license: r.license && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : null,
  topics: r.topics ?? [], homepage: r.homepage || null, branch: r.default_branch,
  forks: r.forks_count ?? 0, issues: r.open_issues_count ?? 0, pushedAt: (r.pushed_at ?? r.created_at).slice(0, 10),
});
const json = (res: Response): Promise<any> => res.json();

/** Sınırlar: genel istekler dakikada 900, aramalar dakikada 30. */
const GAP = { core: 80, search: 2200 };
/** Sınır dolunca en çok bu kadar beklenir; saatlik sınır için beklemek yerine hata verilir. */
const MAX_WAIT = 120_000;

export class GitHub {
  private next = { core: 0, search: 0 };
  constructor(
    private token: string,
    private fetchFn: typeof fetch = fetch,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Silinmiş, yasal nedenle kapatılmış ya da engellenmiş projede null döner. Geçici hataları ve bozuk cevapları 4 kez dener. */
  private async get<T>(path: string, read: (res: Response) => Promise<T>, accept = "application/vnd.github+json"): Promise<T | null> {
    const kind = path.startsWith("/search/") ? "search" : "core";
    for (let attempt = 1; ; attempt++) {
      const now = Date.now();
      const at = Math.max(now, this.next[kind]);
      this.next[kind] = at + GAP[kind];
      if (at > now) await this.sleep(at - now);
      let reason: string;
      let wait = 0;
      let temporary = true;
      try {
        const res = await this.fetchFn(`https://api.github.com${path}`, {
          signal: AbortSignal.timeout(30_000),
          headers: { authorization: `Bearer ${this.token}`, accept, "user-agent": "kesif-bot" },
        });
        if (res.status === 404 || res.status === 451) return null;
        if (res.ok) return await read(res);
        reason = String(res.status);
        if (res.status === 403 && /access blocked/i.test(await res.text())) return null;
        wait = Number(res.headers.get("retry-after")) * 1000;
        if (!wait && res.headers.get("x-ratelimit-remaining") === "0") {
          const left = Number(res.headers.get("x-ratelimit-reset")) * 1000 - Date.now() + 1000;
          if (left <= MAX_WAIT) wait = Math.max(1000, left);
        }
        temporary = res.status >= 500 || res.status === 429 || (res.status === 403 && wait > 0);
      } catch (e) {
        reason = String(e);
      }
      if (!temporary || attempt === 4) throw new Error(`GitHub ${path.split("?")[0]}: ${reason}`);
      await this.sleep(wait || 1000 * 2 ** attempt);
    }
  }

  private async searchPage(q: string, page: number): Promise<{ total: number; repos: Repo[] }> {
    const params = new URLSearchParams({ q, sort: "stars", per_page: "100", page: String(page) });
    const found = await this.get(`/search/repositories?${params}`, async (res) => {
      const body = await json(res);
      if (body.incomplete_results) throw new Error("arama eksik sonuç döndürdü");
      return { total: body.total_count as number, repos: body.items.map(toRepo) as Repo[] };
    });
    if (!found) throw new Error("GitHub araması bulunamadı");
    return found;
  }

  /** Arama en çok 1000 sonuç verir; daha kalabalık aralıkları açılış tarihine göre böler. */
  async search(query: string, from: string, to: string): Promise<Repo[]> {
    const found = new Map<number, Repo>();
    const walk = async (a: string, b: string): Promise<void> => {
      const q = `${query} created:${a}..${b}`;
      const first = await this.searchPage(q, 1);
      if (first.total > 1000 && a < b) {
        const mid = addDays(a, Math.floor(daysBetween(a, b) / 2));
        await Promise.all([walk(a, mid), walk(addDays(mid, 1), b)]);
        return;
      }
      const count = Math.min(10, Math.ceil(first.total / 100));
      const rest = await Promise.all(Array.from({ length: Math.max(0, count - 1) }, (_, i) => this.searchPage(q, i + 2)));
      for (const r of [first, ...rest].flatMap((p) => p.repos)) found.set(r.id, r);
    };
    await walk(from, to);
    return [...found.values()];
  }

  /** Günlük yıldız sayıları, eskiden yeniye. Sayfa başına 30 hafta. */
  async history(name: string, pages = 1, today = toDate(Date.now())): Promise<Day[]> {
    const days: Day[] = [];
    for (let page = 1; page <= pages; page++) {
      const weeks: { week: number; days: number[] }[] = (await this.get(`/repos/${name}/stargazers/history?page=${page}`, json)) ?? [];
      for (const w of weeks) w.days.forEach((count, i) => days.push({ date: addDays(toDate(w.week * 1000), i), count }));
      if (weeks.length < 30) break;
    }
    return days.filter((d) => d.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  }

  readme(name: string): Promise<string | null> {
    return this.get(`/repos/${name}/readme`, (res) => res.text(), "application/vnd.github.raw");
  }

  repo(id: number): Promise<Repo | null> {
    return this.get(`/repositories/${id}`, async (res) => toRepo(await json(res)));
  }
}
