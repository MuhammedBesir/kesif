import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b", C = "00000000-0000-0000-0000-00000000000c", D = "00000000-0000-0000-0000-00000000000d";
let db: PGlite;
let code: string;

/** Supabase'in istemci isteğini taklit eder: rol ve kullanıcı kimliği. */
const as = (user: string | null, sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.sub', $1, true)", [user ?? ""]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query<any>(sql, params)).rows;
  });
const join = (user: string, c: string) => as(user, "select public.join_group($1) as ok", [c]).then((r) => r[0].ok);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create table auth.identities (user_id uuid, provider text, identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    insert into auth.users values ('${A}', '{"user_name":"sahte"}'), ('${B}', '{}'), ('${C}', '{}'), ('${D}', '{"user_name":"ada"}');
    insert into auth.identities values
      ('${A}', 'github', '{"user_name":"ada","avatar_url":"https://avatars.githubusercontent.com/u/1"}'),
      ('${B}', 'github', '{"user_name":"can","avatar_url":"https://izle.example/a"}'), ('${C}', 'github', '{"user_name":"cem"}'),
      ('${D}', 'email', '{"user_name":"ada"}');`);
  await db.exec(readFileSync("supabase/migrations/0001_init.sql", "utf8"));
  code = (await db.query<any>("select code from private.invite")).rows[0].code;
});
beforeEach(async () => {
  await db.exec("delete from public.members; delete from public.swipes; delete from public.project_status");
  await join(A, code); await join(B, code);
});

describe("katılım", () => {
  it("yanlış kod üye yapmaz, doğru kod yapar", async () => {
    expect(await join(C, "yanlis")).toBe(false);
    expect(await as(C, "select * from public.members")).toEqual([]);
    expect(await join(C, code)).toBe(true);
    expect(await as(C, "select * from public.members")).toHaveLength(3);
  });
  it("adı değiştirilebilir profilden değil GitHub kaydından alır, ikinci katılım sorun çıkarmaz", async () => {
    expect(await join(A, code)).toBe(true);
    expect(await as(A, "select login, avatar from public.members order by login")).toEqual([
      { login: "ada", avatar: "https://avatars.githubusercontent.com/u/1" }, { login: "can", avatar: null }]);
  });
  it("GitHub ile girmemiş hesap doğru kodla bile katılamaz", async () => {
    expect(await join(D, code)).toBe(false);
  });
  it("girişsiz çağrılamaz", async () => {
    await expect(as(null, "select public.join_group($1)", [code])).rejects.toThrow(/permission denied/);
  });
  it("üyeliğe doğrudan yazılamaz", async () => {
    await expect(as(C, "insert into public.members (user_id, login) values ($1, 'c')", [C])).rejects.toThrow(/permission denied/);
  });
});

describe("kaydırmalar", () => {
  const swipe = (u: string, id: number, saved: boolean, owner = u) =>
    as(u, "insert into public.swipes (user_id, repo_id, saved) values ($1, $2, $3)", [owner, id, saved]);
  it("sola kaydırmayı yalnızca sahibi görür", async () => {
    await swipe(A, 1, false); await swipe(A, 2, true);
    expect((await as(A, "select repo_id from public.swipes order by 1")).length).toBe(2);
    expect(await as(B, "select repo_id from public.swipes")).toEqual([{ repo_id: 2 }]);
  });
  it("üye olmayan ve girişsiz ne okur ne yazar", async () => {
    await swipe(A, 2, true);
    await as(A, "insert into public.project_status (repo_id, status) values (2, 'Denenecek')");
    for (const t of ["swipes", "members", "project_status"]) {
      expect(await as(C, `select * from public.${t}`)).toEqual([]);
      await expect(as(null, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    }
    await expect(swipe(C, 1, true)).rejects.toThrow(/row-level security/);
    await expect(as(C, "insert into public.project_status (repo_id, status) values (9, 'Denenecek')")).rejects.toThrow(/row-level security/);
  });
  it("başkası adına yazamaz, silemez, değiştiremez", async () => {
    await swipe(A, 2, true);
    await expect(swipe(B, 3, true, A)).rejects.toThrow(/row-level security/);
    await as(B, "delete from public.swipes where repo_id = 2");
    await as(B, "update public.swipes set saved = false where repo_id = 2");
    expect(await as(A, "select saved from public.swipes")).toEqual([{ saved: true }]);
  });
  it("geçileni kaydetmeye çevirir ve siler", async () => {
    await swipe(A, 1, false);
    await as(A, "insert into public.swipes (repo_id, saved) values (1, true) on conflict (user_id, repo_id) do update set saved = excluded.saved");
    expect(await as(B, "select repo_id from public.swipes")).toHaveLength(1);
    await as(A, "delete from public.swipes where repo_id = 1");
    expect(await as(A, "select * from public.swipes")).toEqual([]);
  });
});

describe("durum", () => {
  const set = (u: string, s: string) => as(u, "insert into public.project_status (repo_id, status) values (1, $1) on conflict (repo_id) do update set status = excluded.status", [s]);
  it("her üye değiştirir, değiştiren kaydedilir", async () => {
    await set(A, "Denenecek"); await set(B, "Kullanıyoruz");
    expect(await as(A, "select status, changed_by from public.project_status")).toEqual([{ status: "Kullanıyoruz", changed_by: B }]);
  });
  it("geçersiz durum ve sahte değiştiren olmaz", async () => {
    await expect(set(A, "Belki")).rejects.toThrow(/check constraint/);
    await as(A, "insert into public.project_status (repo_id, status, changed_by) values (5, 'Denenecek', $1)", [B]).catch(() => {});
    expect(await as(A, "select 1 from public.project_status where changed_by = $1", [B])).toEqual([]);
  });
});

it("davet kodu ve günlük kayıt istemciye kapalı", async () => {
  for (const u of [A, null]) for (const t of ["private.invite", "public.heartbeat"])
    await expect(as(u, `select * from ${t}`)).rejects.toThrow(/permission denied/);
});
it("bot günlük kaydı yazabilir", async () => {
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    await tx.query("insert into public.heartbeat (id, at) values (1, now()) on conflict (id) do update set at = excluded.at");
  });
});
