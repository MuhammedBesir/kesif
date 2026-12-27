import { addDays, daysBetween } from "../../bot/dates";
import type { Card, ClubEntry } from "../../bot/types";
import { STATUSES, type Status } from "../../shared/status";

export { STATUSES, type Status };
export type Member = { userId: string; login: string };
export type Swipe = { userId: string; repoId: number; saved: boolean };
export type Note = { id: number; userId: string; repoId: number; text: string; at: string };
export type Shared = { members: Member[]; swipes: Swipe[]; status: Record<number, Status>; notes: Note[] };

/** Son 30 günün henüz kaydırılmamış kartları; `order` yoksa yeni önce. */
export function deck(cards: Card[], swiped: Set<number>, topic: string | null, today: string, order?: Map<number, number>): Card[] {
  return cards
    .filter((c) => c.deck !== false && !swiped.has(c.id) && (!topic || c.topic === topic) && daysBetween(c.addedAt, today) <= 30)
    .sort((a, b) => (order ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) : b.addedAt.localeCompare(a.addedAt)));
}

/** Kişiye göre sıra: sevdiği konular, arkadaşının kaydettikleri ve yeniler önce. Hiçbir kart elenmez. */
export function rank(cards: Card[], swipes: Swipe[], me: string, today: string): Map<number, number> {
  const topicOf = new Map(cards.map((c) => [c.id, c.topic]));
  const seen = new Map<string, { saved: number; total: number }>();
  const mine = swipes.filter((s) => s.userId === me && topicOf.has(s.repoId));
  for (const s of mine) {
    const t = seen.get(topicOf.get(s.repoId)!) ?? { saved: 0, total: 0 };
    seen.set(topicOf.get(s.repoId)!, { saved: t.saved + Number(s.saved), total: t.total + 1 });
  }
  const friends = new Set(swipes.filter((s) => s.saved && s.userId !== me).map((s) => s.repoId));
  const score = (c: Card) => {
    const t = mine.length >= 5 ? seen.get(c.topic) : undefined;
    const taste = t ? (t.saved + 1) / (t.total + 2) : 0.5;
    return taste + (friends.has(c.id) ? 0.35 : 0) - daysBetween(c.addedAt, today) / 60;
  };
  return new Map([...cards].sort((a, b) => score(b) - score(a)).map((c, i) => [c.id, i]));
}

const plain = (text: string) => text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");
/** Kelimelerin hepsini içeren kartlar, yeni önce. */
export function search(cards: Card[], query: string): Card[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return cards
    .filter((c) => { const text = plain([c.title, c.why, c.name, c.topic, c.platform, c.language ?? ""].join(" ")); return words.every((w) => text.includes(w)); })
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

/** En az iki üyenin kaydettiği projeler -> kaydedenler */
export function matches(swipes: Swipe[]): Map<number, string[]> {
  const savers = new Map<number, string[]>();
  for (const s of swipes) if (s.saved) savers.set(s.repoId, [...(savers.get(s.repoId) ?? []), s.userId]);
  return new Map([...savers].filter(([, users]) => users.length >= 2));
}

export const searchClub = (club: ClubEntry[], query: string) => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return club.filter((c) => { const text = plain(`${c.name} ${c.description} ${c.language ?? ""}`); return words.every((w) => text.includes(w)); });
};

export type ClubWeek = { start: string; end: string; entries: ClubEntry[] };
/** Kulüp kayıtlarını pazartesi başlayan haftalara böler, yeni önce. */
export function weeks(club: ClubEntry[]): ClubWeek[] {
  const groups = new Map<string, ClubEntry[]>();
  for (const c of [...club].sort((a, b) => b.date.localeCompare(a.date))) {
    const start = addDays(c.date, -((new Date(c.date).getUTCDay() + 6) % 7));
    groups.set(start, [...(groups.get(start) ?? []), c]);
  }
  return [...groups].map(([start, entries]) => ({ start, end: addDays(start, 6), entries }));
}

export const similar = (card: Card, cards: Card[]) =>
  cards.filter((c) => c.id !== card.id && c.topic === card.topic).sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 3);

export const gain7 = (card: Card, today: string) => card.days.reduce((sum, d) => (d.date >= addDays(today, -6) ? sum + d.count : sum), 0);
