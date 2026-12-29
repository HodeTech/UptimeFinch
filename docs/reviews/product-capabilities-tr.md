# UptimeFinch hangi özellikleri sunuyor?

**28 Aralık 2026 · İstanbul · Master `9b3ad52` · [PR #9 ve doğrulama sonuçları](../evidence/pr-9-remediation.md#merge-and-verification).** İlk beş faz ile Faz 06’nın yerel hazırlıkları ve takip çalışmaları Master’a alındı. [Yol haritasındaki](../roadmap/current.md#delivery-phases) 40 sonucun 29’u tamamlandı (%72,5). Kalan 11 madde gerçek ortam kanıtı ve sorumlu onayı gerektiriyor. Master doğrulaması ikinci denemede geçti. GitHub’ın ürettiği pilot paket ile yerel paket birebir eşleşti. PR #9 sunucuya dağıtılmadı. Mevcut kurulumun hangi sürümü çalıştırdığı ayrıca doğrulanmalı.

**29 Aralık 2026 · Yerel geliştirme sürümü.** Web sitesi ile müşteri ve admin panellerinde “Sadece bende mi?” görünümü kullanılıyor. Sayfa sahibi [dört durum sayfası temasından](../guides/customer-workspace-tr.md#marka-görünümünü-önizleyin-ve-uygulayın) birini seçebilir. [Okuyucu uyumluluğu](../evidence/appearance-themes.md) yerel olarak sınandı. Canlıya geçiş bekliyor.

**Devam eden iş · [F06-01](../roadmap/phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements).** 26 Aralık’ta paylaşımlı sunucunun bağlantı kimliği doğrulandı. [İlk ölçüm](../evidence/phase06-execution.md#external-evidence-and-next-actions) sistemdeki Python ile başladı. Kapasite kararı için doğrulanmış ölçüm aracıyla kesintisiz 72 saatlik kayıt gerekiyor. Ek maliyet oluşturmadan pilotun yalıtımını, bağımsız yedekten geri dönüş imkânını ve nöbet düzenini doğrulamak gerekiyor. Paylaşımlı pakette müşteri erişimi, canlı izleme ve e-posta gönderimi kapalı.

**[PR #9 ile tamamlanan işler](../evidence/pr-9-remediation.md#merge-and-verification).** HodeConnect REST v2, paket bazında başvuru kontrolü ve kapasite ölçümü eklendi. Okuyucunun bellek kullanımı sınırlandı. Ödenmemiş havale siparişleri için yedi günlük süre ve geri çekme akışı getirildi. Yerel provada metrik toplayıcı ayrı bir hesapla çalıştı. Geri yükleme aracı yedek envanterinin imzasını ve denetim kayıtlarının bütünlüğünü doğruladı.

**[Kalite ve kabul](../roadmap/current.md#acceptance-register).** PR’ın son sürümünde 959 uygulama testi ve 19 site testi geçti. Doğrulanan PR kapsam raporunda ölçülen satırların %95,74’ü çalıştırıldı. SonarCloud kalite kapısı hem PR hem Master için geçti. PR’da açık bulgu kalmadı. Master genelinde 501 kod bakım bulgusu var. Master iş akışında SonarCloud’a kapsam aktarımı atlandı. Aktarımı doğrulamak, bakım bulgularını değerlendirmek ve ürün sahibinin kullanıcı kabul testini tamamlamak gerekiyor.

## Başvuru ve havale onayı · 25 Aralık 2026 · Master

- **Başvurular** içinde bilgileri kontrol edip kaydettikten sonra **Ödeme ve başvuru** adımına geçin. İlk ay için kuponunuzu girip **Kuponu uygula** düğmesine basın. İndirimi ve toplamı kontrol edip başvuruyu gönderin.
- Kupon yoksa seçtiğiniz paketin aylık ücreti geçerlidir. Tutar sıfırsa başvurunuz doğrudan kurulum incelemesine gider. Kalan tutar için yalnızca havale veya SWIFT kullanılır. Banka bilgileri görünmüyorsa para göndermeyin.
- **Platform Yönetimi → Başvurular → Havale onayları** ekranında yalnızca yetkili finans görevlisi veya admin hesaba geçen tutarı doğrulayabilir. Teknik inceleme ve yayına açma ayrı işlemlerdir.
- Yerel sürümde ilk ay, özel çalışma alanı hazır olduğunda başlayan 15 günlük denemeyi izler. Otomatik yenileme yoktur. Özel Scale kullanım kodu onay sonrasında **Paket ve faturalama** ekranında kullanılır. [Yerel kontroller ve sınırlar](portal-experience.md#application-checkout-and-workforce-menus).

## Platform yönetimi · 25 Aralık 2026 · Master

- **Portföy** içinde platformu seçerek paketi, hizmetin ne zaman sona ereceğini, durum sayfalarını ve kullanımı birlikte görebilirsiniz. Kurulumu tamamlamadıysanız çalışma alanına, sayfa açıksa doğrudan yönetimine geçebilirsiniz.
- **Paket ve faturalama** içinde tahmini fiyatı ve kullanım sınırlarını inceleyebilirsiniz. Scale platform sahibi kuponun getireceği yeni bitiş tarihini görüp ayrıca onaylar. Bu Scale sponsorluğu için ödeme alınmaz ve otomatik yenileme yapılmaz.
- **İzleme** içinde sayfa seçerek hizmetlerin bağlantılarını ve varsa ölçüm sonuçlarını inceleyebilirsiniz. Kayıtlı kaynak sayısı bağlantının sağlıklı olduğunu göstermez.
- **Başvurular** taslağa dönme, istenen düzeltmeleri inceleme ve açılan sayfayı yönetme adımlarını başvurunun durumuna göre gösterir. Platform özetinden **Destek al** bağlantısını açtığınızda talebin hangi platformla ilgili olduğunu görebilirsiniz.
- **Özel sayfalar** bölümünde yetkili olduğunuz uygun Scale platformunu seçip test ortamının SAML bilgilerini incelemeye gönderebilirsiniz. Mevcut sayfanın değiştirilmesi onaylandığında eski erişim izinleri sona erer.
- **Veri aktarımı** bölümünde yayıncı geçmiş kayıtları yapıştırabilir veya JSON dosyasını açabilir. Dosya seçmek içeriği göndermez. Önizlemeden sonra ikinci bir yayıncı onay verir. Dışa aktarımı sayfa sahibi ister ve ayrı bir gizlilik sorumlusu onaylar.

[Yerel inceleme sonuçları](portal-experience.md#platform-management--25-december-2026) Master paketinin yalıtılmış ortamda denenmesine dayanır. Canlı kontroller ve e-posta gönderimi kapalıdır.

## Ekip yönetimi · 25 Aralık 2026 · Master

- Yönetim Paneli’nde **Ekip erişimi** bölümünden platformu seçin. Tek bir durum sayfası için Genel bakış bölümündeki **Ekip erişimi** bağlantısını kullanın. Yöneticiler üyeleri e-posta adresiyle arayabilir, sayfa ve role göre süzebilir. Üyeler kendi rollerini ve davetlerini görür.
- Yeni üyeden kendi hesabındaki **Hesap kodum** bölümünden kodunu paylaşmasını isteyin. **Üye davet et** ile kapsamı ve rolleri seçin. Mevcut üyede **Yönet → Rol ekle** yolunu izleyin. Tüm platformu seçerseniz yetkiler ileride açılacak sayfalarda da geçerli olur.
- **İstekler** bölümünden onayı takip edin. Onaydan sonra alıcı **Davetlerim** bölümünden kabul eder. İşlem e-postası kanalı açıksa onaydan sonra davet e-postası gönderilebilir. Kanal kapalıysa davet yalnızca panelden takip edilir. Tek sayfada yalnızca o sayfaya verilen roller kaldırılabilir. Platformdan gelen bir rol için **Tüm rolleri gör** bağlantısını kullanın.
- **Görevler** bölümünde eksik yönetici, kurtarma sorumlusu ve yayıncı görevlerini kontrol edin. Rol değiştirirken erişimin sürmesi için önce yeni rolün kabul edilmesini bekleyin. Son onayla kaldırma hemen uygulanır ve kişinin açık oturumları kapanır.

## Hizmet başvurusu ve dil yönetimi · 25 Aralık 2026 · Master

- Başvurular bölümünde sayfa bilgilerini girin. İlk hizmetin adını yazıp **Elle güncelleme** ile başlayabilirsiniz. Her yeni hizmet için izleme yöntemini ayrı seçin. Kurulumu daha sonra İzleme bölümünde değiştirebilirsiniz.
- Panel dili ile ziyaretçi dilleri ayrıdır. Ziyaretçiler için tek dil yeterlidir. Ek dil seçtiğinizde hizmet adını çevirebilir veya ana dildeki adı kullanabilirsiniz. Duyurular seçtiğiniz tüm dillerde hazırlanır.
- Önizlemeyi kontrol edip **Kaydet ve ödemeye geç** seçeneğine basın. Dördüncü adımda varsa kuponunuzu uygulayın, tutarı kontrol edip başvuruyu gönderin. Tutar sıfırsa kurulum incelemesi hemen başlar. Kalan tutar varsa havale veya SWIFT onayı beklenir. Başvuru kaydı, otomatik kontrol veya yayın başlatmaz. [Yerel doğrulama ve kapsam](portal-experience.md#service-applications-and-languages--25-december-2026)

## Hizmet izleme · 25 Aralık 2026 · Master

[Yerel doğrulama](../evidence/service-monitoring.md) · [İşletim rehberi](../runbooks/service-monitoring.md)

- Hesap doğrulamasından sonra hizmet başvurusunda veya davetli kurulumun son adımında her hizmet için yöntem seçebilirsiniz. Elle başlayabilir, sağlık kontrolü adresi ve beklenen yanıtı girebilir ya da trafik serisini ve bölgesini belirtebilirsiniz. Gerçek trafik sayıları için ürünün dakika bazında toplu veri göndermesi gerekir.
- Yönetim Paneli → İzleme → Bağlantılar üzerinden talebi düzenleyebilir veya geri çekebilirsiniz. Yetkili inceleyici düzeltme isteyebilir. Adres girmek kontrol başlatmaz. Hedefin doğrulanması, test ve bağımsız onay gerekir. Mevcut bağlantı yeni ayarlar etkinleşene kadar çalışmaya devam eder.
- Veri gelişiyle hizmet sağlığı ayrı gösterilir. Başarısız bir kontrol de veri sağlar. İki bölgeden erişim, son başarılı kontrollerin yanıt süreleri ve HTTPS sertifikasının bitiş tarihi özel panelde görünür. Bitişe 14 gün kaldığında yenileme uyarısı çıkar.
- Bugün, 7, 30 ve 90 günlük görünümler erişilebilirlik, veri kapsamı, kesinti, kısmi aksama ve ölçülemeyen süreyi ayırır. Trafik kaynağında başarılı ve hatalı istekler ile veri bütünlüğünü görebilirsiniz. Bir üründe hem giriş noktasını hem işlemleri takip etmek için iki ayrı hizmet tanımlayın.
- İlk başarısız dakikada kısmi aksama, art arda iki kesintide kesinti, ardından üç sağlıklı dakikada iyileşme gösterilir. Ölçüm yapılamayan süre bilinmiyor olarak görünür. Editoryal duyuru ve müşteri bildirimi kendiliğinden gönderilmez.
- Ziyaretçiler hizmet durumunu ve geçmişi görür. Günlük yüzdeler, ayrıca onaylanmış hizmetlerde yeterli veri varsa görünür. Ham trafik sayıları ve sertifika ayrıntıları özeldir.
- [Site ve portal incelemesi](portal-experience.md#monitoring-and-access--25-december-2026) kapsamında Türkçe ve İngilizce sayfalardan izleme yöntemlerine ve doğrudan ilgili yardım yanıtına ulaşabilirsiniz. Genel bakış, sayfa sahibine izleme taleplerini gösterir. Başvuruda seçilen paketin hizmet, HTTP/HTTPS ve trafik sınırları görünür.
- Paylaşımlı CX33 için canlı izleme açılmadı. Gerçek sonuçlar için iki bağımsız konum ve ilgili ürünün dakika bazında toplu trafik verisi sağlaması gerekir.

## Faz 05 · Master paketinde ücretsiz kullanım ve ticari işlemler

[Beş iş iki adımda ve dört inceleme turunda tamamlandı](../evidence/phase05-commerce.md#scope-and-reviews). 752 test, 18 statik sayfa kontrolü ve 125 otomatik erişilebilirlik taraması geçti. Master paketi doğrulandı. Dağıtım atlandı. Kupon ve hesap özeti akışları sentetik verilerle doğrulandı. Gerçek müşterilere kupon verilmedi. Ödeme sağlayıcısı bağlanmadı ve tahsilat açılmadı.

[Faz 05’in ilk kapsamı](../decisions/19-zero-charge-agreements.md) ücretsiz kullanım ve ticari kayıtlarla sınırlıydı. PR #8 ile [ilk ay indirimi ve havale onayı](../decisions/22-application-transfers.md) eklendi. Kartla ödeme kapalı.

- Finans yetkilisi Admin Portalı’nda **Paket ve faturalama** bölümünden onaylı Scale platformunu seçer. Bütçe referansını ve süreyi girerek tek kullanımlık bir kod oluşturur. Relavium ve LearnStack için ayrı kodlar, kullanım kayıtları ve bitiş tarihleri gerekir.
- Platform sahibi Yönetim Paneli’nde **Paket ve faturalama → Ücretsiz Scale erişimi** bölümünü açar. Kodu girer, alan adını, sıfır tutarı ve bitiş tarihini kontrol ederek onaylar. Sayfanın daha önce herkese açılmış olması gerekmez. Deneme başlangıcı değişmez. Ödeme planlanmaz ve süre kendiliğinden uzamaz.
- Kod yedi gün içinde kullanılmalı. Önizleme ve son giriş için üst sınır beş dakikadır. Finans yetkilisi kaybolan kodu iptal edip yenisini çıkarabilir. Mevcut hakkı uzatmak için yeni bir bütçe onayı ve kupon gerekir. Normal kampanyalardaki %100 indirim yalnızca ilk ayı kapsar.
- Faturalama yetkisi ayrıca verilen ekip üyesi fiyat tahminini onaylayabilir, hesap özetini indirebilir ve dönem sonu talebi iletebilir. Paket değişikliği yeni bir anlaşma gerektirir. İç maliyetler ve mutabakat kuyruğu yetkili finans ekibine özeldir. Mali hareketler simülasyonda denenir.

## Faz 04 · Master paketinde müşteri ve destek işlemleri

[Sekiz iş iki adımda ve dört inceleme turunda tamamlandı](../evidence/phase04-operations.md#scope-and-reviews). PR #6’daki 14 inceleme başlığı kapatıldı. 713 test geçti. Aşağıdaki akışlar yalnızca ayrı bir deneme ortamında sentetik verilerle doğrulandı. Master paketi doğrulandı, dağıtım atlandı. Özel kurulumda davet şartı sürüyor. PR’ın SonarCloud kalite kapısı geçti. PR #6’nın birleştiği sürümde Master analizi iptal edildi. PR’da bildirilen 135 bulgunun takibi [kabul kaydında](../roadmap/current.md#acceptance-register) sürüyor.

- Müşteri kendi başvurusunu oluşturabilir veya ekip yardımıyla başlayabilir. Onay ve özel çalışma alanına erişim tamamlandığında 360 saatlik deneme başlar. Herkese açık yayın ayrıca onaylanır.
- Ekip davetleri ve roller ayrı yönetilir. Scale ekip girişi ve özel sayfa okuyucusu farklı SAML akışları kullanır. Canlı kimlik sağlayıcısı ve kurumsal katılımcı kabulü bekliyor.
- Süre düzeltmesi iki yetkili gerektirir. Müşteri destek yazışmasını indirebilir. Ekip içi notlar bu dosyaya girmez.
- Geçmiş aktarımı ölçümleri değiştirmez. Geri alma, sonradan düzenlenen kayıtları korur. Kapatılan alanın eski bir yedekle açılması engellenir.

## Faz 03 · Master paketinde markalama, yayın ve planlı bakım

[Beş iş iki adımda tamamlandı](../evidence/phase03-publishing.md). [PR #5](https://github.com/HodeTech/UptimeFinch/pull/5) için 10 inceleme başlığı kapatıldı. Birleştirilen sürümde 599 yerel test ve 125 otomatik erişilebilirlik taraması geçti. Master paketi üretildi. Dağıtım adımı atlandı. PR’ın SonarCloud kontrolü geçti, Master için ayrı analiz iptal edildi. [Kullanıcı kabul testi](../roadmap/current.md#acceptance-register) ve sunucuda veri geçişi bekliyor.

- Sayfa sahibi, logo ve renklerle birlikte hizmet gruplarını ve sırasını mobil ve masaüstünde önizleyebilir. Önceki görünüme dönebilir. Team aynı platformda ortak tema, Scale ayrıca sayfa bazlı görünüm sunar.
- Ziyaretçi etkin diller arasında geçiş yapabilir. Ekibin eksik çevirileri tamamlaması gerekir. Dili kaldırılan abonenin yeni dil seçimi beklenir.
- Birden fazla hizmeti etkileyen olay, düzeltme ve yeniden açılma sonrasında aynı bağlantıdan izlenebilir. Bildirilen etki, ölçülen süreyi değiştirmez.
- Launch’ta yazar önizlemeden sonra metni gönderir. Yayın yetkisi varsa kendisi de yayımlayabilir. Team ve Scale’de şablon kullanılabilir. Onay ve yayın için yazardan farklı bir yayıncı gerekir. Gönderim kararı, onaylanan metne ve alıcı kapsamına bağlıdır.
- Planlı bakım ayrı görünür. Bitiş saati geldiğinde ekip sonucu doğrular. Gecikmiş bir başlangıç bildirimi gönderilmez. [Gerçek e-posta çalışmaları](../integrations/hodeconnect.md) beklemede.

## Faz 02 · Master paketinde doğrulanan özellikler

| Alan | Sentetik verilerle doğrulanan kapsam |
| --- | --- |
| Ölçüm | İki bölgeden sentetik HTTP sonuçları ve toplu trafik ölçümleri. Canlı hedeflere istek gönderilmiyor. |
| İnceleme | Görevli ekibe özel kayıtlar, bağlantılı vakalar ve iki kişinin onayı. Otomatik müşteri bildirimi kapalı. |
| Geçmiş | 90 günlük ölçüm, hizmet ve tarih süzgeçleri, eksik dakika sayısı ve kaldırılmış hizmet açıklaması. Son 30 duyurudan bağımsız olarak arşivde en fazla 512 kayıt. |
| API | Tüm paketlerde `/v1/status` için İngilizce ve Türkçe içerik birlikte hazır olmalı. Team ve Scale paketlerinde `/v1/updates` etkin ziyaretçi dillerinde çalışır. |

[PR #4](../evidence/pr-4-remediation.md#merge-and-verification) ile gelen ölçüm ve geçmiş özellikleri sentetik verilerle sınandı. Canlı gözlem, [durum API’si ve güncelleme akışının](../reference/public-updates.md) dış istemciyle doğrulanması ve herkese açık çalışma süresi yüzdeleri için ayrı kabul gerekiyor.

## Master ve özel kurulum

**Faz 01 · [PR #3 ile eklenen abonelikler](../evidence/pr-3-remediation.md#merge-and-verification) · `d42c9f1`**

[Faz 01’in beş geliştirme işi](../roadmap/phase01-subscriptions-and-notifications.md) tamamlandı. Sayfaya veya belirli hizmetlere abone olma, doğrulama, tercih yönetimi, çıkış ve silme istekleri beş dilde kullanılabiliyor. İki müşterili provada yazıcı durduğunda da abonelikten çıkış ve doğru durum sayfasına dönüş çalıştı. Prova yalnızca sentetik adresler ve yerel test sunucusuyla yapıldı.

[HodeConnect REST v2](../integrations/hodeconnect.md) ile giriş, kayıt, kurtarma, ekip uyarıları, paket süresi, davetler, başvuru, destek ve iletişim bildirimleri için 13 işlem türünde Türkçe ve İngilizce içerikler [yerel ortamda sınandı](../evidence/hodeconnect.md). Gerçek e-posta gönderimi kapalıdır. [Sentetik ortamda tek tıkla abonelikten ayrılma](../evidence/hodeconnect-m4f.md#reviewed-product-contract) doğrulandı. Canlı bildirimler için imzalı ileti başlıkları, bağımsız sağlayıcı kabul kanıtı ve gönderim onayı gerekiyor.

Davetli ekipler UptimeFinch pilotunda kendi alan adlarında beş dilde hizmet duyurusu yayımlayabiliyor. Kesinti tespiti ve ölçüm geçmişi yerelde doğrulandı. Canlı izleme ve abone e-postaları için ayrı kabul gerekiyor. Ücretli, kendi kendine satın alınabilir bir hizmet olarak genel satışa hazır değil.

Tablolar [Master’daki site](../../website/release.mjs), [yayın paketi](../../scripts/package-release.mjs) ve [tarayıcı kontrolleri](../../scripts/check-release.ts) temelinde hazırlandı. PR #3–#9 kapsamındaki özellikler için özel kurulumda ayrıca doğrulama gerekiyor. [Kabul kaydı](../roadmap/current.md#acceptance-register) bu adımları geliştirme işlerinden ayrı izliyor.

## Master · Fiyat ekranında bugün gösterilebilecekler

| Tek platform alan adı için kapasite | Launch | Team | Scale |
| --- | ---: | ---: | ---: |
| Tahmini aylık ücret, vergi hariç | 19 USD | 59 USD | 199 USD’den başlayan |
| Herkese açık durum sayfası | 1 | 3 | 10 |
| Doğrulanmış alt alan adı, her sayfaya bir adres | 1 | 3 | 10 |
| Sayfa başına hizmet | 15 | 35 | 50 |
| Sahip dahil toplam ekip üyesi | 3 | 10 | 25 |
| Seçilebilir ziyaretçi dili | 5 | 5 | 5 |
| Deneme süresi | 15 gün | 15 gün | 15 gün |

Davetli pilotta ilk sayfa için iki onay tamamlanınca deneme başlar. Faz 04 başvurularında 360 saatlik deneme, onaylanan özel çalışma alanına erişim doğrulanınca başlar. Aynı platform alan adındaki sayfalar paketi ve süreyi paylaşır. Yeni başvurularda [ekip sınırı](../decisions/18-customer-operations.md) doğrulanmış kuruluşun ortak üye havuzuna uygulanır. Yeni sayfa açmak denemeyi yenilemez. Adres işletmeci tarafından kabul edilmeli ve DNS doğrulamasını geçmelidir. Örneğin iki ayrı adres için iki sayfa gerekir. Sahibi dahil dört kişilik bir ekip tek sayfa için bile en az Team paketine ihtiyaç duyar.

**Master · 25 Aralık 2026.** Paket seçimi aracı sayfa sayısı, toplam ekip, tek sayfadaki en yüksek hizmet sayısı, HTTP/HTTPS hedefleri ve trafik serileriyle en küçük uygun paketi bulur. Yalnızca elle güncelleme için son iki alana sıfır girilebilir. Scale sınırı aşılırsa özel teklife yönlendirir. Dil değiştirince sayılar korunur. Kapalı CX33 sürümünde yalnızca karşılaştırma bulunur. Fiyatlar tahminidir.

[Site fiyatları](../../website/offers.mjs) · [Paket hesaplayıcı](../../website/pricing.mjs) · [Uygulama sınırları](../../src/domain/plans.ts) · [Sayfa ve ekip yönetimi](../../src/release/workspaces.ts)

## Master · Referans görseldeki diğer satırlar

Önceki ticari önerinin güncel karşılığı [paket tablosunda](../../website/offers.mjs) yer alıyor. Aşağıdaki sayıların bir bölümü yapılandırmada tanımlı. Müşterinin kullanabildiği kapasiteyi yalnızca çalışan akış ve uygulanmış sınır birlikte olduğunda tanıtmalıyız.

| Önerilen özellik | Launch | Team | Scale | Yayın paketindeki durum |
| --- | --- | --- | --- | --- |
| Doğrulanmış ziyaretçi aboneliği | 250 | 2.000 | 10.000 | Yerel pakette sayfa veya hizmet seçimi, doğrulama, tercih yönetimi ve çıkış çalışıyor. |
| Aylık abone e-postası | 1.500 | 10.000 | 60.000 | Yerel pakette doğrulama ve bildirim kabulü bir kez sayılıyor. Hesap ve başvuru e-postaları hariç. |
| Otomatik HTTP/HTTPS kontrol hedefi | 3 | 8 | 25 | Kayıt, hedef sınırı ve iki bölgeden kontrol akışı yerelde doğrulandı. Canlı kontroller kapalı. |
| Toplu ölçüm serisi | 5 | 15 | 40 | Kaynak onayı, kimliği doğrulanmış veri alımı ve dakika hesabı yerelde doğrulandı. Dış veri kaynağı kabulü bekliyor. |
| Günlük ölçüm geçmişi | 90 gün | 90 gün | 90 gün | Hizmet ve tarih filtreleriyle ölçüm geçmişi ve eksik dakikalar gösteriliyor. Herkese açık çalışma süresi yüzdeleri ayrı onay gerektiriyor. |
| Olay arşivi | 90 gün | 365 güne kadar | 365 güne kadar | Varsayılan süre 90 gün. Arşivde en fazla 512 kayıt yer alır. Team ve Scale için 365 güne uzatma, onaylı saklama kuralıyla yerel provada sınandı. |
| Markalama | Logo ve renk | Ortak tema ve rozeti kaldırma | Sayfaya özel marka | [Faz 03](../evidence/phase03-publishing.md) ile logo yükleme, erişilebilir ad, hizmet sırası, önizleme ve eski görünüme dönüş eklendi. |
| Olay yayını | Önizleme ve doğrudan yayın | Şablon ve onay | Şablon ve onay | Team ve Scale’de onay ve yayın için yazardan farklı bir yayıncı gerekir. Kurulum onayı yayın yetkisi vermez. |
| Kurulum desteği | Kendi kurulumu | Rehberli kurulum | Taşıma desteği | Başvuru sihirbazı, JSON aktarımı ve ekip yardımıyla başvuru sınandı. Canlı taşıma hizmeti onay bekliyor. |
| Destek seviyesi | Mesai saatleri | Öncelikli | Sözleşmeli | [Destek takviminde](../reference/contracts.md#customer-operations) normal öncelikli talepler için sırasıyla 8, 4 ve 2 iş saati hedefleniyor. Müşteriye taahhüt edilen süreler henüz onaylanmadı. |

[İki müşterili provada](../evidence/phase01-subscriptions.md) yalnızca Web hizmetine abone olan ziyaretçiye, sadece API’yi etkileyen duyuru gönderilmedi. [Planlı bakım](../evidence/phase03-publishing.md#what-changed-for-operators-and-visitors) pakette sınandı. Gerçek alıcılara bildirim gönderimi ve bağımsız yedek duyuru sayfası henüz devrede değil. Müşteri özel sayfası, kurumsal tek oturum açma ve denetim kaydı dışa aktarımı sözleşmeyle satılabilir durumda değil.

## Master · Müşteri yolculuğu ve sınırlar

| Alan | Bugün yapılabilenler | Gereken ek işler |
| --- | --- | --- |
| [Site ve iletişim](../../src/release/contact.ts) | Türkçe ve İngilizce tanıtım, izleme rehberi, fiyatlar, aranabilir SSS, marka kiti ve davetli sürümde dosyasız form. Örnek durum akışı yalnızca önizlemede bulunur. Gönderim sınırları ve konuya göre satış, entegrasyon veya desteğe yönlendirme var. | Gerçek alıcı ve e-posta sağlayıcısıyla teslimat kanıtı. Formu göndermek hesap açmaz. |
| [Müşteri girişi](../reference/access.md#customer-operations) | Davetli kullanıcılar ilk kayıtta QR kodunu tarayarak doğrulayıcıyı kurar. Girişte e-posta kodu ve doğrulayıcı kodu gerekir. Seçilen paket kurulum boyunca korunur. Faz 04’te müşteri kendi başvurusunu başlatabilir veya çalışan davetiyle ilerleyebilir. | Canlı kayıt kapalı. Gerçek kimlik sağlayıcısı ve hesap kurtarma provası bekliyor. |
| [Kurulum ve inceleme](../../src/release/setup.ts) | Adım adım kurulum veya doğrulanan JSON, önizleme, düzeltme, yeniden başvuru, TXT ve CNAME kontrolü, on dakika içinde iki farklı yetkilinin aynı sürümü onaylaması. | Gerçek alan adı, HTTPS ve yayın iznini işletmeci hazırlamalı. JSON sayfa ayarlarını taşır. Uygulama telemetrisini bağlamaz. |
| [Yönetim Paneli](../../src/release/workspaces.ts) | Ekip daveti, sayfa ve alan adı bazında rol atama, sahiplik devri, çok dilli taslaklar ve yayın onayı. Planlı bakım başlar ve süre bitince doğrulama bekler. | Canlı davet teslimi ve gerçek ekiplerle işletim provası bekliyor. |
| [Ölçüm ve inceleme](../evidence/phase02-monitoring.md) | Kaynak önizleme, bağımsız onay, ölçüm geçmişi ve görevli ekibe özel inceleme kayıtları. Süre uzatıldığında bekleyen geçerli ölçümler işlenir. Sözleşme dışındaki dakikalar için alarm üretilmez. | Canlı gözlem noktaları, dış veri kaynağı doğrulaması ve gerçek görevli ekiple prova bekliyor. |
| [Ziyaretçi sayfası](../../src/release/public.ts) | EN, TR, DE, FR, ES arasından müşteri seçim yapar. Varsayılan dil seçilenlerden biridir. Yeni yayında tüm seçili dillerin metni gerekir. Eşzamanlı olaylar, diğer etkilenen hizmetler, tarih ve duyuru bağlantıları JavaScript olmadan okunur. | Çeviriyi müşteri sağlar. Son yayın tarihiyle biten 30 günlük şeritte boş bir gün ölçüm veya kesintisiz çalışma kanıtı sayılmaz. Abonelik ve tercih yönetimi yerel pakette doğrulandı. Canlı abone gönderimi kapalı. JSON güncelleme akışı için dış istemciyle doğrulama bekliyor. |
| [Admin Portalı](../../src/release/navigation.ts) | Yetkiye göre başvurular, deneme süresi, DNS, kampanyalar ve sistem sağlığı izlenir. Doğrulanmış destek taleplerinde atama, karşılıklı yazışma, iç not ve kapatma sınandı. | Çalışanın ayrı cihaz sertifikası ve ön kayıtlı doğrulayıcısı olmalı. Gerçek destek ekibiyle kabul ve finans işlemleri bekliyor. |
| [Deneme ve kampanyalar](../../src/release/promotions.ts) | Aynı alan adı veya doğrulanmış müşteri ve platform ikilisi için ikinci deneme engellenir. E-posta, tarih, toplam kullanım, farklı hesap ve hesap başına limitler var. Ek gün hakkı veya ilk aya özel indirim kaydı oluşturulabilir. | Kimlik eşleştirmesini işletmeci doğrular. Platform başına bir kampanya uygulanır. Ek gün hizmet süresini uzatır. Deneme süresini değiştirmek için iki yetkilinin onayı gerekir. İlk ay için havale onayı ayrı yürütülür. Kartla ödeme ve otomatik yenileme yok. Süreli ücretsiz Scale erişimi için her platforma ayrı bir [özel kupon](../evidence/phase05-commerce.md#offers-and-service) gerekir. |
| [İşletim](../runbooks/cx33-production.md) | Platform veritabanı için tek SQLite yazıcısı, ayrı okuma süreci, bağımsız abonelikten çıkış ve silme hizmeti, yayın kopyaları, günlükler, metrikler, tanılama, yedekleme ve geri dönüş araçları var. | Tek sunucu kaybına karşı bağımsız hizmet sürekliliği, dış izleme ve gerçek ortamda yedekten dönüş kanıtı gerekiyor. |

## Ürün kararı ve öncelikler

Güncel iş sırası, kabul ölçütleri ve bağımlılıklar [altı fazlı planda](../roadmap/current.md) izlenir. Buradaki dört başlık ürün ihtiyaçlarını gruplar.

**[PR #9 ile birleştirilen yerel çalışmalar](../evidence/phase06-execution.md).** Kapasite ölçümü, izleme alarmları ve yönetici tanılama ekranı güncellendi. Başvuruya kapatılan paketler site ve portal seçeneklerinden birlikte kaldırılabiliyor. Tüm paketler kapandığında kullanıcı, kaydedemediği bilgileri klavyeyle seçip kopyalayabiliyor. Önceden gönderilmiş siparişler ve yetkili havale incelemesi korunuyor. Bu sürümde başvuru paketlerinden hiçbiri ayrıca kapatılmadı. Paylaşımlı kurulum paketi bakım kilidiyle çalışıyor. Önceki test ortamı üretim kurulumundan ayrı değerlendiriliyor.

**Paylaşımlı CX33 için hazırlık.** [Yerel paket](../evidence/phase06-preparation.md) boş veritabanlarıyla ve bakım kilidiyle başlar. Site ve portallar örnek veri sunmaz. Giriş, başvuru ve gerçek gönderim kapalıdır. Bağımsız duyuru, yedek ve kurtarma araçları yerel olarak doğrulandı. Sırada mevcut kurulumun, kaynakların ve bağımsız yedek alanının ek maliyet oluşturmadan yeterli olup olmadığını doğrulamak var. Ödeme sağlayıcısı bağlantısı ve tahsilat kapsam dışında. HodeConnect ile canlı gönderim ayrı onay bekliyor.

1. **Abonelik ve bildirimler.** Pakette [abonelik onayı](../../src/release/subscribers/consent.ts), [gönderim ve kota takibi](../../src/release/subscribers/ledger.ts) ile bağımsız çıkış tamamlandı. Gerçek teslimat, sağlayıcı geri bildirimleri ve gizlilik kabulü bekliyor.
2. **Ölçüm, arşiv ve süreklilik.** Faz 02 paketinde 90 günlük ölçüm görünümü ile paket bazlı duyuru arşivi doğrulandı. Team ve Scale için 365 gün yalnızca kapsamı onaylı saklama kuralıyla mümkün. Canlı ölçüm, bakım takviminin sunucuda doğrulanması ve bağımsız yedek yayın için kabul koşulları sürüyor.
3. **Ticari paket farkları.** Faz 03’teki marka ve yayın yetkilerini destek, taşıma ve ticari paket değişiklikleriyle birlikte doğrula.
4. **Satış ve işletim kabulü.** Müşteri açılışını, yetkilendirmeyi ve kesinti sonrası kurtarmayı onaylı ortamda doğrula. Önce Relavium, ardından LearnStack için ücretsiz kullanım hakkını, alan adını, bildirim teslimini ve ilk hizmet dönemini ayrı ayrı doğrula. [Ödeme sağlayıcısı ve ücretli pilot](../roadmap/phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) için ayrı karar gerekiyor.

[Önceki ticari hedefler](../product/commercialization.md) · [Açık kabul işleri](../roadmap/current.md#acceptance-register) · [İlk sunucu kararı](../decisions/14-cx33-release.md) · [İki inceleme turu ve yerel kanıtlar](../evidence/master-release.md)
