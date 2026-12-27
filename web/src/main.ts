import { toDate } from "../../bot/dates";
import { mount, type PageData } from "./app";
import { createStore, GuestStore, MemoryStore, type Store } from "./store";
import "@fontsource-variable/inter";
import "./style.css";

const root = document.getElementById("app")!;
async function json<T>(name: string): Promise<T> {
  const res = await fetch(`data/${name}.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
}

async function open(): Promise<Store> {
  if (import.meta.env.DEV && location.search === "?deneme") {
    const ada = { userId: "a", login: "ada" }, can = { userId: "b", login: "can" };
    const cards = await json<PageData["cards"]>("cards");
    return new MemoryStore(ada, [ada, can], cards.slice(0, 2).map((c) => ({ userId: "b", repoId: c.id, saved: true })));
  }
  try {
    return await createStore();
  } catch (e) {
    console.error(e);
    return new GuestStore("unreachable"); // liste açılamasa da kartlar gezilebilsin
  }
}

const failed = new URLSearchParams(location.search).get("giris") === "hata";
if (failed) history.replaceState(null, "", location.pathname);

if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(console.error);

try {
  const [store, cards, club, week, meta] = await Promise.all([
    open(), json<PageData["cards"]>("cards"), json<PageData["club"]>("club"), json<PageData["week"]>("week"),
    json<{ updated: string }>("meta").catch(() => null)]);
  await mount(root, store, { cards, club, week, updated: meta?.updated ?? null }, toDate(Date.now()), { notice: failed ? "Giriş tamamlanmadı. Yeniden dene." : undefined });
} catch (e) {
  console.error(e);
  root.textContent = "Projeler yüklenemedi. İnternetini kontrol edip sayfayı yenile.";
}
