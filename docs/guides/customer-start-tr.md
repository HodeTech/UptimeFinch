# Müşteri rehberi · İlk başvurudan yayına

[Rehber dizini](customer-tr.md) · [İzleme ve teknik entegrasyon](customer-monitoring-tr.md) · [Yönetim paneli](customer-workspace-tr.md)

**28 Aralık 2026 · UptimeFinch `9b3ad52`.** Bu rehber müşteri tarafındaki **Yönetim Paneli** içindir. [Sürüm ve kabul kaydı](../evidence/pr-9-remediation.md#merge-and-verification) uyarınca müşteri işlemleri yalıtılmış ortamda sınandı. Paylaşımlı CX33 paketi bakım kilidiyle gelir. Genel kayıt, canlı e-posta, gerçek tahsilat ve herkese açık hizmet için devreye alma onayı yoktur. Deneme ortamında yalnızca size verilen test verilerini kullanın. DNS'i değiştirmeyin, havale yapmayın, gerçek alıcı veya canlı izleme hedefi eklemeyin. Aşağıdaki DNS, ödeme ve yayın adımlarını gerçek ortamda ancak ilgili hizmet devreye alındığında ve kurumunuzla yetkilendirildiğinde uygulayın.

## Hangi yoldan başlamalısınız?

| Ekranınız veya göreviniz | İzlenecek yol |
| --- | --- |
| **Giriş ve yeni talepler duraklatıldı** | Bu kurulum başvuru almıyor. Girdiğiniz bilgiler kaydedilmez. Kurumunuzun erişim sorumlusuna başvurun. |
| **Başvurular** (`/applications`) | Müşteri işlemleri açık. [Hesabınızla](#hesap-ve-giriş) başvurun. [Sayfa ve hizmetleri](#sayfa-ve-hizmetler) hazırlayın, gerekirse [JSON aktarın](#json-ile-hizmet-aktarma), sonra [ücreti inceleyin](#kontrol-ve-ödeme). |
| **Yeni sayfa** (`/setup`) | Alan adı davetine bağlı pilot sahibiyseniz [pilot kurulumunu](#davetli-pilotta-yeni-sayfa) izleyin. Bunun ayrı bir formu ve JSON biçimi var. |
| Var olan platforma ekip daveti | Hesabınızla giriş yapın. Gerekirse **Ekip erişimi → Hesap kodum** bilgisini yöneticinize iletin. **Davetlerim** bölümünde kapsamı ve rolü kontrol edip daveti kabul edin. Aynı platform için ikinci bir başvuru açmayın. [Üyelik ve yetkiler](customer-workspace-tr.md) |
| Yayına hazır özel çalışma alanı | [Yayın koşullarını](#özel-çalışma-alanından-yayına) inceleyin. Adres açıldıysa **Sayfayı yönet** ile devam edin. |

Yönetim panelinin adresi `https://management.uptimefinch.com` olarak tanımlıdır. Testte size verilen ortam adresini kullanın. Aşağıdaki `/` ile başlayan yollar bu panelde açılır. Müşteri hesabı UptimeFinch çalışanlarının admin paneline erişim sağlamaz.

## Hazırlık

1. **Kapsamı belirleyin.** Hangi ürünün hangi ortamı için, hangi ziyaretçilere, hangi hizmetleri göstereceksiniz? Hazırlık ve üretim kayıtlarını ayırın. İki ürün için aynı hizmet adını kullanıyor olsanız bile izleme verisini, aboneleri veya erişim bilgilerini kopyalamayın.
2. **İnsanları görevlendirin.** Başvuruyu yönetecek sahip, DNS yöneticisi, teknik izleme sorumlusu, kesinti sırasında açıklama yazacak ve onaylayacak ekip, yedek yayıncı, gizlilik ve finans sorumlularını belirleyin. Hizmet adları ve hangi verilerin kamuya açıklanabileceği üzerinde anlaşın. Formda bunların tümü için alan yoktur. Paneldeki görevleri çalışma alanı hazır olduğunda atayacaksınız.
3. **Adresleri ayırın.** Örnek ürün alan adı `example.com`, ziyaretçi adresi `status.example.com`, kontrol hedefi `https://api.example.com/health`. Bunlar gösterim amaçlıdır. Durum sayfasının kendi adresini kontrol hedefi olarak vermeyin.
4. **İlk ay ödemesini ve devam süresini netleştirin.** Dış müşteri ile Relavium gibi bir HodeTech ürünü aynı başvuru kontrollerinden geçer. Kurum içi olmak otomatik indirim sağlamaz. İlk ay için tam indirim gerekiyorsa o paket ve hesap için geçerli **%100 ilk ay kuponunu** başvuru sahibine özel kanaldan ilettirin. Sonraki dönem için [özel Scale erişimi](#coupon-types) ayrı bir işlemdir.

**Örnek hizmet seçimi.** Bir yapay zekâ platformunda istemci oturum açabiliyor ancak yanıt alamıyorsa ziyaretçi “Oturum açma” ve “Yanıt üretme” satırlarını ayrı görmek ister. Bir öğrenme platformunda “Derslere erişim” ve “Ödev yükleme” ayrı aksayabilir. Her satır için “Bu hizmet aksadığında hangi kullanıcı işi etkilenir?” sorusunu yanıtlayın. Sunucu isimleri, müşteri adları, dahili hata ayrıntıları ve anahtarlar eklemeyin.

## Hesap ve giriş

1. **Yeni hesap** için `/signup` yolunda **Paketinizi seçin** ekranından açık bir paketi genişletin. Örneğin **Team ile devam et** seçeneğini kullanın. **Mevcut hesap** için **Hesabınız var mı? Giriş yapın** veya `/signin` yolunu kullanın. Pilotta davet edilen iş adresi gerekir. Müşteri işlemlerinde satış ekibi bir başvuru sahibi daveti oluşturduysa 24 saat içinde aynı adresle doğrulamayı tamamlayın. Davet, erişim rolü veya yayın izni vermez.
2. **İş e-postası** alanını doldurup **Kod gönder** seçeneğini kullanın. Aynı tarayıcıda kalın. Testte ekranın yönlendirdiği özel test kutusunu kullanın. Ekran adresin uygun olup olmadığını açıklamaz. Kullanılabilir en son e-posta kodunu **Doğrulama kodu** alanına yazıp **Doğrula** düğmesine basın. Kod en çok 10 dakika geçerlidir. Müşteri işlemlerinde beş deneme hakkı vardır. **Yeni kod iste** görünüyorsa en az 60 saniye bekleyin.
3. İlk kurulumda Google Authenticator'da **+** ile QR kodunu okutun. Aynı cihazdaysanız **Elle kurulum** bölümündeki anahtarı doğrulayıcıya ekleyin. Sonraki girişte mevcut kaydı kullanın. Güncel altı haneli doğrulayıcı kodunu girin. E-posta koduyla karıştırmayın. QR, anahtar veya kodları destek ekibiyle de paylaşmayın.
4. **Başvurular**'da **Taslağa devam et** görünüyorsa var olan başvuruyu açın. Uygun bir sahip daveti veya seçilen paket ilk taslağı başlatabilir. Listede taslak yoksa paket seçip **Başvuru başlat** düğmesine basın. Önceki başvurular sonuçlandıysa bu seçenek **Yeni başvuru oluştur** altında olabilir. Aynı anda tek açık başvuru yürütün. Scale kurumsal ekip hesabı yalnızca atanmış platformda çalışır. Başvuru için ayrı sahip hesabı kullanın.

**Yalnız ekibe katılıyorsanız** hesabınız yoksa `/signup` üzerinden oluşturun. Paket seçimi bir taslak oluşturabilir. Bu taslağı siparişe göndermeden **Ekip erişimi** menüsüne geçin, hesap kodunuzu yöneticinize iletin ve davetinizi kontrol edin.

**Oturum ve kurtarma.** Müşteri işlemlerinde 15 dakika hareketsizlik veya en geç sekiz saat sonunda oturum kapanır. Kurumsal kimlik süresi daha kısa olabilir. Hassas işlemlerde doğrulamanız beş dakikadan daha yeni olmalıdır. Panelde sunuluyorsa **Hesap → Yeniden doğrula** yolunu kullanın. Oturumunuz tamamen kapandıysa yeniden giriş yapın. Davetli pilotta oturum 30 dakika sürer.

- Kod gelmiyorsa iş adresi, davet, test kutusu veya spam klasörünü kontrol edin. Telefon saatini eşitleyin. Önceki adımın süresi dolduysa **Tekrar başla** ile yenileyin. Bir doğrulayıcı kodunu iki kez kullanmayın.
- Henüz platform veya ekip üyeliği bulunmayan uygun bir yerel başvuru hesabında **Hesap → Başvuru kurtarma kodu oluştur** seçeneğiyle kodu önceden alın. Güvenli bir yerde saklayın. Yeni kod öncekinin yerini alır. En fazla 30 gün geçerlidir. Cihaz kaybında **Erişimi kurtar** (`/recover`) üzerinden iş adresinizi doğrulayın, e-posta kodu ve kurtarma kodunu ilgili alanlara yazın, doğrulayıcıyı yeniden kurun. İşlem başlarken mevcut oturumlar kapanır. Tamamlandığında kurtarma kodu tüketilir ve geçiş anahtarları kaldırılır. Kesinti olursa ilk süre dolmadan işlemi yeniden başlatın.
- Destekli kurtarma için önce iki UptimeFinch yetkilisiyle kimlik kontrolünü tamamlayın. İkinci yetkili ilk onaydan itibaren beş dakika içinde onay vermelidir. İkinci onaydan sonra kurtarmayı 15 dakika içinde tamamlayın. **Kurtarma kodu** alanını yalnızca bu akışta boş bırakın. Kurumsal kimliğe bağlıysanız kurumunuzun giriş ve kurtarma sürecini izleyin. **Kuruluşunuzla giriş yapın** ve **Scale ekip girişi (SAML)** yalnızca yapılandırıldıkları ortamlarda görünür. Davetli pilotta gerektiğinde **Giriş yapamıyor musunuz? → Kayıp cihaz desteği** yolunu kullanın.

## Sayfa ve hizmetler

**Hizmet başvurusu** dört adımdan oluşur. **Sayfa → Hizmetler → Kontrol → Ödeme**. İlk düzenlemelerinizi saklamak için **Kaydet ve ödemeye geç** adımına ulaşın. Önizleme kaydetmez. Başvurunun gönderilmesi ayrıca onay ister.

### Sayfa

| Alan | Nasıl doldurulur? |
| --- | --- |
| **Kuruluş adı** | Başvuran şirket veya ekip. Tek satır, en fazla 64 karakter. |
| **Durum sayfasının başlığı** | Her dilde aynı başlık görünür. Tek satır, en fazla 64 karakter. Örneğin “Atlas Hizmet Durumu”. |
| **Ürünün alan adı** | Kontrolünüzde olan alan adı. Örneğin `example.com`. Protokol, port veya yol eklemeyin. Form sınırı 238 karakter. |
| **Durum sayfasının adresi** | Ürün alan adının kullanılmayan, en fazla 238 karakterlik bir alt alanı. Örneğin `status.example.com`. Mevcut bir sayfanın, ayrılmış bir adresin veya başka bir sayfanın etkin kontrol hedefinin adresi kabul edilmez. |
| **Sayfanın ana dili** | Ziyaretçinin tarayıcı diline karşılık bulunamazsa gösterilecek dil. Panel dilini değiştirmez. |
| **Hizmet paketi** | Açık paketlerden birini seçin. Limitleri aşağıda ve formda karşılaştırın. |
| **Ek diller** | İsteğe bağlı. Türkçe, İngilizce, Almanca, Fransızca ve İspanyolca arasından sürdürebileceğiniz dilleri seçin. Duyurular için seçtiğiniz her dilde metin hazırlayın. |
| **Vurgu rengi → Bağlantı ve düğme rengi** | Orman yeşili, Erik moru, Grafit grisi veya Okyanus mavisi. Bağlantılarda ve düğmelerde kullanılır. |

| Paket | İlk ay tabanı (USD, vergi öncesi) | Sayfa | Üye | Hizmet / sayfa | HTTP(S) hedefi | Trafik serisi | Alan adı | Abone | Aylık e-posta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Launch | 19 | 1 | 3 | 15 | 3 | 5 | 1 | 250 | 1.500 |
| Team | 59 | 3 | 10 | 35 | 8 | 15 | 3 | 2.000 | 10.000 |
| Scale | 199 | 10 | 25 | 50 | 25 | 40 | 10 | 10.000 | 60.000 |

Bu tablodaki tutarlar [paket kataloğunun](../../src/domain/catalog.json) `2026-12-23.1` sürümündeki başvuru tabanlarıdır. Scale seçim ekranında başlangıç fiyatı gösterilir. Siparişten önce **Ödenecek tutar** değerini kontrol edin. Aynı doğrulanmış kuruluşun platformları aynı paketi kullanır. Sayfa, üye ve izleme kapasitesini değerlendirirken kuruluşun mevcut kullanımını ve ayrılmış yerleri de hesaba katın. Aynı alana ikinci deneme tanımlanmaz.

**İkinci bir platform eklemeden önce** ürün ve sahiplik kapsamını operasyon ekibiyle doğrulayın. Aynı kuruluşta hazırlanan veya hazır ve kapanmamış bir platform varsa bunlardan en az birinin sahibi başvurmalıdır. Ayrı ürün ve alan adı gerekir. Aynı alan adı veya kuruluş ve ürün birleşimiyle ikinci bir deneme başlatılamaz. Devir gerekiyorsa siparişten önce çözün.

### Hizmetler

1. **Hizmetlere geç** düğmesini kullanın. Betiklerin devre dışı olduğu tarayıcıda aynı formun hizmetler bölümüne ilerleyin.
2. İlk **Hizmet adı** alanına ana dilde görünen adı yazın. Tek satır kullanın. Üst sınır 240 karakterdir. Diğer dil alanlarını boş bırakırsanız ana dildeki ad kopyalanır. Her dilde adlar birbirinden farklı olmalıdır. Büyük/küçük harf farkı yeterli değildir. `<` ve `>` kullanmayın.
3. Her hizmet için **İzleme yöntemi** seçin. Yöntemleri aşağıdaki tabloya göre doldurun. Gerekli bilgi hazır değilse **Elle güncelleme** ile başlayın.
4. **+ Hizmet ekle** ile her bağımsız işlevi ayrı satıra girin. Boş veya gereksiz satırları **Bu hizmeti kaldır** ile işaretleyin. Formdan ayrılmadan **Kaldırıldı · Geri al** ile geri alabilirsiniz. En az bir hizmet kalmalıdır.
5. **Sayfa bilgileri** ile önceki adıma dönüp alanları düzeltebilirsiniz. Hizmet adlarını ve yöntemleri karşılaştırmak için **Başvuruyu kontrol et** seçeneğini kullanın.

| Yöntem | Alanlar ve örnek |
| --- | --- |
| **Elle güncelleme** | Ad yeterlidir. Ekip değişiklik olduğunda duyuru yayımlar. Otomatik kontrol çalışmaz. |
| **HTTP / HTTPS sağlık kontrolü** | **Sağlık kontrolü adresi** için ürün alanında veya onun bir alt alanında, herkese erişilebilir, doğrudan HTTP 200 dönen sabit bir uç seçin. Sorgu, `#`, kimlik bilgisi, özel port ve yönlendirme kullanmayın. HTTPS seçildiğinde sertifika da denetlenir. **Beklenen yanıt** için `{"ready":true}` karşılığında `ready`, düz `ok` yanıtında `ok` yazın. Boş bırakırsanız `ready` kullanılır. |
| **Gerçek trafik · başarılı ve hatalı istekler** | **Trafik serisi kimliği** için geliştiricinizle üzerinde anlaştığınız benzersiz bir değer kullanın, örneğin `checkout-api`. **Trafik kapsamı** olarak **Tüm bölgeler**, **Bölge A** veya **Bölge B** seçin. Ürün dakika bazında toplu sayaç göndermelidir. Kimlik girmek veri üretmez. |

Beklenen yanıt sözcüğü ve trafik kimliği küçük İngilizce harfle başlar. Toplam uzunluk 1–64 karakterdir. Kalan karakterler küçük İngilizce harf, rakam veya kısa çizgi olabilir. Tercihler özel izleme talebidir. Başvuruyu göndermek veya sayfayı açmak, bir kontrolü çalıştırmaz. [Hedefin yetkilendirilmesi, bağlantı durumu ve ilk verinin doğrulanması](customer-monitoring-tr.md) için teknik adımları izleyin.

## JSON ile hizmet aktarma

Çok sayıda hizmeti topluca tanımlayacaksanız bu yolu kullanın. Hizmetleri elle girdiyseniz [kontrol adımına](#kontrol-ve-ödeme) geçebilirsiniz.

1. **Sayfa** alanlarını doldurun. **Hizmetler → JSON dosyasından hizmet aktar → Şablonu indir** yolunu izleyin. İndirilen `manifest.json` bu başvurunun kayıtlı sürümüne aittir. Henüz kaydetmediğiniz değişiklikler dosyaya girmez. Başka bir başvurunun dosyasını yüklemeyin.
2. İndirilen dosyada `version` değeri `"1.0"` kalır. `scope`, `owners`, `map`, `release`, `page.key`, `page.hostname`, `page.fallbackUrl` ve `page.environmentName` alanlarını değiştirmeyin. Dosyadaki hazırlık adreslerinin yerine kendi adresinizi yazmayın. Gerçek sayfa adresi, başlık, kuruluş, alan adı, paket ve renk formdan gelir. `page.productName` ve `page.titles.en`, `page.titles.tr` dosya bilgileri olarak kalır. Bu örnekte bunları da koruyun. Başvurudaki `key` yalnızca dosyadaki eşleme içindir. Açılışta üretilen `publicKey` farklıdır. İzleme ve geçmiş aktarımında paneldeki güncel anahtarı alın.
3. Dosyanın `components` **değerini** aşağıdaki diziyle değiştirin. `components` anahtarı ve dosyanın geri kalanı korunmalıdır. Yüklerken tam dosyayı seçin.

```json
[
  {
    "key": "sign-in",
    "labels": { "en": "Sign in", "tr": "Oturum açma" },
    "source": { "kind": "manual" },
    "dependsOn": []
  },
  {
    "key": "content-api",
    "labels": { "en": "Response generation", "tr": "Yanıt üretme" },
    "source": { "kind": "manual" },
    "dependsOn": []
  }
]
```

4. Her hizmete kalıcı ve farklı bir `key` verin. Küçük İngilizce harfle başlayıp küçük İngilizce harf, rakam veya kısa çizgiyle sürdürün. Sınır 64 karakterdir. `labels` içinde hem `en` hem `tr` olmalıdır. Her dilde adlar benzersiz, NFC biçiminde ve 1–240 karakterlik tek satır olmalıdır. Baştaki, sondaki ve art arda gelen boşlukları kaldırın. Elle yönetilen hizmetlerde `dependsOn` boş dizidir. Dış izleme kullanılan kurulumda dosyaya yalnızca `manual` hizmetler ekleyin. Bağlantıları sonraki adımda formdan isteyin. Önceden yapılandırılmış teknik kaynaklarınız varsa **Dosyadaki kaynak ayarlarını koru** seçeneğini kontrol edin. Değişiklikten önce [manifest sözleşmesini](../reference/onboarding-manifest.md) teknik sorumlunuzla karşılaştırın.
5. UTF-8 ile kaydedilmiş en fazla 65.536 baytlık JSON dosyasını seçin. **Dosyayı önizle** seçeneğiyle sonucu görün. Hizmet listesi ve izleme talepleri önizlemede dosyanın içeriğiyle değiştirilir. Önceki listeyle birleştirme yapılmaz.
6. Önizleme İngilizce ve Türkçe ile açılır. Ana dil bu ikisinden biriyse korunur, diğer durumlarda panel dili kullanılır. **Bilgileri düzenle** yoluyla ana dili, ek dilleri, çevirileri ve tüm izleme taleplerini yeniden kontrol edin. **Başvuruyu kontrol et** ile yeni önizlemeye geçin.

**Dosya reddedilirse** gösterilen alan yolunu izleyin. `components[0]` ilk hizmeti gösterir. Yinelenen alan, fazladan anahtar, yorum ve sondaki virgülleri kaldırın. İç içe en fazla 16 düzeye izin verilir. Form bilgileri ve dil ekleriyle birlikte başvuru 327.680 baytı geçemez. Elle girişe dönmek için dosya seçimini kaldırın. Kayıtlı taslak önizleme hatasından etkilenmez. Dosyaya kişisel veri, parola, erişim anahtarı veya banka bilgisi eklemeyin.

## Kontrol ve ödeme

1. **Başvurunuzu kontrol edin** ekranında adres, paket, her dildeki adlar ve izleme yöntemlerini okuyun. Görünüyorsa **Önce** bölümünü açın. **Değişen alanlar**, eklenen, değiştirilen veya kaldırılan hizmetler beklediğiniz gibi mi? Önizlemedeki **Bilinmiyor** henüz ölçüm olmadığını gösterir.
2. Düzeltmek için **Bilgileri düzenle**, değişikliklerden vazgeçmek için **Kaydetmeden dön** seçeneğini kullanın. Uygunsa **Paketi, pilot koşullarını ve seçtiğim dillerdeki sayfa metinlerini onaylıyorum.** kutusunu işaretleyip **Kaydet ve ödemeye geç** düğmesine basın. İlk kayıt size özel bir taslaktır. Adres rezervasyonu ilk gönderimle başlar.
3. **Ödeme ve başvuru** ekranında **Başvuru ayrıntıları** bölümünü açın. **Bilgileri kontrol et veya düzenle** ile geri dönebilirsiniz. Yeniden kaydederseniz indirimi tekrar kontrol edin. İlk gönderime kadar paketi ve alan adını değiştirebilirsiniz.
4. İlk ay kuponunuz varsa **Kupon kodu (isteğe bağlı)** alanına girip **Kuponu uygula** düğmesine basın. En fazla 64 karakter kullanın. Hesap, paket, geçerlilik süresi ve kullanım hakkı kontrol edilir. Kod yazıldığında önce indirim hesaplanır. Başvuruyu göndermek için yeni toplamı ayrıca onaylayın. **Son onay zamanı** kampanya bitişini geçemez ve en fazla beş dakika sonrasıdır. Kodu tekrarlamak mevcut süreyi uzatmaz. Süresi geçmiş veya iptal edilmiş kodu **Kuponu kaldır** ile temizleyin. Yeni tutarı kabul etmiyorsanız başvuruyu göndermeyin.
5. **İlk ay**, varsa **Kupon indirimi** ve **Ödenecek tutar** satırlarını karşılaştırın. Örneğin Team için vergiler hariç 59,00 USD, %25 indirimde 44,25 USD, %100 indirimde 0,00 USD görünür. İlk ay 15 günlük denemenin ardından başlar. Otomatik yenileme yoktur.
6. **Paketi, toplam tutarı ve hizmet süresini onaylıyorum.** kutusunu işaretleyin. Ücretli siparişte **Başvuruyu gönder ·** yanında gördüğünüz tutarı son kez kontrol edip düğmeye basın. Tam indirimde **Ücretsiz başvuruyu gönder** seçeneğini kullanın. Yanıt kesilirse yeni bir işlem başlatmadan önce **Başvurular** listesindeki güncel durumu kontrol edin.

### Havale ve geri çekme

- Ödeme ekranında **Havale gerekmiyor** görüyorsanız gönderimden sonra **%100 indirim uygulandı** bilgisini doğrulayın ve **Sipariş no** değerini saklayın. %100 indirim finans onayını atlar. Kurulum incelemesi ve yayın kontrolleri devam eder.
- Pozitif tutarda yalnızca **Havale / SWIFT** kullanılır. Kartla ödeme yoktur. **Havale bilgilerini gör** ekranında banka bilgileri görünmeden para göndermeyin. Ödeme kabul edilen ortamda belirtilen USD tutarını öderken açıklamaya **Havale referansı** değerini yazın. **Başvuru no** başvurunun takibi içindir.
- **Havale onayı için son tarih** ilk gönderimden yedi gün sonrasıdır. Onayı yalnızca UptimeFinch finans yetkilisi veya admin verir. Müşteri platformundaki yönetici bu işlemi yapamaz. Onaylanmayan sipariş süre dolduğunda kapanır. Ödeme yaptıysanız yeniden göndermeyin veya geri çekmeyin. Özellikle süre yaklaştıysa ya da sipariş kapandıysa referansla destek isteyin. Destek formuna banka giriş bilgisi yazmayın.
- **Henüz ödeme yapmadıysanız** onay bekleyen başvuruda veya bu siparişin düzenleme aşamasında sunulan **Başvuruyu geri çek** bölümünü açın. Havale yapmadığınızı onaylayıp **Ödeme yapmadan geri çek** seçeneğini kullanın. Sipariş kapanır, adres ve kupon kullanım hakkı serbest kalır. Sipariş kaydı ve referansı korunur. Süresi geçmiş bir kupon bu işlemle yenilenmez. Tam indirimli veya havalesi onaylanmış siparişlerde bu işlem yoktur. Bu durumlarda destek ekibine başvurun.

<a id="coupon-types"></a>

### İki kuponun farkı

| Hedef | Nerede kullanılır? | Sonuç |
| --- | --- | --- |
| İlk siparişte %1–100 indirim | Başvuru sahibi **Ödeme ve başvuru → Kupon kodu (isteğe bağlı)** alanını kullanır. | İlk ay tutarını düşürür. Tam indirimde havale beklenmez. Sonraki aylar için hak vermez. |
| Mevcut Scale platformuna sponsorlu erişim | Platform sahibi **Özel çalışma alanı → Paket ve ücretsiz kullanım kodları** veya **Paket ve faturalama** üzerinden doğru platformu seçer. | Geçerli özel teklif onaylanırsa ücretsiz erişimin bitiş tarihi değişir. Bu kod ilk siparişin tutarını değiştirmez. |

Özel Scale kodu için **Ücretsiz Scale erişimi → Özel kupon kodu → Kuponu incele** yolunu izleyin. Mevcut kampanya işlemi engelleyebilir. Yeniden doğrulama gerekirse hesabınızı doğrulayıp görünümü açın. **Mevcut bitiş**, **Ücretsiz erişimin yeni bitişi**, **Bütçe incelemesi**, haklar ve **Son onay zamanı** bilgilerini okuyun. Yalnızca doğruysa **Ücretsiz erişimi etkinleştir** seçeneğini kullanın. Erişim onay anında başlar. Kodu özel tutun. [Paket ve hesap yönetimi](customer-workspace-tr.md) bölümünden sonucu kontrol edin.

## Başvuruyu izleme ve düzeltme

E-posta beklemek yerine **Başvurular** listesinden doğru adresi açın. **Başvuru no** ve **Son değişiklik** bilgilerini kontrol edin. Başvurunun gönderilmiş halini **Gönderilen bilgileri göster** ile inceleyebilirsiniz.

| Durum | Sonraki işlem |
| --- | --- |
| **Taslak** | **Taslağa devam et** ile bilgileri tamamlayın. Kayıtlı ödeme adımı varsa tutarı ve kupon süresini yeniden gözden geçirin. |
| **Havale onayı bekleniyor** | **Havale bilgilerini gör** ile ödeme durumunu ve son tarihi kontrol edin. Kurulum incelemesi onay bekler. |
| **İnceleme sırasında** | **İnceleme durumunu gör** ile güncel talebi ve [DNS bilgilerini](#alan-adını-doğrulama) açın. |
| **Düzeltme istendi** | **Düzeltmeleri incele** ile gerekçeyi okuyun. Aşağıdaki düzenleme adımlarını uygulayın. |
| **Onaylandı · Kurulum sürüyor** | **Kurulumu takip et** ile ilerlemeyi izleyin. Yeni sipariş vermeyin. Kurulumun tamamlanması operatörün görevidir. |
| **Çalışma alanı hazır** | **Çalışma alanını aç** veya başvuru içindeki **Özel çalışma alanını aç** ile [yayın hazırlığına](#özel-çalışma-alanından-yayına) geçin. |
| **Sayfa açıldı** | **Sayfayı yönet** ile günlük işlere devam edin. |
| **Başvuru tamamlandı** | **Başvuru bilgileri → Platformlarınızı inceleyin** ile mevcut erişiminizi kontrol edin. Bu etiket tek başına sayfanın yayında olduğunu göstermez. |
| **Reddedildi** veya **Sipariş kapandı** | **Nedeni gör** ile gerekçeyi okuyun. Açıklama veya ödeme eşleştirmesi gerekiyorsa referansla destek isteyin. Aynı siparişe yeniden para göndermeyin. |

**Düzenleme.** Gönderilmiş başvuruda **Başvuruyu düzenle** düğmesi incelemeyi durdurur ve başvuruyu taslağa döndürür. İlk siparişin alan adı ve paketi sabit kalır. Son kaydedilen yayın adresi, farklı bir adres kaydedene kadar korunur. İstenen değişikliği yapın, önizleyin, koşulları kabul edip kaydedin. **İlk başvuru tutarı** bilgisini kontrol edip **Başvuruyu yeniden gönder** seçeneğini kullanın. İlk sipariş ve varsa havale referansı korunur. İkinci bir ödeme yapılmaz. Havale onay süresi uzamaz. Yeni gönderimden sonra DNS kodunu tekrar kontrol edin.

**Çakışma veya duraklatma.** **Kaydedilmemiş değişiklikler** görünüyorsa ekrandan ayrılmadan değişiklikleri güvenli bir yere kopyalayın. Diğer sekmeleri kapatıp güncel başvuruyu açın. Adres, paket, kupon veya toplam değişmişse önce karşılaştırın. Hatalı alanları düzeltip önizlemeyi yenileyin. Paket başvuruya kapalıysa açık paketleri inceleyin. Kayıtlı siparişiniz varsa yenisini oluşturmadan destek isteyin.

### Alan adını doğrulama

Gönderimden sonra **Alan adınızı doğrulayın** bölümündeki **Ad** ve **Değer** çiftlerini DNS yöneticinizle karşılaştırın. Deneme ortamında operatörün sağladığı sentetik doğrulamayı kullanın. Gerçek DNS işlemi yalnızca yetkilendirilmiş bir kurulum içindir.

| Tür | Örnek ad | Girilecek değer |
| --- | --- | --- |
| TXT | `_uptimefinch.example.com` | O anki başvuruda gösterilen, `uf-` ile başlayan tam doğrulama değeri |
| CNAME | `status.example.com` | Panelde gösterilen hedef, bu sürümde `edge.uptimefinch.com` |

- DNS yöneticisi ana sitenin kayıtlarını değiştirmeden iki kaydı ekler ve korur. Yönetim aracı alan adını kendisi ekliyorsa sonucun tabloda gösterilen tam adla eşleştiğini kontrol eder. Önceki başvurunun TXT kodunu yeni başvuruya kopyalamayın.
- UptimeFinch operatörü adresi ve HTTPS erişimini hazırlamalıdır. Başvuru sahibinin yalnızca DNS ekleyerek sayfayı herkese açması mümkün değildir. İnceleme ekibi kuruluşu, ürünü, önceki denemeleri, sahipliği ve kapasiteyi kontrol eder. Özel kurulumda öneriyi yapan ve onaylayan iki ayrı yetkili bulunur.
- İşlem bekliyorsa başvuru durumunu, doğru DNS adlarını, son kodu ve HTTPS hazırlığını kontrol edin. Bilgiler doğruysa başvuru numarası ve gözlediğiniz durumla destek isteyin. Deneme ortamı kapalıyken bunu canlı bir adresle sınamayın.

## Özel çalışma alanından yayına

1. **Özel çalışma alanı** ekranındaki **Hazır** ve **Erişim sonu** tarihlerini kontrol edin. Saatler UTC'dir. 15 günlük tek deneme çalışma alanı hazır olduğunda başlar. İlk sipariş varsa denemenin bitişinden itibaren bir ay eklenir. Sonraki ayda aynı gün yoksa o ayın son günü esas alınır. Yayını geciktirmek bu tarihleri ileri taşımaz.
2. Platform sahibi olarak **Yayın koşullarını incele** ile **Herkese açık yayın** ekranını açın. **Özel önizlemeyi incele** ile başlığı ve her dildeki hizmet adlarını son kez gözden geçirin. Bir yanlış varsa açmadan önce destek alın.
3. **Ekip görevleri** üzerinden platform kapsamındaki yetkileri kontrol edin. Aktif sahip dahil en az iki yönetici, iki kurtarma sorumlusu, birbirinden farklı bir asıl ve bir yedek yayıncı gerekir. Aynı kişi birden çok görev üstlenebilir. Bekleyen davetler ve yalnızca tek sayfada verilen görevler bu koşulu karşılamaz. [Ekip erişimini düzenleyin](customer-workspace-tr.md).
4. Adres onayı veya sahiplik bekleniyorsa DNS ve operatör adımlarına dönün. Erişim uyarısı varsa paket tarihlerini, bakım durumunu ve sayfa kapasitesini kontrol edin. Ayrılan izleme kaynakları da sınırlara tabidir.
5. **Hesabı doğrula** ile hesabınızı yeniden doğrulayın. Beş dakika dolmadan geri dönün. Yalnızca özel çalışma alanının sahibi doğru adreste **Sayfayı herkese aç** düğmesini kullanabilir. Asıl veya yedek yayıncıysanız ve sahibi değilseniz açılışı sayfa sahibinden isteyin. Sahiplik ve koşullar işlem sırasında yeniden sınanır. Bir engel çıkarsa ekranı yenileyip ilgili koşulu düzeltin.
6. **Sayfayı yönet** ile sonucu kontrol edin. İzin verilen ortamda ziyaretçi adresini oturum açmadan açıp başlığı, dilleri, hizmetleri ve bilinmeyen süreleri kontrol edin. Yönetim paneli değişikliği ile ziyaretçiye ulaşması arasında yayın işlemi vardır. Sorun sürerse adres, saat ve başvuru numarasıyla destek isteyin.
7. **İzleme bağlantılarını incele** görünüyorsa oradan, aksi halde yetkiniz varsa **İzleme** bölümünden [bağlantı durumunu](customer-monitoring-tr.md) takip edin. Başvuru sırasında istenmiş olması ölçümün başladığını kanıtlamaz. Sayfayı açma işlemi kendiliğinden e-posta göndermez.

Yayından sonra düzeltme, yetki kaldırma ve kapatma işlemleri için [Yönetim paneli rehberini](customer-workspace-tr.md) kullanın. DNS kayıtlarını silmeyi veya ikinci başvuru açmayı bir geri alma yöntemi olarak kullanmayın.

## Davetli pilotta yeni sayfa

Bu bölüm yalnızca belirli bir alan adı için davet almış, **Yeni sayfa** (`/setup`) seçeneğini gören sahipler içindir. Bu akışta ödeme ekranı ve özel çalışma alanından ikinci bir açılış adımı yoktur. Başvuru onaylandığında sayfa yayın için etkinleşir. Göndermeden önce kuruluşunuzun yayın iznini alın.

1. **Sayfa bilgileri** bölümünde **Ürün adı** alanına en fazla 64 karakterlik başlık, **Yayın adresi** alanına davetli alandaki kullanılmayan bir alt alan girin. Protokol ve yol eklemeyin. **Paket** ve **Vurgu rengi** seçin. Aynı platforma ikinci bir sayfa ekliyorsanız mevcut paket geçerlidir.
2. **Devam et → Diller → Sayfada gösterilecek diller** bölümünde en az bir dil işaretleyin. **Varsayılan dil** seçilenlerden biri olmalıdır. Betikler kapalıysa seçimden sonra **Dil seçeneklerini yenile** düğmesini kullanın.
3. **Hizmetler → Ziyaretçilerin göreceği adlar, her satıra bir tane** alanında her satıra farklı, en fazla 64 karakterlik bir ad yazın. Bu aşamada tüm diller aynı hizmet adlarını kullanır. En az bir hizmet gerekir. Paketin hizmet sınırına uyun. **Kurulumu incele** düğmesine basın.
4. Form yerine **JSON aktar** kullanacaksanız UTF-8 `.json` dosyası seçin veya **JSON içeriği** alanına yapıştırın. Sınır 32 KiB, yani 32.768 bayttır. **Doğrula ve önizle** ile devam edin. Aşağıdaki tam örnek davetli pilot biçimindedir. `version` sayısal `1` değeridir. `host` için size ayrılan test adresini kullanın. Bu dosyayı **Başvurular** ekranına yüklemeyin.

```json
{
  "version": 1,
  "title": "Atlas",
  "host": "status.example.com",
  "plan": "team",
  "color": "forest",
  "languages": ["tr", "en"],
  "primary": "tr",
  "services": ["Oturum açma", "API"]
}
```

5. **Önizleme** adımında adresi, başlığı, renk, dil ve hizmet listesini kontrol edin. **İzleme · isteğe bağlı** bölümünü açıp hizmet başına [izleme yöntemini](#hizmetler) seçin. Talep edilen her bağlantı ayrıca doğrulanır. **Düzenle** ile geri döndüyseniz bağlantı bilgilerini de tekrar kontrol edin. Hazırsa **İncelemeye gönder** düğmesine basın.
6. **Başvurunuz alındı** ekranında [DNS kayıtlarını](#alan-adını-doğrulama) kontrol edin. **İstenen düzeltmeleri inceleyin** uyarısı alırsanız nedeni okuyun. **Başvuruyu düzenle** ile düzeltip yeniden önizleyin ve gönderin.
7. İki ayrı pilot inceleyicisinin aynı sürümü onaylaması gerekir. İlk onay on dakika geçerlidir. Sahiplik, paket ve kapasite koşulları karşılandığında ikinci onay sayfayı etkinleştirir. İlk sayfanın onayıyla 15 günlük deneme başlar. Aynı platformdaki ek sayfalar mevcut bitiş tarihini kullanır. Yayından sonra [Yönetim paneli](customer-workspace-tr.md) ve [İzleme](customer-monitoring-tr.md) adımlarını izleyin.

## Kaynak ve doğrulama

| Konu | Uygulama ve denetim |
| --- | --- |
| Giriş, davet, kurtarma | [Giriş ekranları](../../src/release/access.ts) · [Hesap testleri](../../tests/release-accounts.test.ts) |
| Başvuru, içe aktarma ve diller | [Form ve manifest doğrulaması](../../src/release/admissions/proposal.ts) · [Düzenleyici testleri](../../tests/release-application-editor.test.ts) |
| Sipariş ve süreler | [Ödeme ekranı](../../src/release/admissions/payment-view.ts) · [Rezervasyon kuralları](../../src/release/admissions/reservations.ts) · [Ödeme testleri](../../tests/release-payment.test.ts) |
| İnceleme ve çalışma alanı | [Başvuru durumları](../../src/release/admissions/views.ts) · [Başvuru testleri](../../tests/release-admissions.test.ts) |
| Ekip ve açılış | [Ekip koşulları](../../src/release/team/authority.ts) · [Açılış](../../src/release/operations/opening.ts) · [Açılış testleri](../../tests/release-opening.test.ts) |
| Davetli pilot | [Kurulum formu](../../src/release/setup.ts) · [Pilot biçimi](../../src/release/publication.ts) |
