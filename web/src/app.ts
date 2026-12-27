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

export async function mount(root: HTMLElement, store: Store, data: PageData, today: string, { animate = true } = {}): Promise<void> {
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
  root.replaceChildren(header(), view, nav, status, dialog);

  let timer: ReturnType<typeof setTimeout>;
  function say(message: string, action?: HTMLElement) {
    clearTimeout(timer);
    status.replaceChildren(h("span", {}, message), ...(action ? [action] : []));
    timer = setTimeout(() => status.replaceChildren(), 7000);
  }
  function signIn() {
    return h("button", { class: "small", onclick: () => store.signIn().catch(() => say("Giriş açılamadı. Yeniden dene.")) }, "Giriş yap");
  }
  function accessNote() {
    if (store.access === "signedOut") return "Kaydetmek ve ortak listeyi görmek için GitHub ile giriş yap.";
    if (store.access === "noInvite") return "Kaydetmek için davet bağlantısı gerekiyor. Gruptan birinden iste ve bağlantıyı bu tarayıcıda aç.";
    if (store.access === "unreachable") return "Ortak listeye şu an ulaşılamıyor. Biraz sonra sayfayı yenile.";
    return "Ortak liste henüz kurulmadı. Kartlara bakabilirsin.";
  }

  function header() {
    const account = store.access === "signedOut" ? signIn()
      : store.access !== "member" && store.access !== "noInvite" ? null
      : h("button", { class: "small", onclick: async () => { await store.signOut(); location.reload(); } }, "Çıkış");
    return h("header", {}, h("div", {}, h("h1", {}, "İnsanlar bu hafta ne yapıyor?"), data.week && h("p", {}, data.week.text)), account);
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
      h("h2", { id: "eslesme" }, "Eşleşme!"), h("p", { class: "what" }, byId.get(id)!.title),
      h("p", {}, `Bunu ${names(others)} da kaydetti. Birlikte deneyelim listesine eklendi.`),
      h("div", { class: "row" },
        h("button", { onclick: () => dialog.close() }, "Devam et"),
        h("button", { class: "save", onclick: () => { dialog.close(); go("Listemiz"); } }, "Listeyi aç")));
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
    const image = /^img\/\d+\.webp$/.test(card.image ?? "") ? card.image : null;
    const facts: [string, string][] = [
      ["Platform", card.platform], ["Kurulum", `${card.setup.level}. ${card.setup.note}`],
      ["Lisans", card.license ?? "Belirtilmemiş"], ["Dikkat", card.caution]];
    const el = h("article", { class: `card ${["top", "b1", "b2"][i]}${top && open ? " open" : ""}`, "aria-hidden": !top && "true", inert: !top },
      h("div", { class: "cover" },
        image && h("i", { style: `background-image:url(${image})` }),
        image ? h("img", { src: image, alt: "", draggable: "false" }) : h("b", {}, card.name.split("/")[1])),
      h("div", { class: "body" },
        h("p", { class: "name" }, top && open ? link(card.name) : card.name),
        h("h2", { class: "what" }, card.title), h("p", {}, card.why),
        top && open && h("dl", {}, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
        h("div", { class: "grow" }, h("div", {}, h("strong", {}, `${number(card.stars)} yıldız`), age(card, today)), chart(card))),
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
      h("div", { class: "chips", role: "group", "aria-label": "Konu" }, chip("Hepsi", null), ...topics.map((t) => chip(t, t))),
      h("div", { class: "deck" }, ...(cards.length ? cards.slice(0, 3).map(cardView)
        : [h("p", { class: "end" }, data.cards.length ? "Buradaki bütün projelere baktın. Yeni kartlar her sabah gelir." : "Henüz kart yok. İlk kartlar botun ilk çalışmasından sonra gelir.")])),
      h("div", { class: "act" },
        h("button", { disabled: !cards.length, onclick: () => swipe(false) }, "Geç"),
        h("button", { disabled: !undoable.length, onclick: undo }, "Geri al"),
        h("button", { disabled: !cards.length, onclick: () => { open = !open; render(); } }, open ? "Kapat" : "Detay"),
        h("button", { class: "save", disabled: !cards.length, onclick: () => swipe(true) }, "Kaydet")),
      cards.length > 0 && h("p", { class: "hint" }, `${cards.length} proje kaldı. Sağa kaydır: kaydet. Sola kaydır: geç.`),
    ];
  }

  function row(id: number, note: string, control?: HTMLElement) {
    const card = byId.get(id)!;
    return h("li", {}, h("div", {}, h("strong", {}, card.title), h("p", {}, link(card.name)), h("p", { class: "muted" }, note)), control);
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
    if (store.access !== "member") return [h("p", { class: "end" }, accessNote()), store.access === "signedOut" && signIn()];
    const section = (title: string, empty: string, rows: HTMLElement[]) =>
      h("section", {}, h("h2", {}, title), rows.length ? h("ul", { class: "list" }, ...rows) : h("p", { class: "muted" }, empty));
    const matched = listed();
    const matchedIds = new Set(matched.map(([id]) => id));
    const single = shared.swipes.filter((s) => s.saved && !matchedIds.has(s.repoId) && byId.has(s.repoId)).reverse();
    return [
      section("Birlikte deneyelim", "İki kişi aynı projeyi kaydedince burada görünür.",
        matched.map(([id, users]) => row(id, `Kaydedenler: ${names(users)}`, statusPicker(id)))),
      section("Arkadaşlarının kaydettikleri", "Şu an bekleyen bir şey yok.",
        single.filter((s) => s.userId !== me).map((s) => row(s.repoId, `Kaydeden: ${login(s.userId)}`,
          h("button", { class: "small", onclick: async () => { await record(s.repoId, true); render(); } }, "Ben de isterim")))),
      section("Senin kaydettiklerin", "Bir kartı sağa kaydırınca burada birikir.",
        single.filter((s) => s.userId === me).map((s) => row(s.repoId, "Henüz başka kaydeden yok",
          h("button", { class: "small", onclick: async () => {
            try { await store.undo(s.repoId); setLocal(s.repoId, null); undoable = undoable.filter((id) => id !== s.repoId); } catch { say("Çıkarılamadı. Yeniden dene."); }
            render();
          } }, "Çıkar")))),
    ];
  }

  function clubView(): Child[] {
    const dates = [...new Set(data.club.map((c) => c.date))];
    return [
      h("p", { class: "muted" }, "20 bin yıldızı yeni geçen projeler."),
      ...dates.map((date) => h("section", {}, h("h2", {}, dayName(date)),
        h("ul", { class: "list" }, ...data.club.filter((c) => c.date === date).map((c) =>
          h("li", {}, h("div", {}, h("strong", {}, link(c.name)), h("p", {}, c.description),
            h("p", { class: "muted" }, `${number(c.stars)} yıldız${c.language ? `, ${c.language}` : ""}`))))))),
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
      h("button", { class: "small", onclick: async () => { await reload(); render(); } }, "Yeniden dene")];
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
}
