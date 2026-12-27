import { daysBetween } from "../../bot/dates";
import type { Card } from "../../bot/types";

export const STATUSES = ["Denenecek", "Kullanıyoruz", "Bize göre değil"] as const;
export type Status = (typeof STATUSES)[number];
export type Member = { userId: string; login: string; avatar: string | null };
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

type Page<T> = { data: T[] | null; error: { message: string } | null };
/** Supabase bir istekte en çok 1000 satır verir. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + 999);
    if (error || !data) throw new Error(error?.message ?? "Cevap boş");
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
