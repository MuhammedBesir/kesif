# Keşif

GitHub'da hızla yükselen projeleri Türkçe kartlarla gösteren, sağa sola kaydırılan bir sayfa. İki kişi aynı projeyi kaydedince ortak listeye düşer.

- Bot her sabah 07:23'te (İstanbul) çalışır, yeni projeleri seçer ve kartlarını yazar.
- Sayfa GitHub Pages'te durur. Girişler ve ortak liste Supabase'tedir.
- Kartları herkes görebilir. Kaydırmalar ve üyeler yalnızca gruba açıktır; sola kaydırdıklarını yalnızca sen görürsün.

## Kurulum

### 1. Supabase

1. [supabase.com](https://supabase.com) üzerinde bir proje aç.
2. SQL Editor'da `supabase/migrations/0001_init.sql` dosyasının tamamını bir kez çalıştır.
3. Proje ayarlarındaki API Keys bölümünden proje adresini, **publishable** anahtarı ve **secret** anahtarı al.

### 2. GitHub ile giriş

1. GitHub'da Settings, Developer settings, OAuth Apps, New OAuth App.
2. Homepage URL: sayfanın adresi. Authorization callback URL: `https://PROJE.supabase.co/auth/v1/callback`
3. Çıkan Client ID ve Client Secret değerlerini Supabase'te Authentication altındaki GitHub sağlayıcısına yaz.
4. Supabase'te Authentication, URL Configuration: Site URL ve Redirect URLs alanlarına sayfanın adresini yaz.

### 3. Depo ayarları

Settings, Pages, Source: **GitHub Actions**. Sonra Settings, Secrets and variables, Actions:

| Tür | Ad | Değer |
|---|---|---|
| Variable | `SUPABASE_URL` | Proje adresi |
| Variable | `SUPABASE_PUBLISHABLE_KEY` | Publishable anahtar |
| Secret | `SUPABASE_SECRET_KEY` | Secret anahtar |
| Secret | `ANTHROPIC_API_KEY` | [Claude Console](https://platform.claude.com) anahtarı |

### 4. İlk doldurma

İlk tarama GitHub'ın Actions için verdiği saatlik sınırı aşar, bu yüzden bir kez bilgisayarında çalıştırılır (yaklaşık 6 dakika, yapay zekâ kullanmaz):

```sh
GITHUB_TOKEN=$(gh auth token) MAX_CARDS=0 HISTORY_LIMIT=2500 npm run bot
git add data web/public && git commit -m "data: ilk doldurma" && git push
```

Sonra Actions sekmesinden **Günlük keşif** akışını elle çalıştır. Kuyrukta bekleyenlerden günde en fazla 15 kart yazılır.

### 5. Arkadaşlarını davet et

SQL Editor'da `select code from private.invite;` çalıştır. Bağlantı: `https://SAYFA-ADRESI/#davet=KOD`

Sen de aynı bağlantıyla gir, ilk üye olmak için de gerekir.

## Sık gerekenler

- **Davet kodunu değiştir:** `update private.invite set code = gen_random_uuid()::text;` Eski bağlantı geçersiz olur, üyeler kalır.
- **Üye çıkar:** `delete from public.members where login = 'kullanici';` Kod hâlâ ondaysa önce kodu değiştir.
- **Daha çok ya da az kart:** `bot/config.ts` içindeki `general.gain` ve `maxCards`.
- **Bot hata verdi:** Eski kartlar yayında kalır. Actions sekmesindeki kayda bak; en olası nedenler biten API bakiyesi ve süresi dolan anahtar.

## Geliştirme

```sh
npm ci
npm test
npm run dev                                            # yerel sayfa
GITHUB_TOKEN=$(gh auth token) MAX_CARDS=0 npm run bot  # kart yazmadan tara
```
