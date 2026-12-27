import { toDate } from "../../bot/dates";
import { mount, type PageData } from "./app";
import { takeInvite } from "./logic";
import { createStore, GuestStore, MemoryStore, type Store } from "./store";
import "./style.css";

// Açık sekmeye davet bağlantısı yapıştırılırsa yalnızca # kısmı değişir, sayfa yenilenmez.
addEventListener("hashchange", () => { if (takeInvite(location.hash)) location.reload(); });

const root = document.getElementById("app")!;
async function json<T>(name: string): Promise<T> {
  const res = await fetch(`data/${name}.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
}

async function open(): Promise<Store> {
  if (import.meta.env.DEV && location.search === "?deneme") {
    const ada = { userId: "a", login: "ada", avatar: null }, can = { userId: "b", login: "can", avatar: null };
    const cards = await json<PageData["cards"]>("cards");
    return new MemoryStore(ada, [ada, can], cards.slice(0, 2).map((c) => ({ userId: "b", repoId: c.id, saved: true })));
  }
  try {
    return await createStore(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);
  } catch (e) {
    console.error(e);
    return new GuestStore("unreachable"); // liste açılamasa da kartlar gezilebilsin
  }
}

try {
  const [store, cards, club, week] = await Promise.all([
    open(), json<PageData["cards"]>("cards"), json<PageData["club"]>("club"), json<PageData["week"]>("week")]);
  await mount(root, store, { cards, club, week }, toDate(Date.now()));
} catch (e) {
  console.error(e);
  root.textContent = "Projeler yüklenemedi. İnternetini kontrol edip sayfayı yenile.";
}
