# UptimeFinch admin paneli kullanım rehberi

**Kapsam** · 30 Aralık 2026 · Yönetim ve operasyon ekipleri

Tanımlı admin adresi `https://admin.uptimefinch.com`, giriş yolu `/signin` ve rehber yolu `/help` şeklindedir. Testlerde yalnızca size sağlanan yalıtılmış adresi kullanın. Girişten önce hesabınıza atanmış cihaz sertifikasını yetkili cihazda hazır edin.

Oturum açtıktan sonra **Admin rehberi** menüsünü kullanın. Bir işlem adıyla arayın veya konu seçin. Başlığın altındaki düğme ilgili ekranı açar. **Eşleşen adımlar** göründüğünde aradığınız işleme doğrudan atlayabilirsiniz. Aramayı temizlemek için **Aramayı temizle** bağlantısını kullanın. Dili değiştirirken seçili bölüm korunur ve arama sıfırlanır.

Bu belgede tüm menüler birlikte listelenir. Paneldeki rehber yalnızca sizin menülerinizi gösterir. Bir işlemin görünmesi her müşteri için yetkiniz olduğu anlamına gelmez. Adresler admin portalına göredir. Müşterinin kullanacağı adımlar [müşteri rehberindedir](customer-tr.md).

Davetli pilot ile müşteri işlemleri kurulumunda farklı menüler açılır. Müşteri işlemleri izole ortamda sınanmıştır. Paylaşımlı CX33 bakım profilinde oturum, rehber ve müşteri işlemleri kapalıdır. Gerçek e-posta, müşteriden tahsilat, sağlayıcı bağlantısı veya canlıya geçiş bu belgenin sağladığı bir yetki değildir.

## Konular

