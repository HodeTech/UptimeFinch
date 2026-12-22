# UptimeFinch hangi özellikleri sunuyor?

**22 Aralık 2026 · Master `3352ff8` · [PR #4 ve doğrulama sonuçları](../evidence/pr-4-remediation.md#merge-and-verification).** Faz 02’nin altı geliştirme işi Master dalına alındı. Ekipler iki bölgeden gelen ölçümleri, veri boşluklarını ve özel inceleme kayıtlarını görebiliyor. Ziyaretçiler hizmete ve tarihe göre geçmişi inceleyebiliyor. [Durum API’si ve güncelleme akışı](../reference/public-updates.md) sentetik verilerle sınandı. Canlı ölçüm, dış istemci kabulü ve sunucuya kurulum bekliyor.

## Faz 03 · Development dalında yerel olarak doğrulanan özellikler

[Beş iş iki adımda tamamlandı](../evidence/phase03-publishing.md). [PR #5](https://github.com/HodeTech/UptimeFinch/pull/5) incelemesi sürüyor. Aşağıdaki özellikler henüz Master’a veya özel kuruluma geçmedi.

- Sayfa sahibi, logo ve renklerle birlikte hizmet gruplarını ve sırasını mobil ve masaüstünde önizleyebilir. Önceki görünüme dönebilir. Team aynı platformda ortak tema, Scale ayrıca sayfa bazlı görünüm sunar.
- Ziyaretçi etkin diller arasında geçiş yapabilir. Ekibin eksik çevirileri tamamlaması gerekir. Dili kaldırılan abonenin yeni dil seçimi beklenir.
- Birden fazla hizmeti etkileyen olay, düzeltme ve yeniden açılma sonrasında aynı bağlantıdan izlenebilir. Bildirilen etki, ölçülen süreyi değiştirmez.
- Launch’ta yazar önizlemeden sonra metni gönderir. Yayın yetkisi varsa kendisi de yayımlayabilir. Team ve Scale’de şablon kullanılabilir. Onay ve yayın için yazardan farklı bir yayıncı gerekir. Gönderim kararı, onaylanan metne ve alıcı kapsamına bağlıdır.
- Planlı bakım ayrı görünür. Bitiş saati geldiğinde ekip sonucu doğrular. Gecikmiş bir başlangıç bildirimi gönderilmez. [Gerçek e-posta çalışmaları](../integrations/hodemail.md) beklemede.

## Faz 02 · Master paketinde doğrulanan özellikler

| Alan | Sentetik verilerle doğrulanan kapsam |
| --- | --- |
| Ölçüm | İki bölgeden sentetik HTTP sonuçları ve toplu trafik ölçümleri. Canlı hedeflere istek gönderilmiyor. |
| İnceleme | Görevli ekibe özel kayıtlar, bağlantılı vakalar ve iki kişinin onayı. Otomatik müşteri bildirimi kapalı. |
| Geçmiş | 90 günlük ölçüm, hizmet ve tarih süzgeçleri, eksik dakika sayısı ve kaldırılmış hizmet açıklaması. Son 30 duyurudan bağımsız olarak arşivde en fazla 512 kayıt. |
| API | Tüm paketlerde `/v1/status` için İngilizce ve Türkçe içerik birlikte hazır olmalı. Team ve Scale paketlerinde `/v1/updates` etkin ziyaretçi dillerinde çalışır. |

PR’daki paket doğrulaması, SonarCloud kalite kontrolü ve birleştirilen sürümün yerel testleri geçti. [Master doğrulaması](../evidence/pr-4-remediation.md#merge-and-verification) ikinci denemede geçti ve paket üretildi. Ayrı SonarCloud kontrolü iptal edildi. P1-UAT için başarılı bir Master analizi, PR kapsam aktarımının doğrulanması, bulguların değerlendirilmesi ve ürün sahibinin kabul testi gerekiyor.

## Master ve özel kurulum

**Faz 01 · [PR #3 ile eklenen abonelikler](../evidence/pr-3-remediation.md#merge-and-verification) · `d42c9f1`**

[Faz 01’in beş geliştirme işi](../roadmap/phase01-subscriptions-and-notifications.md) tamamlandı. Sayfaya veya belirli hizmetlere abone olma, doğrulama, tercih yönetimi, çıkış ve silme istekleri beş dilde kullanılabiliyor. İki müşterili provada yazıcı durduğunda da abonelikten çıkış ve doğru durum sayfasına dönüş çalıştı. Prova yalnızca sentetik adresler ve yerel test sunucusuyla yapıldı.

[22 Aralık kararı](owner.md#email-delivery--22-december-2026) uyarınca gerçek abone gönderimleri kapalı. Resend kullanan mevcut hesap ve işletim e-postalarının taşınması ve abone gönderimleri [HodeMail](../integrations/hodemail.md) hazır olduğunda, ayrı onayla ele alınacak.

Davetli ekipler UptimeFinch pilotunda kendi alan adlarında beş dilde hizmet duyurusu yayımlayabiliyor. Bir kesintiyi otomatik tespit etme, ilgili abonelere bildirme ve sonrasında ölçülmüş hizmet geçmişi gösterme zinciri henüz tamamlanmadı. Ücretli, kendi kendine satın alınabilir bir hizmet olarak genel satışa hazır değil.

Tablolar [Master’daki site](../../website/release.mjs), [yayın paketi](../../scripts/package-release.mjs) ve [tarayıcı kontrolleri](../../scripts/check-release.ts) temelinde hazırlandı. Özel CX33 kurulumunun son kayıtlı sürümü `87787ee`. PR #3 ve PR #4 birleştirildiğinde GitHub dağıtım adımını atladı. Tablolardaki yetenekler canlı müşteri ortamında ayrıca doğrulanmalı.

## Master · Fiyat ekranında bugün gösterilebilecekler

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

## Master · Referans görseldeki diğer satırlar

Önceki ticari önerinin güncel karşılığı [paket tablosunda](../../website/offers.mjs) yer alıyor. Aşağıdaki sayıların bir bölümü yapılandırmada tanımlı. Müşterinin kullanabildiği kapasiteyi yalnızca çalışan akış ve uygulanmış sınır birlikte olduğunda tanıtmalıyız.

| Önerilen özellik | Launch | Team | Scale | Yayın paketindeki durum |
| --- | --- | --- | --- | --- |
| Doğrulanmış ziyaretçi aboneliği | 250 | 2.000 | 10.000 | Yerel pakette sayfa veya hizmet seçimi, doğrulama, tercih yönetimi ve çıkış çalışıyor. |
| Aylık abone e-postası | 1.500 | 10.000 | 60.000 | Yerel pakette doğrulama ve bildirim kabulü bir kez sayılıyor. Hesap ve başvuru e-postaları hariç. |
| Otomatik HTTP kontrol hedefi | 3 | 8 | 25 | Kayıt, hedef sınırı ve iki bölgeden kontrol akışı yerelde doğrulandı. Canlı kontroller kapalı. |
| Toplu ölçüm serisi | 5 | 15 | 40 | Kaynak onayı, kimliği doğrulanmış veri alımı ve dakika hesabı yerelde doğrulandı. Dış veri kaynağı kabulü bekliyor. |
| Günlük ölçüm geçmişi | 90 gün | 90 gün | 90 gün | Hizmet ve tarih filtreleriyle ölçüm geçmişi ve eksik dakikalar gösteriliyor. Herkese açık çalışma süresi yüzdeleri ayrı onay gerektiriyor. |
| Olay arşivi | 90 gün | 365 güne kadar | 365 güne kadar | Varsayılan süre 90 gün. Arşivde en fazla 512 kayıt yer alır. Team ve Scale için 365 güne uzatma, onaylı saklama kuralıyla yerel provada sınandı. |
| Markalama | Logo ve renk | Ortak tema ve rozeti kaldırma | Sayfaya özel marka | Master’da başlık ve dört vurgu rengi var. [Faz 03](../evidence/phase03-publishing.md) geliştirme dalında logo yükleme, ortak tema, rozet denetimi ve sayfaya özel marka seçeneklerini ekledi. |
| Olay yayını | Duyuru ve düzeltme | Şablon ve onay | Şablon ve onay | Tüm paketlerde elle duyuru ve düzeltme var. Şablon yok. İki yönetici onayı kurulum içindir. |
| Kurulum desteği | Kendi kurulumu | Rehberli kurulum | Taşıma desteği | Sihirbaz, JSON ve rehber var. İnsan destekli geçiş hizmeti tanımlı değil. |
| Destek seviyesi | Mesai saatleri | Öncelikli | Sözleşmeli | Talepler işlenebilir. Pakete bağlı yanıt süresi ve destek taahhüdü yok. |

[İki müşterili provada](../evidence/phase01-subscriptions.md) yalnızca Web hizmetine abone olan ziyaretçiye, sadece API’yi etkileyen duyuru gönderilmedi. Gerçek alıcılara bildirim gönderimi, bağımsız yedek duyuru sayfası ve ileri tarihli bakım otomasyonu henüz devrede değil. Müşteri özel sayfası, kurumsal tek oturum açma ve denetim kaydı dışa aktarımı sözleşmeyle satılabilir durumda değil.

## Master · Müşteri yolculuğu ve sınırlar

| Alan | Bugün yapılabilenler | Gereken ek işler |
| --- | --- | --- |
| [Site ve iletişim](../../src/release/contact.ts) | Türkçe ve İngilizce tanıtım, örnek durum akışı, fiyatlar, aranabilir SSS, marka kiti ve dosyasız form. Gönderim sınırları ve konuya göre satış, entegrasyon veya desteğe yönlendirme var. | Gerçek alıcı ve e-posta sağlayıcısıyla teslimat kanıtı. Formu göndermek hesap açmaz. |
| [Müşteri girişi](../../src/release/access.ts) | Davetli hesap, e-posta kodu, ilk kayıtta doğrulayıcı QR kodu ve sonraki girişlerde tek kullanımlık kod. Seçilen paket kurulum yolculuğunda korunur. | Müşterinin ve platformun önceden işletmeci tarafından tanımlanması gerekiyor. Açık kayıt yok. Yönetici tek başına panelden yeni bir müşteri tanımlayamıyor. |
| [Kurulum ve inceleme](../../src/release/setup.ts) | Adım adım kurulum veya doğrulanan JSON, önizleme, düzeltme, yeniden başvuru, TXT ve CNAME kontrolü, on dakika içinde iki farklı yetkilinin aynı sürümü onaylaması. | Gerçek alan adı, HTTPS ve yayın iznini işletmeci hazırlamalı. JSON sayfa ayarlarını taşır. Uygulama telemetrisini bağlamaz. |
| [Yönetim Paneli](../../src/release/workspaces.ts) | Rehber, sayfa ve ekip yönetimi. Sahip, yayıncı ve görüntüleyici erişimi. Kayıtlı hesaba rol atama. Hizmet bazlı olay, bakım, çözüm, genel duyuru ve düzeltme. | Otomatik kullanıcı daveti, tam yayın onay süreci ve zamanlanmış bakım başlangıç/bitiş işlemleri eksik. |
| [Ölçüm ve inceleme](../evidence/phase02-monitoring.md) | Kaynak önizleme, bağımsız onay, ölçüm geçmişi ve görevli ekibe özel inceleme kayıtları. Süre uzatıldığında bekleyen geçerli ölçümler işlenir. Sözleşme dışındaki dakikalar için alarm üretilmez. | Canlı gözlem noktaları, dış veri kaynağı doğrulaması ve gerçek görevli ekiple prova bekliyor. |
| [Ziyaretçi sayfası](../../src/release/public.ts) | EN, TR, DE, FR, ES arasından müşteri seçim yapar. Varsayılan dil seçilenlerden biridir. Yeni yayında tüm seçili dillerin metni gerekir. Eşzamanlı olaylar, diğer etkilenen hizmetler, tarih ve duyuru bağlantıları JavaScript olmadan okunur. | Çeviriyi müşteri sağlar. Son yayın tarihiyle biten 30 günlük şeritte boş bir gün ölçüm veya kesintisiz çalışma kanıtı sayılmaz. Abonelik ve tercih yönetimi yerel pakette doğrulandı. Canlı abone gönderimi kapalı. JSON güncelleme akışı için dış istemciyle doğrulama bekliyor. |
| [Admin Portalı](../../src/release/navigation.ts) | Yetkiye göre başvurular, platformlar, kalan deneme süresi, bitiş ve DNS durumu, kampanyalar, sistem sağlığı. İletişim kutusunda sorumlu, geçen süre, işlem geçmişi, bekletme, kapatma ve yeniden açma. | Çalışan için ayrı cihaz sertifikası ve ön kayıtlı doğrulayıcı gerekir. Normal girişte QR üretilmez. Tam müşteri hesabı yaşam döngüsü, finans ve müşteriyle karşılıklı destek yazışması eksik. |
| [Deneme ve kampanyalar](../../src/release/promotions.ts) | Aynı alan adı veya doğrulanmış müşteri ve platform ikilisi için ikinci deneme engellenir. E-posta, tarih, toplam kullanım, farklı hesap ve hesap başına limitler var. Ek gün hakkı veya ilk aya özel indirim kaydı oluşturulabilir. | Kimlik eşleştirmesini işletmeci doğrular. Platform başına bir kampanya uygulanır. Ek gün hizmet süresini uzatır. Serbest deneme düzenleme, otomatik tahsilat, yenileme, fatura, iade, başarısız ödeme takibi ve kalıcı ücretsiz Scale hakkı yok. |
| [İşletim](../runbooks/cx33-production.md) | Platform veritabanı için tek SQLite yazıcısı, ayrı okuma süreci, bağımsız abonelikten çıkış ve silme hizmeti, yayın kopyaları, günlükler, metrikler, tanılama, yedekleme ve geri dönüş araçları var. | Tek sunucu kaybına karşı bağımsız hizmet sürekliliği, dış izleme ve gerçek ortamda yedekten dönüş kanıtı gerekiyor. |

## Ürün kararı ve öncelikler

Güncel iş sırası, kabul ölçütleri ve bağımlılıklar [altı fazlı planda](../roadmap/current.md) izlenir. Buradaki dört başlık ürün ihtiyaçlarını gruplar.

**Sıradaki geliştirme [F04-01 · Müşteri ve çalışan kimliklerini ayırma](../roadmap/phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity).** Hesap taşıma, oturum ayrımı ve erişimi geri kazanma ilk doğrulama konuları.

1. **Abonelik ve bildirimler.** Pakette [abonelik onayı](../../src/release/subscribers/consent.ts), [gönderim ve kota takibi](../../src/release/subscribers/ledger.ts) ile bağımsız çıkış tamamlandı. Gerçek teslimat, sağlayıcı geri bildirimleri ve gizlilik kabulü bekliyor.
2. **Ölçüm, arşiv ve süreklilik.** Faz 02 paketinde 90 günlük ölçüm görünümü ile paket bazlı duyuru arşivi doğrulandı. Team ve Scale için 365 gün yalnızca kapsamı onaylı saklama kuralıyla mümkün. Canlı ölçüm, planlı bakım takvimi ve bağımsız yedek yayın için ilgili fazların kabul koşulları sürüyor.
3. **Ticari paket farkları.** Faz 03’teki marka ve yayın yetkilerini destek, taşıma ve ticari paket değişiklikleriyle birlikte doğrula.
4. **Satış ve işletim kabulü.** Müşteri açılışını, yetkilendirmeyi, [ödeme akışını](../../src/journey/billing.ts), ücretsiz şirket içi hakları ve kesinti sonrası kurtarmayı gerçek sağlayıcılarla kanıtla. Relavium ve LearnStack için alan adı ve bildirim teslimini ayrı ayrı doğrula.

[Önceki ticari hedefler](../product/commercialization.md) · [Açık kabul işleri](../roadmap/current.md#acceptance-register) · [İlk sunucu kararı](../decisions/14-cx33-release.md) · [İki inceleme turu ve yerel kanıtlar](../evidence/master-release.md)
