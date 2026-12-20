# Bankalar bölümü – tasarım (onaylandı)

## Amaç
Ayda bir tüm banka/cüzdan dökümlerini (PDF veya mobil ekran görüntüsü) toplu yüklemek; sistemin hangi bankada, hangi hesapta, hangi para biriminde ne kadar olduğunu ayrıştırması; sonuçların şahıs ve şirket ayrı gösterildiği bir dashboard. Bu, "Servet" sisteminin ilk adımı (sonra: gayrimenkul, gelir/gider/borç, arşiv).

## Hedefler
- Tek seferde çoklu dosya yükleme, dosya başına ilerleme.
- Otomatik ayrıştırma: banka, hesap, sahip (Şahıs/Şirket), cins, para birimi (TRY/USD/EUR/altın), bakiye, güven puanı.
- Onay tablosu: düşük güvenli satırlar işaretli, düzenlenebilir, geçen aya göre değişim görünür.
- Şahıs, Şirket ve Genel toplam ayrı gösterilir; para birimi dağılımı her birinde ayrı.
- Sonraki aylarda aynı hesaplar otomatik eşleşir; kullanıcı sadece değişenleri onaylar.

## Hedef dışı
Gayrimenkul, gelir/gider, borç/alacak, arşive alma ve notlar (sonraki aşamalar). Şirket-şahıs arası para transferi takibi (gelir/gider aşamasında ele alınır).

## Kısıtlar
- Mevcut yığın (API): Hono + Netlify (statik `public/` + `/api/*` fonksiyonu). Veritabanı ve giriş yok.
- Veri çok hassas: giriş olmadan yayına çıkmaz; tek kullanıcılı.
- Netlify istek gövdesi sınırı küçük (~6 MB): dosyalar önce depolamaya yüklenir, okuma oradan başlar.

## Yaklaşımlar
1. **Claude API ile PDF/görsel okuma (seçildi):** otomasyon ve doğruluk en yüksek; dosyalar Anthropic API'sine gider. Hata riskini onay tablosu karşılar.
2. Cihazda OCR: dosya dışarı çıkmaz ama ekran görüntülerinde ve Türkçe düzenlerde zayıf; banka/sahip tanımaz.
3. Dosyaları elle bir Claude oturumuna atmak: otomatik değil.

Veri: **Supabase** (Postgres + Auth + Storage), tek kullanıcılı giriş. (Seçildi.)

## Kararlar
- Her hesabın `owner` alanı vardır (personal | company); yükleme sırasında tanınır, belirsizse kullanıcı seçer. Veri modelinin parçasıdır, ekran filtresi değildir.
- Yüklenen dosya okuma bittikten sonra silinir (varsayılan); ileride arşive bağlama opsiyonu eklenebilir.
- Aylık bakiye kayıtları hesap + ay bazında saklanır; geçen aya göre fark bundan hesaplanır.
- Altın bakiye gram + USD karşılığı olarak tutulur.
- **Arayüz (kullanıcı isteği: mevcut arayüz beğenilmiyor):** shadcn/ui + Tailwind, görünüm yönü **"Koyu yoğun"** (kullanıcı seçti; ilk denenen cam/sade yönler beğenilmedi veya elendi): koyu zemin (`#0b0e14`), düz kartlar (`#11151d`, 1px `#1f2633` kenarlık, 8px köşe), sabit genişlikli (monospace) yazı, küçük ve sık boşluklar, tek vurgu rengi yeşil (`#3fb950`), başlıklar küçük harf-büyük (uppercase) ve soluk, ince çubuk grafikler. Bulanık/yarı saydam cam efekti yok. Sadece koyu mod. shadcn React ister, mevcut site düz HTML/JS olduğu için Servet aynı repoda ayrı bir Vite + React uygulaması (`servet/`) olarak kurulur; `public/servet/` içine derlenir ve `/servet/` adresinden sunulur. Eski sayfalara dokunulmaz.
- Planlama aşamasındaki prototip (gerçek kişisel veri içerdiği için depodan kaldırıldı) yalnızca referanstı; gerçek arayüz yeni uygulamada yazılır.

## Builder'a bırakılanlar
Tablo şemasının ayrıntıları, istem (prompt) ve çıktı şeması, hata/yeniden deneme davranışı, çok sayfalı PDF sınırları, kur kaynağı (mevcut TCMB/ECB altyapısı).

## Açık nokta (builder kararı)
Banka-hesap eşleştirme anahtarı (IBAN son haneleri mi, ad+para birimi mi): ilk gerçek dosyalarla belirlenecek.
