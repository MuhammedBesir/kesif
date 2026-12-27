import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";

const SITE = "https://kesif.example";
const env = { clientId: "cid", clientSecret: "gizli", sessionSecret: "s".repeat(32) };
const people: Record<string, { id: number; login: string }> = { ada: { id: 1, login: "ada" }, can: { id: 2, login: "can" }, cem: { id: 3, login: "cem" } };
let pg: PGlite, app: (r: Request) => Promise<Response>;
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
async function login(who: string) {
  const a = await get("/api/login");
  const state = new URL(a.headers.get("location")!).searchParams.get("state");
  return cookies(await get(`/api/callback?code=${who}&state=${state}`, cookies(a)));
}
const state = async (cookie = "") => (await get("/api/state", cookie)).json() as Promise<any>;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
  app = createApp({ db: async (q, p) => (await pg.query<any>(q, p)).rows, env, fetch: github });
});
beforeEach(async () => { sent = []; await pg.exec("delete from members; delete from project_status; delete from notes"); });

describe("giriş", () => {
  it("GitHub'a en az yetkiyle yönlendirir", async () => {
    const res = await get("/api/login");
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(to.searchParams.get("scope")).toBe("");
    expect(to.searchParams.get("redirect_uri")).toBe(SITE + "/api/callback");
    expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly; Secure; SameSite=Lax/);
  });
  it("giren herkes üye olur, girmeyen olmaz", async () => {
    expect((await state(await login("ada"))).access).toBe("member");
    expect((await state(await login("can"))).members).toHaveLength(2);
    expect((await state()).access).toBe("signedOut");
    expect((await post("/api/join", {}, await login("ada"))).status).toBe(404);
  });
  it("yeniden giren tek üye kalır, değişen adı güncellenir", async () => {
    await login("ada");
    people.ada!.login = "ada-yeni";
    const c = await login("ada");
    people.ada!.login = "ada";
    expect((await state(c)).members).toEqual([{ userId: "1", login: "ada-yeni" }]);
  });
  it("sahte state, geçersiz kod ve oynanmış çerez kabul edilmez", async () => {
    const a = await get("/api/login");
    expect((await get("/api/callback?code=ada&state=baska", cookies(a))).headers.get("location")).toBe("/?giris=hata");
    expect((await get("/api/callback?code=ada&state=")).headers.get("location")).toBe("/?giris=hata");
    expect(sent).toEqual([]);
    const st = new URL(a.headers.get("location")!).searchParams.get("state");
    expect((await get(`/api/callback?code=yok&state=${st}`, cookies(a))).headers.get("location")).toBe("/?giris=hata");
    const ada = await login("ada");
    expect((await state(ada.slice(0, -3) + "xyz")).access).toBe("signedOut");
    expect((await state(cookies(a))).access).toBe("signedOut");
  });
  it("çıkarılan üye hemen erişimi kaybeder, yeniden girince geri gelmez", async () => {
    const ada = await login("ada"), can = await login("can");
    await post("/api/swipe", { repoId: 1, saved: true }, ada);
    await post("/api/note", { repoId: 1, text: "selam" }, ada);
    await pg.exec("update members set removed = true where login = 'ada'");
    expect((await state(await login("ada"))).access).toBe("signedOut");
    expect(await state(can)).toMatchObject({ members: [{ userId: "2", login: "can" }], swipes: [], notes: [] });
    expect((await state(ada)).access).toBe("signedOut");
    expect((await post("/api/swipe", { repoId: 1, saved: true }, ada)).status).toBe(403);
  });
  it("çıkış çerezi siler", async () => {
    expect((await post("/api/logout", {}, await login("ada"))).headers.getSetCookie()[0]).toMatch(/Max-Age=0/);
  });
});

