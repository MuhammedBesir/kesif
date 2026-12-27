export type Repo = {
  id: number; name: string; description: string; stars: number;
  createdAt: string; language: string | null; license: string | null;
  topics: string[]; homepage: string | null; branch: string;
  forks: number; issues: number; pushedAt: string;
};
/** UTC günü ve o gün eklenen yıldız */
export type Day = { date: string; count: number };
/** tarih -> proje id -> yıldız */
export type Snapshots = Record<string, Record<string, number>>;

export const TOPICS = ["Yapay zekâ", "Blockchain", "Masaüstü", "Geliştirici", "Video ve tasarım", "Oyun", "Veri", "Sıra dışı"] as const;
export type Topic = (typeof TOPICS)[number];
export const SETUP_LEVELS = ["Kolay", "Orta", "Zor", "Belirsiz"] as const;

export type Card = {
  id: number; name: string; title: string; why: string; topic: Topic; platform: string;
  setup: { level: (typeof SETUP_LEVELS)[number]; note: string };
  caution: string; license: string | null; language: string | null; homepage: string | null;
  stars: number; createdAt: string; addedAt: string; days: Day[]; image: string | null;
  truncated: boolean; fallback: boolean;
  /** Proje sahibinin resmi; küçük görsel yoksa kullanılır. */
  avatar?: string | null;
  /** false: destede çıkmaz, yalnızca 20 bin kulübünde görünür. Eski kartlarda yoktur, destede sayılır. */
  deck?: boolean;
  /** data/p/<id>.json var mı */
  detail?: boolean;
};
/** Proje sayfasının ayrıntıları; yalnızca sayfa açılınca yüklenir. */
export type Detail = {
  id: number; what: string; features: string[]; audience: string; example: string; steps: string[]; command: string | null;
  pros: string[]; cons: string[]; images: string[]; stats: { forks: number; issues: number; pushedAt: string }; writtenAt: string;
};
export type ClubEntry = { id: number; name: string; description: string; language: string | null; stars: number; date: string; avatar?: string | null };
export type Week = { from: string; text: string };
export type State = {
  snapshots: Snapshots; seen: number[]; queue: Repo[]; attempts: Record<string, number>;
  /** null: kulüp henüz hiç doldurulmadı */
  clubSeen: number[] | null;
};
export type Data = { state: State; cards: Card[]; club: ClubEntry[]; week: Week | null };
