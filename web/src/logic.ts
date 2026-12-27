import { daysBetween } from "../../bot/dates";
import type { Card } from "../../bot/types";
import { STATUSES, type Status } from "../../shared/status";

export { STATUSES, type Status };
export type Member = { userId: string; login: string };
export type Swipe = { userId: string; repoId: number; saved: boolean };
export type Shared = { members: Member[]; swipes: Swipe[]; status: Record<number, Status> };

/** Son 30 günün henüz kaydırılmamış kartları, yeni önce. */
export function deck(cards: Card[], swiped: Set<number>, topic: string | null, today: string): Card[] {
  return cards
    .filter((c) => !swiped.has(c.id) && (!topic || c.topic === topic) && daysBetween(c.addedAt, today) <= 30)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

/** En az iki üyenin kaydettiği projeler -> kaydedenler */
export function matches(swipes: Swipe[]): Map<number, string[]> {
  const savers = new Map<number, string[]>();
  for (const s of swipes) if (s.saved) savers.set(s.repoId, [...(savers.get(s.repoId) ?? []), s.userId]);
  return new Map([...savers].filter(([, users]) => users.length >= 2));
}

export const takeInvite = (hash: string) => new URLSearchParams(hash.replace(/^#/, "")).get("davet") || null;
