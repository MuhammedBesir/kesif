import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

/** gh ve git'in ilk `fails` çağrıda hazır olmadığı bir açılışı taklit eder. */
function boot(fails: number, tries: number) {
  const dir = mkdtempSync(join(tmpdir(), "gunluk-"));
  mkdirSync(join(dir, "bin")); mkdirSync(join(dir, "scripts"));
  writeFileSync(join(dir, "env"), "ANTHROPIC_BASE_URL=x\nANTHROPIC_AUTH_TOKEN=y\n");
  writeFileSync(join(dir, "scripts/gunluk.sh"), readFileSync(resolve("scripts/gunluk.sh")));
  const bin = (name: string, body: string) => { writeFileSync(join(dir, "bin", name), `#!/usr/bin/env bash\necho "${name} $*" >> "${dir}/log"\n${body}\n`); chmodSync(join(dir, "bin", name), 0o755); };
  bin("gh", `n=$(grep -c '^gh ' "${dir}/log"); [ "$n" -gt ${fails} ] && echo tok || exit 1`);
  bin("git", `[ "$1" = diff ] && exit 1; exit 0`);
  bin("npm", "exit 0");
  bin("curl", "exit 0");
  bin("sleep", "exit 0");
  const run = spawnSync("bash", [join(dir, "scripts/gunluk.sh")], { env: { PATH: `${dir}/bin:${process.env.PATH}`, HOME: dir, KESIF_ENV: join(dir, "env"), READY_TRIES: String(tries) }, encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr, log: readFileSync(join(dir, "log"), "utf8") };
}

it("betik sözdizimi doğru", () => { execFileSync("bash", ["-n", "scripts/gunluk.sh"]); });
it("oturum geç hazır olursa bekler ve çalışır", () => {
  const r = boot(3, 10);
  expect(r.code).toBe(0);
  expect(r.log).toContain("npm run --silent bot");
  expect(r.log).toMatch(/git push/);
});
it("hiç hazır olmazsa botu başlatmadan açık bir hata verir", () => {
  const r = boot(99, 3);
  expect(r.code).not.toBe(0);
  expect(r.log).not.toContain("npm run");
  expect(r.out).toContain("hazır değil");
});