1. [Ekip oturumunu başlatın](#admin-overview)
2. [Kimliğinizi doğrulayın ve oturumları yönetin](#admin-account)
3. [Başvuruyu özel kuruluma taşıyın](#admin-applications)
4. [Davetli pilot sayfasını inceleyin](#admin-reviews)
5. [Pilot platform durumunu okuyun](#admin-customers)
6. [Site mesajlarını yönetin](#admin-inbox)
7. [Kampanya kodu üretin veya kullanımı durdurun](#admin-promotions)
8. [Müşteri destek talebini yönetin](#admin-support)
9. [Platformu inceleyin ve deneme süresini düzeltin](#admin-portfolio)
10. [Kapanışı doğrulayın ve makbuzu saklayın](#admin-retirement)
11. [Finans incelemelerini ve sponsorlu erişimi yönetin](#admin-billing)
12. [Ekip ve sahiplik değişikliklerini onaylayın](#admin-team)
13. [Özel sayfaları ve tek indirmeleri doğrulayın](#admin-restricted)
14. [İzleme bağlantılarını ve günlük yüzdeleri doğrulayın](#admin-sources)
15. [İncelemeyi koordine edin](#admin-cases)
16. [Sistem ve teslimat gecikmelerini inceleyin](#admin-diagnostics)

<a id="admin-overview"></a>

## Ekip oturumunu başlatın

**Admin paneli** · `/`

Size tanımlı ekip kimliğini kullanın. Görebileceğiniz kuyruklar kuruluma, görevlerinize ve platform bazındaki yetkilerinize bağlıdır.

### Ortamı belirleyin

Davetli pilotta Başvurular menüsü kurulum incelemelerini, Platformlar menüsü mevcut platformları gösterir. Ayrı müşteri operasyonları ortamında başvuru siparişleri, özel kurulum ve hesap kontrolleri bulunur. Paylaşımlı CX33 bakımda portalı kapalı tutar. Test ortamının çalışması erişim açma, gerçek e-posta gönderme veya tahsilat yetkisi vermez.

### Yetkili cihazdan giriş yapın

Ekip girişi ekranında iş e-postanızı yazıp Kod gönder’i seçin. Tek kullanımlık e-posta kodunu on dakika içinde aynı tarayıcıda, ardından güncel altı haneli Google Authenticator kodunu girin. Cihaz ve kurulum bilgilerini yöneticinizden ayrı alın. Sağlayıcıya bağlı hesaplarda sunuluyorsa Kuruluşunuzla giriş yapın’ı kullanın. Davetli pilotta oturum 30 dakika sürer.

### İş kuyruğunu seçin

Genel bakış’tan araçlarınıza ulaşın. Pilot inceleme sayacı gönderilen sayfaları, İletişim kutusu sayacı ekiplerinizin açık mesajlarını kapsar. İkisi de 99+ ile sınırlıdır. Kayıtları listeden inceleyin. Havale onayındaki admin görevi kendiliğinden inceleme, destek veya finans yetkisi vermez.

### Bir kaydı değiştirmeden önce

Kuruluşu, alan adını, referansı ve güncel sürümü kontrol edin. Erişim reddedilirse görevinizi ve yetki kapsamını doğrulayın. Kayıt değişmişse yeniden açıp kararı karşılaştırın. Zaman aşımında tekrar denemeden önce sonucu kontrol edin. Ekrandaki bekleme süresine uyun. Vardiya bitiminde çıkış yapın. Bir işlem açıldığında Onayla · … düğmesi görünüyorsa bilgileri kontrol edip bu ikinci düğmeyle gönderin.

<a id="admin-account"></a>

## Kimliğinizi doğrulayın ve oturumları yönetin

**Admin paneli** · `/account`

Müşteri operasyonlarında Hesap bölümünden kendi oturumunuzu yönetirsiniz. Kimlik yönetimi yalnızca custody görevi olan ekibe görünür.

### Doğrulamayı yenileyin

Oturum ve doğrulama’da Hesap referansı ile doğrulama zamanını okuyun. Yakın tarihli doğrulama isteyen hassas işlemlerde beş dakika dolmamış olmalıdır. Yeni altı haneli kodla Yeniden doğrula’yı, bağlı hesapta kuruluş bağlantısını kullanın. Süre dolduysa yeniden giriş yapın. Müşteri işlemlerinde en geç 15 dakikalık hareketsizlikte veya toplam sekiz saatte oturum sona erer. Tekrar giriş, kodla veya geçiş anahtarıyla doğrulama oturumu değiştirir. Başlamadan önce doğrulayın. Ekip oylaması, yüzde ve abone kararı tamamlanana veya kaynak etkinleşene kadar aynı oturumu koruyun. 15 dakikada kişi başına hesap formları 15, kimlik yönetimi 20 ve geçiş anahtarı başlatma 20 işlemle ayrı ayrı sınırlıdır.

### Geçiş anahtarlarını yönetin

Sağlayıcıya bağlı olmayan hesapta kimliğinizi yenileyip Geçiş anahtarı ekle’yi seçin ve cihazdaki adımı tamamlayın. En fazla dört anahtar saklanır. Açık oturumda Geçiş anahtarıyla doğrula’yı kullanın. Geçiş anahtarını kaldır’dan önce oluşturma tarihini karşılaştırın. Başka bir çalışan doğrulama yöntemi bulundurun. JavaScript açık, desteklenen tarayıcıda Geçiş anahtarınızla devam edin’i seçip aynı oturumda iki dakika içinde doğrulayın. Kaldırmak için de güncel doğrulama gerekir.

### Cihaz kaybı veya beklenmeyen değişiklik

Doğrulayıcılar değiştirildi uyarısını ve zamanını kontrol edin. Tüm oturumları kapat sizi de çıkarır. Beklenmeyen değişikliği güvenilir kanalınızdan bildirin. Yerel hesap için sunuluyorsa Erişimi kurtar’ı kullanın. Personel kimliği sabit kalır. Cihaz sertifikası ve doğrulayıcı birlikte yenilenmelidir. Bağlı personel hesabında aynı doğrulanmış sağlayıcıyla kuruluş girişini kullanın. Bağlı müşteri doğrulayıcısını sağlayıcısında kurtarır.

### Başka bir hesabın kimlik kanıtını kaydedin

Kimlik yetkilisi tekrar doğrulanıp Doğrulanmış hesap referansı ile incelenen kanıtın SHA-256 özetini 64 küçük onaltılık karakter olarak girer. Kanıtın kendisini yapıştırmayın, kendi hesabınızı hedeflemeyin. Oturumları kapat veya Askıya al etkin hesaba hemen uygulanır. Askıya alma erişimi engeller ve başka bir ekip kimlik yetkilisine uygulanamaz. Sahibin askıya alınması, kurtarmaya geçmesi veya sahiplik devri özel bağlantıyı geri çeker. İzleyici oturumları, izinleri ve indirmeleri düşer. Yeniden etkinleştirme sonrası yeni öneri gerekir. Yalnızca oturumları sonlandırmak bekleyen öneriyi geçersiz kılar, etkin bağlantıyı korur.

### İki kişilik kararı tamamlayın

Askıdaki hesap için Yeniden etkinleştir’i, değişim başlatmak için Doğrulayıcıları kurtar’ı kullanın. İki farklı yetkili beş dakika içinde, iki doğrulama da geçerliyken aynı inceleme bilgilerini ve işlemi göndermelidir. Karar kaydedildi sonucunu bekleyin. Standart kurtarmada doğrulama için 15 dakika vardır. İkili karar tamamlanınca mevcut geçiş anahtarları silinir.

### Sağlayıcıyı bağlayın

Sağlayıcıyı bağla için tanımlı sağlayıcının doğrulanmış kimliğini aynen girin. Scale SAML alan adını yalnızca özellik açıksa ve ilgili müşteri ekibinin geçişinde kullanın. İki kişilik onay adımlarını izleyin. Bağlantı 90 gün geçerlidir. Süre dolmadan yenilemeyi planlayıp kuruluş girişini sınayın. Süresi dolan bağlantı incelenmelidir, yerel giriş kendiliğinden açılmaz. Kimlik için boşluksuz 1–255 görünür ASCII karakteri kullanın. Kurtarma sırasında mevcut personel bağlantısını yenilerseniz iki kişilik kurtarma kararı tekrar gerekir.

<a id="admin-applications"></a>

## Başvuruyu özel kuruluma taşıyın

**Admin paneli** · `/applications`

Müşteri operasyonlarında davetleri sales, havale kararlarını admin veya yetkili finance, kurulumu review yürütür. İşlemden önce Hesap’tan yeniden doğrulayın. Tam indirimli sipariş havale kuyruğuna girmez.

### Platform sahibi davet edin

Platform sahibi davet et altında Sahibin e-postası, başvuruya açık Paket ve Dil’i seçip Sahibi davet et’e basın. Yeni davet bir gün geçerlidir. Bekleyen aynı davette paket ve dil eşleşmelidir. Yerel kutu kaydı yalnızca davetin kaydedildiğini gösterir. Yeni alıcı kaydolur, mevcut kullanıcı davet adresiyle giriş yapar. Tekrar davet süreyi uzatmaz. Açık başvuru veya Scale SAML ekip bağı varken ikinci taslak oluşmaz. Davet tek başına platform erişimi sağlamaz. Her görevli 15 dakikada en çok 20 sahip daveti deneyebilir.

### Siparişi bulun

Havale onayları bölümünde Onay bekleyenler, Onaylananlar veya Kapatılan siparişler’i seçin. Referans veya alan adıyla Havale ara’yı kullanın. Sonraki havalelere geçin veya listeyi sıfırlayın. Finans yalnızca atanan alanları, admin tüm havale alanlarını görür. Bekleyenlerde Havaleyi kontrol et ile beklenen USD tutarını, referansı ve son tarihi bankaya geçen işlemle karşılaştırın. Onaylananlarda Onayı görüntüle, kapatılanlarda Siparişi görüntüle seçeneğini kullanın. Form yoksa Hesap bölümünden yeniden doğrulayıp beş dakika dolmadan dönün. Banka işlem numarası büyük harfe çevrilir. Harflerin büyüklüğünü değiştirmek farklı bir numara oluşturmaz.

### Alınmış havaleyi onaylayın

Yalnızca gönderilmiş başvuruyu yedi günlük süre dolmadan onaylayın. Başvuru düzenleniyor durumunda yeniden gönderilmesini bekleyin. Gelen tutar (USD) alanına tam tutarı en çok iki ondalık basamakla girin. Benzersiz Banka işlem numarası 4–64 karakter olmalı, harf veya rakamla başlamalıdır. ASCII harf, rakam, nokta, eğik çizgi, alt çizgi ve tire kullanılır. Hesap bilgisi girmeyin. Başvuru referansını işlem numarası olarak kullanamazsınız.

### Sonucu kontrol edin

Banka kaydı, para birimi ve havale açıklamasını doğrulayan kutuyu işaretleyin ve Havaleyi onayla’yı seçin. İstenirse kimliğinizi yenileyin. Havale onaylandı sonucunda başvuru kurulum incelemesine açılır. İşlem kullanılmışsa veya kayıt değişmişse yeni karardan önce siparişle banka kaydını karşılaştırın. Alternatif işlem numarası üretmeyin.

### Ödeme gelmemiş siparişi kapatın

Ödeme gelmediğini doğruladıktan sonra Ödenmemiş siparişi kapat’ı açın, kutuyu işaretleyin ve Siparişi kapat’ı seçin. Onaylanmayan sipariş süre dolunca da kapanır. Kapanış adres ve kupon tahsisini serbest bırakır. Geç veya belirsiz ödeme için kayıtlı referansla destek ekibinden mutabakat isteyin. İkinci ödeme istemeyin.

### Güncel sürümü üstlenin

Kurulum incelemesi bölümünde numara, kuruluş, alan adı veya paketle arayın. Yalnızca ödeme koşulu tamamlanmış başvurular incelenir. Kuruluş ve paket bağlantısını açıp İncelemeyi üstlen’i seçin. Görev en çok 15 dakika boyunca oturumunuza bağlıdır. Karar öncesinde önizlemeyi, değişen alanları, alan adını, sayfa adresini, dili, hizmet kapsamını ve paketi inceleyin. Oturum değişirse tekrar üstlenin, kanıtı ve öneriyi yenileyin. İlk inceleyici karar verilene kadar aynı oturumda kalmalıdır. Aramada en fazla 80 karakter kullanın. 25 kayıttan sonra Sonraki ile ilerleyin.

### Sahipliği ve kaynakları doğrulayın

İncelenmiş kayıtlardan Doğrulanmış kuruluş kimliği ile Doğrulanmış ürün kimliği’ni girin. Harfle başlayan, 1–64 karakterlik kalıcı kimliklerde yalnızca küçük ASCII harf, rakam ve tire kullanın. Sahipliği ve kaynakları kontrol et’i seçin. Engel varsa alan adı kanıtını, önceki denemeyi, sahibi, paket sınırlarını ve gerekli tanılama sonuçlarını sorumlu ekiple doğrulayın. Kayda geçen kontroller arasında bir dakika bekleyin. Sürüm başına dakikada bir sahiplik kontrolü, kişi başına dakikada 100 inceleme işlemi yapılabilir. Sağlık kontrolünde iki bölge, trafikte seçilen kapsam için eşleşen tanılamaları doğrulayın.

### Düzeltme isteyin veya reddedin

Başvuru sahibine gösterilecek neden alanına iç notları eklemeden 4–500 karakterlik somut açıklama yazın. Düzeltme iste ile başvuru sahibi düzenleyip yeni sürümü gönderebilir. Reddet bu başvurunun incelemesini bitirir. Mali düzeltme gerekiyorsa ayrıca koordine edin.

### Bağımsız onay alın

Kanıtın gösterilen bitişini kontrol edin. Dosyada gerçek sağlık kontrolü veya trafik kaynağı varsa kanıt on dakika, aksi halde bir gün geçerlidir. Formdaki izleme tercihi bir bağlantı talebidir. Tek başına hizmeti elle yönetimden çıkarmaz. Görev ve kanıt geçerliyken Onay öner’i seçin. Farklı bir yetkili aynı sürümü inceleyip görev ve kanıt geçerliyken, öneriden itibaren beş dakika dolmadan Özel kurulumu onayla’yı seçmelidir. İlk oturumu açık tutun. Süresi dolan kanıtı yeniden öneriden önce doğrulayın.

### Kesilen kurulumu tamamlayın

Hazırlanıyor durumunda onaylayan kişi sunuluyorsa Özel kuruluma devam et’i kullanabilir. Kayda geçmiş yerleştirme yoksa süresi dolan incelemede Süresi biten incelemeyi yeniden aç’ı seçip tekrar üstlenin ve inceleyin. Denemeyi başlatmak için ikinci kayıt oluşturmayın. Hazır çalışma alanı özeldir. Herkese açık yayın ayrı koşullara bağlıdır. Hazır olunca 15 günlük deneme başlar. Sipariş varsa %100 indirimde de ardından bir takvim ayı eklenir. Gün yoksa ayın son UTC günü kullanılır. Siparişli dönem deneme düzeltmesiyle değiştirilemez. Sayfayı sahibi ayrıca açar. Açılış izlemeyi veya e-postayı başlatmaz. Bağımsız yerleştirme kaydı varsa aynı onaylayan güncel oturumla beş dakika geçmiş olsa da devam edebilir. İlk deneme başlangıcı korunur. Kayıt yoksa ilk oturum ve süreler geçerli olmalıdır.

<a id="admin-reviews"></a>

## Davetli pilot sayfasını inceleyin

**Admin paneli** · `/reviews`

Davetli pilotta review görevidir. Buradaki iki onay sayfayı etkinleştirir. Her işlemde on dakikadan yeni bir oturum kullanın.

### En eski isteklerden başlayın

Kurulum incelemeleri’nde adresi açın. Sonraki ile 50’şer kayıt ilerleyin. Sahip davetini, alan adını, hizmetleri, paketi ve dili inceleyin. Sahip kendi başvurusunu onaylayamaz. Adresi, TXT ve CNAME kayıtlarını DNS kontrolü ile doğrulayın. Gerekirse kayıtları bu ekranın dışında düzeltip yeniden kontrol edin. TXT ve CNAME kayıtlarını yayında tutun. Onaydan önce HTTPS erişimini ayrıca doğrulayın. Pilot incelemede kişi başına 15 dakikada en çok 60 işlem yapılabilir.

### Sayfayı geri gönderin

Düzeltme iste’yi açın. İstenen düzeltme alanına 4–500 karakterlik açıklama girip gönderin. Sahibin yeniden göndermesini bekleyin. Davet geçersizse onaydan önce sahiplik atamasını doğrulayın.

### İki bağımsız onayı tamamlayın

Onay ver’i seçin. Farklı bir yetkili aynı başvuruyu yeniden açıp on dakika dolmadan Son onayı ver’i seçer. Her onayda DNS yeniden kontrol edilir. Oy değiştiyse veya süresi dolduysa kaydı yeniden açıp kararı inceleyin. Son onay sayfayı yayın için etkinleştirir ve uygunsa platformun ilk 15 günlük denemesini başlatır. Ek sayfada mevcut süre kullanılır.

<a id="admin-customers"></a>

## Pilot platform durumunu okuyun

**Admin paneli** · `/customers`

Davetli pilotta operations görevidir. Platform sürelerini ve etkin sayfa adreslerini gösteren salt okunur listedir.

### Erişim süresini inceleyin

Alan adını alfabetik sırada bulun, 50 kayıttan sonra Sonraki’yi kullanın. Sahip e-postasını, paketi, deneme ve erişim tarihlerini doğrulayın. Etkin veya Süresi doldu etiketi platform erişimini gösterir.

### Her adresi kontrol edin

Her adresin DNS zamanını veya Doğrulanmadı etiketini yayın durumuyla karşılaştırın. Eksik doğrulamayı ya da geciken yayını alan adı ve saatle sorumlu operatöre iletin. Dışarıdan okunabildiğini ayrıca doğrulayın.

<a id="admin-inbox"></a>

## Site mesajlarını yönetin

**Admin paneli** · `/inbox`

Sales, support ve integrations görevleri kendi ekiplerine yönlendirilen mesajları görür. Bu kuyruk sorumluluğu ve takip durumunu kaydeder. Burada yanıt yazma alanı yoktur.

### Bulun ve üstlenin

Açık, Bana atananlar veya Kapalı görünümünü seçin. Önceki ve Sonraki ile 25’er kayıt ilerleyin. Konuyu açıp zamanı, e-postayı, varsa paketi, mesajı ve görevliyi kontrol edin. Atanmamışsa veya görevli ilgili yetkisini kaybettiyse Üstlen’i seçin.

### Takip edin

Onaylı iletişim kanalını kullanın. Bilgi istediğinizde Yanıt bekle’yi, bilgi geldiğinde Devam et’i seçin. Atamayı kaldır açık iletiyi kuyruğa döndürür. Bitince Kapat’ı seçin. Eşdeğer açık istek yoksa görevli Yeniden aç ile kapalı iletiyi açabilir. Çakışmada kaydı tekrar inceleyin.

### Geçmişi inceleyin

İşlem geçmişi son 40 işlemi ad ve UTC zamanıyla listeler. Sonuca göre yalnızca e-posta bildirimleri sayılır. Kabul veya posta sunucusuna teslim kişinin iletiyi okuduğunu kanıtlamaz. Tekrar iletişime geçmeden önce belirsiz sonuçların incelenmesini isteyin. İletişim kutusunda kişi başına dakikada 120 işlem yapılabilir.

<a id="admin-promotions"></a>

## Kampanya kodu üretin veya kullanımı durdurun

**Admin paneli** · `/promotions`

Promotions görevlisi kod üretir. revokePromotions görevlisi yeni kullanımları durdurur. Kod üretmek için etkin bir iptal yetkilisi gerekir. Her iki işlemde doğrulama üzerinden on dakika geçmemiş olmalıdır.

### Avantajı seçin

Kampanya oluştur’u açın. İç kullanım adı için tek satırda 1–64 karakter girin. Yeni başvuruda İlk ay indirimi (%) için 1–100 seçin. Yalnızca %100 indirim havaleyi kaldırır. 1–365 arası Ücretsiz gün, uygun mevcut platformlarda kullanılır. Bir paket veya Tümü’nü seçin. İlk ay siparişli, sponsorlu veya daha önce kampanyadan yararlanmış platformlara ücretsiz gün uygulanmaz. Kampanya işlemleri için kişi başına 15 dakikalık sınır toplam 30’dur.

### Erişimi ve zamanı sınırlayın

Ortak kod için Sadece bu e-posta alanını boş bırakın. Belirli müşteri adresinde Farklı hesap sayısı 1 olmalıdır. Ekip adreslerine özel kod oluşturulamaz. İki tarihi UTC girin. Bitiş, başlangıçtan sonra ve gelecekte olmalıdır. Aralık 366 günü geçemez.

### Kullanım sınırlarını belirleyin

1–10.000 arası tam sayı girin. Farklı hesap sayısı ve Hesap başına kullanım ayrı ayrı Toplam kullanım’ı aşamaz. Toplam kullanım bu iki değerin çarpımını geçemez. Tek müşteriye tek kullanım için üçünü de 1 yapın.

### Kodu gösterildiği anda saklayın

Kod üret’i seçin. Yalnızca bir kez gösterilen kodu güvenli saklayıp alıcıya özel kanaldan iletin. Kampanya referansını ayrıca kaydedin. Kod zaten üretildi uyarısında ilk kaydı bulun. Kodu kaybettiyseniz yenisini oluşturmadan önce iptal isteyin.

### İnceleyin ve iptal edin

Referans sonunu, tarihleri, paketi, ortak veya kısıtlı alıcıyı, kullanım ve hesap sayılarını karşılaştırın. Sonraki ile devam edin. Süresi dolmamış kampanyada Yeni kullanımları durdur’u açıp Kalıcı olarak iptal et’i onaylayın. Bekleyen kampanya rezervasyonları kalkar, yeni kullanımlar durur. Mevcut sipariş ve verilmiş süreler korunur. Referansın son sekiz karakteri gösterilir. Yalnızca iptal yetkisi olan kişi kısıtlı alıcının adresini göremez.

<a id="admin-support"></a>

## Müşteri destek talebini yönetin

**Admin paneli** · `/support`

Support görevinde ilgili alan adına yetki gerekir. Ayrıca faturalama taleplerinde finance rolü ve financeDomains ataması, gizlilik için privacy rolü ve privacyDomains ataması gerekir. Müşteriyle yazışma atamanız süresince erişilebilir.

### Talepleri sıralayın

Talepleri filtrele altında Platform alan adı, Talep numarasının başlangıcı veya Durum girip Filtrele’yi seçin. Gecikmiş ve İletildi görünümlerini inceleyin. Filtreleri temizle ile listeye dönün. Öncelik, yanıt dili ve hedef süreyi kontrol edin. Pilot takvimi hafta içi 09.00–17.00 UTC’dir. Acil talepte normal yanıt süresinin yarısı uygulanır. Destek ve ekip işlemlerinde kişi başına 15 dakikada ayrı ayrı 90 işlem yapılabilir.

### Geçici erişim alın

Kimliğinizi yenileyip uygun kayıtta Talebi 30 dk üstlen’i seçin. Erişim bitişi, varsa Bağlı ileti ve Paylaşılan yazışma’yı kontrol edin. Yazmadan önce Önceki mesajlar, Sonraki mesajlar ve Son mesajlar ile konuşmayı inceleyin.

### Görünür yanıt gönderin

En çok 3.000 karakter yazın. Bu talebin sahibine görünür kutusunu işaretleyin. Yanıtla, bilgi gerekiyorsa Müşteriye sor, inceleme sürüyorsa Platformu bekle’yi seçin. Yazışma değiştiyse tekrar okuyun, korunan taslağı gönderim öncesi kontrol edin. İç notları paylaşılan yanıta koymayın. Müşteriye sor hedefi duraklatır. Platformu bekle yeni hedef belirler. Launch, Team ve Scale için sırasıyla 8, 4 ve 2 iş saati, acil taleplerde yarısı uygulanır. Hafta içi 09.00–17.00 UTC aralığı tatil istisnası olmadan sayılır.

### Özel not yazın veya iletin

Özel notlar altında gerekçe ve sonraki adımı girin. Özel not kaydet veya Olay incelemesine ilet’i seçin. Önceki notlar’ı inceleyin. İletim bir işaret kaydeder, otomatik uyarı göndermez. Acil arızalarda ayrıca olay sürecini başlatın.

### Çözün, kapatın veya devredin

Görünür mesajla sonucu açıklayıp Çöz’ü seçin. Çözülen talep için Kapat kullanılabilir. Talep sahibi ayrıntı ekleyip yeniden açabilir. Atama bölümünde uygun Yeni görevli’yi seçip doğrulamadan sonra Devret’i veya Erişimi bitir’i kullanın. Devir yeni görevliye 30 dakika tanır. Erişiminiz bitince kuyruğu kontrol edin. Kapatırken de yeni mesaj yazın ve müşteriye görünürlük kutusunu işaretleyin.

<a id="admin-portfolio"></a>

## Platformu inceleyin ve deneme süresini düzeltin

**Admin paneli** · `/portfolio`

Bir tarihi değiştirmeden önce hizmet süresini, sayfaların durumunu ve kullanımı doğrulayın.

### Platformu seçin

Müşteri operasyonlarında operations rolü menüyü açar. Bu kişilerin kayıt görebilmesi için ayrıca review rolü ve ilgili alan adı ataması gerekir. terms yetkilileri tüm platformları görebilir ve deneme düzeltmelerini yönetebilir. Hizmet durumu ile etkin, önümüzdeki yedi gün içinde bitecek, süresi dolan veya kapalı kayıtları süzün. Saat dilimi seçip Uygula ile listeleyin. Sonraki ile ilerleyin. Tüm platformları göster ile seçimi kaldırın.

### Ayrıntıları okuyun

Platformu aç seçeneğini kullanın. Kullanım bölümünde kullanılan ve ayrılan ekip koltuklarını, abone ve izleme sayılarını inceleyin. Durum sayfaları altında hizmet sayılarını, adresleri, DNS ve bekleyen yayını kontrol edin. Süresi dolmuş hizmet ile kapanışı ayırın. Kapanış makbuzu için ayrıca yetki gerekir. Kapatılan platformda kullanım ve sayfa listesi yoktur. Süre bitiminden sonra kanıtı geçerli mevcut sayfalar en çok 24 saat daha görünebilir. Faturalamayı incele için finance rolü ve alan adı ataması gerekir.

### Deneme koşullarını kontrol edin

Süre ayrıntıları ve değişiklikler bölümünde başlangıç, izin verilen son tarih, deneme ve hizmet bitişlerini karşılaştırın. Son düzeltme burada yalnızca terms görevlilerine gösterilir. Deneme düzeltmeleri için platform açık olmalı, deneme süresini geçersiz kılan bir avantaj veya işlemi durduran kısıtlama bulunmamalı ve hizmet bitişi deneme bitişiyle eşleşmelidir.

### Tarih önerin

terms yetkisiyle Yeni UTC bitişi (ISO 8601) alanına, görünüm yerel saatte olsa da YYYY-MM-DDTHH:mm:ss.sssZ biçiminde gelecekteki farklı bir tarih girin. İlk üst sınırı aşmayın. Müşteriye gösterilecek neden alanına tek satırda 5–240 karakter yazın. Bağımsız incelemeye gönder seçeneğini kullanın.

### Bağımsız onay verin

Başka bir terms görevlisi sahipliği ayrıca, Değişikliği incele ile nedeni ve iki tarihi doğruladıktan sonra Yeni bitişi onayla seçeneğini kullanır. Beş dakika içinde ilerleyin. Her iki oturumun doğrulamasının üzerinden de beş dakikadan az geçmiş olmalıdır. Kısaltmada mevcut yayınlar yeniden oluşturulmak üzere geri çekilir. Tarihleri ve yayın durumunu tekrar inceleyin. Kayıt veya yetki değiştiyse sayfayı yenileyip tekrar değerlendirin. Dönem işlemlerinde kişi başına dakikada 30 işlem sınırı vardır.

<a id="admin-retirement"></a>

## Kapanışı doğrulayın ve makbuzu saklayın

**Admin paneli** · `/retirement`

Kapanış tüm platformun erişimini sonlandırır. Onaydan önce platform sahibinin talebini inceleyin.

### Talebi bulun

Müşteri operasyonlarında review yetkilileri kendilerine atanmış alan adlarını görür. Kapanışı platform sahibi yönetim panelinde başlatır. Kapanış filtreleri ile Tümü, Onay bekleyenler veya Kapanış makbuzları görünümünü seçin. Sonraki veya İlk sayfa ile ilerleyin.

### Son onay zamanına bakın

Kapanışı incele ile alan adını, sahibini ve gerekli veri aktarımının tamamlandığını önce platform sahibiyle doğrulayın. Listedeki Son onay zamanı en fazla beş dakikalık üst sınırdır. Sahibin çıkış yapması veya yeniden doğrulaması talebi geçersiz kılar. Her iki oturum da son beş dakika içinde doğrulanmış olmalı ve platform sahibi oturumunu açık tutmalıdır. Kayıt ve kapsam değişmemiş olmalı, süreklilik durumu işleme izin vermelidir. Kapanış işlemlerinde kişi başına dakikada 12 deneme yapılabilir.

### Erişimi sonlandırın

Onaylamak için alan adını yazın alanına adı birebir girin. Erişimi sonlandır seçeneğini yalnız bağımsız incelemeden sonra kullanın. Platform kalıcı olarak kapanır, herkese açık ve özel sayfalar geri çekilir. Değişen veya süresi dolan taleplerde güncel durumu inceleyin ve gerekirse sahibinden yeniden talep açmasını isteyin.

### Makbuzu saklayın

Makbuzu görüntüle ile referansı alın ve gizli tutun. UTC olarak belirtilen Saklama incelemesi tarihini takip edin. Bu tarih silme işleminin tamamlandığını göstermez. Abonelikten çıkma, gönderim engelleme ve kullanılmış deneme kayıtları kapanıştan sonra da geçerlidir.

<a id="admin-billing"></a>

## Finans incelemelerini ve sponsorlu erişimi yönetin

**Admin paneli** · `/billing`

Tahminleri, simülasyon hareketlerini, ücretsiz erişimi ve gerçek havale onayını ayrı değerlendirin.

### Kuyruğu seçin

Müşteri operasyonlarında finance görevlileri kendilerine atanan alan adlarını görür. Tüm platformlar, Finans incelemesi veya 14 gün içinde bitecek veya süresi dolmuş ile başlayın. Havale onayları sizi Başvurular ekranına götürür. Paketi incele ile platformu, paketi, avantajı, dönemi ve bitişi karşılaştırın. Kullanımı, ayrılan kapasiteyi ve varsa sonraki dönem talebini inceleyin. Talep tek başına paketi değiştirmez.

### İşlem öncesi hazırlanın

Değişiklik için beş dakika geçtiyse yeniden giriş yapın. Süreklilik hizmeti kullanılabilir ve değişikliklere açık olmalıdır. Faturalama formları 15 dakikada hesap başına 20 ve IP başına 80 gönderim sınırını paylaşır. Sürüm veya yetki değişirse herhangi bir işlemi yinelemeden önce paketi tekrar açıp sonucu kontrol edin.

### Scale dönemini finanse edin

Ücretsiz Scale erişimi altında uygunluğu kontrol edin. Mevcut kampanya sponsorluğu engeller. Bekleyen kodu olmayan uygun bir platform için Bütçe sorumlusu ve referansı alanına tek satırda 3–100 karakter girin. Düzenleme tarihinden itibaren gün değerini 30–730 arasında ve mevcut bitişi uzatacak şekilde seçin. Tek kullanımlık kupon oluştur seçeneğini kullanın.

### Kodu iletin veya iptal edin

Yalnızca bir kez gösterilen kodu kaydedin. Alan adını, bütçeyi, Son kullanım ve yeni bitiş tarihlerini doğrulayın. Kodu güvenli şekilde mevcut sahibe iletin. Sahibi yedi gün içinde inceleyip onaylamalıdır. Erişim onayla başlar. Bitişten 14 gün önce gözden geçirin. Kod kaybolduysa yenisini üretmeden önce Kullanılmamış kuponu iptal et seçeneğini kullanın. Bu işlem kullanılmış kuponla kazanılan erişimi geri almaz.

### Fiyat tahmini oluşturun

Fiyat tahmini sunuluyorsa kataloğu ve dönemi kontrol edin. Scale için Aylık taban fiyat (ABD senti) alanına 19.900–999.999.999 arasında tam sayı olarak anlaşılan tutarı yazın. 24 saatlik tahmin oluştur seçeneğini kullanın. Vergi öncesi ilk ayı, sonraki ayları ve son tarihi inceleyin. Müşteri onayı yalnızca ilgiyi kaydeder. Ücret alınmaz, dönem yenilenmez ve erişim değişmez. Sponsorlu dönemde tahmin sunulmaz. Geçerli tahmini yalnızca müşterinin Faturalama rolü onaylar. Görevli, alan yetkisi veya dayanaklar değişirse tahmin erken geçersizleşebilir.

### İşletim maliyetini hesaplayın

İşletim maliyeti tahmini altında Bu ayı hesapla bölümünü açın. Barındırma payı, diğer tedarikçi giderleri, hedef başına ve marka dosyaları için GiB başına değerleri tam ABD sentiyle girin. Personel ve destek sürelerini tam dakika yazın. Hesaplama saatte 60 ABD doları ve kabul edilen bin ileti için 0,10 ABD doları kullanır. Tahmini kaydet ile Güncel toplam ve Önceki tahminler değerlerini karşılaştırın. Altı alanın her birinde en fazla yedi basamakla 0–9.999.999 aralığını kullanın.

### Hesap özetini okuyun

Hesap geçmişi bölümünde Tahmin ve simülasyonları filtrele ve Daha eski seçeneklerini kullanın. Simülasyondaki tutarları, alacakları, iadeleri, itirazları, kesintileri, yatırılan tutarları, mutabakat hareketlerini ve varsa farkı inceleyin. Bu kayıtlar ödeme kanıtı sağlamaz veya fatura düzenlemez. Özel kopya için Hesap özetini indir (JSON) seçeneğini kullanın. Finans indirmelerinde güncel doğrulama gerekir ve hesap başına 15 dakikada 20 indirme sınırı vardır.

### Farkı inceleyip sonuçlandırın

İnceleme gerekiyor işaretli kayıtta Dahili referans alanına 3–64 karakter girin. ASCII harfleri, rakam, nokta, alt çizgi veya kısa çizgi kullanın. İncelemeyi 24 saatliğine üstlen ile görevliyi ve sonraki kontrolü doğrulayın. Bu süre içinde yalnızca mevcut görevli değişmemiş kaydı sonuçlandırabilir. Sunulan işleme göre Reddedilen kaydın incelemesini tamamla veya Tutarları değiştirmeden geçersiz hareketi dışla seçeneğini kullanın. Görev süresi biterse veya atama değişirse yenileyin. Yalnızca istisna kayıtlarında çözüm düğmesi vardır. Açık hareket, fark, itiraz veya ek süre durumunda kaydı izleyin ve mutabakat yapın.

<a id="admin-team"></a>

## Ekip ve sahiplik değişikliklerini onaylayın

**Admin paneli** · `/team`

Personel kuyruğunda iki bağımsız onay gerektiren istekler görünür. Atamaları müşteri yöneticileri yapar.

### Onayınızı bekleyenleri bulun

Müşteri operasyonlarında review yetkilileri Erişim onayları bölümünü açar. Platform alan adına göre filtrele alanına adın tümünü veya bir bölümünü yazıp Ara seçeneğini kullanın. Sıfırla, Sonraki istekler ve İlk sayfa ile gezinin. Açık istekler bitiş zamanına göre sayfada en fazla 25 adet listelenir. Bu turda onay verdikleriniz kuyruğunuzdan çıkar.

### Kapsamı okuyun

Kurtarma sorumlusu değişikliği ve sahiplik devri personel onayı gerektirir. İnceleyebilecek başka uygun platform yöneticisi yoksa rol daveti ve kaldırma istekleri de buraya gelir. İsteyen, Alıcı, varsa Önceki sorumlu, ilgili sayfa veya Tüm platform kapsamı ile her rolün açıklamasını izin verilen değişiklikle karşılaştırın. İstek bilgileri altında referans, sürüm ve UTC bitişini kontrol edin.

### Tek onay verin

İstek doğruysa doğrulamanın üzerinden beş dakika geçmeden Onayla seçeneğini kullanın. Onayınız kaydedildi mesajını ve işlem numarasını doğrulayın. Taraflardan bağımsız iki ayrı personel kimliği onay vermelidir. Operasyon onayı sayacına bakın. İstek 24 saat geçerlidir. İlk onaydan itibaren 15 dakika içinde ve istek süresi dolmadan inceleme ve gerekiyorsa kabul tamamlanmalıdır. İlgili oturumları açık tutun.

### Etkisini doğrulayın

Rol kaldırmada son onay seçilen rolleri hemen kaldırır ve üyenin oturumlarını kapatır. Diğer değişiklikleri alıcı Ekip erişimi bölümünde kabul etmelidir. Sahiplik devrinde roller kaldırılır, abonelikler sonlandırılır ve izleme durur. Yeni sahip adresleri yeniden doğrulamalıdır.

### Bilgiler uyuşmuyorsa durun

Bu ekranda personel için düzenleme veya ret işlemi yoktur. Yeniden inceleme gerekli uyarısında veya oturum, rol ya da koltuk sayısı değiştiğinde sayfayı yenileyin. İsteyenden incelemeyi yenilemesini veya düzeltilmiş yeni bir istek oluşturmasını isteyin. Yeniden başlatma önceki onayları geçersiz kılar.

<a id="admin-restricted"></a>

## Özel sayfaları ve tek indirmeleri doğrulayın

**Admin paneli** · `/restricted`

Sentetik kısıtlı erişimi açık sayfalardan ayrı inceleyin. Barındırılan ortamda özel erişimin ayrıca doğrulanması gerekir.

### Bağlantıyı bulun

Müşteri operasyonlarında ilgili alan adına atanmış review görevlileri Özel sayfalar bölümünü açar. Kısıtlı erişim ekranı bekleyen incelemeleri ve etkin bağlantıları onarlı listeler. Sonraki ve İlk sayfa ile gezinin. Öneriyi etkin Scale platformunun sahibi gönderir ve bireysel izinleri o yönetir. İşlemler durdurulduğunda ekran kullanılamayabilir.

### Üst verileri karşılaştırın

Kimlik sağlayıcı ve doğrulama ayrıntıları bölümünü açın. SAML sağlayıcı kimliğini, giriş adresini, sertifikanın SHA-256 parmak izini ve Kanıt özetini bağımsız gizlilik ve üst veri incelemesiyle karşılaştırın. SP kimliğini ve ACS adresini doğrulayın. Sahipliği doğrula satırındaki durum adresini, kanıt değerini ve bitişi inceleyin. Bu bilgileri gizli tutun.

### Öneriyi onaylayın

Gönderimden önce sahibiyle zamanlamayı belirleyin. Öneri beş dakika geçerlidir. Her iki girişin de üzerinden beş dakikadan az geçmiş olmalıdır. Yalnızca eşleşme varsa Doğrula ve onayla seçeneğini kullanın. Hizmet sahiplik kanıtını ve güncel bağlantıyı denetler. Yeniledikten sonra Etkin durumunu doğrulayın. Değiştirmede eski erişimler sona erer ve sahip her izleyiciye yeniden izin vermelidir.

### Tek indirmeye izin verin

Etkin bağlantıda izleyici referansını, amacı ve bitişi sahibin talebiyle karşılaştırın. Tek indirmeye izin ver seçeneğini yalnızca ilgili izleyici için kullanın. İzin o izleyiciye tek kullanım sağlar. Talep en geç sahibin doğrulama süresi veya izleyici izni bittiğinde geçersiz olur. Kullanıma kadar iki oturumun da doğrulaması güncel kalmalıdır.

### Geri çekin veya yeniden inceleyin

Seçili bekleyen veya etkin bağlantı ile erişimini durdurmak için Bağlantıyı ve erişimi geri çek seçeneğini kullanın. Yeniden açmak için yeni öneri ve inceleme gerekir. Kanıt, süre, kapasite veya kapsam değişmişse yenileyin ve ilerlemeden önce sahibiyle görüşün. Değişiklikler hesap başına dakikada 60 ile sınırlıdır.

<a id="admin-sources"></a>

## İzleme bağlantılarını ve günlük yüzdeleri doğrulayın

**Admin paneli** · `/sources`

Bağlantı talebini, test sonucunu, etkin ölçümleri ve yüzdeleri paylaşma kararını ayrı inceleyin.

### Sayfayı seçin

İnceleyicide review rolü ve atanmış izleme alan adları gerekir. İzleme bölümünde Tüm sayfalar veya Bağlantı talepleri görünümünü seçin. Sonraki ve İlk sayfa ile gezinin. Hizmet, kayıtlı kaynak ve bekleyen talep sayılarını karşılaştırın. Varsa Hizmetleri gör bağlantısını açın. Hazır olmayan sayfalarda bağlantı görünmez. Süresi dolan hizmet veya alan adı doğrulaması uyarılarını ilerlemeden önce ele alın.

### Talebi kontrol edin

Bağlantılar bölümünde etkin kaynağı, talep edilen herkese açık HTTP veya HTTPS sağlık adresi ve beklenen HTTP 200 yanıtıyla ya da trafik serisi ve bölgeyle karşılaştırın. Sahipliği, izni ve Limitler ve hizmet kimlikleri bölümünü inceleyin. Talep tek başına kontrol başlatmaz. Operasyon ekibinin doğrulaması bekleniyor durumunda bu formun dışında eşleşen yetkili yapılandırma gerekir. Teste hazır olduğunda sahip doğrulamayı önizleyip gönderebilir.

### Yanlış talebi geri gönderin

Gereken düzeltme alanında Kontrol adresi, Beklenen yanıt, Seri veya bölge ya da Yetki seçin. Düzeltme iste ile geri gönderin. Sahibi nedeni görebilir ve talebi düzenleyebilir. Hizmetin bekleyen testi veya planlanmış etkinleştirmesi geçersiz olur. Mevcut etkin kaynak korunur.

### Testi değerlendirin

Testler bölümünde önceki ve önerilen kaynağı, sayfa bağlantısını, hizmet kimliğini, bağımlılıkları, sürümü, hedef sahibini, beklenen işareti, kotayı ve UTC etkinleştirme dakikasını inceleyin. Testler erişilebilirlik hesabına katılmaz. DNS, TLS, bağlantı, zaman aşımı, yanıt veya işaret hatasında nedeni sahibiyle düzeltip yeni test isteyin. Bekleyen sonuç için Yenile seçeneğini kullanın. Önerilen kaynak elle yönetimse test başarısı dış kontrol yapıldığı anlamına gelmez. Onay verilirse planlanan geçiş anında otomatik kayıt kapanır.

### Etkinleştirmeyi onaylayın

Test başarılı ise Geçerlilik sonu alanına bakın. On dakikalık test geçerliliği gelecekteki etkinleştirme dakikasını kapsamalıdır. O dakikadan önce beş dakikadan yeni oturumla Etkinleştirmeyi onayla seçeneğini kullanın. Önce Planlandı, ardından Uygulandı durumunu ve yeni verileri kontrol edin. Beklemede, Değiştirildi veya süresi dolmuş durumlarında sahip yeniden göndermeden önce güncel yetki, hedef, kota ve zamanı inceleyin.

### Hizmet sağlığını yorumlayın

Veri varsa Hizmet sağlığı bölümünde Bugün veya 7, 30 ve 90 günlük dönemleri karşılaştırın. Son değerlendirme, erişilebilirlik, kapsam, kesinti, kısmi aksama ve bilinmeyen süreyi inceleyin. Bilinmeyen süre hizmetin çalışıp çalışmadığını göstermez. Geç gelen ölçümler günlük geçmişi değiştirebilir. Kontrollerde bölgeleri, son saatte başarılı kontrolleri, p50, p95, örnek sayısı ve bildirilen sertifika bitişini karşılaştırın. HTTP tek başına TLS doğrulaması sağlamaz. Başarılı HTTPS kontrolünde bildirilen sertifika bitimine 14 gün veya daha az kaldığında Yenilemeyi kontrol edin uyarısı görünür.

### Eksik veriyi izleyin

Veri alınıyor bağlantı durumunu gösterir. Hizmet sağlığını ayrıca değerlendirin. Gerçek trafikte başarılı ve hatalı istekleri, tam veri aralıklarını ve son aralığı karşılaştırın. Eksik veya eski trafik verisinde dışa aktarıcının kapanan her dakikayı gönderdiğini doğrulayın. Bölgesel ölçüm eksikse ölçüm noktalarının kapsamını inceleyin. Elle güncellemede otomatik ölçüm yoktur.

### Yüzdelerin paylaşımına karar verin

Günlük yüzdeler için karar ekranı yalnızca güncel ve uygun kuralda belirlenmiş iki inceleyiciye görünür. Sürümü, İnceleme kaydı ve bitişi doğrulayın. Beş dakikadan yeni oturumla altı haneli Yeni doğrulama kodu girip Yüzdeleri yayımla veya Yüzdeleri kaldır için Talep et seçeneğini kullanın. Diğer inceleyici beş dakika içinde kendi yeni koduyla aynı işlem için Onayla seçeneğini kullanmalıdır. Yeniledikten sonra Onaylı veya Gizli durumunu kontrol edin. Onaydan sonra ziyaretçiler uygun hizmet oranlarını görebilir. Kayıt tam 00.00 UTC’de başlarsa o gün, aksi halde sonraki UTC gününden itibaren veriler uygundur. Karar en fazla 90 gün geçerlidir.

### Görünürlüğü ve sınırları kontrol edin

Günlük açık yüzdeler uygun UTC verisine bağlıdır. Erişilebilirlik için en az 20 bilinen dakika, kapsam için 20 beklenen dakika ve istek başarısı için 20 deneme gerekir. Kod kontrolü beş dakikada beş denemeyle sınırlıdır. İzleme değişikliklerinde kişi başına kayan bir dakikada 120 deneme yapılabilir. Oturum ve form doğrulamasından sonra sayılan başarısız veya çakışan denemeler de buna dahildir. Karar değiştiyse tekrar denemeden önce yenileyin.

<a id="admin-cases"></a>

## İncelemeyi koordine edin

**Admin paneli** · `/cases`

Uyarılar ve taslaklar müdahale ekibine özeldir. Kamuya duyuru ayrı yayın süreci gerektirir.

### Kuyruğu değerlendirin

operations rolü ve atanmış izleme alan adları olan görevliler İncelemeler bölümünü kullanır. Tümü, Devam edenler veya Kapatılanlar ile süzün. Daha eski incelemeler ile ayrı Eksik bölgesel kontroller listesindeki Daha eski uyarılar bağlantılarını kontrol edin. İncelemeyi aç ile hizmet etkisi, kapsama boşluğu ve düşük trafikte hatayı ayırt edin.

### Kanıtları okuyun

Etkilenen hizmeti, bağımlılığı, sorumluyu, açılışı, son belirtiyi, ilk ve son kanıtı ve sağlıklı kontrolleri karşılaştırın. Sonraki kontrol ve üst ekibe bildirim durumunu inceleyin. Nöbetçi kutusu altında teslim edilen, bekleyen ve durdurulan bildirimleri ayırın. Aylık kanıtlar bölümünde İlk ölçüm ve Düzeltilmiş değerleri ile geçici ve kesinleşmiş dönemler ayrılır. Kısmi dönemleri yorumlarken bilinen ve beklenen dakikaları, kapsamı, erişilebilirliği ve istek başarısını kontrol edin. Nöbetçi kutusuna teslim, ilgili ekip için kayıt oluşturulduğunu belirtir. E-posta teslimi doğrulanmaz. Açık kayıtta sonraki kontrol saati aşılırsa görev süreci 30 dakikada bir üst ekibe yeni sinyal üretir.

### Sorumluluğu alın

Üstlen ile başlayıp Müdahaleye başla veya İyileşmeyi izle ile devam edin. Müdahaleden gözleme İyileşmeyi izle ile geçin. Belirti tekrarlarsa müdahaleye dönün. Aşama değiştiğinde işlemi yapan görevli sorumlu olur ve açık kaydın sonraki kontrolü 30 dakika sonrasına ayarlanır. Devir sırasında sorumluluğu açıkça belirtin.

### İlgili kayıtları bağlayın

Sunuluyorsa aynı sayfa ve bağlantı için açık bir Koordinasyon kaydı seçin. Numarayı, sürümü, hizmeti ve belirtiyi karşılaştırın. Kayıtları bağla ile ilerleyip Bağlı kayıtlar bölümünden doğrulayın. Tek düzey desteklenir. Yeniden açılan incelemeler için koordinasyona tekrar karar verin.

### Özel güncellemeyi kaydedin

Özel taslak bölümünü açın. Etkilenen hizmet altında doğrulanmış etkiyi ve sonraki güncelleme zamanını en fazla 1.000 karakterle yazın. Özel taslağı kaydet seçeneğini kullanın. Metin ekip içinde kalır. Durum veya kanıt değişirse tekrar göndermeden önce güncel ayrıntıları ve taslağı karşılaştırın.

### İyileşmeyi doğrulayıp kapatın

İzleme sırasında İncelemeye hazır durumunu, en az üç sağlıklı kontrolü ve bağımlılıklar dahil güncel ve eşleşen kanıtı bekleyin. Uygunsa İyileşmeyi doğrula ve kapat seçeneğini kullanın. Güncel kanıt gerekiyor uyarısında izlemeyi sürdürün. Ölçüm kapsamı sona erdiği için kapanan kayıtta iyileşme doğrulanmamıştır.

### Yanlış alarmı inceleyin

İnceleme referansı alanına false-alert- ile başlayan ve ardından 1–40 küçük ASCII harfi, rakam veya kısa çizgi gelen bir referans girin. İncelemeyi kaydet seçeneğini kullanın. İkinci inceleme bekleniyor ve Son tarih bilgilerini kontrol edin. Başka bir görevli aynı referansı kanıt değişmeden 30 dakika içinde doğrulamalıdır. Geçersizleşen inceleme yeniden başlar. İncelemelerde kişi başına kayan bir dakikada ayrı 120 deneme sınırı vardır. Oturum ve form doğrulamasından sonraki başarısız ve çakışan denemeler de sayılır. Müşteri işlemlerinde her müdahale sorumlusu oy verirken doğrulaması beş dakikadan yeni olmalıdır. İlk oturum geçerli kalmalıdır.

<a id="admin-diagnostics"></a>

## Sistem ve teslimat gecikmelerini inceleyin

**Admin paneli** · `/diagnostics`

Önce süreç sağlığını ve kuyrukları okuyun. Abone gönderimlerini kurtarmak için bağımsız kanıt, canlı kullanım için ayrıca izin gerekir.

### Sistem durumuyla başlayın

Telemetri açıkken operations rolündeki görevliler Sistem sağlığı bölümünü görür. Varsa Önce kontrol edin bölümüyle başlayın. Süreklilik kilidi, planlı bakım ve duraklatılmış yazma durumunu etkin sürüm ve kurtarma kaydıyla karşılaştırın. Bağımsız kayıtlar uyuşana kadar değişiklikleri kapalı tutun. Ekranda uyarı bulunmaması tek başına hazır olunduğunu göstermez.

### Süreç göstergelerini okuyun

Sürümün ilk 12 karakterini okuyun. İstatistikler son başlatmadan itibaren birikir. Son hataları, yavaş işlemleri ve retleri İstekler ve işler altındaki sayılar, milisaniye cinsinden ortalama, hata ve retlerle karşılaştırın. Yerleşik ve öbek belleğini, işlemci süresini, olay döngüsü p99 ve kullanım oranını, görev hatalarını, temizleme gecikmesini, açık başvuruları, ileti yaşını ve yayın bekleyenleri inceleyin. Yeni ölçüm için sayfayı yenileyin.

### Eksik ölçümü kesintiden ayırın

Değerlendirme 60 saniye veya daha fazla gecikirse görev sürecini ve son tamamlanan dakikayı inceleyin. Eksik kontrollerde iki gözlemciyi ve kuyruklarını, trafikte dışa aktarıcıyı ve makbuzları karşılaştırın. Kapsam sorunlarını izleme sorumlusuna iletin. Tekrarlanan yayın denemesi veya geciken DNS kontrolünde alan adı doğrulamasını inceleyin ve yetkili iki ağ karşılaştırmasını isteyin. Durdurulan bakımı ilgili çalışma alanına yönlendirin.

### HodeConnect durumunu inceleyin

Varsa E-posta incelemesi · en eski 10 iş ile başlayın. Erişim, İşlemler, Uyarılar ve Faturalama kanallarını ayrı ayrı inceleyin. Son sorguyu, olay gecikmesini, kimliğin kalan süresini, içerik iznini, kota sürümünü, uyarı ve uygulama durumunu, hız sınırını ve eşleşmeyen olayları kontrol edin. Kabulü doğrulanmış teslimatla, eksik kanıtlarla, iptal istekleriyle ve belirsiz sonuçlarla karşılaştırın. Kabul tek başına teslimatı kanıtlamaz. Belirsiz iletiyi yeniden göndermeyin.

### Abone işlemini hazırlayın

Abone işlemleri bölümünü yalnızca sunulduğu yerde kullanın. Provaları yalıtılmış sentetik alıcıyla sınırlayın. En eski işi ve belirsiz gönderimi, çıkışları, şikâyetleri, hataları ve eşleşmeyen makbuzları inceleyin. Gönderim istisnaları ve Önceki istisnalar kayıtlarını tekrar göndermeden okuyun. İşlem için beş dakikadan yeni oturum gerekir. Sınır hesap başına dakikada 120 denemedir. İstendiğinde Kanıt SHA-256 alanına bağımsız kayıttan 64 küçük onaltılık karakter girin.

### Belirsizliği ve ayrılmış kotayı yönetin

Kalıcı iptal, ayrılan kotanın bırakılması, mutabakat, gönderici değişikliği ve yeniden açma işlemlerinin her birinde aynı kararı beş dakika içinde iki ayrı operatör doğrulamalıdır. İkinci operatör gerekli ifadesi kararın beklediğini gösterir. Tekrar göndermeden kalıcı olarak iptal et seçeneğini yalnız incelemeden sonra kullanın. Gönderim durur ve belirsiz kullanım kotadan ayrılmış kalır. Yalnızca kabul edilmediği belgelenmişse ayrıca Belgelenmiş reddi onayla ve kotayı serbest bırak seçeneğini kullanın. Kullanım mutabakatı beklerken kalıcı iptal veya kota bırakma yapılamaz. Önce mutabakatı tamamlayın.

### Kurtarma sonrasında karşılaştırın

Günlük tutarlılığı altında kök, tanık, sıra, yedek ve son kaydı bağımsız kayıtlarla çevrimdışı karşılaştırın. Grubu ve kanıtı doğrulayın. Bağımsız sonuç istenirse belgeli ret için refused yazın. Kabul için 13 haneli UTC milisaniye zamanı, eğik çizgi ve makbuzun SHA-256 özetini girin. Bu grubu doğrula ve duraklatmayı sürdür seçeneğini kullanın. Kalan gruplar için yineleyin. Kanıt eksik veya tutarsızsa gönderimi kapalı tutarak inceleyin. Özet 64 küçük onaltılık karakter olmalıdır. Kabul zamanı gönderim başlangıcından beş dakika öncesi ile güncel sistem saatinin bir dakika sonrası arasında, sınırlar dahil olmalıdır.

### Gönderici değişikliğini doğrulayın

Farklı bir gönderici yapılandırıldıysa Duraklatılmış gönderici değişimini onayla işleminden önce eski ve yeni kimlikleri karşılaştırın. Günlük konumları eşleşmelidir. Bekleyen işler, çözümlenmemiş kota ayırmaları, son 90 gün içindeki gönderimler veya kabuller ve kalan geri bildirim kayıtları işlemi engelleyebilir. Değişiklikten sonra yeniden açma için doğrulanmış yeni yedek gerekir.

### Yeniden açmayı ayrıca doğrulayın

Gönderimi yeniden aç yetkili ortamda ayrı bir karardır. Önce gönderici eşleşmesini, günlük konumunu, kullanım mutabakatının tamamlandığını ve belirsiz gönderim kalmadığını doğrulayın. Gönderici değiştiyse doğrulanmış yedeğin özetini girin. Kayıt değiştiyse yenileyip kanıtı tekrar karşılaştırın. İç duraklatmanın kaldırılması üretim izni sağlamaz.

### Bağımsız silme kanıtını doğrulayın

Alan adı için ayrıca privacy yetkisi olan iki operations görevlisi silme makbuzunu, alan adını, sayfayı ve kanıtı beş dakika içinde bağımsız doğrulamalıdır. Eşleşen kanıtla Amaç · yedek silme kutusunu işaretleyip Yedek silme işlemini ikinci inceleyen ile doğrula seçeneğini kullanın. Bu işlem tamamlanan silmenin incelemesini kaydeder. Form yedeği silmez.

### Korumaları sürdürün

Ek privacy rolü atanmış alan adlarındaki çıkışları, suppression rolü gönderim engellerini kapsar. En az 90 günlük uygun kayıtlarda referansı doğrulayın ve Korumayı sürdür ve 90 gün sonra incele için kanıtı girin. Tek inceleyiciyle yapılan bu işlem korumayı sürdürür. Diğer korunan kayıtlar ile devam edin.
