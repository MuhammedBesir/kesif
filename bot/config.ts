/** Botun bütün eşikleri. Daha çok ya da az kart için burayı değiştir. */
export const config = {
  maxAgeDays: 180,
  general: { gain: 2000, min: 1000, max: 8000, noMaxUntilAge: 14 },
  blockchain: {
    gain: 300, min: 300,
    topics: ["blockchain", "web3", "crypto", "cryptocurrency", "ethereum", "solana", "bitcoin", "defi", "smart-contracts"],
  },
  copycat: { group: 3, starRatio: 1.05 },
  /** Adları farklı olsa da aynı gün açılmış, neredeyse aynı yıldızlı kalabalık. */
  crowd: { group: 8, starRatio: 1.03, maxStars: 1000 },
  club: { stars: 20_000, backfillDays: 90 },
  /** İlk doldurmada bu yıldızın üstündeki eski projelerin geçmişine bakılmaz. */
  clubBackfillMax: 25_000,
  adultWords: ["hentai", "porn", "porno", "nsfw", "xxx", "18\\+", "futa"],
  /** Boşlukla ayrılmayan dillerde kelime sınırı aranmaz. */
  adultFragments: ["成人内容", "色情"],
  snapshotDays: 14,
  snapshotMaxAge: 10,
  refreshDays: 30,
  maxCards: 15,
  maxAttempts: 3,
  maxImages: 4,
  maxHistory: 600,
  readmeChars: 40_000,
  model: "claude-opus-5-6",
} as const;
