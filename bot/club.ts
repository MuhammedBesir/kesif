import { config } from "./config";
import type { ClubEntry, Day, Repo } from "./types";

/** 20 bininci yıldızın geldiği gün; verilen günlerden önceyse null. */
export function crossingDate(stars: number, days: Day[]): string | null {
  let before = stars;
  for (const d of days.toReversed()) {
    before -= d.count;
    if (before < config.club.stars) return d.count > 0 ? d.date : null;
  }
  return null;
}

export const clubEntry = (r: Repo, date: string): ClubEntry =>
  ({ id: r.id, name: r.name, description: r.description, language: r.language, stars: r.stars, date });
