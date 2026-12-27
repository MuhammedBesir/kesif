import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sharePage } from "./page.js";
import { STATUSES } from "../shared/status.js";

export type Db = (sql: string, params?: unknown[]) => Promise<any[]>;
export type Env = { clientId?: string; clientSecret?: string; sessionSecret?: string };
type Session = { id: number; login: string };

const SESSION = "__Host-kesif", LOGIN = "__Host-kesif-giris";
const DAYS_60 = 60 * 86_400;
const MAX_NOTES = 300;

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Tarayıcıda okunabilen ama değiştirilemeyen çerez. `kind`, birinin diğeri yerine kullanılmasını önler. */
function signer(secret: string) {
  const mac = (text: string) => createHmac("sha256", secret).update(text).digest("base64url");
  return {
    seal(kind: string, value: object, seconds: number) {
      const body = Buffer.from(JSON.stringify({ ...value, exp: Date.now() + seconds * 1000 })).toString("base64url");
      return `${body}.${mac(`${kind}.${body}`)}`;
    },
    open<T>(kind: string, sealed: string | undefined): T | null {
      const [body, sign] = (sealed ?? "").split(".");
      if (!body || !sign || !same(sign, mac(`${kind}.${body}`))) return null;
      const value = JSON.parse(Buffer.from(body, "base64url").toString());
      return value.exp > Date.now() ? value : null;
    },
  };
}

const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const readCookie = (req: Request, name: string) =>
  req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

function reply(body: unknown, status = 200, setCookies: string[] = []) {
  const res = Response.json(body, { status, headers: { "cache-control": "no-store" } });
  for (const c of setCookies) res.headers.append("set-cookie", c);
  return res;
}
function redirect(location: string, setCookies: string[] = []) {
  const res = new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
  for (const c of setCookies) res.headers.append("set-cookie", c);
  return res;
}
const no = (status: number, error: string) => reply({ error }, status);
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

export function createApp({ db, env, fetch: request }: { db: Db; env: Env; fetch: typeof fetch }) {
  const { clientId, clientSecret, sessionSecret } = env;
  const empty = { me: null, members: [], swipes: [], status: {}, notes: [] };
  if (!clientId || !clientSecret || !sessionSecret) {
    return async (req: Request) => (await sharePage(req, request)) ?? reply({ access: "unavailable", ...empty });
  }
  const { seal, open } = signer(sessionSecret);

  const isMember = async (id: number) => (await db("select 1 from members where id = $1 and not removed", [id])).length > 0;

  function login(url: URL) {
    const state = randomBytes(24).toString("base64url");
    const to = new URL("https://github.com/login/oauth/authorize");
    to.search = new URLSearchParams({ client_id: clientId!, redirect_uri: `${url.origin}/api/callback`, state, scope: "" }).toString();
    return redirect(to.href, [cookie(LOGIN, seal("giris", { state }, 600), 600)]);
  }

  async function callback(req: Request, url: URL) {
    const clear = cookie(LOGIN, "", 0);
    const failed = redirect("/?giris=hata", [clear]);
    const started = open<{ state: string }>("giris", readCookie(req, LOGIN));
    if (!started || !same(started.state, url.searchParams.get("state") ?? "")) return failed;
    const token: any = await (await request("https://github.com/login/oauth/access_token", {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: url.searchParams.get("code"), redirect_uri: `${url.origin}/api/callback` }),
    })).json();
    if (!token.access_token) return failed;
    const user: any = await (await request("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token.access_token}`, accept: "application/vnd.github+json", "user-agent": "kesif" },
    })).json();
    if (!isId(user.id) || typeof user.login !== "string") return failed;
    const session: Session = { id: user.id, login: user.login };
    await db("insert into members (id, login) values ($1, $2) on conflict (id) do update set login = excluded.login", [session.id, session.login]);
    return redirect("/", [clear, cookie(SESSION, seal("oturum", session, DAYS_60), DAYS_60)]);
  }

  async function state(session: Session | null) {
    if (!session || !(await isMember(session.id))) return reply({ access: "signedOut", ...empty });
    const [members, swipes, status, notes] = await Promise.all([
      db(`select id::text as "userId", login from members where not removed order by joined_at, id`),
      db(`select member_id::text as "userId", repo_id::float8 as "repoId", saved from swipes join members m on m.id = member_id and not m.removed where saved or member_id = $1 order by at`, [session.id]),
      db(`select repo_id::text as id, status from project_status`),
      db(`select n.id::float8 as id, member_id::text as "userId", repo_id::float8 as "repoId", text, at from notes n join members m on m.id = member_id and not m.removed order by n.id`),
    ]);
    return reply({
      access: "member", me: members.find((m) => m.userId === String(session.id)), members, swipes, notes,
      status: Object.fromEntries(status.map((s) => [s.id, s.status])),
    });
  }

  async function write(route: string, session: Session, body: any) {
    if (!(await isMember(session.id))) return no(403, "Üye değilsin.");
    if (route === "unnote") {
      if (!isId(body?.id)) return no(400, "Not geçersiz.");
      await db("delete from notes where id = $1 and member_id = $2", [body.id, session.id]);
      return reply({ ok: true });
    }
    if (!isId(body?.repoId)) return no(400, "Proje geçersiz.");
    if (route === "swipe") {
      if (typeof body.saved !== "boolean") return no(400, "Kaydırma geçersiz.");
      await db("insert into swipes (member_id, repo_id, saved) values ($1, $2, $3) on conflict (member_id, repo_id) do update set saved = excluded.saved, at = now()",
        [session.id, body.repoId, body.saved]);
    } else if (route === "undo") {
      await db("delete from swipes where member_id = $1 and repo_id = $2", [session.id, body.repoId]);
    } else if (route === "note") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 500) return no(400, "Not 1-500 karakter olmalı.");
      const [{ n }] = await db("select count(*)::int as n from notes where member_id = $1", [session.id]);
      if (n >= MAX_NOTES) return no(429, "Not sınırına ulaştın.");
      await db("insert into notes (repo_id, member_id, text) values ($1, $2, $3)", [body.repoId, session.id, text]);
    } else {
      if (!STATUSES.includes(body.status)) return no(400, "Durum geçersiz.");
      await db("insert into project_status (repo_id, status, changed_by) values ($1, $2, $3) on conflict (repo_id) do update set status = excluded.status, changed_by = excluded.changed_by, changed_at = now()",
        [body.repoId, body.status, session.id]);
    }
    return reply({ ok: true });
  }

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const route = url.pathname.replace(/^\/api\/?/, "") || url.searchParams.get("route") || "";
    const session = open<Session>("oturum", readCookie(req, SESSION));
    try {
      const page = await sharePage(req, request);
      if (page) return page;
      if (req.method === "GET") {
        if (route === "login") return login(url);
        if (route === "callback") return await callback(req, url);
        if (route === "state") return await state(session);
      }
      if (req.method === "POST" && ["swipe", "undo", "status", "note", "unnote", "logout"].includes(route)) {
        if (req.headers.get("origin") !== url.origin) return no(403, "İstek başka siteden geldi.");
        if (route === "logout") return reply({ ok: true }, 200, [cookie(SESSION, "", 0)]);
        if (!session) return no(403, "Giriş gerekiyor.");
        return await write(route, session, await req.json().catch(() => null));
      }
      return no(404, "Bulunamadı.");
    } catch (error) {
      console.error(route, error);
      return no(500, "Sunucu hatası.");
    }
  };
}
