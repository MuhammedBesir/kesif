# Keşif

GitHub'da hızla yükselen projeleri Türkçe kartlarla gösteren, sağa sola kaydırılan bir sayfa. İki kişi aynı projeyi kaydedince ortak listeye düşer.

| Parça | Nerede |
|---|---|
| Sayfa ve giriş (`web/`, `server/`, `api/`) | Vercel |
| Üyeler, kaydırmalar, durumlar (`db/schema.sql`) | Neon |
| Günlük bot (`bot/`) | Kendi bilgisayarın, her sabah 07:23 |

Kartları herkes görebilir. GitHub ile giren herkes ortak listeye katılır ve kaydedilenleri görür; sola kaydırdıklarını yalnızca sen görürsün. Giriş yapmadan kaydedilenler o cihazda durur.

## Ayarlar

Vercel ortam değişkenleri: `DATABASE_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET` (en az 32 rastgele karakter). Eksikse kartlar gezilir, ortak liste kapalı kalır.

GitHub girişi için: Settings, Developer settings, OAuth Apps, New OAuth App. Callback URL: `https://SAYFA-ADRESI/api/callback`

Bot için `~/.config/kesif/env` (izinleri `600`): `ANTHROPIC_BASE_URL` ve `ANTHROPIC_AUTH_TOKEN`, ya da `ANTHROPIC_API_KEY`.

## Sık gerekenler

- **Üye çıkar:** `update members set removed = true where login = 'kullanici';` Yeniden giriş yapsa da geri gelmez.
- **Botu şimdi çalıştır:** `systemctl --user start kesif`
- **Bot hata verirse** masaüstünde bildirim çıkar, eski kartlar yayında kalır. Kartlar 2 günden uzun yenilenmezse sayfa da söyler.
- **Botun kaydı:** `journalctl --user -u kesif`
- **Botu durdur:** `systemctl --user disable --now kesif.timer`
- **Daha çok ya da az kart:** `bot/config.ts` içindeki `general.gain` ve `maxCards`

## Geliştirme

```sh
npm ci
npm test
npm run dev                                            # yerel sayfa; /?deneme sahte üyeyle açar
GITHUB_TOKEN=$(gh auth token) MAX_CARDS=0 npm run bot  # kart yazmadan tara
```

İlk doldurmada `HISTORY_LIMIT=2500` ekle. Taramadan yalnızca eksik ayrıntıları yazmak için `DETAILS_ONLY=1 MAX_CARDS=40`. Görünüm değerleri `DESIGN.md` dosyasından gelir ([Open Design](https://open-design-md.vercel.app), Spotify stili).
