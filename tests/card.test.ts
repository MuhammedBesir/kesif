import { describe, expect, it, vi } from "vitest";
import { fallbackCard, writeCard, writeWeek } from "../bot/card";
import { repo, TODAY } from "./helpers";

const out = { title: "Işığı açar", why: "Kolay.", topic: "Masaüstü", platform: "Linux", setupLevel: "Kolay", setupNote: "Tek komut.", caution: "Yeni.", unsuitable: false };
const ai = (parsed_output: unknown, stop_reason = "end_turn") => ({ parse: vi.fn(async (_p: any) => ({ stop_reason, parsed_output })) });

describe("writeCard", () => {
  it("yazılanı GitHub verisiyle birleştirir", async () => {
    const c = await writeCard(ai(out), repo(), "# Lamba", TODAY);
    expect(c).toMatchObject({ id: 1, name: "ada/lamba", title: "Işığı açar", topic: "Masaüstü", setup: { level: "Kolay", note: "Tek komut." }, license: "MIT", addedAt: TODAY, truncated: false, fallback: false });
  });
  it("uygun olmayan projeyi gizler", async () => {
    expect(await writeCard(ai({ ...out, unsuitable: true }), repo(), "x", TODAY)).toBe("hidden");
  });
  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])("%s hata sayılır", async (stop) => {
    await expect(writeCard(ai(out, stop), repo(), "x", TODAY)).rejects.toThrow(stop);
  });
  it("README yoksa bunu söyler ve yine yazar", async () => {
    for (const readme of [null, "  "]) {
      const a = ai(out);
      expect(await writeCard(a, repo(), readme, TODAY)).toMatchObject({ title: "Işığı açar" });
      expect(JSON.stringify(a.parse.mock.calls[0]![0].messages)).toContain("README yok");
    }
  });
  it("uzun README'yi 40.000 karakterde keser, araç vermez", async () => {
    const a = ai(out);
    expect(await writeCard(a, repo(), "é".repeat(50_000), TODAY)).toMatchObject({ truncated: true });
    const p = a.parse.mock.calls[0]![0];
    expect(JSON.stringify(p.messages).match(/é/g)).toHaveLength(40_000);
    expect(p.model).toBe("claude-opus-5-6");
    expect(p.tools).toBeUndefined();
  });
});

it("yedek kart açıklamayı ve notu taşır", () => {
  expect(fallbackCard(repo(), TODAY)).toMatchObject({ title: "lamba", why: "Bir araç", caution: "Türkçe özet yazılamadı.", fallback: true, topic: "Geliştirici" });
  expect(fallbackCard(repo({ topics: ["defi"] }), TODAY).topic).toBe("Blockchain");
});

it("haftalık özeti döndürür", async () => {
  expect(await writeWeek(ai({ summary: "Asistanlar önde." }), [fallbackCard(repo(), TODAY)])).toBe("Asistanlar önde.");
});
