// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fallbackCard } from "../bot/card";
import type { Card } from "../bot/types";
import { mount } from "../web/src/app";
import { createStore, GuestStore, MemoryStore } from "../web/src/store";
import { daysAgo, repo, TODAY } from "./helpers";

const card = (id: number, over: Partial<Card> = {}): Card =>
  ({ ...fallbackCard(repo({ id, name: `s/p${id}` }), TODAY), title: `Proje ${id}`, days: [{ date: TODAY, count: 3 }], ...over });
const ada = { userId: "a", login: "ada" }, can = { userId: "b", login: "can" };
const club = [{ id: 9, name: "b/buyuk", description: "Büyük", language: "Go", stars: 20_100, date: TODAY }];

let root: HTMLElement;
const text = () => root.textContent!;
const button = (name: string) => {
  const b = [...root.querySelectorAll("button")].find((x) => x.firstChild?.textContent!.trim() === name || x.getAttribute("aria-label") === name);
  if (!b) throw new Error(`Düğme yok: ${name}`);
  return b as HTMLButtonElement;
};
const settle = () => new Promise((r) => setTimeout(r, 20));
const click = async (name: string) => { button(name).click(); await settle(); };
const sheet = () => root.querySelector("dialog.sheet[open]");
const title = () => root.querySelector(".card.top h2")?.textContent;
const start = async (store: any, cards = [card(1), card(2, { addedAt: daysAgo(1) })]) =>
  mount(root, store, { cards, club, updated: TODAY, week: { from: TODAY, text: "Asistanlar önde." } }, TODAY, { animate: false });

beforeEach(() => { history.replaceState(null, "", "/"); document.body.innerHTML = "<div id=app></div>"; root = document.getElementById("app")!; localStorage.clear(); });

describe("Keşfet", () => {
  it("Kaydet depoya yazar ve sıradakini getirir", async () => {
    const store = new MemoryStore(ada, [ada, can]);
    await start(store);
    expect(text()).toContain("Asistanlar önde.");
    expect(title()).toBe("Proje 1");
    await click("Kaydet");
    expect(store.swipes).toEqual([{ userId: "a", repoId: 1, saved: true }]);
    expect(title()).toBe("Proje 2");
    await click("Geç");
    expect(store.swipes[1]).toEqual({ userId: "a", repoId: 2, saved: false });
    expect(text()).toContain("bütün projelere baktın");
  });
  it("ikinci kaydeden eşleşmeyi görür", async () => {
    await start(new MemoryStore(ada, [ada, can], [{ userId: "b", repoId: 1, saved: true }]));
    await click("Kaydet");
    expect(root.querySelector("dialog[open]")!.textContent).toMatch(/Eşleşme!.*Proje 1.*can/s);
  });
  it("sayfa açıldıktan sonra arkadaşı kaydettiyse de eşleşmeyi görür", async () => {
    const store = new MemoryStore(ada, [ada, can]);
    await start(store);
    store.swipes.push({ userId: "b", repoId: 1, saved: true });
    await click("Kaydet");
    expect(root.querySelector("dialog[open]")!.textContent).toContain("Proje 1");
  });
  it("liste yüklenemediyse kaydırtmaz, yeniden denetir", async () => {
    const store = new MemoryStore(ada, [ada], [{ userId: "a", repoId: 1, saved: true }]);
    const load = vi.spyOn(store, "load").mockRejectedValueOnce(new Error("ağ"));
    await start(store);
    expect(root.querySelector(".card")).toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" })); await settle();
    expect(store.swipes).toEqual([{ userId: "a", repoId: 1, saved: true }]);
    await click("Yeniden dene");
    expect(load).toHaveBeenCalledTimes(2);
    expect(title()).toBe("Proje 2");
  });
  it("yavaş gelen eski liste yeni kaydırmayı silmez", async () => {
    const store = new MemoryStore(ada, [ada]);
    await start(store);
    let release!: () => void;
    const old = await store.load();
    vi.spyOn(store, "load").mockImplementationOnce(() => new Promise((r) => { release = () => r(old); }));
    button("Listemiz").click();
    await click("Kaydet");
    release(); await settle();
    await click("Keşfet");
    expect(title()).toBe("Proje 2");
  });
  it("kaydedilemezse kart geri gelir ve söyler", async () => {
    const store = new MemoryStore(ada, [ada]);
    vi.spyOn(store, "swipe").mockRejectedValue(new Error("ağ"));
    await start(store);
    await click("Kaydet");
    expect(title()).toBe("Proje 1");
    expect(root.querySelector("[role=status]")!.textContent).toContain("Kaydedilemedi");
  });
  it("Geri al kaydırmayı siler", async () => {
    const store = new MemoryStore(ada, [ada]);
    await start(store);
    await click("Kaydet"); await click("Geri al");
    expect(store.swipes).toEqual([]);
    expect(title()).toBe("Proje 1");
  });
  it("ok tuşlarıyla çalışır, açık pencerede çalışmaz", async () => {
    const store = new MemoryStore(ada, [ada, can], [{ userId: "b", repoId: 1, saved: true }]);
    await start(store);
    const key = async (k: string) => { document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); await settle(); };
    await key("ArrowRight"); await key("ArrowLeft");
    expect(store.swipes.filter((s) => s.userId === "a")).toHaveLength(1);
  });
  it("dış metindeki HTML'yi düz yazı gösterir", async () => {
    await start(new MemoryStore(ada, [ada]), [card(1, { title: "<img src=x onerror=alert(1)>", why: "<script>x</script>", image: "https://izle.example/a.png" })]);
    expect(title()).toBe("<img src=x onerror=alert(1)>");
    expect(root.querySelectorAll("img, script")).toHaveLength(0);
  });
  it("detayda bilgileri ve GitHub bağlantısını gösterir", async () => {
    await start(new MemoryStore(ada, [ada]));
    await click("Detay");
    expect(sheet()!.textContent).toContain("Kurulum");
    expect(sheet()!.querySelector("a")!.href).toBe("https://github.com/s/p1");
    expect(location.hash).toBe("#proje/1");
    await click("Kapat");
    expect(sheet()).toBeNull();
    expect(location.hash).toBe("");
  });
});

