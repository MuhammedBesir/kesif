import type { Repo } from "../bot/types";
import { addDays } from "../bot/dates";

export const TODAY = "2026-12-27";
export const daysAgo = (n: number) => addDays(TODAY, -n);
export const repo = (over: Partial<Repo> = {}): Repo => ({
  id: 1, name: "ada/lamba", description: "Bir araç", stars: 3500, createdAt: daysAgo(40), language: "Rust",
  license: "MIT", topics: [], homepage: null, branch: "main", forks: 0, issues: 0, pushedAt: "2026-12-26", ...over,
});
