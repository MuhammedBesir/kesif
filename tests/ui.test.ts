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
const title = () => root.querySelector(".card.top h2")?.textContent;
const start = async (store: any, cards = [card(1), card(2, { addedAt: daysAgo(1) })]) =>
  mount(root, store, { cards, club, week: { from: TODAY, text: "Asistanlar önde." } }, TODAY, { animate: false });

beforeEach(() => { document.body.innerHTML = "<div id=app></div>"; root = document.getElementById("app")!; localStorage.clear(); });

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
    expect(text()).toContain("Kurulum");
    expect(root.querySelector<HTMLAnchorElement>(".card.top a")!.href).toBe("https://github.com/s/p1");
  });
});

describe("üye olmayan", () => {
  it.each(["signedOut", "noInvite", "unavailable", "unreachable"] as const)("%s: uyarı görmeden kaydeder, sayfa yenilenince durur", async (access) => {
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

describe("gruba katılınca", () => {
  const server = (own: object[], fail = false) => {
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
      if (url === "/api/state") return Response.json({ access: "member", me: ada, members: [ada], swipes: own, status: {} });
      sent.push(JSON.parse(init.body));
      return new Response("{}", { status: fail ? 500 : 200 });
    });
    return sent;
  };
  const local = async () => { const g = new GuestStore("noInvite"); await g.swipe(1, true); await g.swipe(2, false); };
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
    expect((await new GuestStore("noInvite").load()).swipes).toHaveLength(2);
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
  await click("20 bin kulübü");
  expect(text()).toContain("b/buyuk");
  expect(text()).toContain("20.100");
});
