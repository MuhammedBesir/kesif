import { CardError, fallbackCard, writeCard, writeWeek, type AI } from "./card";
import { clubEntry, crossingDate } from "./club";
import { config } from "./config";
import { addDays, daysBetween } from "./dates";
import { copycats, historyGain, isAdult, pruneSnapshots, qualifies, snapshotGain } from "./select";
import type { GitHub } from "./github";
import type { Card, Data, Repo } from "./types";

export type Deps = {
  gh: Pick<GitHub, "search" | "history" | "readme" | "repo">;
  ai: AI;
  image: (readme: string, repo: Repo) => Promise<Buffer | null>;
  today: string; maxCards: number; maxHistory: number;
  log: (message: string) => void;
};

export const emptyData = (): Data => ({
  state: { snapshots: {}, seen: [], queue: [], attempts: {}, clubSeen: null }, cards: [], club: [], week: null,
});

/** Sırayı koruyarak aynı anda en çok `size` iş yürütür. */
async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]!); }
  }));
  return out;
}

async function scan({ gh, today }: Deps): Promise<Repo[]> {
  const from = addDays(today, -config.maxAgeDays);
  const { general, blockchain } = config;
  const queries = [`stars:>=${general.min} archived:false`,
    ...blockchain.topics.map((t) => `topic:${t} stars:${blockchain.min}..${general.min - 1} archived:false`)];
  const found = new Map<number, Repo>();
  const results = await Promise.all(queries.map((q) => gh.search(q, from, today)));
  for (const r of results.flat()) found.set(r.id, r);
  return [...found.values()];
}

async function select(deps: Deps, data: Data, repos: Repo[]): Promise<void> {
  const { gh, today, log } = deps;
  const { state } = data;
  const known = new Set([...state.seen, ...state.queue.map((r) => r.id)]);
  const copies = copycats(repos);
  if (copies.size) log(`Kopya dizisi, atlandı: ${repos.filter((r) => copies.has(r.id)).map((r) => r.name).join(", ")}`);

  const gains: [Repo, number][] = [];
  const unknown: Repo[] = [];
  for (const r of repos) {
    if (known.has(r.id) || copies.has(r.id) || isAdult(r) || !qualifies(r, Infinity, today)) continue;
    const gain = snapshotGain(r, today, state.snapshots);
    if (gain === null) unknown.push(r); else gains.push([r, gain]);
  }
  unknown.sort((a, b) => b.stars - a.stars);
  if (unknown.length > deps.maxHistory) log(`Geçmişine bakılamayan proje: ${unknown.length - deps.maxHistory}`);
  gains.push(...await pool(unknown.slice(0, deps.maxHistory), 8,
    async (r): Promise<[Repo, number]> => [r, historyGain(await gh.history(r.name, 1, today), today)]));

  const chosen = gains.filter(([r, g]) => qualifies(r, g, today)).sort((a, b) => b[1] - a[1]);
  state.queue.push(...chosen.map(([r]) => r));
  state.snapshots = pruneSnapshots({ ...state.snapshots, [today]: Object.fromEntries(repos.map((r) => [r.id, r.stars])) }, today);
  log(`Taranan: ${repos.length}, seçilen: ${chosen.length}, kuyruk: ${state.queue.length}`);
}

async function writeCards(deps: Deps, data: Data): Promise<Map<number, Buffer>> {
  const { gh, ai, today, log } = deps;
  const { state } = data;
  const images = new Map<number, Buffer>();
  const failures: { repo: Repo; error: unknown }[] = [];
  let written = 0;
  const finish = (id: number, card?: Card) => {
    if (card) data.cards.push(card);
    state.seen.push(id);
    state.queue = state.queue.filter((r) => r.id !== id);
    delete state.attempts[id];
  };
  await pool(state.queue.slice(0, deps.maxCards), 3, async (queued) => {
    let repo: Repo | null;
    let readme: string | null = null;
    try {
      repo = await gh.repo(queued.id);
      if (repo) readme = await gh.readme(repo.name);
    } catch (error) {
      return log(`${queued.name} alınamadı, kuyrukta kalıyor: ${error}`);
    }
    if (!repo) return finish(queued.id);
    let card: Card | "hidden";
    try {
      card = await writeCard(ai, repo, readme, today);
    } catch (error) {
      failures.push({ repo, error });
      return;
    }
    written++;
    if (card === "hidden") return finish(repo.id);
    const image = readme ? await deps.image(readme, repo) : null;
    if (image) { images.set(repo.id, image); card.image = `img/${repo.id}.webp`; }
    finish(repo.id, card);
  });

  // Hiç kart yazılamadıysa sorun projede değil hesapta ya da bağlantıdadır: deneme hakkı yakma.
  const outage = failures.find((f) => !(f.error instanceof CardError));
  if (outage && written === 0) throw outage.error;
  for (const { repo, error } of failures) {
    const n = (state.attempts[repo.id] ?? 0) + 1;
    state.attempts[repo.id] = n;
    log(`${repo.name}, ${n}. deneme: ${error}`);
    if (n >= config.maxAttempts) finish(repo.id, fallbackCard(repo, today));
  }
  return images;
}

