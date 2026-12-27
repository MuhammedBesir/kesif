import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { allRows, takeInvite, type Member, type Shared, type Status, type Swipe } from "./logic";

/** unavailable: ortak liste kurulmamış; unreachable: sunucu cevap vermiyor; noInvite: giriş var, üyelik yok */
export type Access = "member" | "signedOut" | "noInvite" | "unavailable" | "unreachable";
export interface Store {
  access: Access;
  me: Member | null;
  load(): Promise<Shared>;
  swipe(repoId: number, saved: boolean): Promise<void>;
  undo(repoId: number): Promise<void>;
  setStatus(repoId: number, status: Status): Promise<void>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

/** Üye olmayan: hiçbir şey saklanmaz. */
export class GuestStore implements Store {
  me = null;
  constructor(public access: Exclude<Access, "member">, private client?: SupabaseClient) {}
  async load(): Promise<Shared> { return { members: [], swipes: [], status: {} }; }
  async swipe() {}
  async undo() {}
  async setStatus() {}
  async signIn() {
    const { error } = await this.client!.auth.signInWithOAuth({
      provider: "github", options: { redirectTo: location.origin + location.pathname },
    });
    if (error) throw error;
  }
  async signOut() { await this.client?.auth.signOut(); }
}

/** Testler ve yerel deneme için. */
export class MemoryStore implements Store {
  access = "member" as const;
  status: Record<number, Status> = {};
  constructor(public me: Member, private members: Member[], public swipes: Swipe[] = []) {}
  async load(): Promise<Shared> { return structuredClone({ members: this.members, swipes: this.swipes, status: this.status }); }
  async swipe(repoId: number, saved: boolean) {
    await this.undo(repoId);
    this.swipes.push({ userId: this.me.userId, repoId, saved });
  }
  async undo(repoId: number) { this.swipes = this.swipes.filter((s) => s.repoId !== repoId || s.userId !== this.me.userId); }
  async setStatus(repoId: number, status: Status) { this.status[repoId] = status; }
  async signIn() {}
  async signOut() {}
}

const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };

class SupabaseStore implements Store {
  access = "member" as const;
  constructor(private db: SupabaseClient, public me: Member) {}
  async load(): Promise<Shared> {
    const [members, swipes, status] = await Promise.all([
      allRows<any>((a, b) => this.db.from("members").select("user_id, login, avatar").order("user_id").range(a, b)),
      allRows<any>((a, b) => this.db.from("swipes").select("user_id, repo_id, saved").order("user_id").order("repo_id").range(a, b)),
      allRows<any>((a, b) => this.db.from("project_status").select("repo_id, status").order("repo_id").range(a, b)),
    ]);
    return {
      members: members.map((m) => ({ userId: m.user_id, login: m.login, avatar: m.avatar })),
      swipes: swipes.map((s) => ({ userId: s.user_id, repoId: s.repo_id, saved: s.saved })),
      status: Object.fromEntries(status.map((s) => [s.repo_id, s.status])),
    };
  }
  async swipe(repoId: number, saved: boolean) {
    check(await this.db.from("swipes").upsert({ user_id: this.me.userId, repo_id: repoId, saved, at: new Date().toISOString() }));
  }
  async undo(repoId: number) { check(await this.db.from("swipes").delete().eq("user_id", this.me.userId).eq("repo_id", repoId)); }
  async setStatus(repoId: number, status: Status) { check(await this.db.from("project_status").upsert({ repo_id: repoId, status })); }
  async signIn() {}
  async signOut() { await this.db.auth.signOut(); }
}

const INVITE = "kesif-davet";

/** Oturumu açar, varsa davet kodunu kullanır ve kişiye uygun depoyu verir. */
export async function createStore(url?: string, key?: string): Promise<Store> {
  if (!url || !key) return new GuestStore("unavailable");
  const invite = takeInvite(location.hash);
  if (invite) {
    localStorage.setItem(INVITE, invite); // GitHub'a gidip dönünce kaybolmasın
    history.replaceState(null, "", location.pathname + location.search);
  }
  const db = createClient(url, key, { auth: { flowType: "pkce" } });
  const { data: { session } } = await db.auth.getSession();
  if (!session) return new GuestStore("signedOut", db);

  const find = async (): Promise<Member | null> => {
    const { data, error } = await db.from("members").select("user_id, login, avatar").eq("user_id", session.user.id).maybeSingle();
    if (error) throw new Error(error.message);
    return data && { userId: data.user_id, login: data.login, avatar: data.avatar };
  };
  let me = await find();
  const code = localStorage.getItem(INVITE);
  if (!me && code) {
    const { data, error } = await db.rpc("join_group", { invite_code: code });
    if (error) throw new Error(error.message);
    if (data) me = await find();
  }
  localStorage.removeItem(INVITE);
  return me ? new SupabaseStore(db, me) : new GuestStore("noInvite", db);
}
