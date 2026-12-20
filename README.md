# Döviz mi, faiz mi?

TL mevduat, dolar ve euro seçeneklerini karşılaştırır.

- USD/TRY ve EUR/TRY son 1 yıl kurlarını canlı çeker (TCMB EVDS; anahtar yoksa ECB/frankfurter.dev).
- Son 30 günlük artışı önceki 11 dönemin ortalamasıyla karşılaştırır: hızlandı / yavaşladı / aynı.
- TL mevduat ortalama faizini EVDS'den çeker (elle de girilebilir).
- Stopaj ve kur makası sonrası vade sonu tutarını üç senaryoda hesaplar: 1 yıllık trend, son 30 gün trendi, sabit kur.
- Başabaş kuru gösterir.
- Piyasa göstergeleri (EVDS): TÜFE, TCMB fonlama faizi, yıl sonu USD/TRY beklentisi, hanehalkı enflasyon beklentisi, reel efektif kur, brüt rezervler, yerleşiklerin döviz mevduatı, tahvil faizi.
- Altın sayfası (`/altin.html`): 1950'den bugüne aylık gram altın (TL) ve ons altın (USD), getiri tablosu ve grafikler (EVDS `TP.MK.KUL.YTL`, `TP.MK.LON.YTL`).
- İstatistik sayfası (`/istatistik.html`): kart harcamaları, güven endeksleri, dolarizasyon, rezervler, faiz-enflasyon, sanayi, kapasite, işsizlik, cari denge ve konut fiyatları (tanımlar `src/stats.ts`).
- Fon sayfası (`/fon.html`): TEFAS'taki tüm yatırım fonları için aramalı açılır liste (kod veya ad, Türkçe harfsiz de bulur), tür filtresi, son 12 ayın kazanç eğrisi, aylık getiri (ham ve yıllık eşdeğer), risk değeri ve fon büyüklüğü (tanımlar `src/funds.ts`). TEFAS'ın JSON uç noktaları anahtarsızdır ama resmi olarak belgelenmemiştir.
- Tahvil/bono seçeneği (stopaj %0), reel getiri (enflasyon sonrası) ve "piyasa beklentisi gerçekleşirse" senaryosu.

## Komutlar

```bash
npm install
npm run dev        # http://localhost:8787
npm test
npm run typecheck
```

## Ortam değişkenleri

| Değişken | Açıklama |
|---|---|
| `EVDS_API_KEY` | EVDS API anahtarı (evds3.tcmb.gov.tr → Benim Sayfam → Profilim → API KEY KOPYALA) |
| `EVDS_DEPOSIT_<CUR>_<MTxx>` | Mevduat faizi seri kodu. Varsayılan `TP.<CUR>TAS.MTxx` (tasarruf mevduatı; MT01=1 aya kadar … MT05=1 yıldan uzun) |
| `EVDS_CPI`, `EVDS_FUNDINGCOST`, `EVDS_EXPUSDYEAREND`, `EVDS_HHINFLATIONEXP`, `EVDS_REER`, `EVDS_RESERVES`, `EVDS_FXDEPOSITS`, `EVDS_BONDYIELD` | Gösterge seri kodları (varsayılanlar `src/indicators.ts` içinde). Boş kod: değer sayfada elle girilir. |
| `TEFAS_BASE_URL` | TEFAS adresi (varsayılan `https://www.tefas.gov.tr`; testte sahte sunucu için) |
| `EVDS_DISCOVER` | `1` ise sunucu açılışta EVDS veri gruplarını arar ve seri kodlarını loga yazar. |

Sunucu açılışta her EVDS serisi için bir `[evds-check]` satırı yazar. Yanlış seri kodu bu satırlarda görünür.

## Yayın

`render.yaml` ile Render'da ücretsiz web servisi olarak çalışır. `EVDS_API_KEY` değerini Render panelinden girin.

Render'ın ücretsiz servisi 15 dakika istek gelmezse uyur; ilk açılış 30–60 saniye sürer.

### Netlify (uyumaz)

