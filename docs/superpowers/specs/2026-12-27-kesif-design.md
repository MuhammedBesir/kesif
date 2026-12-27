# Keşif: yükselen GitHub projelerini birlikte keşfetme sayfası

Tarih: 27 Aralık 2026. Durum: onaylandı (27 Aralık 2026).
Görünüm taslağı: [2026-12-27-kesif-taslak.html](2026-12-27-kesif-taslak.html) (geçici; davranış ve görünüm için referans, kodu ürün kodu değil).

"Karar: kullanıcı" yazanlar konuşmada söylendi ya da onaylandı. "Karar: öneri" yazanlar benim seçimim, değiştirilebilir.

## Yapım sırasında değişenler (27 Aralık 2026)

Aşağıdaki kararlar bu belgenin ilgili bölümlerinin yerine geçer:

- **Yayın Vercel'de, veritabanı Neon'da** (kullanıcı). Supabase, GitHub Pages, RLS ve `heartbeat` kalktı. Giriş ve erişim kuralları `server/app.ts` içinde, tablolar `db/schema.sql` içindedir.
- **Kartlar bilgisayardaki CLIProxy üzerinden yazılır** (kullanıcı). Proxy yalnızca o bilgisayardan erişilebildiği için bot GitHub Actions yerine aynı bilgisayarda çalışır ve sonucu depoya gönderir.
- **Görünüm: "sakin koyu"** (kullanıcı, üç taslak arasından C). Değerler kökteki `DESIGN.md` dosyasında (Open Design, Spotify stili). Kurallar: tek vurgu rengi, dört yazı boyutu, grafik ve konu rengi yok, her sayfada aynı üst çubuk ve satır, üç sekme (Keşfet, Listemiz, Arşiv). 20 bin kulübü Arşiv içinde. Telefon açık temadaysa aynı düzenin beyaz hâli görünür.
- **Davet yok** (kullanıcı). GitHub ile giren herkes üye olur ve ortak listeyi görür. Giriş yapmayan da kaydedebilir; kayıtları kendi cihazında durur, girince ortak listeye taşınır.
- **Geliştirmeler** (kullanıcı: "geliştirebildiğin kadar geliştir", "tüm sayfaları baştan tasarla"; içerik seçimi öneri):
  - Deste kişiye göre sıralanır: en az 5 kaydırmadan sonra sevilen konular, arkadaşın kaydettikleri ve yeniler öne gelir. Hiçbir kart elenmez.
  - Üyeler projelere not yazar (en çok 500 karakter, kişi başı 300). Herkes yalnızca kendi notunu siler.
  - Arşiv sekmesi bütün kartları arama ve konu süzgeciyle gösterir.
  - Her projenin sayfası (`#proje/<id>`) ve önizlemeli paylaşma adresi (`/p/<id>`) vardır.
  - Kulüpte, önceden gösterilmiş projelerde "N gün önce göstermiştik" yazar.
  - Telefona kurulabilir ve internetsiz açılır (`web/public/sw.js`).
  - Çıkarılan üye (`members.removed`) yeniden girince geri gelmez.
- **Ayrıntılı içerik** (kullanıcı: "çok detaylı istiyorum"; biçimi öneri): her proje için nedir, neler yapar, örnek kullanım, artılar, eksiler, kime göre, adımlar, komut ve künye yazılır (`web/public/data/p/<id>.json`, sayfa açılınca yüklenir). README'den en çok 4 görsel ve proje sahibinin logosu saklanır. Komut yalnızca README'de aynen geçiyorsa gösterilir.
  - 20 bin kulübündeki projelere de sayfa yazılır (`deck: false`, destede çıkmaz). Günlük 15 kart hakkı önce yeni projelere, sonra eksik ayrıntılara, sonra en yeni kulüp projelerine gider.
  - Arşiv: "Bu hafta en hızlılar" şeridi ve konu bölümleri. Kartın üst tonu projenin görselinden gelir.
- Tarama GraphQL yerine REST aramasıyla yapılır.
- Oyun hileleri, kırılmış yazılımlar ve aynı gün neredeyse aynı yıldızla açılmış kalabalıklar da gösterilmez.

## Amaç

3-5 kişilik bir arkadaş grubu, yeni projeleri popüler olmadan önce keşfetmek ve işine yarayanı kullanmak istiyor. Sayfaya giren kişi "insanlar ne yapıyor?" sorusunun cevabını kartları kaydırarak görüyor. İki kişi aynı projeyi beğenince birlikte denenecekler listesine düşüyor.

