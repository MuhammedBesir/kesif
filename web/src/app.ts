import { addDays, daysBetween } from "../../bot/dates";
import type { Card, ClubEntry, Week } from "../../bot/types";
import { cardView, CLOSE, dayName, facts, h, icon, INFO, link, momentDay, number, PLUS, tile, UNDO, type Child } from "./dom";
import { deck, matches, rank, search, similar, STATUSES, weeks, type Shared, type Status } from "./logic";
import { GUEST, type Store } from "./store";

/** updated: botun son çalıştığı gün */
export type PageData = { cards: Card[]; club: ClubEntry[]; week: Week | null; updated: string | null };
const TABS = ["Keşfet", "Listemiz", "Arşiv", "Kulüp"] as const;
const SEEN = "kesif-gorulen-eslesmeler";
const THRESHOLD = 90;
export async function mount(root: HTMLElement, store: Store, data: PageData, today: string, { animate = true, notice }: { animate?: boolean; notice?: string } = {}): Promise<void> {
  const byId = new Map(data.cards.map((c) => [c.id, c]));
  const me = store.me?.userId ?? GUEST;
  let shared: Shared = { members: [], swipes: [], status: {}, notes: [] };
  let loaded = false; // üyenin listesi gelmeden kaydırma eski kaydı ezebilir
  let revision = 0; // yerel her değişiklikte artar; eskiyen cevaplar atılır
  let tab: (typeof TABS)[number] = "Keşfet";
  let topic: string | null = null;
  let order = new Map<number, number>(); // kaydırırken yer değiştirmesin diye yalnızca yüklenince ve sekmeye dönünce hesaplanır
  let query = "";
  let shown = 60;
  let archiveTopic: string | null = null;
  let clubWeeks = 4;
  let weekOpen = false;
  let drawArchive: (() => void) | null = null;
  const drafts = new Map<number, string>(); // gönderilmemiş notlar, proje kapanınca da durur
  let busy = false;
  let undoable: number[] = [];

  const view = h("main", { tabindex: "-1" });
  const nav = h("nav", { "aria-label": "Bölümler" });
  const status = h("div", { role: "status", class: "toast" });
  const dialog = h("dialog", { class: "match", "aria-labelledby": "eslesme" });
  const sheet = h("dialog", { class: "sheet", "aria-labelledby": "proje-adi" });
  root.replaceChildren(h("header", { class: "bar" }, h("strong", {}, "Keşif"), nav), view, status, sheet, dialog);

  let timer: ReturnType<typeof setTimeout>;
  function say(message: string) {
    clearTimeout(timer);
    status.replaceChildren(h("span", {}, message));
    timer = setTimeout(() => status.replaceChildren(), 7000);
  }
  function signIn() {
    return h("button", { class: "pill solid", onclick: () => store.signIn().catch(() => say("Giriş açılamadı. Yeniden dene.")) }, "GitHub ile gir");
  }
  function accessNote() {
    if (store.access === "signedOut") return "Kaydettiklerin bu cihazda duruyor. Arkadaşlarınla ortak liste için GitHub ile gir.";
    if (store.access === "unreachable") return "Ortak listeye şu an ulaşılamıyor. Kaydettiklerin bu cihazda duruyor.";
    return "Kaydettiklerin bu cihazda duruyor. Ortak liste henüz kurulmadı.";
  }

  function account() {
    if (store.access === "signedOut") return signIn();
    if (store.access !== "member") return null;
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

  /** Listeyi yeniler; bu sırada yerel değişiklik olduysa eskiyen cevabı atıp yeniden ister. */
  async function reload(): Promise<boolean> {
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const started = revision;
        const next = await store.load();
        if (revision !== started) continue;
        const members = new Set(next.members.map((m) => m.userId));
        shared = { ...next, swipes: next.swipes.filter((s) => s.userId === me || members.has(s.userId)) };
        if (!loaded) sortDeck();
        loaded = true;
        return true;
      }
    } catch {
      if (loaded) say("Liste yenilenemedi. İnternetini kontrol et.");
    }
    return false;
  }

  /** Yeniden çizerken klavye odağını ve yana kaydırılmış şeritleri korur. */
  function redraw(area: HTMLElement, draw: () => void) {
    const key = (el: Element | null) => (el as HTMLElement | null)?.dataset.key ?? el?.getAttribute("aria-label") ?? el?.textContent;
    const active = document.activeElement;
    const focused = area.contains(active) && /^(BUTTON|SELECT)$/.test(active!.tagName) ? key(active) : null;
    const strips = () => [...area.querySelectorAll<HTMLElement>(".chips, .strip")];
    const scrolled = strips().map((el) => el.scrollLeft);
    draw();
    strips().forEach((el, i) => { el.scrollLeft = scrolled[i] ?? 0; });
    if (focused === null) return;
    const same = [...area.querySelectorAll<HTMLElement>("button, select")].find((el) => key(el) === focused);
    (same ?? area.querySelector<HTMLElement>("main") ?? area).focus({ preventScroll: true });
  }

  const sortDeck = () => { order = rank(data.cards, shared.swipes, me, today); };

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
      } catch {
      say("Geri alınamadı. Yeniden dene.");
    }
    busy = false;
    render();
  }

  const current = () => deck(data.cards, new Set(mine().keys()), topic, today, order);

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
      if (up && !moved && Math.abs(e.clientY - y) < 8) openProject(current()[0]!.id);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  /** Konu düğmeleri; renkleri kartların renk anahtarıdır. */
  function chips(cards: Card[], value: string | null, pick: (topic: string | null) => void) {
    const topics = [...new Set(cards.map((c) => c.topic))].sort((a, b) => a.localeCompare(b, "tr"));
    const chip = (label: string, t: string | null) => h("button", { "data-key": `konu-${label}`, "data-topic": t, "aria-pressed": String(value === t), onclick: () => pick(t) }, label);
    return h("div", { class: "chips", role: "group", "aria-label": "Konu" }, chip("Hepsi", null), ...topics.map((t) => chip(t, t)));
  }

  function discover(): Child[] {
    const cards = current();
    const stale = data.updated ? daysBetween(data.updated, today) : 0;
    const views = cards.slice(0, 3).map((c, i) => cardView(c, i, today));
    if (views[0]) drag(views[0]);
    return [
      h("div", { class: "side" },
        h("div", { class: `week${weekOpen ? " open" : ""}` },
          h("h1", {}, "İnsanlar bu hafta ne yapıyor?"),
          data.week && h("button", { class: "round", "aria-label": "Haftanın özeti", "aria-expanded": String(weekOpen), onclick: () => { weekOpen = !weekOpen; render(); } }, icon(weekOpen ? CLOSE : PLUS)),
          data.week && h("p", {}, data.week.text)),
        stale > 2 && h("p", { class: "stale" }, `Kartlar ${stale} gündür yenilenmedi.`),
        chips(data.cards.filter((c) => daysBetween(c.addedAt, today) <= 30), topic, (t) => { topic = t; render(); })),
      h("div", { class: "stage" },
        h("div", { class: "deck" }, ...(views.length ? views
          : [h("p", { class: "end" }, data.cards.length ? "Buradaki bütün projelere baktın. Yeni kartlar her sabah gelir." : "Henüz kart yok. İlk kartlar botun ilk çalışmasından sonra gelir.")])),
        h("div", { class: "act" },
          h("button", { class: "round", "aria-label": "Geri al", disabled: !undoable.length, onclick: undo }, icon(UNDO)),
          h("button", { class: "pill", disabled: !cards.length, onclick: () => swipe(false) }, "Geç"),
          h("button", { class: "pill solid", disabled: !cards.length, onclick: () => swipe(true) }, "Kaydet"),
          h("button", { class: "round", "aria-label": "Detay", disabled: !cards.length, onclick: () => openProject(cards[0]!.id) }, icon(INFO)))),
    ];
  }

  const projectLink = (id: number) => h("h3", {}, h("button", { class: "open", onclick: () => openProject(id) }, byId.get(id)!.title));

  /** Son not ve toplam; listede yer kaplamadan konuşmanın sürdüğünü gösterir. */
  function noteLine(id: number) {
    const notes = shared.notes.filter((n) => n.repoId === id);
    const last = notes.at(-1);
    return h("button", { class: "last-note", "data-key": `not-${id}`, onclick: () => openProject(id) },
      last ? `${login(last.userId)}: ${last.text}${notes.length > 1 ? ` (${notes.length} not)` : ""}` : "Not ekle");
  }

  function statusPicker(id: number) {
    const select = h("select", { "data-key": `durum-${id}`, "aria-label": `${byId.get(id)!.title} durumu` }, ...STATUSES.map((s) => h("option", { value: s }, s)));
    select.value = shared.status[id] ?? "Denenecek";
    select.addEventListener("change", async () => {
      const value = select.value as Status;
      try {
        await store.setStatus(id, value);
        shared.status[id] = value;
        render();
      } catch {
        say("Durum değişmedi. Yeniden dene.");
        select.value = shared.status[id] ?? "Denenecek";
      }
    });
    return select;
  }

  function list(): Child[] {
    const guest = store.access !== "member";
    const matched = listed();
    const matchedIds = new Set(matched.map(([id]) => id));
    const single = shared.swipes.filter((s) => s.saved && !matchedIds.has(s.repoId) && byId.has(s.repoId)).reverse();
    const statusOf = (id: number) => shared.status[id] ?? "Denenecek";

    const own = h("section", {}, h("h2", {}, "Senin kaydettiklerin"),
      single.some((s) => s.userId === me)
        ? h("ul", { class: "rows" }, ...single.filter((s) => s.userId === me).map((s) => h("li", { "data-topic": byId.get(s.repoId)!.topic },
            h("div", {}, projectLink(s.repoId), h("p", {}, byId.get(s.repoId)!.name)),
            h("button", { class: "pill", "data-key": `cikar-${s.repoId}`, onclick: async () => {
              try { await store.undo(s.repoId); setLocal(s.repoId, null); undoable = undoable.filter((id) => id !== s.repoId); } catch { say("Çıkarılamadı. Yeniden dene."); }
              render();
            } }, "Çıkar"))))
        : h("p", {}, "Bir kartı sağa kaydırınca burada birikir."));
    if (guest) return [h("div", { class: "intro" }, h("h1", {}, "Listen"), h("p", {}, accessNote()), account()), own];

    const using = matched.filter(([id]) => statusOf(id) === "Kullanıyoruz").length;
    const title = matched.length ? `${matched.length} projede buluştunuz${using ? `, ${using}\u00a0tanesini kullanıyorsunuz` : ""}.` : "Henüz aynı projede buluşmadınız.";
    const friends = single.filter((s) => s.userId !== me);
    return [
      h("div", { class: "intro" }, h("h1", {}, title), !matched.length && h("p", {}, "İki kişi aynı projeyi kaydedince burada yan yana gelir.")),
      matched.length > 0 && h("div", { class: "board" }, ...STATUSES.map((state) => {
        const items = matched.filter(([id]) => statusOf(id) === state);
        return items.length > 0 && h("section", {}, h("h2", { class: "ends" }, h("span", {}, state), h("span", {}, String(items.length))),
          h("ul", {}, ...items.map(([id, users]) => h("li", { class: "match-tile block", "data-topic": byId.get(id)!.topic },
            h("p", {}, names(users)), projectLink(id), noteLine(id), statusPicker(id)))));
      })),
      friends.length > 0 && h("section", {}, h("h2", {}, "Arkadaşların bunları istiyor"),
        h("ul", { class: "strip" }, ...friends.map((s) => h("li", { class: "tile block", "data-topic": byId.get(s.repoId)!.topic },
          h("p", {}, login(s.userId)), projectLink(s.repoId),
          h("button", { class: "pill solid", "data-key": `isterim-${s.repoId}`, onclick: async () => { await record(s.repoId, true); render(); } }, "Ben de isterim"))))),
      own,
      h("div", { class: "ends account" }, h("span", {}, `${store.me!.login} olarak girdin`), account()),
    ];
  }

  function archive(): Child[] {
    const results = h("div");
    const filters = h("div");
    const month = (date: string) => new Date(date).toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
    const paint = () => {
      filters.replaceChildren(chips(data.cards, archiveTopic, (t) => { archiveTopic = t; shown = 60; draw(); }));
      const found = search(data.cards, query).filter((c) => !archiveTopic || c.topic === archiveTopic);
      const page = found.slice(0, shown);
      const saved = mine();
      results.replaceChildren(
        ...[...new Set(page.map((c) => month(c.addedAt)))].map((m) => h("section", {}, h("h2", { class: "ends" }, h("span", {}, m)),
          h("ul", { class: "wall" }, ...page.filter((c) => month(c.addedAt) === m).map((c) => tile(c, saved.get(c.id) === true, () => openProject(c.id)))))),
        ...(found.length ? [] : [h("p", { class: "end" }, query.trim() || archiveTopic ? "Aradığına uyan proje yok. Daha kısa bir kelime dene." : "Henüz kart yok.")]),
        ...(found.length > shown ? [h("button", { class: "pill more", onclick: () => { shown += 60; draw(); } }, "Daha fazla göster")] : []));
    };
    const draw = drawArchive = () => redraw(view, paint);
    const input = h("input", { type: "search", placeholder: "Ne arıyorsun?", "aria-label": "Arşivde ara", autocomplete: "off" });
    input.value = query;
    input.addEventListener("input", () => { query = input.value; shown = 60; draw(); });
    paint();
    return [h("h1", { class: "quiet" }, "Arşiv"), input, filters, results];
  }

  function clubView(): Child[] {
    const all = weeks(data.club, today);
    if (!all.length) return [h("div", { class: "intro" }, h("h1", {}, "20 bin kulübü"), h("p", {}, "Henüz kayıt yok."))];
    /** Kulübe girmeden kaç gün önce kartını gösterdik? */
    const lead = (c: ClubEntry) => { const card = byId.get(c.id); return card ? daysBetween(card.addedAt, c.date) : 0; };
    const last90 = data.club.filter((c) => c.date >= addDays(today, -90));
    const early = last90.filter((c) => lead(c) > 0).length;
    const span = (start: string, end: string) => (start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}-${dayName(end)}` : `${dayName(start)} - ${dayName(end)}`);

    const bars = all.slice(0, 13).reverse();
    const max = Math.max(...bars.map((w) => w.entries.length));
    const peak = bars.findIndex((w) => w.entries.length === max);
    const jump = (start: string) => {
      clubWeeks = Math.max(clubWeeks, all.findIndex((w) => w.start === start) + 1);
      render();
      document.getElementById(`hafta-${start}`)?.scrollIntoView?.({ behavior: "smooth" });
    };
    return [
      h("div", { class: "club-top" },
        h("h1", {}, h("strong", {}, String(last90.length)), " proje son 90 günde 20 bin yıldızı geçti."),
        h("figure", { class: "weekly" },
          h("figcaption", {}, "Haftada geçen proje sayısı"),
          h("div", { class: "plot" }, ...bars.map((w, i) => h("button", { "aria-label": `${span(w.start, w.end)}: ${w.entries.length} proje`, onclick: () => jump(w.start) },
            h("span", { class: `value${i === peak || i === bars.length - 1 ? " shown" : ""}` }, String(w.entries.length)),
            h("i", { style: `height:${(100 * w.entries.length) / max}%` })))),
          h("div", { class: "ends" }, h("span", {}, dayName(bars[0]!.start)), h("span", {}, "Bu hafta sürüyor")))),
      early > 0 && h("p", { class: "early-total" }, `Bunlardan ${early} projeyi önceden göstermiştik.`),
      ...all.slice(0, clubWeeks).filter((w) => w.entries.length).map((w) => h("section", { id: `hafta-${w.start}` },
        h("h2", { class: "ends" }, h("span", {}, span(w.start, w.end)), h("span", {}, String(w.entries.length))),
        h("ul", { class: "ledger" }, ...w.entries.map((c) => h("li", {},
          h("span", { class: "day" }, String(Number(c.date.slice(8)))),
          h("div", {}, h("h3", {}, link(c.name)), h("p", {}, c.description),
            lead(c) > 0 && h("button", { class: "early", onclick: () => openProject(c.id) }, `${lead(c)} gün önce göstermiştik`)),
          h("span", { class: "sum" }, number(c.stars), h("small", {}, c.language ?? ""))))))),
      all.length > clubWeeks && h("button", { class: "pill more", onclick: () => { clubWeeks += 4; render(); } }, "Daha eski haftalar"),
    ];
  }

  // Proje sayfası: adresi #proje/<id>, telefonun geri tuşu kapatır.
  const inAddress = () => Number(location.hash.match(/^#proje\/(\d+)$/)?.[1] ?? 0);
  function openProject(id: number) {
    if (sheet.open) history.replaceState(history.state, "", `#proje/${id}`); // benzer projeye geçiş: kapatınca başladığı yere dönsün
    else history.pushState({ sheet: true }, "", `#proje/${id}`);
    drawProject(id);
    sheet.scrollTop = 0;
  }
  function followAddress() {
    const id = inAddress();
    if (byId.has(id)) drawProject(id);
    else if (sheet.open) sheet.close();
  }
  sheet.addEventListener("close", () => {
    if (inAddress()) {
      if (history.state?.sheet) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
    if (!busy) render();
  });
  let pressedOutside = false; // yazı seçerken farenin dışarıda bırakılması kapatmasın
  sheet.addEventListener("pointerdown", (e) => { pressedOutside = e.target === sheet; });
  sheet.addEventListener("click", (e) => { if (e.target === sheet && pressedOutside) sheet.close(); });
  /** Beklerken sayfa kapandıysa ya da başka projeye geçildiyse dokunmaz. */
  const refreshProject = (id: number, message = "") => { if (sheet.open && inAddress() === id) redraw(sheet, () => drawProject(id, message)); };

  function drawProject(id: number, message = "") {
    const card = byId.get(id)!;
    const saved = mine().get(id) === true;
    const tell = h("p", { class: "tell", role: "status" }, message);
    const share = async () => {
      const url = `${location.origin}/p/${id}`;
      try {
        if (navigator.share) return await navigator.share({ title: card.title, url });
        await navigator.clipboard.writeText(url);
        tell.textContent = "Bağlantı kopyalandı.";
      } catch (e) {
        if ((e as Error).name !== "AbortError") tell.textContent = `Paylaşılamadı. Bağlantı: ${url}`;
      }
    };
    const toggle = async () => {
      if (saved) {
        try { await store.undo(id); setLocal(id, null); undoable = undoable.filter((x) => x !== id); refreshProject(id, "Listenden çıkarıldı."); } catch { tell.textContent = "Çıkarılamadı. Yeniden dene."; }
        return;
      }
      sheet.close();
      await record(id, true);
      render();
    };
    const others = similar(card, data.cards);
    sheet.replaceChildren(h("article", { class: "block", "data-topic": card.topic },
      h("div", { class: "ends top-line" }, h("span", {}, card.topic), h("button", { class: "round", "aria-label": "Kapat", onclick: () => sheet.close() }, icon(CLOSE))),
      ...facts(card, today),
      store.access === "member" && notesView(id, tell),
      others.length > 0 && h("section", { class: "more-like" }, h("h3", {}, `${card.topic} konusunda başka projeler`),
        h("ul", { class: "wall" }, ...others.map((c) => tile(c, mine().get(c.id) === true, () => openProject(c.id))))),
      h("div", { class: "dock" }, tell, h("div", { class: "pair" },
        h("button", { class: "pill", onclick: share }, "Paylaş"),
        h("button", { class: "pill solid", disabled: !loaded, onclick: toggle }, saved ? "Listemden çıkar" : "Kaydet")))));
    if (!sheet.open) sheet.showModal();
  }

  function notesView(id: number, tell: HTMLElement) {
    const notes = shared.notes.filter((n) => n.repoId === id);
    const area = h("textarea", { maxlength: "500", rows: "3", "aria-label": "Notun", placeholder: "Denedin mi? Nasıldı?" });
    area.value = drafts.get(id) ?? "";
    area.addEventListener("input", () => drafts.set(id, area.value));
    const add = h("button", { class: "pill", onclick: async () => {
      const text = area.value.trim();
      if (!text) return area.focus();
      add.disabled = area.disabled = true;
      try {
        await store.note(id, text);
      } catch {
        add.disabled = area.disabled = false;
        tell.textContent = "Not eklenemedi. Yeniden dene.";
        return;
      }
      drafts.delete(id);
      refreshProject(id, (await reload()) ? "" : "Notun kaydedildi ama liste yenilenemedi. Biraz sonra burada görünür.");
    } }, "Not ekle");
    const remove = async (noteId: number, button: HTMLButtonElement) => {
      button.disabled = true;
      try {
        await store.unnote(noteId);
      } catch {
        button.disabled = false;
        tell.textContent = "Not silinemedi. Yeniden dene.";
        return;
      }
      await reload();
      refreshProject(id);
    };
    return h("section", { class: "notes" }, h("h3", {}, "Notlar"),
      notes.length > 0 && h("ul", {}, ...notes.map((n) => h("li", {},
        h("div", {}, h("p", { class: "by" }, `${login(n.userId)}, ${momentDay(n.at)}`), h("p", {}, n.text)),
        n.userId === me && h("button", { class: "round", "aria-label": "Notu sil", "data-key": `sil-${n.id}`, onclick: (e: Event) => remove(n.id, e.currentTarget as HTMLButtonElement) }, icon(CLOSE))))),
      area, add);
  }

  function go(next: (typeof TABS)[number]) {
    tab = next;
    if (tab === "Keşfet") sortDeck();
    if (tab === "Listemiz") markSeen(listed().map(([id]) => id));
    render();
    scrollTo?.(0, 0);
  }

  function retryView(): Child[] {
    return [h("p", { class: "end" }, "Ortak liste yüklenemedi. İnternetini kontrol et."),
      h("button", { class: "pill", onclick: async () => { await reload(); render(); } }, "Yeniden dene")];
  }

  const render = () => redraw(root, paintPage);
  function paintPage() {
    const seen = new Set(seenMatches());
    const fresh = listed().filter(([id]) => !seen.has(id)).length;
    nav.replaceChildren(...TABS.map((t) =>
      h("button", { "aria-current": t === tab && "page", onclick: async () => {
        go(t);
        if (t !== "Listemiz" || !(await reload()) || tab !== "Listemiz" || sheet.open || busy) return;
        markSeen(listed().map(([id]) => id));
        render();
      } },
        t, t === "Listemiz" && fresh > 0 && h("span", { class: "badge", "aria-label": `${fresh} yeni eşleşme` }, String(fresh)))));
    if (tab === "Arşiv" && view.className === "archive") return drawArchive?.(); // yazılan arama alanı yerinde kalsın
    const parts = tab === "Kulüp" ? clubView() : tab === "Arşiv" ? archive() : !loaded ? retryView() : tab === "Keşfet" ? discover() : list();
    view.className = { "Keşfet": "discover", "Listemiz": "team-page", "Arşiv": "archive", "Kulüp": "club" }[tab];
    view.replaceChildren(...parts.filter((p): p is Node | string => !!p));
  }

  document.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || tab !== "Keşfet" || dialog.open || sheet.open || (e.target as HTMLElement).closest?.("input, select, textarea")) return;
    if (e.key === "ArrowRight") void swipe(true);
    if (e.key === "ArrowLeft") void swipe(false);
  };
  document.onvisibilitychange = async () => {
    if (document.visibilityState !== "visible" || busy || sheet.open || tab === "Arşiv" || store.access !== "member") return;
    await reload();
    if (!busy) render();
  };

  window.onpopstate = followAddress;
  await reload();
  render();
  followAddress();
  if (notice) say(notice);
}
