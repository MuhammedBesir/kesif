import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";

const SITE = "https://kesif.example";
const env = { clientId: "cid", clientSecret: "gizli", sessionSecret: "s".repeat(32) };
const people: Record<string, { id: number; login: string }> = { ada: { id: 1, login: "ada" }, can: { id: 2, login: "can" }, cem: { id: 3, login: "cem" } };
let pg: PGlite, code: string, app: (r: Request) => Promise<Response>;
let sent: string[] = [];

const github = (async (u: any, init: any) => {
  if (String(u).includes("access_token")) {
    sent.push(String(init.body));
    const c = JSON.parse(init.body).code;
    return Response.json(people[c] ? { access_token: c } : { error: "bad_verification_code" });
  }
  return Response.json(people[String(init.headers.authorization).split(" ")[1]!]);
}) as typeof fetch;

const cookies = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]!).filter((c) => !c.endsWith("=")).join("; ");
const get = (path: string, cookie = "") => app(new Request(SITE + path, { headers: { cookie } }));
const post = (path: string, body: unknown, cookie = "", headers: Record<string, string> = {}) =>
  app(new Request(SITE + path, { method: "POST", body: JSON.stringify(body), headers: { cookie, origin: SITE, "content-type": "application/json", ...headers } }));
async function login(who: string, invite?: string) {
  const a = await get("/api/login");
  const state = new URL(a.headers.get("location")!).searchParams.get("state");
  const session = cookies(await get(`/api/callback?code=${who}&state=${state}`, cookies(a)));
  if (invite) await post("/api/join", { code: invite }, session);
  return session;
}
const state = async (cookie = "") => (await get("/api/state", cookie)).json() as Promise<any>;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
  code = (await pg.query<any>("select code from invite")).rows[0].code;
  app = createApp({ db: async (q, p) => (await pg.query<any>(q, p)).rows, env, fetch: github });
});
beforeEach(async () => { sent = []; await pg.exec("delete from members; delete from project_status"); });

describe("giriş", () => {
  it("GitHub'a en az yetkiyle yönlendirir", async () => {
    const res = await get("/api/login");
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(to.searchParams.get("scope")).toBe("");
    expect(to.searchParams.get("redirect_uri")).toBe(SITE + "/api/callback");
    expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    const secret = await get(`/api/login?davet=${code}`);
    const sealed = secret.headers.getSetCookie()[0]!.split("=")[1]!.split(".")[0]!;
    expect(secret.headers.get("location") + Buffer.from(sealed, "base64url").toString()).not.toContain(code);
  });
  it("davetle giren üye olur, davetsiz giren olmaz", async () => {
    expect((await state(await login("ada", code))).access).toBe("member");
    expect((await state(await login("can"))).access).toBe("noInvite");
    expect((await state(await login("cem", "yanlis"))).access).toBe("noInvite");
    expect((await state()).access).toBe("signedOut");
  });
  it("sonradan açılan davet bağlantısı çalışır", async () => {
    const can = await login("can");
    expect((await post("/api/join", { code: "yanlis" }, can)).status).toBe(403);
    expect((await post("/api/join", { code }, can)).status).toBe(200);
    expect((await state(can)).access).toBe("member");
  });
  it("sahte state, geçersiz kod ve oynanmış çerez kabul edilmez", async () => {
    const a = await get("/api/login");
    expect((await get("/api/callback?code=ada&state=baska", cookies(a))).headers.get("location")).toBe("/?giris=hata");
    expect((await get("/api/callback?code=ada&state=")).headers.get("location")).toBe("/?giris=hata");
    expect(sent).toEqual([]);
    const st = new URL(a.headers.get("location")!).searchParams.get("state");
    expect((await get(`/api/callback?code=yok&state=${st}`, cookies(a))).headers.get("location")).toBe("/?giris=hata");
    const ada = await login("ada", code);
    expect((await state(ada.slice(0, -3) + "xyz")).access).toBe("signedOut");
    expect((await state(cookies(a))).access).toBe("signedOut");
  });
  it("çıkarılan üye hemen erişimi kaybeder", async () => {
    const ada = await login("ada", code);
    await pg.exec("delete from members where login = 'ada'");
    expect((await state(ada)).access).toBe("noInvite");
    expect((await post("/api/swipe", { repoId: 1, saved: true }, ada)).status).toBe(403);
  });
  it("çıkış çerezi siler", async () => {
    expect((await post("/api/logout", {}, await login("ada", code))).headers.getSetCookie()[0]).toMatch(/Max-Age=0/);
  });
});