describe("üye olmayan", () => {
  it.each(["signedOut", "unavailable", "unreachable"] as const)("%s: uyarı görmeden kaydeder, sayfa yenilenince durur", async (access) => {
    await start(new GuestStore(access));
    await click("Kaydet");
    expect(root.querySelector("[role=status]")!.textContent).toBe("");
    expect(title()).toBe("Proje 2");
    await start(new GuestStore(access));
    expect(title()).toBe("Proje 2");
    await click("Listemiz");
    expect(text()).toMatch(/Senin kaydettiklerin.*Proje 1/s);
    await click("Çıkar"); await click("Keşfet");
    expect(title()).toBe("Proje 1");
  });
  it("geçtiği kartı hatırlar, geri alabilir", async () => {
    await start(new GuestStore("signedOut"));
    await click("Geç"); await click("Listemiz"); await click("Keşfet");
    expect(title()).toBe("Proje 2");
    await click("Geri al");
    expect(title()).toBe("Proje 1");
  });
  it("tarayıcı saklamaya izin vermezse de çalışır", async () => {
    const block = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("dolu"); });
    await start(new GuestStore("signedOut")); await click("Kaydet");
    expect(title()).toBe("Proje 2");
    block.mockRestore();
  });
});

describe("giriş yapınca", () => {
  const server = (own: object[], fail = false) => {
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
      if (url === "/api/state") return Response.json({ access: "member", me: ada, members: [ada], swipes: own, status: {}, notes: [] });
      sent.push(JSON.parse(init.body));
      return new Response("{}", { status: fail ? 500 : 200 });
    });
    return sent;
  };
  const local = async () => { const g = new GuestStore("signedOut"); await g.swipe(1, true); await g.swipe(2, false); };
  it("cihazdaki kayıtları taşır, sunucudakini ezmez, bir kez yapar", async () => {
    await local();
    const sent = server([{ userId: "a", repoId: 2, saved: true }]);
    await createStore(); await createStore();
    expect(sent).toEqual([{ repoId: 1, saved: true }]);
    vi.unstubAllGlobals();
  });
  it("taşınamazsa kayıtlar silinmez", async () => {
    await local();
    server([], true);
    await createStore();
    vi.unstubAllGlobals();
    expect((await new GuestStore("signedOut").load()).swipes).toHaveLength(2);
  });
});

