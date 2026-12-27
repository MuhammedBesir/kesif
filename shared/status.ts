export const STATUSES = ["Denenecek", "Kullanıyoruz", "Bize göre değil"] as const;
export type Status = (typeof STATUSES)[number];