**Başarı:** Grup haftada birkaç kez giriyor ve ayda en az bir projeyi gerçekten deniyor.

## Hedefler

1. Hızlı yükselen projeleri 20 bin yıldıza varmadan bulmak. (kullanıcı)
2. Her projeyi, README okumadan anlaşılacak Türkçe bir kartla anlatmak. (kullanıcı: insanların projelerini incelemek)
3. Mobilde sağa/sola kaydırmak. (kullanıcı)
4. Ortak eşleşme listesi. (kullanıcı)
5. 20 bin yıldızı yeni geçenleri ayrı sekmede göstermek. (kullanıcı)

## Bu sürümde yok

- Birden fazla grup, herkese açık üyelik
- Bildirim, e-posta, RSS
- Beğenilere göre kişisel sıralama (kaydırmalar saklandığı için sonra eklenebilir)
- Haftalık arşiv sayfası
- Projeleri otomatik kurup çalıştırmak
- 180 günden eski olup birden yükselen projeler (20 bini geçerlerse kulüp sekmesinde görünürler)

## Olursa başarısız sayılır

- Yıldız tablosuna dönüşmesi, yani projenin ne olduğunun anlaşılmaması
- README'de olmayan bir şeyi kesin bilgi gibi yazan kartlar
- Birinin sola kaydırdığını başkalarının görmesi

## Yaklaşımlar

| Yaklaşım | Artısı | Eksisi |
|---|---|---|
| **GitHub Actions + Pages + Supabase (seçilen)** | Giriş ve veritabanı hazır, en az kod | Ücretsiz proje 1 hafta kullanılmazsa duraklatılıyor |
| Cloudflare Workers + D1 | Tek yerde, sınırları geniş | Giriş sistemini biz yazarız |
| Yalnızca GitHub Pages | En basit | Ortak liste yapılamaz |

Kart metinleri için "yalnızca sayılar", "yapay zekâ" ve "yapay zekâ + otomatik deneme" düşünüldü. Yapay zekâ seçildi: sayılar projeyi anlatmıyor, otomatik deneme ise tanınmayan kodu çalıştırdığı için riskli. Supabase'i öneri olarak sundum, kullanıcı itiraz etmedi.

## Parçalar

```
GitHub Actions (günde 1)                       GitHub Pages
  1. tara -> 2. seç -> 3. kart yaz -> JSON  ->  sayfa  <->  Supabase
                                                 (giriş, kaydırma, eşleşme)
```

Bot ve sayfa TypeScript; sayfa Vite ile, arayüz kütüphanesi olmadan. (öneri)

### 1. Tarama

- Arama: 1.000 ve üzeri yıldızlı, son 180 günde açılmış, arşivlenmemiş, fork olmayan projeler. 27 Aralık'ta 1.000-8.000 aralığında 1.841 proje vardı.
- GraphQL araması sorgu başına en fazla 1.000 sonuç verir. Bot açılış tarihine göre böler; bir parça 1.000'i aşarsa ikiye ayırır.
- Yıldız sayıları her gün depoya anlık görüntü olarak yazılır, 14 günden eskisi silinir.
- 7 günlük artış: 7 gün önceki görüntüyle fark. Görüntüsü yoksa ve proje 7 günlükten gençse toplam yıldız; değilse `GET /repos/{o}/{r}/stargazers/history` (kimlik içermez; haftalık gruplar, her grupta 7 günün **günlük** sayısı, yeniden eskiye).
- `GITHUB_TOKEN` saatte 1.000 istekle sınırlı. Bu yüzden geçmiş adresi yalnızca görüntüsü eksik projelerde kullanılır. İlk doldurma kullanıcının bilgisayarında bir kez `gh` oturumuyla çalıştırılır.
- Eski `/stargazers` adresi başkalarının projelerinde 404 verir, kullanılmaz.

### 2. Seçme

- Kural: son 7 günde **en az 2.000** yeni yıldız ve toplam **1.000-8.000**. (kullanıcı önerilen kurala itiraz etmedi)
- 14 günden genç projelerde 8.000 üst sınırı uygulanmaz; bir günde sınırı atlayan projeler kaçmasın. (öneri, denenmedi)
- Her proje bir kez seçilir. Beklenen sayı haftada yaklaşık 17.
- **Blockchain için ayrı eşik:** 7 günde en az 300 yeni yıldız, toplam en az 300. (konu: kullanıcı; eşik: öneri) `blockchain, web3, crypto, cryptocurrency, ethereum, solana, bitcoin, defi, smart-contracts` etiketlerinden biri olan projelere uygulanır. Bu projeler için arama alt sınırı da 300 yıldıza iner.
  - Dayanak: son 180 günde açılmış, bu etiketleri taşıyan 200+ yıldızlı 88 projenin en yıldızlı 25'i incelendi. Hiçbiri genel eşiğe ulaşmıyor (en yüksek haftalık artış 1.441). Kopya dizisi dışındaki 12 projeden 7'si 300 eşiğini geçiyor, yani ayda yaklaşık 1 kart beklenir.
