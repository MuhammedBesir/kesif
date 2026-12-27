# Keşif

GitHub'da hızla yükselen projeleri Türkçe kartlarla gösteren, sağa sola kaydırılan bir sayfa. İki kişi aynı projeyi kaydedince ortak listeye düşer.

| Parça | Nerede |
|---|---|
| Sayfa ve giriş (`web/`, `server/`, `api/`) | Vercel |
| Üyeler, kaydırmalar, durumlar (`db/schema.sql`) | Neon |
| Günlük bot (`bot/`) | Kendi bilgisayarın, her sabah 07:23 |

Kartları herkes görebilir. Ortak liste yalnızca üyelere açıktır; sola kaydırdıklarını yalnızca sen görürsün.

## Ayarlar

Vercel ortam değişkenleri: `DATABASE_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET` (en az 32 rastgele karakter). Eksikse kartlar gezilir, ortak liste kapalı kalır.

GitHub girişi için: Settings, Developer settings, OAuth Apps, New OAuth App. Callback URL: `https://SAYFA-ADRESI/api/callback`

Bot için `~/.config/kesif/env` (izinleri `600`): `ANTHROPIC_BASE_URL` ve `ANTHROPIC_AUTH_TOKEN`, ya da `ANTHROPIC_API_KEY`.

## Sık gerekenler

- **Davet bağlantısı:** `https://SAYFA-ADRESI/#davet=KOD`. Kod: `select code from invite;`
- **Davet kodunu değiştir:** `update invite set code = gen_random_uuid()::text;` Üyeler kalır, eski bağlantı geçersiz olur.
- **Üye çıkar:** `delete from members where login = 'kullanici';` Kod hâlâ ondaysa önce kodu değiştir.
- **Botu şimdi çalıştır:** `systemctl --user start kesif`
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

İlk doldurmada `HISTORY_LIMIT=2500` ekle. Görünüm değerleri `DESIGN.md` dosyasından gelir ([Open Design](https://open-design-md.vercel.app), Figma stili).
