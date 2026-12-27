import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { AI } from "./card";
import { config } from "./config";
import { toDate } from "./dates";
import { GitHub } from "./github";
import { fetchAvatar, fetchImages, imageUrls, socialImage } from "./image";
import { emptyData, runDaily } from "./run";

const root = process.env.OUT_DIR ?? ".";
const paths = {
  state: join(root, "data/state.json"), cards: join(root, "web/public/data/cards.json"),
  club: join(root, "web/public/data/club.json"), week: join(root, "web/public/data/week.json"),
};
const read = async <T>(path: string, empty: T): Promise<T> => {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return empty;
    throw e; // bozuk dosyayı boş sayıp üstüne yazma
  }
};
const number = (name: string, fallback: number) => (process.env[name] ? Number(process.env[name]) : fallback);

const token = process.env.GITHUB_TOKEN;
const maxCards = number("MAX_CARDS", config.maxCards);
if (!token) throw new Error("GITHUB_TOKEN gerekli.");
if (maxCards > 0 && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) throw new Error("ANTHROPIC_AUTH_TOKEN ya da ANTHROPIC_API_KEY gerekli. Kart yazmadan taramak için MAX_CARDS=0 kullan.");

const empty = emptyData();
const input = {
  state: await read(paths.state, empty.state), cards: await read(paths.cards, empty.cards),
  club: await read(paths.club, empty.club), week: await read(paths.week, empty.week),
};
const { data, images, details } = await runDaily({
  gh: new GitHub(token),
  ai: (maxCards > 0 ? new Anthropic().messages : null) as unknown as AI,
  pictures: async (readme, repo) => {
    let shots = await fetchImages(imageUrls(readme ?? "", repo), config.maxImages);
    if (!shots.length) {
      const social = await socialImage(repo.name);
      shots = social ? [social] : [];
    }
    const avatar = await fetchAvatar(repo.name);
    return { shots, avatar };
  },
  avatar: (name) => fetchAvatar(name),
  detailsOnly: process.env.DETAILS_ONLY === "1", today: toDate(Date.now()), maxCards, maxHistory: number("HISTORY_LIMIT", config.maxHistory), log: console.log,
}, input);

for (const dir of ["data", "web/public/data/p", "web/public/img"]) await mkdir(join(root, dir), { recursive: true });
for (const [file, image] of images) await writeFile(join(root, "web/public/img", file), image);
for (const [id, detail] of details) await writeFile(join(root, `web/public/data/p/${id}.json`), JSON.stringify(detail));
await writeFile(paths.cards, JSON.stringify(data.cards));
await writeFile(paths.club, JSON.stringify(data.club));
await writeFile(paths.week, JSON.stringify(data.week));
await writeFile(join(root, "web/public/data/meta.json"), JSON.stringify({ updated: toDate(Date.now()) }));
await writeFile(paths.state, JSON.stringify(data.state));
