import type { Member, Note, Shared, Status, Swipe } from "./logic";

/** unavailable: ortak liste kurulmamış; unreachable: sunucu cevap vermiyor */
export type Access = "member" | "signedOut" | "unavailable" | "unreachable";
export interface Store {
  access: Access;
  me: Member | null;
  load(): Promise<Shared>;
  swipe(repoId: number, saved: boolean): Promise<void>;
  undo(repoId: number): Promise<void>;
  setStatus(repoId: number, status: Status): Promise<void>;
  note(repoId: number, text: string): Promise<void>;
  unnote(id: number): Promise<void>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

type Answer = Shared & { access: Access; me: Member | null };
async function ask(): Promise<Answer> {
  const res = await fetch("/api/state");
  if (!res.ok) throw new Error(`Liste alınamadı: ${res.status}`);
  return res.json();
}
async function send(route: string, body: object = {}): Promise<void> {
  const res = await fetch(`/api/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${route}: ${res.status}`);
}

const LOCAL = "kesif-kaydirmalar";
export const GUEST = "ziyaretçi";
const readLocal = (): Swipe[] => { try { return JSON.parse(localStorage.getItem(LOCAL) ?? "[]"); } catch { return []; } };
const writeLocal = (swipes: Swipe[]) => { try { localStorage.setItem(LOCAL, JSON.stringify(swipes)); } catch { /* yalnızca bu oturumda kalır */ } };

/** Üye olmayan: kaydırmalar kendi cihazında durur, giriş yapınca taşınır. */
export class GuestStore implements Store {
  me = null;
  private swipes = readLocal();
  constructor(public access: Exclude<Access, "member">) {}
  async load(): Promise<Shared> { return { members: [], swipes: [...this.swipes], status: {}, notes: [] }; }
  async swipe(repoId: number, saved: boolean) {
    this.swipes = [...this.swipes.filter((s) => s.repoId !== repoId), { userId: GUEST, repoId, saved }];
    writeLocal(this.swipes);
  }
  async undo(repoId: number) {
    this.swipes = this.swipes.filter((s) => s.repoId !== repoId);
    writeLocal(this.swipes);
  }
  async setStatus() {}
  async note() {}
  async unnote() {}
  async signIn() { location.assign("/api/login"); }
  signOut() { return send("logout"); }
}

/** Testler ve yerel deneme için. */
export class MemoryStore implements Store {
  access = "member" as const;
  status: Record<number, Status> = {};
  notes: Note[] = [];
  constructor(public me: Member, private members: Member[], public swipes: Swipe[] = []) {}
  async load(): Promise<Shared> { return structuredClone({ members: this.members, swipes: this.swipes, status: this.status, notes: this.notes }); }
  async swipe(repoId: number, saved: boolean) {
    await this.undo(repoId);
    this.swipes.push({ userId: this.me.userId, repoId, saved });
  }
  async undo(repoId: number) { this.swipes = this.swipes.filter((s) => s.repoId !== repoId || s.userId !== this.me.userId); }
  async setStatus(repoId: number, status: Status) { this.status[repoId] = status; }
  async note(repoId: number, text: string) { this.notes.push({ id: Date.now() + this.notes.length, userId: this.me.userId, repoId, text, at: new Date().toISOString() }); }
  async unnote(id: number) { this.notes = this.notes.filter((n) => n.id !== id || n.userId !== this.me.userId); }
  async signIn() {}
  async signOut() {}
}

class ApiStore implements Store {
  access = "member" as const;
  constructor(public me: Member) {}
  async load(): Promise<Shared> {
    const answer = await ask();
    if (answer.access !== "member") throw new Error("Üyelik bitmiş");
    return answer;
  }
  swipe(repoId: number, saved: boolean) { return send("swipe", { repoId, saved }); }
  undo(repoId: number) { return send("undo", { repoId }); }
  setStatus(repoId: number, status: Status) { return send("status", { repoId, status }); }
  note(repoId: number, text: string) { return send("note", { repoId, text }); }
  unnote(id: number) { return send("unnote", { id }); }
  async signIn() {}
  signOut() { return send("logout"); }
}

/** Kişinin durumunu öğrenir; giriş yaptıysa cihazdaki kayıtlarını ortak listeye taşır. */
export async function createStore(): Promise<Store> {
  const answer = await ask();
  if (answer.access !== "member") return new GuestStore(answer.access);
  const known = new Set(answer.swipes.filter((s) => s.userId === answer.me!.userId).map((s) => s.repoId));
  const moved = await Promise.allSettled(readLocal().filter((s) => !known.has(s.repoId)).map(({ repoId, saved }) => send("swipe", { repoId, saved })));
  if (moved.every((m) => m.status === "fulfilled")) writeLocal([]);
  return new ApiStore(answer.me!);
}