async function refresh({ gh, today, log }: Deps, data: Data, repos: Repo[]): Promise<void> {
  const current = new Map(repos.map((r) => [r.id, r]));
  const recent = data.cards.filter((c) => daysBetween(c.addedAt, today) <= config.refreshDays);
  await pool(recent, 8, async (card) => {
    try {
      const repo = current.get(card.id) ?? await gh.repo(card.id);
      if (!repo) return;
      card.stars = repo.stars;
      card.name = repo.name;
      const days = (await gh.history(repo.name, 1, today)).filter((d) => d.date >= card.createdAt);
      if (days.length) card.days = days.slice(-30);
    } catch (error) {
      log(`${card.name} yenilenemedi: ${error}`);
    }
  });
}

async function updateClub({ gh, today, log }: Deps, data: Data): Promise<void> {
  const { club, clubBackfillMax } = config;
  const all = await gh.search(`stars:>=${club.stars}`, "2008-01-01", today);
  const { state } = data;
  if (state.clubSeen === null) {
    const from = addDays(today, -club.backfillDays);
    const maybe = all.filter((r) => r.stars <= clubBackfillMax || r.createdAt >= addDays(today, -365));
    const dated = await pool(maybe, 8, async (r) => ({ r, date: crossingDate(r.stars, await gh.history(r.name, 1, today)) }));
    data.club = dated.filter((x) => x.date && x.date >= from && !isAdult(x.r)).map((x) => clubEntry(x.r, x.date!));
  } else {
    const seen = new Set(state.clubSeen);
    data.club.push(...all.filter((r) => !seen.has(r.id) && !isAdult(r)).map((r) => clubEntry(r, today)));
  }
  const current = new Map(all.map((r) => [r.id, r]));
  data.club = data.club.map((e) => { const r = current.get(e.id); return r ? clubEntry(r, e.date) : e; })
    .sort((a, b) => b.date.localeCompare(a.date) || b.stars - a.stars);
  state.clubSeen = [...new Set([...(state.clubSeen ?? []), ...all.map((r) => r.id)])];
  log(`20 bin kulübü: ${data.club.length} kayıt`);
}

async function updateWeek({ ai, today, log }: Deps, data: Data): Promise<void> {
  const { week } = data;
  const monday = new Date(today).getUTCDay() === 1;
  if (week && week.from !== today && !monday && daysBetween(week.from, today) < 7) return;
  if (week?.from === today) return;
  const cards = data.cards.filter((c) => daysBetween(c.addedAt, today) < 7 && !c.fallback);
  if (!cards.length) return;
  try {
    data.week = { from: today, text: await writeWeek(ai, cards) };
  } catch (e) {
    log(`Haftalık özet yazılamadı: ${e}`);
  }
}

/** Bir günlük çalışma. Girdiyi değiştirmez; hata verirse hiçbir şey yayınlanmaz. */
export async function runDaily(deps: Deps, input: Data): Promise<{ data: Data; images: Map<number, Buffer> }> {
  const data = structuredClone(input);
  const repos = await scan(deps);
  await select(deps, data, repos);
  const images = await writeCards(deps, data);
  await refresh(deps, data, repos);
  await updateClub(deps, data);
  if (deps.maxCards > 0) await updateWeek(deps, data);
  return { data, images };
}
