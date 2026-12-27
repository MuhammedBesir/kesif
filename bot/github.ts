import { addDays, daysBetween, toDate } from "./dates";
import type { Day, Repo } from "./types";

const FIELDS = `databaseId nameWithOwner description stargazerCount createdAt homepageUrl
  primaryLanguage{name} licenseInfo{spdxId} defaultBranchRef{name} repositoryTopics(first:20){nodes{topic{name}}}`;
const SEARCH = `query($q:String!,$c:String){search(query:$q,type:REPOSITORY,first:100,after:$c){
  repositoryCount pageInfo{hasNextPage endCursor} nodes{... on Repository{${FIELDS}}}}}`;

const toRepo = (n: any): Repo => ({
  id: n.databaseId, name: n.nameWithOwner, description: n.description ?? "", stars: n.stargazerCount,
  createdAt: n.createdAt.slice(0, 10), language: n.primaryLanguage?.name ?? null,
  license: n.licenseInfo && n.licenseInfo.spdxId !== "NOASSERTION" ? n.licenseInfo.spdxId : null,
  topics: n.repositoryTopics.nodes.map((t: any) => t.topic.name),
  homepage: n.homepageUrl || null, branch: n.defaultBranchRef?.name ?? "main",
});

export class GitHub {
  private next = 0;
  constructor(
    private token: string,
    private fetchFn: typeof fetch = fetch,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** 404 dışındaki kalıcı hatalarda durur, geçici hataları 4 kez dener. */
  private async request(path: string, init: { method?: string; body?: string; accept?: string } = {}): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const now = Date.now();
      const at = Math.max(now, this.next);
      this.next = at + 80;
      if (at > now) await this.sleep(at - now);
      let res: Response | null = null;
      let reason: string;
      try {
        res = await this.fetchFn(`https://api.github.com${path}`, {
          method: init.method, body: init.body, signal: AbortSignal.timeout(20_000),
          headers: { authorization: `Bearer ${this.token}`, accept: init.accept ?? "application/vnd.github+json", "user-agent": "kesif-bot" },
        });
        if (res.ok || res.status === 404) return res;
        reason = String(res.status);
      } catch (e) {
        reason = String(e);
      }
      const wait = Number(res?.headers.get("retry-after")) * 1000;
      const temporary = !res || res.status >= 500 || res.status === 429 || (res.status === 403 && wait > 0);
      if (!temporary || attempt === 4) throw new Error(`GitHub ${path.split("?")[0]}: ${reason}`);
      await this.sleep(wait || 1000 * 2 ** attempt);
    }
  }

  private async graphql(variables: { q: string; c: string | null }): Promise<any> {
    const res = await this.request("/graphql", { method: "POST", body: JSON.stringify({ query: SEARCH, variables }) });
    const body: any = await res.json();
    if (body.errors?.length) throw new Error(`GitHub araması: ${body.errors[0].message}`);
    return body.data.search;
  }

  /** Arama en çok 1000 sonuç verir; daha kalabalık aralıkları açılış tarihine göre böler. */
  async search(query: string, from: string, to: string): Promise<Repo[]> {
    const found = new Map<number, Repo>();
    const walk = async (a: string, b: string): Promise<void> => {
      const q = `${query} created:${a}..${b}`;
      let page = await this.graphql({ q, c: null });
      if (page.repositoryCount > 1000 && a < b) {
        const mid = addDays(a, Math.floor(daysBetween(a, b) / 2));
        await walk(a, mid);
        return walk(addDays(mid, 1), b);
      }
      for (;;) {
        for (const n of page.nodes) if (n?.databaseId) found.set(n.databaseId, toRepo(n));
        if (!page.pageInfo.hasNextPage) return;
        page = await this.graphql({ q, c: page.pageInfo.endCursor });
      }
    };
    await walk(from, to);
    return [...found.values()];
  }

  /** Günlük yıldız sayıları, eskiden yeniye. Sayfa başına 30 hafta. */
  async history(name: string, pages = 1, today = toDate(Date.now())): Promise<Day[]> {
    const days: Day[] = [];
    for (let page = 1; page <= pages; page++) {
      const res = await this.request(`/repos/${name}/stargazers/history?page=${page}`);
      if (res.status === 404) break;
      const weeks = (await res.json()) as { week: number; days: number[] }[];
      for (const w of weeks) w.days.forEach((count, i) => days.push({ date: addDays(toDate(w.week * 1000), i), count }));
      if (weeks.length < 30) break;
    }
    return days.filter((d) => d.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  }

  async readme(name: string): Promise<string | null> {
    const res = await this.request(`/repos/${name}/readme`, { accept: "application/vnd.github.raw" });
    return res.status === 404 ? null : res.text();
  }

  async repo(id: number): Promise<Repo | null> {
    const res = await this.request(`/repositories/${id}`);
    if (res.status === 404) return null;
    const r: any = await res.json();
    return {
      id: r.id, name: r.full_name, description: r.description ?? "", stars: r.stargazers_count, createdAt: r.created_at.slice(0, 10),
      language: r.language ?? null, license: r.license && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : null,
      topics: r.topics ?? [], homepage: r.homepage || null, branch: r.default_branch,
    };
  }
}
