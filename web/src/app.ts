import { daysBetween } from "../../bot/dates";
import type { Card, ClubEntry, Week } from "../../bot/types";
import { cardView, CLOSE, dayName, facts, h, icon, INFO, link, number, UNDO, type Child } from "./dom";
import { deck, matches, rank, search, STATUSES, type Shared, type Status } from "./logic";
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
  let busy = false;
  let undoable: number[] = [];

  const view = h("main");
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

  async function reload() {
    const started = revision;
    try {
      const next = await store.load();
      if (revision !== started) return;
      const members = new Set(next.members.map((m) => m.userId));
      shared = { ...next, swipes: next.swipes.filter((s) => s.userId === me || members.has(s.userId)) };
      if (!loaded) sortDeck();
      loaded = true;
    } catch {
      if (loaded) say("Liste yenilenemedi. İnternetini kontrol et.");
    }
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

  function discover(): Child[] {
    const cards = current();
    const topics = [...new Set(data.cards.filter((c) => daysBetween(c.addedAt, today) <= 30).map((c) => c.topic))].sort((a, b) => a.localeCompare(b, "tr"));
    const chip = (label: string, value: string | null) =>
      h("button", { "aria-pressed": String(topic === value), onclick: () => { topic = value; render(); } }, label);
    const stale = data.updated ? daysBetween(data.updated, today) : 0;
    const views = cards.slice(0, 3).map((c, i) => cardView(c, i, today));
    if (views[0]) drag(views[0]);
    return [
      h("div", { class: "side" },
        h("h1", {}, "İnsanlar bu hafta ne yapıyor?"), data.week && h("p", { class: "lead" }, data.week.text),
        stale > 2 && h("p", { class: "stale" }, `Kartlar ${stale} gündür yenilenmedi.`),
        h("div", { class: "chips", role: "group", "aria-label": "Konu" }, chip("Hepsi", null), ...topics.map((t) => chip(t, t)))),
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

  function row(id: number, note: string, control?: HTMLElement) {
    const card = byId.get(id)!;
    return h("li", { "data-topic": card.topic },
      h("div", {}, h("p", {}, link(card.name)), h("h3", {}, h("button", { class: "open", onclick: () => openProject(id) }, card.title)), h("p", {}, note)), control);
  }

  /** Son not ve toplam; listede yer kaplamadan konuşmanın sürdüğünü gösterir. */
  function noteLine(id: number) {
    const notes = shared.notes.filter((n) => n.repoId === id);
    const last = notes.at(-1);
    return h("button", { class: "last-note", onclick: () => openProject(id) },
      last ? `${login(last.userId)}: ${last.text}${notes.length > 1 ? ` (${notes.length} not)` : ""}` : "Not ekle");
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
    const guest = store.access !== "member";
    const section = (title: string, empty: string, rows: HTMLElement[], kind = "list") =>
      h("section", {}, h("h2", {}, title), rows.length ? h("ul", { class: kind }, ...rows) : h("p", {}, empty));
    const matched = listed();
    const matchedIds = new Set(matched.map(([id]) => id));
    const single = shared.swipes.filter((s) => s.saved && !matchedIds.has(s.repoId) && byId.has(s.repoId)).reverse();
    const own = section("Senin kaydettiklerin", "Bir kartı sağa kaydırınca burada birikir.",
      single.filter((s) => s.userId === me).map((s) => row(s.repoId, guest ? "Bu cihazda kayıtlı" : "Henüz başka kaydeden yok",
        h("button", { class: "pill", onclick: async () => {
          try { await store.undo(s.repoId); setLocal(s.repoId, null); undoable = undoable.filter((id) => id !== s.repoId); } catch { say("Çıkarılamadı. Yeniden dene."); }
          render();
        } }, "Çıkar"))));
    if (guest) return [h("h1", {}, "Listemiz"), h("p", { class: "lead" }, accessNote()), account(), own];
    return [
      h("h1", {}, "Listemiz"),
      section("Birlikte deneyelim", "İki kişi aynı projeyi kaydedince burada görünür.",
        matched.map(([id, users]) => row(id, `Kaydedenler: ${names(users)}`, h("div", { class: "team" }, noteLine(id), statusPicker(id)))), "blocks"),
      section("Arkadaşlarının kaydettikleri", "Şu an bekleyen bir şey yok.",
        single.filter((s) => s.userId !== me).map((s) => row(s.repoId, `Kaydeden: ${login(s.userId)}`,
          h("button", { class: "pill", onclick: async () => { await record(s.repoId, true); render(); } }, "Ben de isterim")))),
      own,
      account(),
    ];
  }

  function archive(): Child[] {
    const results = h("div");
    const draw = () => {
      const found = search(data.cards, query);
      const page = found.slice(0, shown);
      const saved = mine();
      const dates = [...new Set(page.map((c) => c.addedAt))];
      results.replaceChildren(
        ...dates.map((date) => h("section", { class: "day" }, h("h2", {}, dayName(date)),
          h("ul", { class: "list" }, ...page.filter((c) => c.addedAt === date).map((c) => row(c.id, `${c.topic}, ${number(c.stars)} yıldız`,
            saved.get(c.id) ? h("span", { class: "done" }, "Kaydettin")
              : h("button", { class: "pill", disabled: !loaded, onclick: async () => { await record(c.id, true); draw(); } }, "Kaydet")))))),
        ...(found.length ? [] : [h("p", { class: "end" }, query.trim() ? "Aradığına uyan proje yok. Daha kısa bir kelime dene." : "Henüz kart yok.")]),
        ...(found.length > shown ? [h("button", { class: "pill", onclick: () => { shown += 60; draw(); } }, "Daha fazla göster")] : []));
    };
    const input = h("input", { type: "search", placeholder: "Proje, konu ya da platform ara", "aria-label": "Arşivde ara", autocomplete: "off" });
    input.value = query;
    input.addEventListener("input", () => { query = input.value; shown = 60; draw(); });
    draw();
    return [h("h1", {}, "Arşiv"), h("p", { class: "lead" }, "Bugüne kadar gösterilen bütün projeler."), input, results];
  }

  function clubView(): Child[] {
    const dates = [...new Set(data.club.map((c) => c.date))];
    /** Kulübe girmeden kaç gün önce kartını gösterdik? */
    const lead = (c: ClubEntry) => { const card = byId.get(c.id); return card ? daysBetween(card.addedAt, c.date) : 0; };
    const early = data.club.filter((c) => lead(c) > 0).length;
    return [
      h("h1", {}, "20 bin kulübü"), h("p", { class: "lead" }, `20 bin yıldızı yeni geçen projeler.${early ? ` Bunlardan ${early} projeyi önceden göstermiştik.` : ""}`),
      ...dates.map((date) => h("section", { class: "day" }, h("h2", {}, dayName(date)),
        h("ul", { class: "list" }, ...data.club.filter((c) => c.date === date).map((c) =>
          h("li", {}, h("div", {}, h("h3", {}, link(c.name)), h("p", {}, c.description),
            h("p", {}, `${number(c.stars)} yıldız${c.language ? `, ${c.language}` : ""}`)),
            lead(c) > 0 && h("button", { class: "early", onclick: () => openProject(c.id) }, `${lead(c)} gün önce göstermiştik`)))))),
      !dates.length && h("p", { class: "end" }, "Henüz kayıt yok."),
    ];
  }

  // Proje sayfası: adresi #proje/<id>, telefonun geri tuşu kapatır.
  const inAddress = () => Number(location.hash.match(/^#proje\/(\d+)$/)?.[1] ?? 0);
  function openProject(id: number) {
    history.pushState({ sheet: true }, "", `#proje/${id}`);
    drawProject(id);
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
  sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });

  function drawProject(id: number, message = "", draft = "") {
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
        try { await store.undo(id); setLocal(id, null); undoable = undoable.filter((x) => x !== id); drawProject(id, "Listenden çıkarıldı."); } catch { tell.textContent = "Çıkarılamadı. Yeniden dene."; }
        return;
      }
      sheet.close();
      await record(id, true);
      render();
    };
    sheet.replaceChildren(h("article", { "data-topic": card.topic },
      h("button", { class: "round close", "aria-label": "Kapat", onclick: () => sheet.close() }, icon(CLOSE)),
      ...facts(card, today),
      h("div", { class: "pair" },
        h("button", { class: "pill solid", disabled: !loaded, onclick: toggle }, saved ? "Listemden çıkar" : "Kaydet"),
        h("button", { class: "pill", onclick: share }, "Paylaş")),
      tell, store.access === "member" && notesView(id, draft)));
    if (!sheet.open) sheet.showModal();
  }

  function notesView(id: number, draft: string) {
    const notes = shared.notes.filter((n) => n.repoId === id);
    const area = h("textarea", { maxlength: "500", rows: "3", "aria-label": "Notun", placeholder: "Denedin mi? Nasıldı?" });
    area.value = draft;
    const change = async (work: Promise<void>, failed: string) => {
      const text = area.value;
      try { await work; } catch { return drawProject(id, failed, text); }
      await reload();
      drawProject(id, "", failed.startsWith("Not eklenemedi") ? "" : text);
    };
    return h("section", { class: "notes" }, h("h3", {}, "Notlar"),
      notes.length > 0 && h("ul", {}, ...notes.map((n) => h("li", {},
        h("div", {}, h("p", { class: "by" }, `${login(n.userId)}, ${dayName(n.at)}`), h("p", {}, n.text)),
        n.userId === me && h("button", { class: "round", "aria-label": "Notu sil", onclick: () => change(store.unnote(n.id), "Not silinemedi. Yeniden dene.") }, icon(CLOSE))))),
      area,
      h("button", { class: "pill", onclick: () => { const text = area.value.trim(); if (text) void change(store.note(id, text), "Not eklenemedi. Yeniden dene."); else area.focus(); } }, "Not ekle"));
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

  function render() {
    // Ekran yeniden çizilince klavye odağı basılan düğmede kalsın.
    const label = (el: Element | null) => el?.getAttribute("aria-label") ?? el?.textContent;
    const focused = root.contains(document.activeElement) && document.activeElement?.tagName === "BUTTON" ? label(document.activeElement) : null;
    const seen = new Set(seenMatches());
    const fresh = listed().filter(([id]) => !seen.has(id)).length;
    nav.replaceChildren(...TABS.map((t) =>
      h("button", { "aria-current": t === tab && "page", onclick: async () => { if (t === "Listemiz") await reload(); go(t); } },
        t, t === "Listemiz" && fresh > 0 && h("span", { class: "badge", "aria-label": `${fresh} yeni eşleşme` }, String(fresh)))));
    const parts = tab === "Kulüp" ? clubView() : tab === "Arşiv" ? archive() : !loaded ? retryView() : tab === "Keşfet" ? discover() : list();
    view.className = tab === "Keşfet" ? "discover" : "reading";
    view.replaceChildren(...parts.filter((p): p is Node | string => !!p));
    if (focused) [...root.querySelectorAll<HTMLElement>("nav button, main button")].find((b) => label(b) === focused)?.focus({ preventScroll: true });
  }

  document.onkeydown = (e) => {
    if (tab !== "Keşfet" || dialog.open || sheet.open || (e.target as HTMLElement).closest?.("input, select, textarea")) return;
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