- **Kopya dizisi filtresi:** Aynı gün açılmış, adı aynı kökle başlayan ve yıldız sayıları birbirine çok yakın 3 ya da daha fazla proje gösterilmez, günlüğe yazılır. (öneri) Dayanak: 25 projenin 13'ü 22 Aralık'ta farklı hesaplarda açılmış, hepsi 438-441 yıldızlı `waves-...` depolarıydı.
- Blockchain kartlarında "Dikkat" alanı cüzdan bağlama, özel anahtar isteme ve para yatırma gereğini ayrıca belirtir.
- Eşikler tek bir ayar dosyasında durur.
- Dayanak: 1-14 Ağustos'ta açılan 182 projede kural 34 proje seçti; 25'i 5 bini, 13'ü 10 bini, 7'si 20 bini geçti. 20 bine ulaşan 8 projeden 7'sini yakaladı. Örnek küçük.

### 3. Kart

Girdi: proje bilgileri ve README. README 40.000 karakterden uzunsa baştan bu kadarı gönderilir ve kartta kesildiği kaydedilir.

| Alan | Kural |
|---|---|
| Başlık | En fazla 60 karakter, projenin ne yaptığını düz Türkçeyle anlatır |
| Neden ilginç | En fazla 2 cümle |
| Konu | Yapay zekâ, Blockchain (kullanıcı), Masaüstü, Geliştirici, Video ve tasarım, Oyun, Veri, Sıra dışı |
| Platform | README'ye göre, yoksa "belirtilmemiş" |
| Kurulum | Kolay / Orta / Zor ve tek cümle neden |
| Dikkat | Erken sürüm, belirsiz lisans, doğrulanmamış büyük iddia, donanım riski |
| Uygun değil | Yetişkin içerik ya da yalnızca reklam; işaretliyse gösterilmez |

- Lisans yapay zekâdan değil, GitHub verisinden gelir.
- Model: `claude-opus-5-6`, resmi TypeScript SDK, yapılandırılmış çıktı. Bu model 30 gün veri saklama gerektirir; gönderilen README'ler zaten herkese açık.
- Tahmini maliyet: kart başına yaklaşık 0,10 dolar, ayda 5-10 dolar. Bu bir hesap, ölçüm değil; ilk 10 kartta gerçek kullanım ölçülür. `claude-haiku-5-5` çok daha ucuz, kalite yeterse geçilebilir.
- Güvenlik ayarı: bir çalışmada en fazla 15 kart yazılır, kalanı ertesi güne kalır.
- README güvenilmeyen metindir: içindeki talimatlara uyulmaz, modele araç verilmez, metin sayfaya düz yazı olarak basılır, bağlantılar yalnızca GitHub verisinden alınır.
- Model yanıt vermez, reddeder ya da şemaya uymazsa ertesi gün yeniden denenir. 3 denemeden sonra kart GitHub açıklaması ve "Türkçe özet yazılamadı" notuyla yayınlanır.
- Görsel: README'deki ilk uygun görsel (rozet ve 300 pikselden dar olanlar atlanır), 720 piksele küçültülüp depoya konur. Yoksa proje adı kapak olur.
- Yıldız grafiği günlüktür. Kart yazılırken geçmiş adresinden alınıp kartla saklanır, son 30 günün kartlarında her gün yenilenir (kart başına 1 istek). Kart verisi silinmez.
- Haftada bir, pazartesi, o haftanın kartlarından 2 cümlelik "İnsanlar bu hafta ne yapıyor?" özeti yazılır.

### 4. 20 bin kulübü

- `stars:>=20000` listesi her gün alınır, daha önce hiç görülmemiş olanlar tarihle eklenir. Altına düşüp yeniden geçen ikinci kez eklenmez.
- İlk gün, geçmiş adresiyle son 90 gün geriye dönük doldurulur (en az 162 proje).
- Sade liste: ad, GitHub açıklaması, dil, yıldız, geçtiği gün. Yapay zekâ kartı yazılmaz, böylece maliyet artmaz.

### 5. Sayfa

Üç sekme, önce mobil, açık ve koyu tema:

