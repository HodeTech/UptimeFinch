# HodeConnect REST v2 · doğrulama ve açılış kararı

**27 Aralık 2026 UTC · UptimeFinch development · F06-02**

[Teslim formu](../integrations/hodeconnect.md) · [Sürüm ve uyumluluk kararı](../decisions/23-hodeconnect.md) · [Sahip kararı](../reviews/owner.md#hodeconnect-integration) · [Açık kabul işleri](../roadmap/current.md#acceptance-register)

**Sonuç.** Yerel mühendislik ve sentetik prova tamamlandı. Staging ve üretim açılışı bekliyor. Paylaşımlı CX33 bakım kilidi, kurulu pilotun ayarları ve abone teslim yetkisi değişmedi. Gerçek alıcıya trafik, sağlayıcı veya ek ücret yok. Yayın kararı Cemil ILIK ve yetkili işletim sorumlularında.

## Sürümler ve bağımsız inceleme

- Başlangıç UptimeFinch `596a2a4`. HodeConnect `7937775cd39571388b7abdc15ee44fdae268b1ed`. Kaynaklar `docs/integrations/README.md`, 14 bağlı rehber ve `contracts/v2.openapi.json` 2.0.0. İki depolu test sabit sürümü geçici alana çıkarır, çevrimdışı derler ve yerel PostgreSQL 18 ile yalnız sentetik taşıyıcı kullanır. Ürün verisi, özel ağ ve harici sağlayıcı gerekmez.
- Uygulama `ae1f18f`. [İstemci](../../src/release/hodeconnect/client.ts), [kalıcı niyet](../../src/release/hodeconnect/intent.ts), [işçi](../../src/release/hodeconnect/worker.ts), [olaylar](../../src/release/hodeconnect/feed.ts), [işlem izinleri](../../src/release/hodeconnect/operations.ts), [içerik](../../src/release/hodeconnect/templates.json), portal komutları ve tanı göstergeleri. Eski gönderim biçimi ve yayın girdileri kaldırıldı. Eski kayıtlar yalnız geçiş ve kapalı kopya denetimi için okunur.
- İlk turda üç bağımsız inceleme, sözleşmeyi, kuyruk ve kurtarmayı, uygulama yetkilerini değerlendirdi. `d2c7f81` ile ayrı gönderim ve denetim bütçeleri, gecikmiş makbuz doğrulaması, tekil eski iş incelemesi, kimlik, davet ve uyarı uygunluğu düzeltildi.
- İkinci turda üç yeni inceleme aynı alanlarda ek senaryoları yeniden üretti. `5865133` ile olay izni kaybında iptal, imleç kaybında anahtar sorgusu, kesin retlerin geri yüklenmesi, önceki nesilden şikâyet, hesap yetkisi ve personel adresi değişimi, çift form gönderimi, oturumsuz bağlantılar ve iptal yanıtının sınırlandırılması düzeltildi. `49ecb69` ekip, destek ve süre düzeltme testlerini, `db7e233` bağımsız mTLS istemci testini ekledi. Bu iki değişiklik yalnız test dosyalarındadır.
- [Karşılıklı test](../../scripts/check-hodeconnect.mjs) ayrı bir ajan tarafından oluşturuldu. Kontrol son değişikliklerle yeniden çalıştırıldı. Teslim formu bağımsız olarak incelendi. Hesap işlemlerinin alarm eşiği ve dönemsel maliyet uzlaştırmasının durumu düzeltildi.

## Kanıt ve açılış kararı

| Aşama | Durum, tarih, sorumlu ve kanıt |
| --- | --- |
| Ürün deposunda gerçek adaptör ve tekrar | 27 Aralık · Geçti · Mesajlaşma. Dört geliştirme kapsamı, her birinde tek haklı dört kimlik, beklenen ve alınan politika 1, kota kapalı 0, saklama 32 gün. İki dilde 6 hesap, 6 hizmet, 2 süre, 16 işlem örneği. Ayrıca Türkçe personel girişinde portal, kuyruk, işçi, teslim, olay ve doğrulayıcı zinciri. Toplam 31 sentetik teslim. Eşzamanlı aynı istek tek makbuz, değişen gövde 409 |
| Kimlik, kapsam, içerik, süre, iptal ve kesinti | 27 Aralık · Geçti · Kimlik ve Mesajlaşma. Yanlış ortam, güven kökü, yetki, kapsam, profil, kopya, süre ve politika reddi. Başka kapsamın mesajı okunamadı. Kabul öncesi iptal engeli ve kabul sonrası iki iptal yolu doğru. Yönetilen şablon uygulanmaz |
| Olay tekrarı, eşzamanlı okuma, 410 ve nesil değişimi | 27 Aralık · Geçti · Mesajlaşma. [İşçi testleri](../../tests/release-hodeconnect.test.ts) eski okuyucu, atomik sayfa, kayıp yanıt, erken şikâyet, 410, çelişki, düşük taban ve inceleme kilidini sınar. Geçici v23 SQLite kopyasında [kurtarma yordamı](../../infra/release/recover.py) kesin ret ve iptal engelini kapalı tuttu, gönderilmemiş içeriği sildi, yalnız belirsiz işin korunan anahtarını bıraktı |
| Ürünün çalışma ağından DNS, mTLS, keşif ve panel | Bekliyor · Altyapı ve HodeConnect. Yerel mTLS denendi. Özel eş, güven paketi, rota, DNS, izin ve panel tutanağı gerekli |
| Kimlik yenileme, iptal, durdurma ve geri dönüş | Kısmi · 27 Aralık · Kimlik ve Yayın. Yerel ret, yeniden başlatma, durdurma, şema ve paket geri dönüşü geçti. Gerçek kimlik değişimi, iptal ve geri okuma bekliyor |
| Sağlayıcı, izin, geri bildirim ve kurtarma kabulü | Bekliyor · Platform ve Gizlilik. Aboneler için tek tıkla ayrılma başlıkları, sağlayıcı kabul kimliği ve UTC zamanı ile bağımsız geri bildirim gerekli. 25 abone metni yalnız önizleme |
| Kaybolan ölçüm ve bağımsız bildirim yolunun geri dönüşü | Kısmi · 27 Aralık · Operasyon. Kural ve uygulama sinyalleri yerel olarak sınandı. Gerçek alarm yönlendirmesi, kayıp ölçüm ve yedek kanal tatbikatı bekliyor |
| Kontrollü ilk akış | Kapalı · Ürün sahibi. Alıcı grubu, onaylı maliyet, izleme aralığı, açılış zamanı, geri alma sorumlusu ve ikinci kanal henüz belirlenmedi |

## Çalıştırılan kontroller

Tüm sonuçlar 27 Aralık 2026 UTC tarihlidir. UptimeFinch Node 22.23.1. Yerel gönderim denemeleri işlem başına tek sentetik adrese yapıldı. Oturum testinde tüm ürün yolu, diğer 30 örnekte gerçek istemci ile servis arası ve alıcı çıktısı sınandı. İş kararları ayrıca portal testlerinde sınandı.

| Komut veya yöntem | Gözlem |
| --- | --- |
| `npm run check:hodeconnect -- ../HodeConnect` | 31 teslim ve olumsuz sözleşme kontrolleri geçti. Önkoşullar yerel Docker PostgreSQL 18 görüntüsü, OpenSSL, pnpm ve dolu çevrimdışı paket deposu |
| HodeConnect geçici kopyasında `pnpm test:integration` | 7/7 geçti. İlk denemede yerel sistem Python sürümü uygun değildi. Bağımlılık bağlantıları çevrimdışı kilit dosyasından düzeltildi ve prova ayrı kopyada Python 3.15 ile tamamlandı. HodeConnect kaynak ağacı temiz |
| `npm run mail:templates` ve yerel Chromium ile axe | 26 işlem önizlemesi ve 25 abone metni. 320 ve 1024 pikselde yatay taşma veya otomatik ihlal yok. Gerçek posta istemcilerinin görüntüsü henüz doğrulanmadı |
| `npm run check` | Tip denetimi, lint ve 862/862 test geçti. Test süresi 24,5 saniye |
| `npm run coverage` | 862/862 geçti. Eşlenen 66.783 uygulama satırının 63.824’ü (%95,57), `src/release/hodeconnect` satırlarının %96,13’ü çalıştı. İki depolu komut ayrıca çalıştırıldı |
| `npm run check:ui`, `npm run check:customer`, `npm run check:release` | Geçti. İki dil, üç paket, dar ve geniş ekran. 18 statik sayfa, yüzde 100 ve 200 metin, 173 erişilebilirlik taraması. İletişim, e-posta ve ikinci faktör, gelen kutusu ve oturum kapatma |
| `npm run test:month` | 43.200 dakika, kayıp, örtüşme, kapsama ve geç veri denetimi geçti |
| `promtool test rules alerts.test.yml` | Prometheus 3.0.1 ile yerel kural paketi geçti |
| `npm run build:production` ve `bash infra/release/verify.sh production` | `5865133` paketi geçti. Özel kurulum, yalıtım, kesintili kurtarma, karantina, sürüm uyuşmazlığı ve geri dönüş kontrolleri |
| `npm run build:shared` ve `bash infra/release/verify.sh shared` | `5865133` paketi geçti. Boş kurulum, bakım kilidi ve kontrol noktası denetimi |

Yazılı yapılandırma örneği uygulamanın doğrulayıcısından geçti. 13 işlem satırının her birinde iki dil bulundu. Kurulum rehberindeki 18 platform parmak izi, v6–v23 arasındaki sıralı geçişlerden yeniden hesaplanan değerlerle eşleşti.

**Sonraki adım.** Platform ve Altyapı ekipleri her ortam için ayrı erişim kaydını ve yetkileri sağlamalı. [Teslim formundaki doğrulama ve geri dönüş adımlarını](../integrations/hodeconnect.md#qualification-and-reversal) özel ortamda yetki verildiğinde çalıştırın. Eksik engel, birden çok kabul, yetki sapması veya kayıp kanıt varsa kapsamı durdurun. Eski sözleşmeye istek göndermeyin. Sağlayıcı ve gerçek trafik gözlemi olmadan F06-02 veya F06-06 kapanmaz.
