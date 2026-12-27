import { daysBetween } from "../../bot/dates";
import type { Card, ClubEntry, Week } from "../../bot/types";
import { deck, matches, STATUSES, type Shared, type Status } from "./logic";
import type { Store } from "./store";

export type PageData = { cards: Card[]; club: ClubEntry[]; week: Week | null };
type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;

/** Öğe kurar. Metinler her zaman düz yazı olarak eklenir. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

/** Süs simgesi; adı düğmenin aria-label'ından gelir. */
function icon(path: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  svg.append(p);
  return svg;
}
const UNDO = "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3", INFO = "M12 10.5V18M12 6v.01", CLOSE = "M6 6l12 12M18 6 6 18";

const TABS = ["Keşfet", "Listemiz", "20 bin kulübü"] as const;
const SEEN = "kesif-gorulen-eslesmeler";
const THRESHOLD = 90;
const number = (n: number) => n.toLocaleString("tr-TR");
const dayName = (date: string) => new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
const link = (name: string, label = name) => h("a", { href: `https://github.com/${name}`, target: "_blank", rel: "noopener noreferrer" }, label);
const age = (card: Card, today: string) => {
  const n = daysBetween(card.createdAt, today);
  return n < 1 ? "Bugün açıldı" : `${n} günlük proje`;
};