1. **Keşfet:** son 30 günün, kişinin henüz kaydırmadığı kartları; en yeni önce. Sağa kaydır: kaydet. Sola: geç. Dokun: detay. Ayrıca düğmeler, ok tuşları, geri al ve konu filtresi. Detayda GitHub bağlantısı ve günlük yıldız grafiği.
2. **Listemiz:** üstte eşleşmeler ("Birlikte deneyelim"), altta kişinin kendi kaydettikleri ve diğerlerinin kaydettikleri. Başkasının kaydettiği projede **"Ben de isterim"** düğmesi vardır: daha önce geçilmiş ya da 30 günden eski olsa bile kaydeder ve eşleşme oluşturur. (öneri)
3. **20 bin kulübü.**

Giriş yapmamış ziyaretçi kartları gezebilir; kaydırmaları saklanmaz ve kaydetmek için giriş istenir. Üye olmayanlar listeyi göremez. GitHub ile girmiş ama davet edilmemiş kişi ziyaretçi sayılır: veritabanına hiçbir şey yazamaz, "Kaydetmek için davet bağlantısı gerekiyor" notunu görür. (öneri)

### 6. Giriş, grup ve eşleşme

- Supabase üzerinden GitHub ile giriş. Tek grup vardır; üyelik gizli kod taşıyan davet bağlantısıyla olur. Kod yalnızca veritabanında durur ve değiştirilebilir.
- Tablolar: `members` (kullanıcı, ad, resim), `swipes` (kullanıcı, proje, yön, zaman; kullanıcı+proje tekil), `project_status` (proje, durum, değiştiren, zaman), `invite` (kod), `heartbeat`.
- Proje anahtarı GitHub'ın sayısal depo kimliğidir; ad değişikliğinden etkilenmez.
- **Eşleşme:** en az 2 üye sağa kaydırınca oluşur. Ayrı tablo değil, `swipes` üzerinden hesaplanır. İkinci kişi kaydırdığı anda "Eşleşme!" ekranını görür; diğerleri sayfayı açtığında listede yeni olarak görür.
- Durumlar: Denenecek (başlangıç), Kullanıyoruz, Bize göre değil. Her üye değiştirebilir.
- Geri alınca kaydırma silinir. 2 kişinin altına düşerse eşleşme listeden kalkar.
- Erişim kuralları (RLS) bütün tablolarda açıktır: sola kaydırmaları yalnızca sahibi okur; sağa kaydırmaları, üyeleri ve durumları yalnızca üyeler okur; yalnızca üyeler yazar ve herkes yalnızca kendi kaydırmasını yazar. Davet kodu hiçbir istemciye okunmaz, katılım bir veritabanı işleviyle yapılır.

### 7. Çalıştırma

- Her gün 07:23 (Europe/Istanbul). Saat başı yoğun olduğu için dakikası kaydırıldı.
- Sonuç depoya işlenir ve Pages yeniden yayınlanır. Günlük kayıt, 60 gün hareketsizlikte zamanlamanın kapanmasını da önler.
- Bot her gün Supabase'e `heartbeat` yazar. Bunun duraklatmayı önlediği varsayım; kurulumdan sonra doğrulanacak.
- Bir adım başarısız olursa eski veri yayında kalır, GitHub hatayı e-postayla bildirir. Yarım veri yayınlanmaz.
- Anahtarlar GitHub Secrets'ta durur; sayfada yalnızca Supabase'in herkese açık anahtarı bulunur.

## Kısıtlar

- Depo herkese açık olacak. Kartlar herkese açık, kaydırmalar ve üyeler değil.
- Yapay zekâ dışında aylık ücret yok.
- Kullanıcının açması gerekenler: Supabase projesi, GitHub OAuth uygulaması, Anthropic API anahtarı.

## Bitti sayılması için

- Seçme kuralı, tekrar önleme, eksik görüntü ve 1.000 sonuç sınırı testlerle doğrulanır.
- Erişim kuralları iki üye ve bir üye olmayan hesapla denenir: sola kaydırma başkasına görünmez, üye olmayan listeyi göremez ve kaydırma yazamaz.
- İki hesapla eşleşme, geri alma ve durum değişikliği uçtan uca denenir.
- İlk 10 kart README ile elle karşılaştırılır; uydurma bilgi çıkarsa istem düzeltilir.
- Sayfa gerçek bir telefonda denenir.

## Yapana bırakılan

Dosya düzeni, test aracı, veri dosyalarının biçimi, animasyon ayrıntıları, görselin tam seçimi ve proje adı ("Keşif" çalışma adıdır).
