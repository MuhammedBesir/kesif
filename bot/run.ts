import { CardError, fallbackCard, writeCard, writeWeek, type AI } from "./card";
import { clubEntry, crossingDate } from "./club";
import { config } from "./config";
import { addDays, daysBetween } from "./dates";
import { copycats, historyGain, isAdult, pruneSnapshots, qualifies, snapshotGain } from "./select";
import type { GitHub } from "./github";
import type { Card, Data, Detail, Repo } from "./types";

export type Deps = {
  gh: Pick<GitHub, "search" | "history" | "readme" | "repo">;
  ai: AI;
  pictures: (readme: string | null, repo: Repo) => Promise<{ shots: Buffer[]; avatar: Buffer | null }>;
  avatar: (name: string) => Promise<Buffer | null>;
  /** Taramadan yalnızca eksik ayrıntıları yazar. */
  detailsOnly?: boolean;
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

/** Kulüpteki her projeye logosunu ekler; bulunamayan bir daha aranmaz. */
async function fillAvatars(deps: Deps, data: Data, out: Output): Promise<void> {
  await pool(data.club.filter((c) => c.avatar === undefined), 8, async (entry) => {
    const image = await deps.avatar(entry.name);
    if (image) out.images.set(`${entry.id}-a.webp`, image);
    entry.avatar = image && `img/${entry.id}-a.webp`;
  });
}

type Output = { images: Map<string, Buffer>; details: Map<number, Detail> };
/** deck: yeni seçilen; redo: ayrıntısı eksik eski kart; club: kulüpte olup kartı olmayan */
type Job = { id: number; name: string; kind: "deck" | "redo" | "club" };

/** Günlük hak önce yeni projelere, sonra ayrıntısı eksik kartlara, sonra en yeni kulüp projelerine gider. */
function jobs(data: Data, max: number): Job[] {
  const { state } = data;
  const tired = (id: number) => (state.attempts[id] ?? 0) >= config.maxAttempts;
  const carded = new Set(data.cards.map((c) => c.id));
  const queued = new Set(state.queue.map((q) => q.id));
  return [
    ...state.queue.map((q): Job => ({ id: q.id, name: q.name, kind: "deck" })),
    ...data.cards.filter((c) => !c.detail && !tired(c.id)).map((c): Job => ({ id: c.id, name: c.name, kind: "redo" })),
    ...data.club.filter((c) => !carded.has(c.id) && !queued.has(c.id) && !tired(c.id)).map((c): Job => ({ id: c.id, name: c.name, kind: "club" })),
  ].slice(0, max);
}

async function writeCards(deps: Deps, data: Data, out: Output): Promise<void> {
  const { gh, ai, today, log } = deps;
  const { state } = data;
  const failures: { repo: Repo; job: Job; error: unknown }[] = [];
  let written = 0;
  const finish = (job: Job, card?: Card) => {
    if (job.kind === "redo") {
      const i = data.cards.findIndex((c) => c.id === job.id);
      if (card) data.cards[i] = { ...card, addedAt: data.cards[i]!.addedAt, days: data.cards[i]!.days, deck: data.cards[i]!.deck ?? true };
    } else if (card) {
      data.cards.push({ ...card, deck: job.kind === "deck" });
    }
    if (job.kind === "deck") {
      state.seen.push(job.id);
      state.queue = state.queue.filter((q) => q.id !== job.id);
    }
    delete state.attempts[job.id];
  };
  await pool(jobs(data, deps.maxCards), 3, async (job) => {
    let repo: Repo | null;
    let readme: string | null = null;
    try {
      repo = await gh.repo(job.id);
      if (repo) readme = await gh.readme(repo.name);
    } catch (error) {
      return log(`${job.name} alınamadı, sonraki çalışmaya kalıyor: ${error}`);
    }
    if (!repo) {
      if (job.kind === "deck") finish(job);
      else state.attempts[job.id] = config.maxAttempts; // silinmiş: bir daha denenmez
      return;
    }
    let result: Awaited<ReturnType<typeof writeCard>>;
    try {
      result = await writeCard(ai, repo, readme, today);
    } catch (error) {
      failures.push({ repo, job, error });
      return;
    }
    written++;
    if (result === "hidden") {
      if (job.kind === "redo") data.cards = data.cards.filter((c) => c.id !== job.id);
      if (job.kind !== "deck") data.club = data.club.filter((c) => c.id !== job.id);
      return finish(job);
    }
    const { card, detail } = result;
    const { shots, avatar } = await deps.pictures(readme, repo);
    const save = (suffix: string, image: Buffer) => { out.images.set(`${repo.id}${suffix}.webp`, image); return `img/${repo.id}${suffix}.webp`; };
    detail.images = shots.map((b, i) => save(i ? `-${i + 1}` : "", b));
    card.image = detail.images[0] ?? null;
    card.avatar = avatar && save("-a", avatar);
    out.details.set(repo.id, detail);
    finish(job, card);
  });

  // Hiç kart yazılamadıysa sorun projede değil hesapta ya da bağlantıdadır: deneme hakkı yakma.
  const outage = failures.find((f) => !(f.error instanceof CardError));
  if (outage && written === 0) throw outage.error;
  for (const { repo, job, error } of failures) {
    // Kota, yoğunluk ve bağlantı hataları projeyle ilgili değildir; 400 ise bu istek için kalıcıdır.
    if (!(error instanceof CardError) && (error as { status?: number }).status !== 400) {
      log(`${repo.name} sonraki çalışmaya kaldı: ${String(error).slice(0, 160)}`);
      continue;
    }
    const n = (state.attempts[repo.id] ?? 0) + 1;
    state.attempts[repo.id] = n;
    log(`${repo.name}, ${n}. deneme: ${error}`);
    if (n >= config.maxAttempts && job.kind === "deck") finish(job, fallbackCard(repo, today));
  }
  log(`Yazılan: ${written}, ayrıntı bekleyen: ${jobs(data, Infinity).length}`);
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
  data.club = data.club.map((e) => { const r = current.get(e.id); return r ? { ...clubEntry(r, e.date), avatar: e.avatar } : e; })
    .sort((a, b) => b.date.localeCompare(a.date) || b.stars - a.stars);
  state.clubSeen = [...new Set([...(state.clubSeen ?? []), ...all.map((r) => r.id)])];
  log(`20 bin kulübü: ${data.club.length} kayıt`);
}

async function updateWeek({ ai, today, log }: Deps, data: Data): Promise<void> {
  const { week } = data;
  const monday = new Date(today).getUTCDay() === 1;
  if (week && week.from !== today && !monday && daysBetween(week.from, today) < 7) return;
  if (week?.from === today) return;
  const cards = data.cards.filter((c) => daysBetween(c.addedAt, today) < 7 && !c.fallback && c.deck !== false);
  if (!cards.length) return;
  try {
    data.week = { from: today, text: await writeWeek(ai, cards) };
  } catch (e) {
    log(`Haftalık özet yazılamadı: ${e}`);
  }
}

/** Bir günlük çalışma. Girdiyi değiştirmez; hata verirse hiçbir şey yayınlanmaz. */
export async function runDaily(deps: Deps, input: Data): Promise<{ data: Data } & Output> {
  const data = structuredClone(input);
  const out: Output = { images: new Map(), details: new Map() };
  if (deps.detailsOnly) {
    await writeCards(deps, data, out);
    await fillAvatars(deps, data, out);
    await refresh(deps, data, []);
    return { data, ...out };
  }
  const repos = await scan(deps);
  await select(deps, data, repos);
  await updateClub(deps, data);
  await writeCards(deps, data, out);
  await fillAvatars(deps, data, out);
  await refresh(deps, data, repos);
  if (deps.maxCards > 0) await updateWeek(deps, data);
  return { data, ...out };
}