export async function mount(root: HTMLElement, store: Store, data: PageData, today: string, { animate = true, notice }: { animate?: boolean; notice?: string } = {}): Promise<void> {
  const byId = new Map(data.cards.map((c) => [c.id, c]));
  const me = store.me?.userId ?? "ziyaretçi";
  let shared: Shared = { members: [], swipes: [], status: {} };
  let loaded = store.access !== "member"; // üyenin listesi gelmeden kaydırma eski kaydı ezebilir
  let revision = 0; // yerel her değişiklikte artar; eskiyen cevaplar atılır
  let tab: (typeof TABS)[number] = "Keşfet";
  let topic: string | null = null;
  let open = false;
  let busy = false;
  let undoable: number[] = [];

  const view = h("main");
  const nav = h("nav", { "aria-label": "Bölümler" });
  const status = h("div", { role: "status", class: "toast" });
  const dialog = h("dialog", { "aria-labelledby": "eslesme" });
  root.replaceChildren(h("header", { class: "bar" }, h("strong", {}, "Keşif"), nav), view, status, dialog);

  let timer: ReturnType<typeof setTimeout>;
  function say(message: string, action?: HTMLElement) {
    clearTimeout(timer);
    status.replaceChildren(h("span", {}, message), ...(action ? [action] : []));
    timer = setTimeout(() => status.replaceChildren(), 7000);
  }
  function signIn() {
    return h("button", { class: "pill solid", onclick: () => store.signIn().catch(() => say("Giriş açılamadı. Yeniden dene.")) }, "GitHub ile gir");
  }
  function accessNote() {
    if (store.access === "signedOut") return "Kaydetmek ve ortak listeyi görmek için GitHub ile giriş yap.";
    if (store.access === "noInvite") return "Kaydetmek için davet bağlantısı gerekiyor. Gruptan birinden iste ve bağlantıyı bu tarayıcıda aç.";
    if (store.access === "unreachable") return "Ortak listeye şu an ulaşılamıyor. Biraz sonra sayfayı yenile.";
    return "Ortak liste henüz kurulmadı. Kartlara bakabilirsin.";
  }

  function account() {
    if (store.access === "signedOut") return signIn();
    if (store.access !== "member" && store.access !== "noInvite") return null;
    return h("button", { class: "pill", onclick: () => store.signOut().then(() => location.reload(), () => say("Çıkış yapılamadı. Yeniden dene.")) }, "Çıkış yap");
  }

  const mine = () => new Map(shared.swipes.filter((s) => s.userId === me).map((s) => [s.repoId, s.saved]));
  const login = (id: string) => (id === me ? "sen" : shared.members.find((m) => m.userId === id)?.login ?? "eski üye");
  const names = (ids: string[]) => ids.map(login).join(", ");
  const setLocal = (repoId: number, saved: boolean | null) => {
    revision++;
    shared.swipes = shared.swipes.filter((s) => s.userId !== me || s.repoId !== repoId);
    if (saved !== null) shared.swipes.push({ userId: me, repoId, saved });
  };

  const seenMatches = (): number[] => { try { return JSON.parse(localStorage.getItem(SEEN) ?? "[]"); } catch { return []; } };
  const markSeen = (ids: number[]) => { try { localStorage.setItem(SEEN, JSON.stringify([...new Set([...seenMatches(), ...ids])])); } catch { /* gizli pencere */ } };
  const listed = () => [...matches(shared.swipes)].filter(([id]) => byId.has(id));

  async function reload() {
    if (store.access !== "member") return;
    const started = revision;
    try {
      const next = await store.load();
      if (revision !== started) return;
      const members = new Set(next.members.map((m) => m.userId));
      shared = { ...next, swipes: next.swipes.filter((s) => members.has(s.userId)) };
      loaded = true;
    } catch {
      if (loaded) say("Liste yenilenemedi. İnternetini kontrol et.");
    }
  }

  function celebrate(id: number) {
    const others = matches(shared.swipes).get(id)?.filter((u) => u !== me);
    if (!others) return;
    markSeen([id]);
    dialog.replaceChildren(
      h("h2", { id: "eslesme" }, "Eşleşme!"), h("p", { class: "title" }, byId.get(id)!.title),
      h("p", {}, `Bunu ${names(others)} da kaydetti. Birlikte deneyelim listesine eklendi.`),
      h("div", { class: "pair" },
        h("button", { class: "pill", onclick: () => dialog.close() }, "Devam et"),
        h("button", { class: "pill solid", onclick: () => { dialog.close(); go("Listemiz"); } }, "Listeyi aç")));
    if (!dialog.open) dialog.showModal();
  }

  /** Kaydı önce ekranda uygular; depo reddederse geri alır. */
  async function record(id: number, saved: boolean): Promise<boolean> {
    if (store.access !== "member" && saved) {
      say(accessNote(), store.access === "signedOut" ? signIn() : undefined);
      return false;
    }
    const before = mine().get(id) ?? null;
    setLocal(id, saved);
    try {
      await store.swipe(id, saved);
    } catch {
      setLocal(id, before);
      say("Kaydedilemedi. İnternetini kontrol edip yeniden dene.");
      return false;
    }
    undoable.push(id);
    if (saved) {
      await reload(); // arkadaşı sayfa açıldıktan sonra kaydetmiş olabilir
      if (mine().get(id)) celebrate(id);
    }
    return true;
  }

  async function swipe(saved: boolean) {
    const top = view.querySelector<HTMLElement>(".card.top");
    const card = current()[0];
    if (!top || !card || busy || !loaded) return;
    busy = true;
    if (animate) {
      top.classList.add("move");
      top.querySelector<HTMLElement>(saved ? ".yes" : ".no")!.style.opacity = "1";
      top.style.transform = `translateX(${saved ? 130 : -130}%) rotate(${saved ? 16 : -16}deg)`;
      await new Promise((r) => setTimeout(r, 240));
    }
    open = false;
    await record(card.id, saved);
    busy = false;
    render();
  }

  async function undo() {
    const id = undoable.at(-1);
    if (id === undefined || busy) return;
    busy = true;
    try {
      await store.undo(id);
      undoable.pop();
      setLocal(id, null);
      open = false;
    } catch {
      say("Geri alınamadı. Yeniden dene.");
    }
    busy = false;
    render();
  }

  const current = () => deck(data.cards, new Set(mine().keys()), topic, today);

  function chart(card: Card) {
    const max = Math.max(1, ...card.days.map((d) => d.count));
    return h("div", { class: "bars", role: "img", "aria-label": "Son günlerde eklenen yıldızlar" },
      ...card.days.map((d) => h("span", { style: `height:${(100 * d.count) / max}%`, title: `${dayName(d.date)}: ${number(d.count)} yıldız` })));
  }

  function cardView(card: Card, i: number) {
    const top = i === 0;
    const opened = top && open;
    const image = /^img\/\d+\.webp$/.test(card.image ?? "") ? card.image : null;
    const facts: [string, string][] = [
      ["Platform", card.platform], ["Kurulum", `${card.setup.level}. ${card.setup.note}`],
      ["Lisans", card.license ?? "Belirtilmemiş"], ["Dikkat", card.caution]];
    const el = h("article", { class: `card ${["top", "b1", "b2"][i]}${opened ? " open" : ""}`, "data-topic": card.topic, "aria-hidden": !top && "true", inert: !top },
      h("div", { class: "body" },
        h("p", { class: "name" }, opened ? link(card.name) : card.name),
        h("h2", {}, card.title), h("p", { class: "why" }, card.why),
        opened ? h("dl", {}, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v))))
          : h("div", { class: "frame" }, image ? h("img", { src: image, alt: "", draggable: "false" }) : chart(card)),
        h("div", { class: "grow" }, h("strong", {}, number(card.stars)), h("span", {}, "yıldız", h("br"), age(card, today)), (image || opened) && chart(card))),
      top && h("div", { class: "stamp yes" }, "Kaydet"), top && h("div", { class: "stamp no" }, "Geç"));
    if (top) drag(el);
    return el;
  }

  function drag(el: HTMLElement) {
    let x = 0, y = 0, dx = 0, down = false, moved = false;
    const stamp = (cls: string, v: number) => { el.querySelector<HTMLElement>(cls)!.style.opacity = String(Math.max(0, Math.min(1, v))); };
    el.addEventListener("pointerdown", (e) => {
      if (busy || e.button !== 0) return;
      [x, y, dx, down, moved] = [e.clientX, e.clientY, 0, true, false];
      el.classList.remove("move");
    });
    el.addEventListener("pointermove", (e) => {
      if (!down) return;
      dx = e.clientX - x;
      if (!moved) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - y)) return;
        moved = true;
        el.classList.add("held"); // alttaki kartın yazısı ancak sürüklerken görünür
        el.setPointerCapture(e.pointerId);
      }
      el.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
      stamp(".yes", dx / THRESHOLD);
      stamp(".no", -dx / THRESHOLD);
    });
    const end = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      const up = e.type === "pointerup";
      if (moved && up && Math.abs(dx) > THRESHOLD) return void swipe(dx > 0);
      el.classList.remove("held");
      el.classList.add("move");
      el.style.transform = "";
      stamp(".yes", 0);
      stamp(".no", 0);
      if (up && !moved && !open && Math.abs(e.clientY - y) < 8) { open = true; render(); }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function discover(): Child[] {
    const cards = current();
    const topics = [...new Set(data.cards.filter((c) => daysBetween(c.addedAt, today) <= 30).map((c) => c.topic))].sort((a, b) => a.localeCompare(b, "tr"));
    const chip = (label: string, value: string | null) =>
      h("button", { "aria-pressed": String(topic === value), onclick: () => { topic = value; open = false; render(); } }, label);
    return [
      h("div", { class: "side" },
        h("h1", {}, "İnsanlar bu hafta ne yapıyor?"), data.week && h("p", { class: "lead" }, data.week.text),
        h("div", { class: "chips", role: "group", "aria-label": "Konu" }, chip("Hepsi", null), ...topics.map((t) => chip(t, t)))),
      h("div", { class: "stage" },
        h("div", { class: "deck" }, ...(cards.length ? cards.slice(0, 3).map(cardView)
          : [h("p", { class: "end" }, data.cards.length ? "Buradaki bütün projelere baktın. Yeni kartlar her sabah gelir." : "Henüz kart yok. İlk kartlar botun ilk çalışmasından sonra gelir.")])),
        h("div", { class: "act" },
          h("button", { class: "round", "aria-label": "Geri al", disabled: !undoable.length, onclick: undo }, icon(UNDO)),
          h("button", { class: "pill", disabled: !cards.length, onclick: () => swipe(false) }, "Geç"),
          h("button", { class: "pill solid", disabled: !cards.length, onclick: () => swipe(true) }, "Kaydet"),
          h("button", { class: "round", "aria-label": open ? "Kapat" : "Detay", disabled: !cards.length, onclick: () => { open = !open; render(); } }, icon(open ? CLOSE : INFO)))),
    ];
  }

  function row(id: number, note: string, control?: HTMLElement) {
    const card = byId.get(id)!;
    return h("li", { "data-topic": card.topic }, h("div", {}, h("p", {}, link(card.name)), h("h3", {}, card.title), h("p", {}, note)), control);
  }

  function statusPicker(id: number) {
    const select = h("select", { "aria-label": `${byId.get(id)!.title} durumu` }, ...STATUSES.map((s) => h("option", { value: s }, s)));
    select.value = shared.status[id] ?? "Denenecek";
    select.addEventListener("change", async () => {
      const value = select.value as Status;
      try {
        await store.setStatus(id, value);
        shared.status[id] = value;
      } catch {
        say("Durum değişmedi. Yeniden dene.");
        select.value = shared.status[id] ?? "Denenecek";
      }
    });
    return select;
  }

  function list(): Child[] {
    if (store.access !== "member") return [h("h1", {}, "Listemiz"), h("p", { class: "lead" }, accessNote()), account()];
    const section = (title: string, empty: string, rows: HTMLElement[], kind = "list") =>
      h("section", {}, h("h2", {}, title), rows.length ? h("ul", { class: kind }, ...rows) : h("p", {}, empty));
    const matched = listed();
    const matchedIds = new Set(matched.map(([id]) => id));
    const single = shared.swipes.filter((s) => s.saved && !matchedIds.has(s.repoId) && byId.has(s.repoId)).reverse();
    return [
      h("h1", {}, "Listemiz"),
      section("Birlikte deneyelim", "İki kişi aynı projeyi kaydedince burada görünür.",
        matched.map(([id, users]) => row(id, `Kaydedenler: ${names(users)}`, statusPicker(id))), "blocks"),
      section("Arkadaşlarının kaydettikleri", "Şu an bekleyen bir şey yok.",
        single.filter((s) => s.userId !== me).map((s) => row(s.repoId, `Kaydeden: ${login(s.userId)}`,
          h("button", { class: "pill", onclick: async () => { await record(s.repoId, true); render(); } }, "Ben de isterim")))),
      section("Senin kaydettiklerin", "Bir kartı sağa kaydırınca burada birikir.",
        single.filter((s) => s.userId === me).map((s) => row(s.repoId, "Henüz başka kaydeden yok",
          h("button", { class: "pill", onclick: async () => {
            try { await store.undo(s.repoId); setLocal(s.repoId, null); undoable = undoable.filter((id) => id !== s.repoId); } catch { say("Çıkarılamadı. Yeniden dene."); }
            render();
          } }, "Çıkar")))),
      account(),
    ];
  }

  function clubView(): Child[] {
    const dates = [...new Set(data.club.map((c) => c.date))];
    return [
      h("h1", {}, "20 bin kulübü"), h("p", { class: "lead" }, "20 bin yıldızı yeni geçen projeler."),
      ...dates.map((date) => h("section", { class: "day" }, h("h2", {}, dayName(date)),
        h("ul", { class: "list" }, ...data.club.filter((c) => c.date === date).map((c) =>
          h("li", {}, h("div", {}, h("h3", {}, link(c.name)), h("p", {}, c.description),
            h("p", {}, `${number(c.stars)} yıldız${c.language ? `, ${c.language}` : ""}`))))))),
      !dates.length && h("p", { class: "end" }, "Henüz kayıt yok."),
    ];
  }

  function go(next: (typeof TABS)[number]) {
    tab = next;
    open = false;
    if (tab === "Listemiz") markSeen(listed().map(([id]) => id));
    render();
    scrollTo?.(0, 0);
  }

  function retryView(): Child[] {
    return [h("p", { class: "end" }, "Ortak liste yüklenemedi. İnternetini kontrol et."),
      h("button", { class: "pill", onclick: async () => { await reload(); render(); } }, "Yeniden dene")];
  }

  function render() {
    const seen = new Set(seenMatches());
    const fresh = listed().filter(([id]) => !seen.has(id)).length;
    nav.replaceChildren(...TABS.map((t) =>
      h("button", { "aria-current": t === tab && "page", onclick: async () => { if (t === "Listemiz") await reload(); go(t); } },
        t, t === "Listemiz" && fresh > 0 && h("span", { class: "badge", "aria-label": `${fresh} yeni eşleşme` }, String(fresh)))));
    const parts = tab === "20 bin kulübü" ? clubView() : !loaded ? retryView() : tab === "Keşfet" ? discover() : list();
    view.className = tab === "Keşfet" ? "discover" : "reading";
    view.replaceChildren(...parts.filter((p): p is Node | string => !!p));
  }

  document.onkeydown = (e) => {
    if (tab !== "Keşfet" || dialog.open || (e.target as HTMLElement).closest?.("input, select")) return;
    if (e.key === "ArrowRight") void swipe(true);
    if (e.key === "ArrowLeft") void swipe(false);
  };
  document.onvisibilitychange = async () => {
    if (document.visibilityState !== "visible" || busy || store.access !== "member") return;
    await reload();
    if (!busy) render();
  };

  await reload();
  render();
  if (notice) say(notice);
}