describe("Listemiz", () => {
  const swipes = [{ userId: "a", repoId: 1, saved: false }, { userId: "b", repoId: 1, saved: true }];
  it("\"Ben de isterim\" geçilmiş projede eşleşme yapar", async () => {
    const store = new MemoryStore(ada, [ada, can], structuredClone(swipes));
    await start(store, [card(1, { addedAt: daysAgo(90) })]);
    await click("Listemiz"); await click("Ben de isterim");
    expect(store.swipes).toContainEqual({ userId: "a", repoId: 1, saved: true });
    expect(text()).toContain("Eşleşme!");
  });
  it("durumu değiştirir, hata olursa eskisine döner", async () => {
    const store = new MemoryStore(ada, [ada, can], [{ userId: "a", repoId: 1, saved: true }, { userId: "b", repoId: 1, saved: true }]);
    await start(store); await click("Listemiz");
    const pick = async (v: string) => { const s = root.querySelector("select")!; s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); await settle(); };
    expect(root.querySelector("select")!.value).toBe("Denenecek");
    await pick("Kullanıyoruz");
    expect(store.status[1]).toBe("Kullanıyoruz");
    vi.spyOn(store, "setStatus").mockRejectedValue(new Error("ağ"));
    await pick("Bize göre değil");
    expect(root.querySelector("select")!.value).toBe("Kullanıyoruz");
  });
  it("yeni eşleşmeyi sekmede işaretler, açılınca kaldırır", async () => {
    await start(new MemoryStore(ada, [ada, can], [{ userId: "a", repoId: 1, saved: true }, { userId: "b", repoId: 1, saved: true }]));
    expect(root.querySelector(".badge")!.textContent).toBe("1");
    root.querySelector<HTMLButtonElement>("nav button:nth-child(2)")!.click(); await settle();
    expect(root.querySelector(".badge")).toBeNull();
  });
  it("gruptan çıkarılanın kaydı eşleşme sayılmaz", async () => {
    await start(new MemoryStore(ada, [ada], [{ userId: "a", repoId: 1, saved: true }, { userId: "b", repoId: 1, saved: true }]));
    await click("Listemiz");
    expect(root.querySelector("select")).toBeNull();
  });
  it("üye olmayana ortak listeyi değil nasıl katılacağını gösterir", async () => {
    await start(new GuestStore("signedOut")); await click("Listemiz");
    expect(root.querySelector("select")).toBeNull();
    expect(text()).not.toContain("Arkadaşlarının kaydettikleri");
    expect(button("GitHub ile gir")).toBeTruthy();
  });
});

it("20 bin kulübünü listeler", async () => {
  await start(new MemoryStore(ada, [ada]));
  await click("Kulüp");
  expect(text()).toContain("b/buyuk");
  expect(text()).toContain("20.100");
});

