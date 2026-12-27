import { addDays, daysBetween } from "../../bot/dates";
import type { Card, ClubEntry, Detail, Week } from "../../bot/types";
import { cardView, dayName, feature, github, h, icon, ICONS, momentDay, number, projectPage, row, shortName, stars, type Child } from "./dom";
import { deck, gain7, matches, rank, search, searchClub, similar, STATUSES, weeks, type Shared, type Status } from "./logic";
import { GUEST, type Store } from "./store";

/** updated: botun son çalıştığı gün */
export type PageData = { cards: Card[]; club: ClubEntry[]; week: Week | null; updated: string | null; detail?: (id: number) => Promise<Detail> };
const TABS = ["Keşfet", "Listemiz", "Arşiv"] as const;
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
  let club = false; // arşivde 20 bin kulübü açık mı
  let drawArchive: (() => void) | null = null;
  const details = new Map<number, Detail | null>(); // null: yüklenemedi
  const drafts = new Map<number, string>(); // gönderilmemiş notlar, proje kapanınca da durur
  let busy = false;
  let undoable: number[] = [];

  const view = h("main", { tabindex: "-1" });
  const heading = h("h1");
  const tools = h("div", { class: "tools" });
  const nav = h("nav", { "aria-label": "Bölümler" });
  const status = h("div", { role: "status", class: "toast" });
  const dialog = h("dialog", { class: "match", "aria-labelledby": "eslesme" });
  const sheet = h("dialog", { class: "sheet", "aria-labelledby": "proje-adi" });
  const zoomed = h("dialog", { class: "zoom", "aria-label": "Görsel", onclick: () => zoomed.close() });
  root.replaceChildren(h("header", { class: "bar" }, heading, tools), view, nav, status, sheet, zoomed, dialog);

  let timer: ReturnType<typeof setTimeout>;
  function say(message: string) {
    clearTimeout(timer);
    status.replaceChildren(h("span", {}, message));
    timer = setTimeout(() => status.replaceChildren(), 7000);
  }
  function signIn() {
    return h("button", { class: "btn primary", onclick: () => store.signIn().catch(() => say("Giriş açılamadı. Yeniden dene.")) }, "GitHub ile gir");
  }
  function accessNote() {
    if (store.access === "signedOut") return "Kaydettiklerin bu cihazda duruyor. Arkadaşlarınla ortak liste için GitHub ile gir.";
    if (store.access === "unreachable") return "Ortak listeye şu an ulaşılamıyor. Kaydettiklerin bu cihazda duruyor.";
    return "Kaydettiklerin bu cihazda duruyor. Ortak liste henüz kurulmadı.";
  }

  function account() {
    if (store.access === "signedOut") return signIn();
    if (store.access !== "member") return null;
    return h("button", { class: "quiet", onclick: () => store.signOut().then(() => location.reload(), () => say("Çıkış yapılamadı. Yeniden dene.")) }, "Çıkış yap");
  }

  const mine = () => new Map(shared.swipes.filter((s) => s.userId === me).map((s) => [s.repoId, s.saved]));
  const login = (id: string) => (id === me ? "sen" : shared.members.find((m) => m.userId === id)?.login ?? "eski üye");
  /** "Sen, can ve ece" */
  const names = (ids: string[]) => {
    const all = [...ids].sort((a, b) => Number(b === me) - Number(a === me)).map(login);
    const text = all.length > 1 ? `${all.slice(0, -1).join(", ")} ve ${all.at(-1)}` : all.join("");
    return ids.includes(me) ? text.replace(/^sen/, "Sen") : text;
  };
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

  /** Yeniden çizerken klavye odağını korur. */
  function redraw(area: HTMLElement, draw: () => void) {
    const key = (el: Element | null) => (el as HTMLElement | null)?.dataset.key ?? el?.getAttribute("aria-label") ?? el?.textContent;
    const active = document.activeElement;
    const focused = area.contains(active) && /^(BUTTON|SELECT)$/.test(active!.tagName) ? key(active) : null;
    draw();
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
      h("h2", { id: "eslesme" }, "Eşleşme!"), h("p", {}, h("b", {}, byId.get(id)!.title)),
      h("p", { class: "why" }, `Bunu ${names(others)} da kaydetti. Birlikte deneyelim listesine eklendi.`),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: () => dialog.close() }, "Devam et"),
        h("button", { class: "btn primary", onclick: () => { dialog.close(); go("Listemiz"); } }, "Listeyi aç")));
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

  /** Simge gibi duran konu süzgeci; telefonun kendi seçim listesini açar. */
  function filter(cards: Card[], value: string | null, pick: (topic: string | null) => void) {
    const topics = [...new Set(cards.map((c) => c.topic))].sort((a, b) => a.localeCompare(b, "tr"));
    const select = h("select", { "data-key": "konu", "aria-label": "Konu" }, h("option", { value: "" }, "Bütün konular"), ...topics.map((t) => h("option", { value: t }, t)));
    select.value = value ?? "";
    select.addEventListener("change", () => pick(select.value || null));
    return h("label", { class: `icon filter${value ? " on" : ""}` }, value && h("span", {}, value), icon(ICONS.filter), select);
  }

  function discover(): Child[] {
    const cards = current();
    const stale = data.updated ? daysBetween(data.updated, today) : 0;
    const views = cards.slice(0, 2).map((c, i) => cardView(c, i, today, () => openProject(c.id)));
    if (views[0]) drag(views[0]);
    const note = stale > 2 && h("p", { class: "small" }, `Kartlar ${stale} gündür yenilenmedi.`);
    if (!views.length) return [note, h("div", { class: "done" },
      h("h2", {}, !data.cards.length ? "Henüz kart yok" : topic ? "Bu konuda hepsine baktın" : "Bugünlük hepsine baktın"),
      h("p", { class: "why" }, "Yeni projeler her sabah gelir."),
      topic ? h("button", { class: "btn", onclick: () => { topic = null; render(); } }, "Bütün konulara dön")
        : data.week && h("section", {}, h("h3", {}, "İnsanlar bu hafta ne yapıyor?"), h("p", { class: "why" }, data.week.text)))];
    return [note, h("div", { class: "deck" }, ...views), h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => swipe(false) }, icon(ICONS.x), "Geç"),
      h("button", { class: "btn primary", onclick: () => swipe(true) }, icon(ICONS.plus), "Kaydet"))];
  }

  function statusPicker(id: number) {
    const select = h("select", { "data-key": `durum-${id}`, "aria-label": `${shortName(byId.get(id)!.name)} durumu` }, ...STATUSES.map((s) => h("option", { value: s }, s)));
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

  const project = (id: number, ...more: Child[]) => row(byId.get(id)!, byId.get(id)!.title, () => openProject(id), ...more);

  function list(): Child[] {
    const guest = store.access !== "member";
    const dropped = (id: number) => Number(shared.status[id] === "Bize göre değil");
    const matched = listed().sort(([a], [b]) => dropped(a) - dropped(b));
    const matchedIds = new Set(matched.map(([id]) => id));
    const single = shared.swipes.filter((s) => s.saved && !matchedIds.has(s.repoId) && byId.has(s.repoId)).reverse();
    const friends = single.filter((s) => s.userId !== me);
    const own = single.filter((s) => s.userId === me);
    const section = (title: string, empty: string, rows: HTMLElement[]) =>
      h("section", {}, h("h2", {}, title), rows.length ? h("ul", {}, ...rows) : h("p", { class: "why" }, empty));
    const lastNote = (id: number) => {
      const n = shared.notes.filter((x) => x.repoId === id).at(-1);
      return n && h("p", { class: "small quote" }, `${login(n.userId)}: ${n.text}`);
    };
    const mineView = section("Senin kaydettiklerin", "Bir kartı sağa kaydırınca burada birikir.", own.map((s) => project(s.repoId)));
    if (guest) return [h("div", { class: "note" }, h("p", { class: "why" }, accessNote()), account()), mineView];
    return [
      section("Birlikte deneyelim", "İki kişi aynı projeyi kaydedince burada görünür.", matched.map(([id, users]) =>
        project(id, lastNote(id), h("div", { class: "state" }, h("span", { class: "small" }, `${names(users)} kaydetti`), statusPicker(id))))),
      friends.length > 0 && section("Arkadaşlarının kaydettikleri", "", friends.map((s) =>
        project(s.repoId, h("div", { class: "state" }, h("span", { class: "small" }, `${login(s.userId)} kaydetti`),
          h("button", { class: "chip", "data-key": `isterim-${s.repoId}`, onclick: async () => { await record(s.repoId, true); render(); } }, "Ben de isterim"))))),
      mineView,
      h("div", { class: "account" }, h("span", { class: "small" }, `${store.me!.login} olarak girdin`), account()),
    ];
  }

  function archive(): Child[] {
    const results = h("div");
    const tabs = h("div", { class: "segments", role: "group", "aria-label": "Arşiv" });
    const span = (start: string, end: string) => (start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}-${dayName(end)}` : `${dayName(start)} - ${dayName(end)}`);
    const more = () => h("button", { class: "btn", onclick: () => { shown += 60; draw(); } }, "Daha fazla göster");
    const none = () => h("p", { class: "why" }, "Aradığına uyan proje yok. Daha kısa bir kelime dene.");

    /** Yana kaydırılan büyük görselli kartlar. */
    const shelf = (title: string, cards: Card[], note: (c: Card) => string) => h("section", {}, h("h2", {}, title),
      h("div", { class: "shelf", role: "list" }, ...cards.map((c) => feature(c, note(c), () => openProject(c.id)))));
    const saved = () => { const m = mine(); return (id: number) => (m.get(id) ? h("p", { class: "small saved" }, icon(ICONS.check), "Kaydettin") : null); };
    const line = (c: Card, mark: (id: number) => HTMLElement | null) => project(c.id, h("p", { class: "small" }, stars(c, today)), mark(c.id));

    const projects = (): HTMLElement[] => {
      const own = data.cards.filter((c) => c.deck !== false);
      const mark = saved();
      if (query.trim() || archiveTopic) {
        const found = search(own, query).filter((c) => !archiveTopic || c.topic === archiveTopic);
        return [h("ul", {}, ...found.slice(0, shown).map((c) => line(c, mark))), ...(found.length ? [] : [none()]), ...(found.length > shown ? [more()] : [])];
      }
      if (!own.length) return [h("p", { class: "why" }, "Henüz kart yok.")];
      const rising = [...own].filter((c) => gain7(c, today) > 0).sort((a, b) => gain7(b, today) - gain7(a, today)).slice(0, 8)
        .sort((a, b) => Number(!!b.image) - Number(!!a.image)); // görseli olanlar önde
      const topics = [...new Set(own.map((c) => c.topic))].map((t) => ({ t, cards: search(own.filter((c) => c.topic === t), "") })).sort((a, b) => b.cards.length - a.cards.length);
      return [...(rising.length > 2 ? [shelf("Bu hafta en hızlılar", rising, (c) => `7 günde +${number(gain7(c, today))} yıldız`)] : []),
        ...topics.map(({ t, cards }) => h("section", {}, h("h2", {}, t), h("ul", {}, ...cards.slice(0, 4).map((c) => line(c, mark))),
          cards.length > 4 && h("button", { class: "btn", "data-key": `hepsi-${t}`, onclick: () => { archiveTopic = t; shown = 60; render(); scrollTo?.(0, 0); } }, `${cards.length} projenin hepsi`)))];
    };
    const members = (): HTMLElement[] => {
      /** Kulübe girmeden kaç gün önce kartını gösterdik? */
      const lead = (c: ClubEntry) => { const card = byId.get(c.id); return card && card.deck !== false ? daysBetween(card.addedAt, c.date) : 0; };
      const last90 = data.club.filter((c) => c.date >= addDays(today, -90));
      const early = last90.filter((c) => lead(c) > 0).length;
      const known = new Set(searchCards(query));
      const found = query.trim() ? data.club.filter((c) => known.has(c.id) || searchClub([c], query).length) : data.club;
      const fresh = data.club.map((c) => byId.get(c.id)).filter((c): c is Card => !!c?.image).slice(0, 6);
      return [h("p", { class: "why" }, `Son 90 günde ${last90.length} proje 20 bin yıldızı geçti.${early ? ` Bunlardan ${early} projeyi önceden göstermiştik.` : ""}`),
        ...(!query.trim() && fresh.length > 2 ? [shelf("Yeni girenler", fresh, (c) => `${number(c.stars)} yıldız`)] : []),
        ...weeks(found.slice(0, shown)).map((w) => h("section", {}, h("h2", {}, span(w.start, w.end)), h("ul", {}, ...w.entries.map((c) => {
          const card = byId.get(c.id);
          return row({ name: c.name, avatar: card?.avatar ?? c.avatar }, card?.title ?? (c.description || "Açıklama yazılmamış."), card ? () => openProject(c.id) : null,
            h("p", { class: "small" }, [`${number(c.stars)} yıldız`, card?.topic ?? c.language, lead(c) > 0 && `${lead(c)} gün önce göstermiştik`].filter(Boolean).join(", ")));
        })))),
        ...(found.length ? [] : [none()]), ...(found.length > shown ? [more()] : [])];
    };
    const searchCards = (q: string) => search(data.cards, q).map((c) => c.id);
    const paint = () => {
      const choice = (label: string, value: boolean) => h("button", { class: "chip", "aria-pressed": String(club === value), onclick: () => { club = value; shown = 60; render(); } }, label);
      tabs.replaceChildren(choice("Projeler", false), choice("20 bin kulübü", true));
      results.replaceChildren(...(club ? members() : projects()));
    };
    const draw = drawArchive = () => redraw(view, paint);
    const input = h("input", { type: "search", placeholder: "Proje ara", "aria-label": "Arşivde ara", autocomplete: "off" });
    input.value = query;
    input.addEventListener("input", () => { query = input.value; shown = 60; draw(); });
    paint();
    return [h("label", { class: "search" }, icon(ICONS.search), input), tabs, results];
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

  async function fetchDetail(id: number) {
    try { details.set(id, await data.detail!(id)); } catch { details.set(id, null); }
    refreshProject(id);
  }

  function drawProject(id: number, message = "") {
    const card = byId.get(id)!;
    if (card.detail && data.detail && !details.get(id)) {
      if (!sheet.open || !details.has(id)) { details.delete(id); void fetchDetail(id); }
    }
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
    sheet.replaceChildren(
      h("header", { class: "bar" },
        h("button", { class: "icon back", "aria-label": "Kapat", onclick: () => sheet.close() }, icon(ICONS.back)),
        h("p", { class: "heading" }, shortName(card.name)),
        h("button", { class: "icon", "aria-label": "Paylaş", onclick: share }, icon(ICONS.share)),
        h("a", { class: "icon", "aria-label": "GitHub'da aç", ...github(card.name) }, icon(ICONS.out))),
      h("article", { "data-tint": true }, ...(projectPage(card, card.detail ? details.get(id) : null, today, {
        zoom: (src) => { zoomed.replaceChildren(h("button", { class: "icon", "aria-label": "Görseli kapat" }, icon(ICONS.x)), h("img", { src, alt: "" })); zoomed.showModal(); },
        copy: async (text) => { try { await navigator.clipboard.writeText(text); tell.textContent = "Komut kopyalandı."; } catch { tell.textContent = "Kopyalanamadı. Komutu basılı tutup seçebilirsin."; } },
      }).filter((x): x is Node | string => !!x)), store.access === "member" && notesView(id, tell),
        others.length > 0 && h("section", {}, h("h3", {}, "Benzer projeler"), h("ul", {}, ...others.map((c) => project(c.id))))),
      h("div", { class: "dock" }, tell,
        h("button", { class: `btn${saved ? "" : " primary"}`, disabled: !loaded, onclick: toggle }, icon(saved ? ICONS.x : ICONS.plus), saved ? "Listemden çıkar" : "Kaydet")));
    if (!sheet.open) sheet.showModal();
  }

  function notesView(id: number, tell: HTMLElement) {
    const notes = shared.notes.filter((n) => n.repoId === id);
    const area = h("textarea", { maxlength: "500", rows: "3", "aria-label": "Notun", placeholder: "Denedin mi? Nasıldı?" });
    area.value = drafts.get(id) ?? "";
    area.addEventListener("input", () => drafts.set(id, area.value));
    const add = h("button", { class: "btn", onclick: async () => {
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
        h("div", {}, h("p", { class: "small by" }, `${login(n.userId)}, ${momentDay(n.at)}`), h("p", {}, n.text)),
        n.userId === me && h("button", { class: "icon", "aria-label": "Notu sil", "data-key": `sil-${n.id}`, onclick: (e: Event) => remove(n.id, e.currentTarget as HTMLButtonElement) }, icon(ICONS.x))))),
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
    return [h("p", { class: "why" }, "Ortak liste yüklenemedi. İnternetini kontrol et."),
      h("button", { class: "btn", onclick: async () => { await reload(); render(); } }, "Yeniden dene")];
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
        icon(ICONS[t]), t, t === "Listemiz" && fresh > 0 && h("span", { class: "badge", "aria-label": `${fresh} yeni eşleşme` }, String(fresh)))));
    heading.textContent = tab;
    const recent = data.cards.filter((c) => c.deck !== false && daysBetween(c.addedAt, today) <= 30);
    tools.replaceChildren(...(tab === "Keşfet" && loaded ? [
      h("button", { class: "icon", "aria-label": "Geri al", disabled: !undoable.length, onclick: undo }, icon(ICONS.undo)),
      filter(recent, topic, (t) => { topic = t; render(); })]
      : tab === "Arşiv" && !club ? [filter(data.cards.filter((c) => c.deck !== false), archiveTopic, (t) => { archiveTopic = t; shown = 60; render(); })] : []));
    if (tab === "Arşiv" && view.className === "archive") return drawArchive?.(); // yazılan arama alanı yerinde kalsın
    const parts = tab === "Arşiv" ? archive() : !loaded ? retryView() : tab === "Keşfet" ? discover() : list();
    view.className = { "Keşfet": "discover", "Listemiz": "list", "Arşiv": "archive" }[tab];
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