`netlify.toml` sayfaları `public/` klasöründen CDN ile sunar, `/api/*` isteklerini `netlify/functions/api.mts` fonksiyonuna yollar. Fonksiyon aynı Hono uygulamasını yalnızca API olarak çalıştırır (`createApp(key, { serveFiles: false })`). Başarılı API cevapları Netlify CDN'inde 1 saat tutulur (`Netlify-CDN-Cache-Control`), böylece EVDS'ye saatte yaklaşık bir istek gider. `EVDS_API_KEY` değerini sitenin ortam değişkenlerine girin.

> Render yalnızca eski siteyi (`npm run build` → `tsc`) derler; Servet arayüzü (`build:servet`) Render'da derlenmez. Servet **Netlify** üzerinden yayınlanır.

## Servet (net servet takibi)

`/servet/` adresinde çalışan, tek kullanıcılı, giriş gerektiren "Bankalar" panelidir. Her ay banka ekstresi PDF'lerini veya ekran görüntülerini yüklersiniz; Claude dosyayı okur, bakiyeleri bir inceleme tablosunda gösterir, onayladıktan sonra kaydedilir. **Şahıs** ve **Şirket** bakiyeleri ayrı tutulur. Yüklenen dosyalar okunduktan sonra silinir.

Eski sitenin ayrı bir uygulamasıdır (`servet/` klasöründe Vite + React; `public/servet/` içine derlenir, bu klasör git'te yoktur). Eski sayfalar ve `/api/*` uç noktaları değişmez; Servet API'si `/api/servet/*` altındadır ve yalnızca aşağıdaki değişkenler tanımlıysa açılır.

### Ortam değişkenleri

Sunucu değişkenleri kodda `src/servet/auth.ts` ve `src/servet/routes.ts` tarafından, `VITE_*` değişkenleri `servet/src/lib/supabase.ts` tarafından okunur.

| Değişken | Zorunlu | Nerede | Açıklama ve nereden bulunur |
|---|---|---|---|
| `SUPABASE_URL` | Evet | Yalnızca sunucu | Proje adresi (`https://<proje>.supabase.co`). Supabase → Project Settings → API. Eksikse Servet API'si hiç açılmaz. |
| `SUPABASE_ANON_KEY` | Evet | Yalnızca sunucu (anon anahtar zaten herkese açıktır) | Aynı sayfadaki `anon` / publishable anahtar. Sunucu girişteki oturum jetonunu bununla doğrular. |
| `SERVET_USER_ID` | Evet | Yalnızca sunucu | Tek izinli kullanıcının UUID'si: Supabase → Authentication → Users. Başka kullanıcılar giriş yapsa bile reddedilir. |
| `SUPABASE_SERVICE_ROLE_KEY` | Evet (veri uçları için) | **Gizli**, yalnızca sunucu | Project Settings → API → `service_role`. RLS'yi aşar; asla `VITE_` değişkenine koymayın, git'e eklemeyin. Eksikse veri uçları kapalı kalır. |
| `ANTHROPIC_API_KEY` | Evet (veri uçları için) | **Gizli**, yalnızca sunucu | console.anthropic.com → API Keys (`sk-ant-...`). Ekstreleri okumak için kullanılır. Eksikse veri uçları kapalı kalır. |
| `SERVET_PARSE_TIMEOUT_MS` | Hayır (varsayılan `20000`) | Yalnızca sunucu | Tek bir dosyanın Claude tarafından okunması için bekleme sınırı (ms). Aşılırsa dosya yine de silinir ve hata gösterilir. |
| `VITE_SUPABASE_URL` | Evet | **Tarayıcıya gömülür** (herkese açık) | `SUPABASE_URL` ile aynı değer. **Derlemeden önce** tanımlanmalı; sonradan değiştirirseniz yeniden derleyin. |
| `VITE_SUPABASE_ANON_KEY` | Evet | **Tarayıcıya gömülür** (herkese açık) | `SUPABASE_ANON_KEY` ile aynı değer. Eksikse Servet "Giriş ayarları eksik" der. |

Gizli anahtarlar (`SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`) hiçbir zaman `VITE_` önekiyle tanımlanmamalı: `VITE_*` değerleri JavaScript paketine yazılır ve herkes okuyabilir. Gerçek değerleri README'ye, koda veya git'e yazmayın (`.env` zaten `.gitignore`'dadır).

### İlk kurulum

1. [supabase.com](https://supabase.com) üzerinde yeni bir proje oluşturun.
2. `supabase/migrations/0001_banks.sql` dosyasını çalıştırın: Supabase SQL Editor'a yapıştırın veya Supabase CLI ile `supabase db push`. Tabloları, RLS ilkelerini ve özel `statements` bucket'ını oluşturur.
3. Authentication → Users → *Add user* ile tek giriş kullanıcısını e-posta + parola ile oluşturun. Authentication → Sign In / Providers (ayarlar) bölümünde **yeni kayıtları kapatın** (disable sign-ups), böylece başka kimse kayıt olamaz.
4. Bu kullanıcının UUID'sini kopyalayın; `SERVET_USER_ID` olacak.
5. Netlify → Site configuration → Environment variables bölümüne yukarıdaki sekiz değişkeni girin (`VITE_*` olanlar derlemeden önce tanımlı olmalı).
6. Deploy edin. Derleme komutu (`netlify.toml`) `npm test && npm run build:servet` çalıştırır ve çıktıda demo işareti (`__servet_demo__`) kalırsa derlemeyi başarısız kılar; Node sürümü `NODE_VERSION = "22"` ile sabittir (Vite 8 Node ≥ 22.12 ister).
7. Doğrulama: `https://<siteniz>/servet/` adresini açın, giriş yapın, bir ekstre yükleyin, tabloyu inceleyip kaydedin.

> **Uyarı:** `0001_banks.sql` geliştirme sürecinde gerçek bir Supabase projesine uygulanmadı ve doğrulanmadı; yalnızca sahte (stub) bileşenlerle birim testi yapıldı. İlk gerçek çalıştırmada kontrol edin: iki tabloda **RLS açık** mı, `statements` bucket'ı **private** mı (Storage ve Table Editor'dan bakın), başka bir kullanıcı verinizi göremiyor mu.

> **Netlify gizli anahtar taraması:** Netlify'ın secret scanning özelliği `VITE_SUPABASE_URL` ve `VITE_SUPABASE_ANON_KEY` değerlerini işaretleyebilir; çünkü bunlar bilerek herkese açıktır ve aynı değerler `VITE_` önekisiz değişkenlerde de bulunur. İlk deploy bir secret-scan hatasıyla başarısız olursa (olursa; doğrulanmış değildir) site ortamına `SECRETS_SCAN_OMIT_KEYS=VITE_SUPABASE_URL,VITE_SUPABASE_ANON_KEY,SUPABASE_URL,SUPABASE_ANON_KEY` ekleyin. Bu dört değer tasarım gereği herkese açıktır; `SUPABASE_SERVICE_ROLE_KEY` ve `ANTHROPIC_API_KEY` hiçbir zaman bu listeye eklenmemeli.

### Yerel geliştirme

```bash
npm run dev                 # API ve eski site, http://localhost:8787
npm --prefix servet ci      # ilk seferde
npm --prefix servet run dev # Servet arayüzü (Vite); /api isteklerini 8787'ye yollar
npm run build:servet        # public/servet/ içine derler
```

Servet API'sini yerelde denemek için `npm run dev` çalışırken ortamda `SUPABASE_*`, `SERVET_USER_ID`, `ANTHROPIC_API_KEY` tanımlı olmalı; arayüz için `servet/.env.local` içine `VITE_SUPABASE_URL` ve `VITE_SUPABASE_ANON_KEY` yazın (dosya git'e girmemeli).

Yalnızca geliştirme modunda `http://localhost:5173/servet/?demo=1` adresi girişi atlar ve sahte verilerle çalışır; ağ isteği yapmaz. Üretim derlemesinde bu mod yoktur.

### Gizlilik ve güvenlik

- Yüklenen dosya okunduktan sonra silinir: silme bir `finally` bloğundadır, yani sunucu çalışmaya devam ettiği sürece okuma hatasında ve uygulamanın kendi zaman aşımlarında da silinir. Ancak Netlify gibi platform fonksiyonu süre sınırında sonlandırırsa `finally` çalışmaz ve ekstre `statements` bucket'ında kalabilir (bucket özeldir, yalnızca sizin kullanıcınız okuyabilir). Bunu hafifletmek için tarayıcı da, dosyayı yüklerken kullandığı kendi oturumuyla, `runUploads` içindeki `finally` bloğunda yüklediği dosyayı siler; platform fonksiyonu kesse bile bu silme normalde dosyayı temizler. Bu bir en iyi çaba önlemidir (sekme kapanır ya da bağlantı kopar ise çalışmayabilir), garanti değildir. Temizleyen bir zamanlanmış iş yoktur: bir zaman aşımından sonra Supabase panelinde Storage → `statements` bölümüne bakıp artakalan dosyaları elle silin.
- Satırlara yalnızca sizin kullanıcı kimliğiniz erişebilir: veritabanında RLS, sunucuda `SERVET_USER_ID` denetimi.
- Ekstreler okunmak üzere Anthropic API'sine gönderilir; bunu istemiyorsanız kullanmayın.
- Site adresini herkese açıkmış gibi paylaşmayın: giriş zorunludur, ama yine de adresi gizli tutmanız iyi olur.
- `SUPABASE_SERVICE_ROLE_KEY` ve `ANTHROPIC_API_KEY` tarayıcıya hiç gitmemeli; yalnızca Netlify ortam değişkeni olarak durur.
- Bucket özeldir ve dosya yolu `<kullanıcı_id>/<dosya>` biçimindedir.

### Yanlış kayıt nasıl düzeltilir

Kaydedilmiş bakiyeler ve hesaplar uygulamada henüz düzenlenemez ya da silinemez. Yükleme sonrası, kaydetmeden önce her satırın sahibini (Şahıs/Şirket) tabloda değiştirebilirsiniz; sahibi değiştirilen satır ayrı bir hesap sayılır ve diğer sahibin hesabının üzerine yazmaz. Kaydedilmiş yanlış bir satırı düzeltmek için:

- Supabase panelinde Table editor → `balance_snapshots` ve `accounts` tablolarından ilgili satırı düzeltin ya da silin; ya da
- Aynı ayı doğru sahiple yeniden yükleyip kaydedin, ardından yanlış hesabın satırını aynı panelden silin.

Düzenleme/silme ekranı planlanmış bir sonraki iştir; henüz yapılmadı.

### Bilinen sınırlar

- Dosya türleri: PDF, PNG, JPEG, WebP, GIF. Dosya başına en çok 10 MB (bucket ve sunucu aynı sınırı uygular). Bir kayıtta en çok 500 satır.
- Her dosya ayrı bir istektir. Netlify'ın senkron fonksiyon süre sınırı (varsayılan yaklaşık 10 sn; planınıza göre değişir, bkz. Netlify belgeleri) Claude'un okuma süresinden kısa olabilir. Kodda bir `/parse` isteği şu zinciri izleyebilir: jeton doğrulama (5 sn) → dosyayı okuma (10 sn) → Claude (20 sn, `SERVET_PARSE_TIMEOUT_MS`) → hesap listesi (10 sn) → dosyayı silme (10 sn) ≈ 55 sn en kötü durum. Tipik süre çok daha kısadır (çoğunlukla Claude'un okuması). **Bu bilinen bir risktir, çözülmüş değildir**: platform süre sınırında fonksiyonu keserse dosya silinmeyebilir (bkz. Gizlilik). `SERVET_PARSE_TIMEOUT_MS` değerini düşürmek yalnızca Claude kısmını kısaltır, diğer adımlar sabittir; büyük PDF'lerde sorun olursa ayrıca `/parse` uç noktasını Netlify background function'a taşımayı düşünün.
- Netlify'daki sunucu tarafı fonksiyon süresi `netlify.toml` ile ayarlanamaz.
