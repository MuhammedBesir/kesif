import { config } from "./config";
import { addDays, daysBetween } from "./dates";
import type { Day, Repo, Snapshots } from "./types";

/** Son 7 günün artışı; görüntülerden bulunamıyorsa null (geçmiş adresine bakılmalı). */
export function snapshotGain(repo: Repo, today: string, snaps: Snapshots): number | null {
  if (daysBetween(repo.createdAt, today) < 7) return repo.stars;
  for (let age = 7; age <= config.snapshotMaxAge; age++) {
    const before = snaps[addDays(today, -age)]?.[repo.id];
    if (before !== undefined) return repo.stars - before;
  }
  return null;
}

export function historyGain(days: Day[], today: string): number {
  const from = addDays(today, -6);
  return days.reduce((sum, d) => (d.date >= from && d.date <= today ? sum + d.count : sum), 0);
}

const chainTopics: readonly string[] = config.blockchain.topics;
export const isBlockchain = (repo: Repo) => repo.topics.some((t) => chainTopics.includes(t));

export function qualifies(repo: Repo, gain: number, today: string): boolean {
  const age = daysBetween(repo.createdAt, today);
  if (age > config.maxAgeDays) return false;
  const { general, blockchain } = config;
  if (isBlockchain(repo) && gain >= blockchain.gain && repo.stars >= blockchain.min && repo.stars <= general.max) return true;
  return gain >= general.gain && repo.stars >= general.min && (repo.stars <= general.max || age <= general.noMaxUntilAge);
}

/** Aynı gün, farklı hesaplarda, aynı ad kökü ve neredeyse aynı yıldızla açılmış projeler. */
export function copycats(repos: Repo[]): Set<number> {
  const groups = new Map<string, Repo[]>();
  for (const r of repos) {
    const root = r.name.split("/")[1]!.split(/[-_]/)[0]!.toLowerCase();
    const key = `${r.createdAt} ${root}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const found = new Set<number>();
  for (const group of groups.values()) {
    const sorted = group.sort((a, b) => a.stars - b.stars);
    for (const [i, low] of sorted.entries()) {
      const near = sorted.slice(i).filter((r) => r.stars <= low.stars * config.copycat.starRatio);
      if (new Set(near.map((r) => r.name.split("/")[0])).size >= config.copycat.group) near.forEach((r) => found.add(r.id));
    }
  }
  return found;
}

const adultWord = new RegExp(String.raw`(?<![\p{L}\p{N}])(${config.adultWords.join("|")})(?![\p{L}\p{N}])`, "iu");
export function isAdult(repo: Repo): boolean {
  const text = [repo.name, repo.description, ...repo.topics].join(" ");
  return adultWord.test(text) || config.adultFragments.some((f) => text.includes(f));
}

export function pruneSnapshots(snaps: Snapshots, today: string): Snapshots {
  const from = addDays(today, -config.snapshotDays);
  return Object.fromEntries(Object.entries(snaps).filter(([date]) => date >= from));
}