describe("proje sayfası", () => {
  it("bağlantıyla doğrudan açılır, bilinmeyen proje sorun çıkarmaz", async () => {
    history.replaceState(null, "", "#proje/2");
    await start(new MemoryStore(ada, [ada]));
    expect(sheet()!.textContent).toContain("Proje 2");
    await click("Kapat");
    history.replaceState(null, "", "#proje/999");
    await start(new MemoryStore(ada, [ada]));
    expect(sheet()).toBeNull();
    expect(title()).toBe("Proje 1");
  });
  it("içinden kaydedince kapanır ve sıradaki kart gelir", async () => {
    const store = new MemoryStore(ada, [ada]);
    await start(store); await click("Detay");
    ([...sheet()!.querySelectorAll("button")].find((b) => b.textContent === "Kaydet") as HTMLButtonElement).click(); await settle();
    expect(store.swipes).toEqual([{ userId: "a", repoId: 1, saved: true }]);
    expect(sheet()).toBeNull();
    expect(title()).toBe("Proje 2");
  });
  it("paylaşma olmayan tarayıcıda bağlantıyı kopyalar", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await start(new MemoryStore(ada, [ada])); await click("Detay"); await click("Paylaş");
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/p/1`);
    expect(sheet()!.textContent).toContain("Bağlantı kopyalandı");
    vi.unstubAllGlobals();
  });
  it("not ekler, yalnızca kendi notunu sildirir, HTML'yi düz gösterir", async () => {
    const store = new MemoryStore(ada, [ada, can]);
    await store.note(1, "benim"); store.notes.push({ id: 99, userId: "b", repoId: 1, text: "<img src=x>", at: "2026-12-26T10:00:00Z" });
    await start(store); await click("Detay");
    expect(sheet()!.querySelectorAll(".notes li")).toHaveLength(2);
    expect(sheet()!.querySelector(".notes img")).toBeNull();
    expect(sheet()!.querySelectorAll("[aria-label='Notu sil']")).toHaveLength(1);
    sheet()!.querySelector("textarea")!.value = "  Denedim, güzel ";
    await click("Not ekle");
    expect(store.notes.at(-1)).toMatchObject({ userId: "a", repoId: 1, text: "Denedim, güzel" });
    await click("Notu sil");
    expect(sheet()!.querySelectorAll(".notes li")).toHaveLength(2);
  });
  it("not gönderilemezse yazı kaybolmaz", async () => {
    const store = new MemoryStore(ada, [ada]);
    vi.spyOn(store, "note").mockRejectedValue(new Error("ağ"));
    await start(store); await click("Detay");
    sheet()!.querySelector("textarea")!.value = "Uzun yazı";
    await click("Not ekle");
    expect(sheet()!.querySelector("textarea")!.value).toBe("Uzun yazı");
    expect(sheet()!.textContent).toContain("Not eklenemedi");
  });
  it("ziyaretçiye not alanı göstermez", async () => {
    await start(new GuestStore("signedOut")); await click("Detay");
    expect(sheet()!.querySelector("textarea")).toBeNull();
  });
});

describe("arşiv", () => {
  it("eski kartları da listeler, yazdıkça süzer, yazma alanını bozmaz", async () => {
    await start(new MemoryStore(ada, [ada]), [card(1, { title: "Işık" }), card(2, { title: "Çizim", addedAt: daysAgo(200) })]);
    await click("Arşiv");
    expect(root.querySelectorAll("main li")).toHaveLength(2);
    const input = root.querySelector<HTMLInputElement>("input[type=search]")!;
    input.value = "cizim"; input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(root.querySelector("main li")!.textContent).toContain("Çizim");
    expect(root.querySelectorAll("main li")).toHaveLength(1);
    expect(root.querySelector("input[type=search]")).toBe(input);
    input.value = "yok"; input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(text()).toContain("Aradığına uyan proje yok");
    await click("Keşfet");
  });
});

it("kulüpte erken yakalananı söyler", async () => {
  await mount(root, new MemoryStore(ada, [ada]), { cards: [card(9, { addedAt: daysAgo(12) }), card(1)], club: [...club, { ...club[0]!, id: 1 }], week: null, updated: TODAY }, TODAY, { animate: false });
  await click("Kulüp");
  expect(text().match(/12 gün önce/g)).toHaveLength(1);
  expect(text()).toContain("1 projeyi");
});

it("veri 2 günden eskiyse söyler", async () => {
  const open = async (updated: string | null) => { await mount(root, new MemoryStore(ada, [ada]), { cards: [card(1)], club, week: null, updated }, TODAY, { animate: false }); return text(); };
  expect(await open(daysAgo(3))).toContain("3 gündür");
  expect(await open(daysAgo(2))).not.toContain("gündür");
  expect(await open(null)).not.toContain("gündür");
});

it("klavyeyle basılan düğmede odak kalır", async () => {
  await start(new MemoryStore(ada, [ada]), [card(1), card(2), card(3)]);
  button("Geç").focus(); await click("Geç");
  expect(document.activeElement!.textContent).toBe("Geç");
});

it("durum değişince proje panoda yer değiştirir", async () => {
  await start(new MemoryStore(ada, [ada, can], [{ userId: "a", repoId: 1, saved: true }, { userId: "b", repoId: 1, saved: true }]));
  await click("Listemiz");
  expect(root.querySelector("main h1")!.textContent).toBe("1 projede buluştunuz.");
  const s = root.querySelector("select")!; s.value = "Kullanıyoruz"; s.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  expect(root.querySelector("select")!.closest("section")!.querySelector("h2")!.textContent).toContain("Kullanıyoruz");
  expect(root.querySelector("main h1")!.textContent).toBe("1 projede buluştunuz, 1\u00a0tanesini kullanıyorsunuz.");
});

it("benzer projeye geçip kapatınca başladığı yere döner", async () => {
  await start(new MemoryStore(ada, [ada]));
  await click("Detay");
  ([...sheet()!.querySelectorAll<HTMLButtonElement>(".wall button")].find((b) => b.textContent === "Proje 2"))!.click(); await settle();
  expect(sheet()!.querySelector("h2")!.textContent).toBe("Proje 2");
  await click("Kapat"); await settle();
  expect(sheet()).toBeNull();
  expect(location.hash).toBe("");
});
