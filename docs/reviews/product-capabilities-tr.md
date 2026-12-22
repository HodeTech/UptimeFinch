# UptimeFinch hangi özellikleri sunuyor?

**22 Aralık 2026 · Master `d42c9f1` · [PR #3 ve doğrulama sonuçları](../evidence/pr-3-remediation.md#merge-and-verification)**

[Faz 01’in beş geliştirme işi](../roadmap/phase01-subscriptions-and-notifications.md) tamamlandı. Sayfaya veya belirli hizmetlere abone olma, doğrulama, tercih yönetimi, çıkış ve silme istekleri beş dilde kullanılabiliyor. İki müşterili provada yazıcı durduğunda da abonelikten çıkış ve doğru durum sayfasına dönüş çalıştı. Prova yalnızca sentetik adresler ve yerel test sunucusuyla yapıldı.

[22 Aralık kararı](owner.md#email-delivery--22-december-2026) uyarınca gerçek abone gönderimleri kapalı. Resend kullanan mevcut hesap ve işletim e-postalarının taşınması ve abone gönderimleri [HodeMail](../integrations/hodemail.md) hazır olduğunda, ayrı onayla ele alınacak.

Davetli ekipler UptimeFinch pilotunda kendi alan adlarında beş dilde hizmet duyurusu yayımlayabiliyor. Bir kesintiyi otomatik tespit etme, ilgili abonelere bildirme ve sonrasında ölçülmüş hizmet geçmişi gösterme zinciri henüz tamamlanmadı. Ücretli, kendi kendine satın alınabilir bir hizmet olarak genel satışa hazır değil.

Tablolar [Master’daki site](../../website/release.mjs), [yayın paketi](../../scripts/package-release.mjs) ve [tarayıcı kontrolleri](../../scripts/check-release.ts) temelinde hazırlandı. Özel CX33 kurulumunun son kayıtlı sürümü `87787ee`. PR #3 birleştirildiğinde dağıtım yapılmadı. Tablolardaki yetenekler canlı müşteri ortamında ayrıca doğrulanmalı.

## Fiyat ekranında bugün gösterilebilecekler

| Tek platform alan adı için kapasite | Launch | Team | Scale |
| --- | ---: | ---: | ---: |
| Tahmini aylık ücret, vergi hariç | 19 USD | 59 USD | 199 USD’den başlayan |
| Herkese açık durum sayfası | 1 | 3 | 10 |
| Doğrulanmış alt alan adı, her sayfaya bir adres | 1 | 3 | 10 |
| Sayfa başına hizmet | 15 | 35 | 50 |
| Sahip dahil toplam ekip üyesi | 3 | 10 | 25 |
| Seçilebilir ziyaretçi dili | 5 | 5 | 5 |
| İlk sayfanın iki onayı tamamlanınca başlayan deneme | 15 gün | 15 gün | 15 gün |

Aynı platform alan adındaki tüm sayfalar paketi, ekip sınırını ve süreyi paylaşır. Yeni sayfa açmak denemeyi yenilemez. Adres işletmeci tarafından kabul edilmeli ve DNS doğrulamasını geçmelidir. Örneğin iki ayrı adres için iki sayfa gerekir. Sahibi dahil dört kişilik bir ekip tek sayfa için bile en az Team paketine ihtiyaç duyar.

**Hangi paket?** hesaplayıcısı sayfa sayısı, toplam ekip ve tek sayfadaki en yüksek hizmet sayısıyla en küçük uygun paketi bulur. Scale sınırı aşılırsa özel teklife yönlendirir. **Paketleri karşılaştır** tablosu aynı değerleri ve ortak özellikleri yan yana gösterir. Davet talebi iletişim formunu açar. Davetli kullanıcı seçtiği paketle giriş yapabilir. Fiyatlar teklif niteliğindedir.

[Site fiyatları](../../website/offers.mjs) · [Paket hesaplayıcı](../../website/pricing.mjs) · [Uygulama sınırları](../../src/domain/plans.ts) · [Sayfa ve ekip yönetimi](../../src/release/workspaces.ts)

## Referans görseldeki diğer satırlar

Önceki ticari önerinin güncel karşılığı [paket tablosunda](../../website/offers.mjs) yer alıyor. Aşağıdaki sayıların bir bölümü yapılandırmada tanımlı. Müşterinin kullanabildiği kapasiteyi yalnızca çalışan akış ve uygulanmış sınır birlikte olduğunda tanıtmalıyız.

| Önerilen özellik | Launch | Team | Scale | Yayın paketindeki durum |
| --- | --- | --- | --- | --- |
| Doğrulanmış ziyaretçi aboneliği | 250 | 2.000 | 10.000 | Yerel pakette sayfa veya hizmet seçimi, doğrulama, tercih yönetimi ve çıkış çalışıyor. |
| Aylık abone e-postası | 1.500 | 10.000 | 60.000 | Yerel pakette doğrulama ve bildirim kabulü bir kez sayılıyor. Hesap ve başvuru e-postaları hariç. |
| Otomatik HTTP kontrol hedefi | 3 | 8 | 25 | Yok. DNS sahiplik kontrolü hizmet sağlığı ölçmez. |
| Toplu ölçüm serisi | 5 | 15 | 40 | Yok. Müşteri ölçümleri için canlı veri alımı ve gösterimi bağlı değil. |
| Günlük ölçüm geçmişi | 90 gün | 90 gün | 90 gün | Yok. Ziyaretçinin gördüğü şerit elle yayımlanmış kayıtlardan oluşur. |
| Olay arşivi | 90 gün | 365 güne kadar | 365 güne kadar | Kısmi. Son 30 duyuruya ek olarak her hizmetin son durum kaydı gösterilir. Eksiksiz dönem arşivi taahhüdü yok. |
| Markalama | Logo ve renk | Ortak tema ve rozeti kaldırma | Sayfaya özel marka | Kısmi. Sayfa başlığı ve dört vurgu rengi var. Logo yükleme, rozet kaldırma ve marka kütüphanesi yok. |
| Olay yayını | Duyuru ve düzeltme | Şablon ve onay | Şablon ve onay | Tüm paketlerde elle duyuru ve düzeltme var. Şablon yok. İki yönetici onayı kurulum içindir. |
| Kurulum desteği | Kendi kurulumu | Rehberli kurulum | Taşıma desteği | Sihirbaz, JSON ve rehber var. İnsan destekli geçiş hizmeti tanımlı değil. |
| Destek seviyesi | Mesai saatleri | Öncelikli | Sözleşmeli | Talepler işlenebilir. Pakete bağlı yanıt süresi ve destek taahhüdü yok. |

[İki müşterili provada](../evidence/phase01-subscriptions.md) yalnızca Web hizmetine abone olan ziyaretçiye, sadece API’yi etkileyen duyuru gönderilmedi. Gerçek alıcılara bildirim gönderimi, bağımsız yedek duyuru sayfası ve ileri tarihli bakım otomasyonu henüz devrede değil. Müşteri özel sayfası, kurumsal tek oturum açma ve denetim kaydı dışa aktarımı sözleşmeyle satılabilir durumda değil.

## Müşteri yolculuğu ve sınırlar

| Alan | Bugün yapılabilenler | Gereken ek işler |
| --- | --- | --- |
| [Site ve iletişim](../../src/release/contact.ts) | Türkçe ve İngilizce tanıtım, örnek durum akışı, fiyatlar, aranabilir SSS, marka kiti ve dosyasız form. Gönderim sınırları ve konuya göre satış, entegrasyon veya desteğe yönlendirme var. | Gerçek alıcı ve e-posta sağlayıcısıyla teslimat kanıtı. Formu göndermek hesap açmaz. |
| [Müşteri girişi](../../src/release/access.ts) | Davetli hesap, e-posta kodu, ilk kayıtta doğrulayıcı QR kodu ve sonraki girişlerde tek kullanımlık kod. Seçilen paket kurulum yolculuğunda korunur. | Müşterinin ve platformun önceden işletmeci tarafından tanımlanması gerekiyor. Açık kayıt yok. Yönetici tek başına panelden yeni bir müşteri tanımlayamıyor. |
| [Kurulum ve inceleme](../../src/release/setup.ts) | Adım adım kurulum veya doğrulanan JSON, önizleme, düzeltme, yeniden başvuru, TXT ve CNAME kontrolü, on dakika içinde iki farklı yetkilinin aynı sürümü onaylaması. | Gerçek alan adı, HTTPS ve yayın iznini işletmeci hazırlamalı. JSON sayfa ayarlarını taşır. Uygulama telemetrisini bağlamaz. |
| [Yönetim Paneli](../../src/release/workspaces.ts) | Rehber, sayfa ve ekip yönetimi. Sahip, yayıncı ve görüntüleyici erişimi. Kayıtlı hesaba rol atama. Hizmet bazlı olay, bakım, çözüm, genel duyuru ve düzeltme. | Otomatik kullanıcı daveti, tam yayın onay süreci ve zamanlanmış bakım başlangıç/bitiş işlemleri eksik. |
| [Ziyaretçi sayfası](../../src/release/public.ts) | EN, TR, DE, FR, ES arasından müşteri seçim yapar. Varsayılan dil seçilenlerden biridir. Yeni yayında tüm seçili dillerin metni gerekir. Eşzamanlı olaylar, diğer etkilenen hizmetler, tarih ve duyuru bağlantıları JavaScript olmadan okunur. | Çeviriyi müşteri sağlar. Son yayın tarihiyle biten 30 günlük şeritte boş bir gün ölçüm veya kesintisiz çalışma kanıtı sayılmaz. Abonelik ve tercih yönetimi yerel pakette doğrulandı. Canlı abone gönderimi kapalı. Herkese açık JSON akışı henüz yok. |
| [Admin Portalı](../../src/release/navigation.ts) | Yetkiye göre başvurular, platformlar, kalan deneme süresi, bitiş ve DNS durumu, kampanyalar, sistem sağlığı. İletişim kutusunda sorumlu, geçen süre, işlem geçmişi, bekletme, kapatma ve yeniden açma. | Çalışan için ayrı cihaz sertifikası ve ön kayıtlı doğrulayıcı gerekir. Normal girişte QR üretilmez. Tam müşteri hesabı yaşam döngüsü, finans ve müşteriyle karşılıklı destek yazışması eksik. |
| [Deneme ve kampanyalar](../../src/release/promotions.ts) | Aynı alan adı veya doğrulanmış müşteri ve platform ikilisi için ikinci deneme engellenir. E-posta, tarih, toplam kullanım, farklı hesap ve hesap başına limitler var. Ek gün hakkı veya ilk aya özel indirim kaydı oluşturulabilir. | Kimlik eşleştirmesini işletmeci doğrular. Platform başına bir kampanya uygulanır. Ek gün hizmet süresini uzatır. Serbest deneme düzenleme, otomatik tahsilat, yenileme, fatura, iade, başarısız ödeme takibi ve kalıcı ücretsiz Scale hakkı yok. |
| [İşletim](../runbooks/cx33-production.md) | Platform veritabanı için tek SQLite yazıcısı, ayrı okuma süreci, bağımsız abonelikten çıkış ve silme hizmeti, yayın kopyaları, günlükler, metrikler, tanılama, yedekleme ve geri dönüş araçları var. | Tek sunucu kaybına karşı bağımsız hizmet sürekliliği, dış izleme ve gerçek ortamda yedekten dönüş kanıtı gerekiyor. |

## Ürün kararı ve öncelikler

Güncel iş sırası, kabul ölçütleri ve bağımlılıklar [altı fazlı planda](../roadmap/current.md) izlenir. Buradaki dört başlık ürün ihtiyaçlarını gruplar.

**Sıradaki iş [F02-01 · Ölçüm kaynaklarını kaydetme ve onaylama](../roadmap/phase02-monitoring-history-and-api.md#f02-01--register-and-approve-sources).** Kurulum sihirbazı ve JSON içe aktarma aynı kuralları kullanacak. Müşteri, dış istek gönderilmeden hangi hizmetlerin etkilendiğini ve kotasının nasıl değişeceğini görebilecek.

1. **Abonelik ve bildirimler.** Pakette [abonelik onayı](../../src/release/subscribers/consent.ts), [gönderim ve kota takibi](../../src/release/subscribers/ledger.ts) ile bağımsız çıkış tamamlandı. Gerçek teslimat, sağlayıcı geri bildirimleri ve gizlilik kabulü bekliyor.
2. **Ölçüm, arşiv ve süreklilik.** Dış kontrolleri, toplu ölçümü, verisiz aralıkları, 90 günlük görünümü, paket bazlı arşivi, bakım takvimini ve bağımsız yedek yayını önce sentetik verilerle doğrula. Canlı ölçüm için ayrıca onay al. [Ölçüm](../../src/services/evaluator.ts), [geçmiş](../../src/services/history.ts) ve [yedek duyuru](../../src/services/bulletin.ts) kodu bugünkü pakete dahil değil.
3. **Ticari paket farkları.** Logo ve tema yönetimi, Team ve Scale için şablonlar ve yayın onayı, destek koşulları ve taşıma süreçlerini tamamla. Paket düşürme ve sınır aşımını da doğrula.
4. **Satış ve işletim kabulü.** Müşteri açılışını, yetkilendirmeyi, [ödeme akışını](../../src/journey/billing.ts), ücretsiz şirket içi hakları ve kesinti sonrası kurtarmayı gerçek sağlayıcılarla kanıtla. Relavium ve LearnStack için alan adı ve bildirim teslimini ayrı ayrı doğrula.

[Önceki ticari hedefler](../product/commercialization.md) · [Açık kabul işleri](../roadmap/current.md#acceptance-register) · [İlk sunucu kararı](../decisions/14-cx33-release.md) · [İki inceleme turu ve yerel kanıtlar](../evidence/master-release.md)