describe("ortak liste", () => {
  it("sola kaydırmayı yalnızca sahibi görür", async () => {
    const [ada, can] = [await login("ada", code), await login("can", code)];
    await post("/api/swipe", { repoId: 1, saved: false }, ada);
    await post("/api/swipe", { repoId: 1311234567, saved: true }, ada);
    expect((await state(ada)).swipes).toHaveLength(2);
    expect((await state(can)).swipes).toEqual([{ userId: "1", repoId: 1311234567, saved: true }]);
    expect((await state(can)).members).toEqual([{ userId: "1", login: "ada" }, { userId: "2", login: "can" }]);
  });
  it("geçileni kaydetmeye çevirir, geri alır", async () => {
    const ada = await login("ada", code);
    await post("/api/swipe", { repoId: 1, saved: false }, ada);
    await post("/api/swipe", { repoId: 1, saved: true }, ada);
    expect((await state(ada)).swipes).toEqual([{ userId: "1", repoId: 1, saved: true }]);
    await post("/api/undo", { repoId: 1 }, ada);
    expect((await state(ada)).swipes).toEqual([]);
  });
  it("durumu kaydeder, geçersizini reddeder", async () => {
    const ada = await login("ada", code);
    expect((await post("/api/status", { repoId: 5, status: "Kullanıyoruz" }, ada)).status).toBe(200);
    expect((await state(ada)).status).toEqual({ 5: "Kullanıyoruz" });
    expect((await post("/api/status", { repoId: 5, status: "Belki" }, ada)).status).toBe(400);
  });
  it("üye olmayana bilgi vermez ve yazdırmaz", async () => {
    const ada = await login("ada", code), cem = await login("cem");
    await post("/api/swipe", { repoId: 1, saved: true }, ada);
    for (const c of ["", cem]) {
      expect(await state(c)).toMatchObject({ members: [], swipes: [], status: {} });
      for (const [p, b] of [["swipe", { repoId: 2, saved: true }], ["undo", { repoId: 1 }], ["status", { repoId: 1, status: "Denenecek" }]] as const)
        expect((await post(`/api/${p}`, b, c)).status).toBe(403);
    }
  });
  it("başka siteden gelen ve bozuk istekleri reddeder", async () => {
    const ada = await login("ada", code);
    expect((await post("/api/swipe", { repoId: 1, saved: true }, ada, { origin: "https://kotu.example" })).status).toBe(403);
    for (const b of [{ repoId: "1; drop", saved: true }, { repoId: 1.5, saved: true }, { repoId: -1, saved: true }, { repoId: 1, saved: "evet" }, null, 5])
      expect((await post("/api/swipe", b, ada)).status).toBe(400);
    expect((await get("/api/swipe", ada)).status).toBe(404);
    expect((await get("/api/yok")).status).toBe(404);
  });
});

it("ayarlar eksikse liste kapalıdır, cevaplar önbelleğe alınmaz", async () => {
  const closed = createApp({ db: async () => { throw new Error("çağrılmamalı"); }, env: { ...env, clientId: undefined }, fetch: github });
  const res = await closed(new Request(SITE + "/api/state"));
  expect(await res.json()).toMatchObject({ access: "unavailable" });
  expect(res.headers.get("cache-control")).toBe("no-store");
});