describe("ortak liste", () => {
  it("sola kaydırmayı yalnızca sahibi görür", async () => {
    const [ada, can] = [await login("ada"), await login("can")];
    await post("/api/swipe", { repoId: 1, saved: false }, ada);
    await post("/api/swipe", { repoId: 1311234567, saved: true }, ada);
    expect((await state(ada)).swipes).toHaveLength(2);
    expect((await state(can)).swipes).toEqual([{ userId: "1", repoId: 1311234567, saved: true }]);
    expect((await state(can)).members).toEqual([{ userId: "1", login: "ada" }, { userId: "2", login: "can" }]);
  });
  it("geçileni kaydetmeye çevirir, geri alır", async () => {
    const ada = await login("ada");
    await post("/api/swipe", { repoId: 1, saved: false }, ada);
    await post("/api/swipe", { repoId: 1, saved: true }, ada);
    expect((await state(ada)).swipes).toEqual([{ userId: "1", repoId: 1, saved: true }]);
    await post("/api/undo", { repoId: 1 }, ada);
    expect((await state(ada)).swipes).toEqual([]);
  });
  it("durumu kaydeder, geçersizini reddeder", async () => {
    const ada = await login("ada");
    expect((await post("/api/status", { repoId: 5, status: "Kullanıyoruz" }, ada)).status).toBe(200);
    expect((await state(ada)).status).toEqual({ 5: "Kullanıyoruz" });
    expect((await post("/api/status", { repoId: 5, status: "Belki" }, ada)).status).toBe(400);
  });
  it("üye olmayana bilgi vermez ve yazdırmaz", async () => {
    const ada = await login("ada"), cem = await login("cem");
    await pg.exec("delete from members where login = 'cem'");
    await post("/api/swipe", { repoId: 1, saved: true }, ada);
    for (const c of ["", cem]) {
      expect(await state(c)).toMatchObject({ members: [], swipes: [], status: {} });
      for (const [p, b] of [["swipe", { repoId: 2, saved: true }], ["undo", { repoId: 1 }], ["status", { repoId: 1, status: "Denenecek" }], ["note", { repoId: 1, text: "x" }], ["unnote", { id: 1 }]] as const)
        expect((await post(`/api/${p}`, b, c)).status).toBe(403);
    }
  });
  it("başka siteden gelen ve bozuk istekleri reddeder", async () => {
    const ada = await login("ada");
    expect((await post("/api/swipe", { repoId: 1, saved: true }, ada, { origin: "https://kotu.example" })).status).toBe(403);
    for (const b of [{ repoId: "1; drop", saved: true }, { repoId: 1.5, saved: true }, { repoId: -1, saved: true }, { repoId: 1, saved: "evet" }, null, 5])
      expect((await post("/api/swipe", b, ada)).status).toBe(400);
    expect((await get("/api/swipe", ada)).status).toBe(404);
    expect((await get("/api/yok")).status).toBe(404);
  });
});

describe("notlar", () => {
  it("üyeler görür, yalnızca yazan siler", async () => {
    const [ada, can] = [await login("ada"), await login("can")];
    expect((await post("/api/note", { repoId: 7, text: "  Denedim  " }, ada)).status).toBe(200);
    const [note] = (await state(can)).notes;
    expect(note).toMatchObject({ userId: "1", repoId: 7, text: "Denedim" });
    expect(new Date(note.at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    await post("/api/unnote", { id: note.id }, can);
    expect((await state(can)).notes).toHaveLength(1);
    await post("/api/unnote", { id: note.id }, ada);
    expect((await state(can)).notes).toEqual([]);
  });
  it("boş, uzun ve sınırı aşan notu almaz", async () => {
    const ada = await login("ada");
    for (const text of ["   ", "a".repeat(501), 5, null]) expect((await post("/api/note", { repoId: 7, text }, ada)).status).toBe(400);
    await pg.exec("insert into notes (repo_id, member_id, text) select 1, 1, 'x' from generate_series(1, 300)");
    expect((await post("/api/note", { repoId: 7, text: "bir daha" }, ada)).status).toBe(429);
  });
});

describe("paylaşma sayfası", () => {
  const page = (path: string) => createApp({ db: async () => [], env: {}, fetch: (async (u: any) => (String(u) === SITE + "/data/cards.json"
    ? Response.json([{ id: 5, title: `Araç "><script>x</script>`, why: "Güzel & hızlı", image: "img/5.webp" }]) : new Response("", { status: 404 }))) as any })(new Request(SITE + path));
  it("proje bilgisini güvenli yazar ve siteye yönlendirir", async () => {
    const res = await page("/p/5"), html = await res.text();
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(html).toContain('property="og:title" content="Araç &quot;&gt;&lt;script&gt;x&lt;/script&gt;"');
    expect(html).toContain(`content="${SITE}/img/5.webp"`);
    expect(html).toContain("url=/#proje/5");
    expect(html).not.toContain("<script>");
  });
  it("bilinmeyen projede ana sayfaya gider", async () => {
    for (const p of ["/p/6", "/p/abc"]) expect((await page(p)).headers.get("location")).toBe("/");
  });
});

it("ayarlar eksikse liste kapalıdır, cevaplar önbelleğe alınmaz", async () => {
  const closed = createApp({ db: async () => { throw new Error("çağrılmamalı"); }, env: { ...env, clientId: undefined }, fetch: github });
  const res = await closed(new Request(SITE + "/api/state"));
  expect(await res.json()).toMatchObject({ access: "unavailable" });
  expect(res.headers.get("cache-control")).toBe("no-store");
});
