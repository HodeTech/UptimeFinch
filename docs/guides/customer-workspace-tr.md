# Yönetim paneli · Platformunuzu işletin

[Entegrasyon rehberi](customer-tr.md) · [Hesap, başvuru ve açılış](customer-start-tr.md) · [İzleme ve API](customer-monitoring-tr.md)

**29 Aralık 2026 · UptimeFinch · Yerel geliştirme sürümü.** Bu kılavuz müşterinin **Yönetim** panelini anlatır. Bir iç ürün de dış müşteriyle aynı yetki kontrollerinden geçer. Örneğin iki üründe sorumluysanız birinde aldığınız rolü diğerinde de kullanamazsınız. Örnek adlar temsili, canlı gönderim ve üretim kabulü kapalıdır.

| Yapmak istediğiniz | Nereden başlamalı? |
| --- | --- |
| Sayfayı bulmak, süresini veya görünürlüğünü kontrol etmek | [Genel bakış ve Portföy](#platform) |
| Panel dilini değiştirmek, saat dilimi seçmek veya bir sayfanın araçlarına ulaşmak | [Ayarlar](#panel-tercihleri) |
| Hesabı korumak, kuruluşla giriş yapmak | [Hesap](#hesap) |
| Ekip kurmak, yayın yetkisi vermek, sahipliği devretmek | [Ekip erişimi](#ekip) |
| Hizmet eklemek, dil değiştirmek, logo yayımlamak | [Sayfa ayarları](#ayarlar) |
| Mesaj, olay, bakım veya düzeltme yayımlamak | [Duyurular](#yayin) |
| Geçmişi ve abone bildirimlerini kontrol etmek | [Yayın ve teslimat kontrolü](#teslimat) |
| Kurum içi okuyuculara özel içerik vermek | [Özel sayfalar](#ozel) |
| Süre, kupon, teklif veya hesap kaydını incelemek | [Paket ve faturalama](#paket) |
| Yardım istemek veya önceki iletiyi bağlamak | [Destek](#destek) |
| Veri taşımak, dışa aktarmak veya platformu kapatmak | [Veri aktarımı ve kapanış](#aktarim) |

<a id="platform"></a>

## 1. Doğru platformu ve sayfayı bulun

**Önce hangi kurulumu kullandığınızı belirleyin.** Müşteri operasyonları açık kurulumda **Başvurular**, **Ekip erişimi**, **Portföy**, **Paket ve faturalama**, **Destek**, **Özel sayfalar**, **Veri aktarımı** ve **Hesap** menüleri bulunur. Kurumsal kimliğe bağlı Scale ekip hesabında Başvurular görünmez. Menüde bir başlığın görünmesi size listedeki her platform için işlem hakkı vermez. Davetli pilotta kurulum ve ekip işlemleri daha sınırlıdır. Bakım kilitli paylaşımlı kurulumda müşteri girişi kapalıdır. Aşağıdaki adımlar ilgili profil açıldığında geçerlidir.

**İşlem nasıl tamamlanır?** İşlem adının altında **Onayla · …** düğmesi açılırsa ilk tıklama işlemi tamamlamaz. Alanları ve etkisini kontrol edip ikinci düğmeyle gönderin.

1. **Genel bakış** ekranında sayfanın adını ve yayın adresini kontrol edin. Yetkiniz olan sayfayı açın. Yalnızca bir kurumsal göreviniz varsa sayfa yerine görev bağlantıları görebilirsiniz. Henüz erişiminiz yoksa **Ekip erişimi → Davetlerim** veya **Başvurular** bölümünü kontrol edin. Kurulum yetkinizle beliren **Yeni sayfa** için [başlangıç rehberini](customer-start-tr.md) izleyin. Paneldeki **Rehber** hızlı yardım sunar.
2. Platform sahibi veya **Faturalama** yetkilisiyseniz **Portföy** bölümünde **Hizmet durumu** ve **Saat dilimi** seçip **Uygula** düğmesine basın. **Tümü**, **Etkin**, **Önümüzdeki 7 gün**, **Süresi dolan** ve **Kapalı** filtreleri vardır. Bitiş tarihine göre sıralanan sonuçlarda **Sonraki** ile ilerleyin. Saat dilimi tarihlerin gösterimini değiştirir.
3. **Platformu aç** ile alan adını, paketi ve bitişi karşılaştırın. **Süre ayrıntıları ve değişiklikler** altında deneme başlangıcını, uzatma sınırını, deneme ve hizmet bitişlerini, varsa son düzeltmeyi ve hatırlatma bilgilerini kontrol edin. Müşteri bu ekrandan tarihi değiştiremez. Hata varsa alan adı ve beklenen tarihle desteğe başvurun.
4. **Durum sayfaları** bölümünde hizmet sayısını ve yayın durumunu inceleyin. Sahip olarak **Sayfayı yönet** ile çalışma alanını, uygun sayfada **İzleme** ile kaynakları açın. Sayfa henüz etkinleşmemişse **Kuruluma devam et** veya **Başvuruları kontrol et** görünebilir. Yayın adresiyle platformun kök alan adını karıştırmayın.
5. **Kullanım** altında ekip kapasitesini, davetler için ayrılan yerleri, abone sayısını ve kayıtlı izleme kaynaklarının sayısını görebilirsiniz. Kaynak sayısı veri akışının çalıştığını kanıtlamaz. [Bağlantı ve veri gelişini](customer-monitoring-tr.md) ayrıca kontrol edin.

| Gördüğünüz durum | Yapacağınız işlem |
| --- | --- |
| **Yayın bekliyor** | Değişiklik kaydedildi. Yayın kopyası hazır olana kadar yenileyin. Aynı duyuruyu tekrar oluşturmayın. |
| **Yayın kaydedildi** | Yayın kopyası yazılmıştır. Adresi, dili ve son güncellemeyi ziyaretçi görünümünde ayrıca doğrulayın. |
| **Alan adı doğrulamasını kontrol edin** veya **Askıda** | DNS ve sahiplik kanıtını inceleyin. Panelde **Adresi doğrula** sunuluyorsa sahip olarak ayarları ve ekip görevlerini tamamlayın, istenen doğrulama bilgilerini güncelleyin ve **Doğrula ve yeniden aç** işlemini kullanın. Devirden sonra **Herkese açık hizmet adlarını inceleyin** görünüyorsa her hizmet için etkin dillerde benzersiz adlar girin (en fazla 240 karakter). **Bu adların yayımlanmasını onaylıyorum.** kutusunu seçin. Görevler tamamlanmalı ve sahibin doğrulaması beş dakikadan yeni olmalıdır. |
| **Geçici erişim** veya **Süre doldu · geçici açık yayın** | Müşteri operasyonlarında doğrulaması güncel açık sayfa, hizmet bitişinden itibaren en fazla 24 saat daha okunabilir. Yenileme için destekle görüşün. |
| **Yayın sona erdi** veya **Kapalı** | Süre sonunu ve kapanış kaydını ayrı inceleyin. Sürenin dolması kendi başına kalıcı kapanış oluşturmaz. |

<a id="panel-tercihleri"></a>

### Ayarlar · Hesap, görünüm ve sayfa seçimi

**Genel bakış** ekranında başka bir sayfanız yayındayken de devam eden başvuruyu görebilirsiniz. Taslağı açın, istenen düzeltmeleri inceleyin veya havale onayı bekleniyorsa havale bilgilerine dönün. Hazır olan çalışma alanı için açılış adımlarını izleyin. Önceki başvurular için **Başvurular** menüsünü kullanın.

- **Ayarlar → Hesabım** bölümünde giriş yaptığınız adresi, giriş yöntemini ve oturumun son geçerlilik zamanını kontrol edin. Oturum daha erken kapanabilir. Müşteri operasyonlarında **Güvenlik ve oturumlar** bağlantısı [Hesap](#hesap) bölümünü açar. Davetli pilotta oturumu sağ üstten kapatabilirsiniz.
- **Görünüm** bölümünden **Tarayıcı dili**, **Türkçe** veya **English** seçin. Müşteri operasyonlarında Portföy ve faturalama tarihleri için İstanbul, Londra, New York, Tokyo veya UTC seçebilirsiniz. **Tercihleri kaydet** ile onaylayın. Bir bağlantıda dil veya saat dilimi seçilmişse o seçim önceliklidir. Üstteki dil bağlantısı tek başına varsayılanınızı değiştirmez. Bu ayarlar yayın saatlerini, UTC kayıtlarını ve ziyaretçi dillerini değiştirmez.
- Tercihler bu tarayıcıda bir çerezde 180 gün boyunca saklanır. Aynı tarayıcıdaki başka hesaplar da bu tercihleri kullanır. Paylaşılan bir bilgisayarda oturumu kapatmadan önce **Sıfırla** ile çerezi temizleyebilirsiniz. Panel yeniden tarayıcı diline, Portföy ve faturalama saatleri İstanbul saatine döner.
- **Sayfa ayarları** bölümünde birden fazla sayfanız varsa başlığı ve yayın adresini karşılaştırın. Sayfayı seçip **Ayarları göster** düğmesine basın. Genel bakıştaki sayfa kartından da doğrudan ilgili ayarlara geçebilirsiniz. Yetkinize göre hizmetler, etkin tema, ziyaretçi dilleri, izleme, ekip, paket ve duyuru araçları görünür. Önce adresi ve rolünüzü kontrol edin. **Sayfa özeti** yayın durumunu, **Sayfa ve hizmetler** sayfa bilgilerini ve hizmet listesini açar. Düzenleme kapalıysa süreyi ve alan adı doğrulamasını inceleyin.
- **Platformlarım** bölümündeki bağlantılar müşteri operasyonlarında hesap genelindeki işlemlere gider. Bir sayfa seçmiş olsanız bile burada başka platformlarınız görünebilir. İşlem yapmadan önce hedef platformu tekrar kontrol edin. Yalnızca faturalama gibi bir göreviniz varsa platform araçlarını görebilir, sayfa seçicisini göremeyebilirsiniz.

<a id="hesap"></a>

## 2. Hesap güvenliği

**Hesap → Oturum ve doğrulama** bölümünde hesap referansınızı ve son doğrulama zamanını görün. Müşteri operasyonlarında oturum 15 dakika hareketsizlikte veya başlangıcından sekiz saat sonra kapanır. Bağlı kimlik sağlayıcısı oturumu daha erken sonlandırabilir. Hassas işlemler için doğrulama yaşı **beş dakikadan az** olmalıdır. Kaydedilmemiş içeriğinizi koruduktan sonra doğrulayın ve işlem öncesi güncel kaydı tekrar okuyun. Davetli pilotta oturum süresi 30 dakikadır. Müşteri işlemlerinde yeniden giriş ve yeniden doğrulama eski oturumu değiştirir. Ekip, özel sayfa, dışa aktarım veya kapanış sürecini başlatmadan hemen önce doğrulayın. Karar beklerken oturumu değiştirmeyin.

- Yerel hesapta yeni, daha önce kullanılmamış altı haneli doğrulayıcı koduyla **Yeniden doğrula** işlemini yapın. **Geçiş anahtarları** altında son doğrulamanız güncelse **Geçiş anahtarı ekle** ile tarayıcı ve cihaz yönergelerini izleyin. En fazla dört anahtar kaydedilebilir. Son doğrulamanın üzerinden beş dakika geçtiğinde ekleme ve kaldırma seçenekleri yeniden doğrulayana kadar gizlenir. **Geçiş anahtarıyla doğrula** açık oturumdaki kimliğinizi doğrular. **Geçiş anahtarını kaldır** için doğru kayıt tarihini kontrol edin ve güncel doğrulama kullanın.
- Kuruluş kimliğine taşınmış hesapta **Kuruluşunuzla giriş yapın** bağlantısını izleyin. Panel, bağlı sağlayıcıya veya kurumsal SAML girişine yönlendirir. Sağlayıcının bağlanması ve kimlik geçişi yetkili personel incelemesi gerektirir. Bu ekranda yerel doğrulayıcı ve geçiş anahtarı seçeneklerini aramayın. Özel sayfa okuyucusu için ayrıca [özel erişim](#ozel) gerekir.
- Henüz bir platformun sahibi, sayfa üyesi veya atanmış ekip görevlisi olmayan yerel başvuru hesabında güncel doğrulama ile **Başvuru kurtarma kodu oluştur** görünebilir. Kodu güvenli yerde saklayıp **Tamam** ile dönün. Kod 30 gün içinde bir kez kullanılabilir. Yeni kod eskisini geçersiz kılar. Hesaba erişemiyorsanız [kurtarma adımlarına](customer-start-tr.md) bakın. Destek talebine kod eklemeyin.
- Cihaz kaybı veya paylaşılan bilgisayar durumunda **Tüm oturumları kapat** işlemini onaylayın. Kendi oturumunuz da kapanır.

<a id="ekip"></a>

## 3. Ekip erişimi ve görev paylaşımı

**Ekip erişimi → Platformlarım → Ekibi yönet** ile doğru alan adını seçin. Sahipler ve platform yöneticileri ekip atamalarını yönetebilir. Diğer üyeler kendi kapsamlarını ve davetlerini kontrol eder. **Üyeler** bölümünde e-posta araması, sayfa veya rol filtresi kullanın. Sayfadaki **Platformdan** ibaresi, atamanın tüm platformdan geldiğini gösterir.

### Görevi seçin

| Rol | Kapsam | Kullanım |
| --- | --- | --- |
| Yönetici | Platform | Ekip yönetimi ve bağımsız erişim onayı. Sahip yönetici sayılır. Yayın için ayrıca yayıncı rolü gerekir. |
| Asıl yayıncı, Yedek yayıncı | Platform veya sayfa | Duyuruları ve yayın sürecini yönetir. Paket ve inceleme kuralları iki rol için de geçerlidir. |
| Müdahale sorumlusu | Platform veya sayfa | Olay ve bakım taslağı hazırlar. Yayıncıya devreder. |
| İzleyici | Platform veya sayfa | Sayfa çalışma alanını görüntüler. Değişiklik yapamaz. |
| Destek | Platform veya sayfa | Atanan kapsamda destek talebi açabilir. |
| Faturalama | Platform | Portföy, süre ve faturalama kayıtlarını inceleyebilir. |
| Kurtarma sorumlusu | Platform | Kurtarma görevini üstlenir. Bu atama kendi başına personel kimlik yönetimi aracına erişim vermez. |
| Gizlilik | Platform | Gizlilik ve veri aktarımı görevleri içindir. Her işlem kendi kapsamını ve ek yetkilerini denetler. |

Platform rolü sonradan eklenen sayfalara da uygulanır. Sadece bir ürünün tek durum sayfasında çalışacak kişiye mümkünse sayfa rolü verin. **Görevler** bölümünde herkese açık yayın için platform düzeyinde iki yönetici, iki kurtarma sorumlusu, asıl ve yedek yayıncı bulunmalıdır. Asıl ve yedek görevini farklı kişiler üstlenmelidir. Bir kişiye birkaç görev verebilirsiniz. Sayfaya özel atamalar bu koşulu karşılamaz. Sahip de duyuru yayımlayacaksa başka bir yönetici aracılığıyla kendisine yayın rolü almalıdır.

### Örnek · Yalnızca bir sayfaya müdahale sorumlusu ekleme

1. Ekip arkadaşınız kendi doğrulanmış hesabında **Ekip erişimi → Hesap kodum → Kodu kopyala** işlemini yapıp kodu yalnızca ekip yöneticisine iletsin.
2. **Üye davet et** ile kodu girin. **Bu roller nerede geçerli olsun?** alanında tek sayfa seçin. Gerektiğinde **Rolleri yenile** ile o kapsamdaki seçenekleri yükleyin. **Müdahale sorumlusu** rolünü seçip **Onaya gönder** düğmesine basın. Mevcut üyeye görev eklerken **Üyeler → Yönet → Rol ekle** yolunu kullanın.
3. **İstekler** bölümünde kapsamı ve alıcıyı doğrulayın. İsteği açan ve hedef kişiden farklı bir platform yöneticisi **Onayla** işlemini yapar. Böyle bir yönetici yoksa iki bağımsız UptimeFinch erişim onaylayıcısı gerekir. Davet panelde görünür. E-posta gönderimi açıksa onaydan sonra alıcıya davet e-postası da gönderilebilir. E-posta gelmese bile alıcı daveti panelden yanıtlayabilir.
4. Alıcı, **Davetlerim** bölümünde platformu, sayfayı ve rolü kontrol ederek **Kabul et** veya **Reddet** seçer. Duyuruları yalnızca seçilen sayfada hazırlayabildiğini doğrulayın. **Görevler** ve **Üyeler** ekranlarını yenileyin.

**Süreler ve hatalar.** İşlemi yapan kişi son beş dakika içinde yeniden doğrulanmış olmalıdır. İstek 24 saat geçerlidir. Onayların yaşı 15 dakikadan az olmalıdır. İstek sahibi ve onaylayanların ilgili oturumlarını işlem tamamlanana dek açık tutun. Onay geçerliliğini kaybederse isteği başlatan kişi **İncelemeyi yenile** ile süreci yeniden başlatabilir. Süresi dolmuş kayıt için **Kaydı kapat** seçeneğini kullanıp gerekirse yeni istek açın. Uygun bekleyen kayıtta **İsteği iptal et** ile vazgeçebilirsiniz.

**Kapasite.** Ekip sınırı Launch’ta 3, Team’de 10, Scale’de 25 kişidir. Kuruluş genelinde paylaşılan kapasitede aynı kişi bir kez sayılır. Bekleyen yeni üyeler de yer ayırabilir. Süresi dolan davetlerin yeri açılır. Yeni görev ekleyemiyorsanız hizmet süresine, ayrılmış yerlere, zaten atanmış rollere ve açık isteklere bakın.

### Erişimi değiştirin veya sonlandırın

- **Üyeler → Yönet → Rol kaldır** altında doğrudan atanmış rolleri seçip **Kaldırma isteği oluştur** düğmesini kullanın. Devralınan rolü kaldırmak için platform kapsamına dönün. Kendi rollerinizi başka bir yönetici değiştirmelidir. Gerekli görevi boş bırakacak işlemlerde önce başka kişiye görevi verin.
- Rol değişiminde önce yeni rolün kabulünü bekleyin. Kaldırma, bağımsız onayla uygulanır. Hedefin kabulü gerekmez. Oturumları kapanır, ilgili bekleyen istekleri iptal olur. Diğer kapsamları ayrıca kontrol edin. Sahip dışındaki bir kişinin son rolü kaldırıldığında üyeliği sona erer.
- **Kurtarma ve sahiplik → Kurtarma sorumlusunu değiştir** altında mevcut sorumluyu seçin ve yeni kişinin hesap kodunu girin. İki bağımsız personel onayı ve alıcının kabulü gerekir. Eski sorumlunun diğer görevleri korunur.
- **Sahipliği devret** yalnızca sahibin başlatabileceği, iki bağımsız personel onayı ve yeni sahibin kabulünü gerektiren kapsamlı işlemdir. Gerekli verileri önceden alın. Roller kaldırılır, abonelikler sonlandırılır ve izleme durur. Özel sayfanın bağlantısı geri çekilir. İzleyici izinleri, oturumlar ve tek kullanımlık indirmeler geçersiz olur. Yeni bir bağlantı önerisi gerekir. Yeni sahip ekibi yeniden kurmalı, sayfaları ve izleme kaynaklarını incelemeli, adresleri yeniden doğrulamalıdır. Sıradan görev değişikliği için sahiplik devri kullanmayın.

### Davetli pilotta sayfa erişimi

**Sayfa → Ekip** sekmesinde sahip, kayıtlı ve doğrulanmış **Ekip üyesinin e-postası** ile **Okuyucu**, **Müdahale ekibi · yalnızca taslak** veya **Yayıncı** rolü seçip **Erişimi kaydet** işlemini yapar. Aynı kişi için yeniden kaydetmek sayfadaki rolü günceller. **Kaldır** ile erişim kaldırılır. Platform genelinde sahip dahil her kişi bir kez sayılır. Pilotun sahibi sayfadan doğrudan yayın yapabilir. Müşteri operasyonlarında aynı sekme **Bu sayfanın erişimini yönet** ile ekip ekranına götürür.

<a id="ayarlar"></a>

## 4. Sayfa ayarları, hizmetler ve marka

**Genel bakış → ilgili sayfa → Sayfa ayarları** yolunu izleyin. Bu değişiklikler sahibin yetkisindedir. Sayfa doğrulaması veya hizmet süresi güncel değilse ayarlar yerine sayfa ve DNS bilgilerini görebilirsiniz. Bu formdan paket veya yayın adresi değiştirilemez.

### Hizmet listesini yönetin

1. Bekleyen dil taslağını önce yayımlayın veya silin. Çeviri çakışmalarını giderin. Mevcut hizmet kimliklerini koruyun. Yeni hizmeti ayrı satıra, en fazla 64 karakterle yazın. Büyük/küçük harf farkıyla aynı iki adı kullanmayın. En az bir hizmet olmalı. Sayfa başına üst sınır Launch’ta 15, Team’de 35, Scale’de 50 hizmettir.
2. Düzenlenebilir durumdaysa **Ürün adı** ve **Vurgu rengi** alanlarını gözden geçirin. Markalı sayfada başlık, renk ve mevcut hizmetlerin sıralamasını **Marka görünümü** altında yönetin.
3. **Değişiklikleri yayımla** işlemini yapın. Ziyaretçi dillerindeki adları kontrol edin. Yeni hizmetin otomatik kontrolünü ayrıca [İzleme ve bağlantılar](customer-monitoring-tr.md) üzerinden yapılandırın.
4. Yalnızca ekranda görünen adı değiştirecekseniz **Diller ve hizmet adları** bölümünü kullanın. Kimliğin adını değiştirmek için **Aboneleri koruyarak hizmet adını değiştir** bölümünde hizmeti seçin, **Yeni ad** girin ve **Yeniden adlandır** düğmesine basın. Bu yol mevcut hizmet anahtarını korur.

**Hizmeti kaldırmadan önce** yayın geçmişini ve bağımlılıkları kontrol edin. Yayın geçmişine bağlı hizmeti listede tutun. Başka bir izleme kaynağı bu hizmete bağlıysa önce bağımlılığı güncelleyin. Bir satırı silip kaydetmek hizmeti sonlandırır. Aynı adı sonradan yeniden eklemek eski abonelikleri yeni hizmete taşımaz.

### Marka görünümünü önizleyin ve uygulayın

Sayfa sahibi olarak **Genel bakış → Tema ve marka** kısayolunu veya **Sayfa ayarları → Sayfa görünümü** bağlantısını açın. Sayfa etkin olmalı, adres izin listesinde bulunmalı ve doğrulama ile hizmet süresi geçerli olmalıdır. Sayfanın paketi sözleşmeyle eşleşmeli ve yayın duraklatılmamış olmalıdır. **Durum sayfası teması** altında istediğiniz kartı seçin. Klavyeyle seçim grubuna Tab ile geçip ok tuşlarıyla değiştirebilirsiniz.

| Tema | Görünüm |
| --- | --- |
| Katmanlar | Açık zemin, saydam katmanlar ve yumuşak hatlar. Tema seçilmemiş sayfalar bu görünümle açılır. |
| Sadece bende mi? | Lavanta zemin, konuşma balonu ve kalın çerçeveli durum özeti. |
| Masaüstü 95 | Piksel manzara ve klasik pencere başlıkları. |
| Röntgen | Keskin çizgiler ve turuncu ile maviyi birleştiren teknik çizim. |

Seçiminiz durum sayfasının ve geçmişin görünümünü değiştirir. Sayfaya bağlı abonelik ekranları da temanın renk ve çerçeve dilini kullanır. Ölçümler, duyurular ve ziyaretçi dilleri aynı kalır. Önizlemeden önce **Tema, logo, vurgu rengi ve rozetin kapsamı** alanını kontrol edin.

| Paket | Uygulanabilir değişiklik |
| --- | --- |
| Launch | Yalnızca sayfa görünümü. UptimeFinch rozeti kalır. |
| Team | Tasarım, logo, vurgu ve rozet platform genelinde ortaktır. |
| Scale | Ortak tema düzenleme, bu sayfaya özel görünüm veya tanımlı ortak temayı kullanma. |

1. **Sayfa görünümü** içinde **Sayfa başlığı** girin (en fazla 64 karakter). Vurgu rengi için **Orman**, **Okyanus**, **Mürdüm** veya **Grafit** seçin. Scale’de **Ortak temayı kullan** ile mevcut ortak ayarlara dönerken tasarım, renk, logo, açıklama ve rozeti değiştirmeyin. Bağımsız düzenleme için **Yalnızca bu sayfa** seçin.
2. **Logo dosyası** olarak en fazla 1 MiB, boyutları en çok 2048 × 2048 olan sabit PNG veya WebP yükleyin. Başlık logoyu tanımlıyorsa **Açıklama** alanını boş bırakın. Aksi halde en fazla 120 karakterle açıklayın. Var olan logoyu kaldırmak için **Logoyu kaldır** seçeneğini tek başına kullanın. Uygun pakette **UptimeFinch rozetini gizle** seçilebilir.
3. **Bu sayfadaki hizmetler** altında her hizmete 1’den itibaren benzersiz bir **Sıra** verin. İsteğe bağlı **Grup** adı en fazla 48 karakterdir ve tüm dillerde aynı görünür. Başlık, sıra ve gruplar seçili sayfaya aittir.
4. **Değişiklikleri önizle** ile 30 dakikalık özel önizleme oluşturun. Yeni önizleme öncekini değiştirir. **Mevcut** ve **Önerilen** görünümleri, etkilenen adresleri ve her dil için **Telefon · 320 px**, **Masaüstü · 1360 px**, **Logosuz** seçeneklerini inceleyin. Telefon ve masaüstü arasında üst menüden geçebilir, **Önizlemeye dön** ile karşılaştırmayı yeniden açabilirsiniz. Ortak tema birden çok sayfayı etkileyebilir.
5. **Etkilenen tüm sayfaları inceledim** kutusunu işaretleyip **Görünümü uygula** ile onaylayın veya **Uygulamadan dön** seçin. Süre dolduysa, sayfa değiştiyse veya başka bir sayfa doğrulama bekliyorsa sorunu giderip güncel önizleme oluşturun.
6. Önceki sürüm varsa **Önceki sayfa ayarlarını incele** ya da **Önceki ortak temayı incele** ile geri dönüşü önizleyip yeniden onaylayın.

### Ziyaretçi dilleri ve hizmetlerin görünen adları

1. **Diller ve hizmet adları → Ziyaretçi dilleri** içinde Türkçe, İngilizce, Almanca, Fransızca ve İspanyolca arasından yayın dillerini seçin. **Seçtiğim dillerin alanlarını göster** ile formu yenileyin. **Sayfanın ana dili** seçili dillerden biri olmalıdır. Tarayıcı dili desteklenmediğinde bu dil kullanılır. Panelin Türkçe/İngilizce seçimi bundan bağımsızdır.
2. Her dilde, her hizmete 240 karakteri geçmeyen benzersiz bir ad verin. İlgili kutuyu işaretlerseniz boş bıraktığınız alanlarda formda gösterilen yayındaki adları kullanırsınız.
3. **Taslağı kaydet ve önizle** ile eksik çalışmayı özel tutabilirsiniz. Eksik veya düzeltme sonrası kontrol bekleyen duyuru, bakım ve şablonları listedeki bağlantılardan tamamlayın. Çeviri kontrolü sonrasında dil taslağına geri dönün.
4. Her dilin örneğini inceleyin ve **Bu önizlemeyi kontrol ettim** seçimini yapın. Yalnızca kayıtlı taslak **Kontrol edilen dilleri yayımla** ile uygulanır. Vazgeçmek için **Taslağı sil**, önceki ayarlar mevcutsa **Önceki dilleri ve adları taslağa yükle** ile başlayın. Geri dönüş de inceleme ve yayın gerektirir.

Dil, ana dil veya hizmet çevirisi değiştiğinde önceki ayarlarla onaylanan bekleyen duyuru bildirimleri iptal edilir. Kaldırılmış dildeki abonelerin yeni dil seçene kadar bildirimleri durur. Yayın tarihi yaklaşan bakımların ve bekleyen incelemelerin metinlerini tekrar kontrol edin.

<a id="yayin"></a>

## 5. Duyurular, olaylar ve bakım

**Duyurular** sekmesinde iki yayın yolu vardır. Hızlı form tek bir mesaj yayımlar. Durum değişikliklerini aynı kayıtta izlemek, aşamalı onay almak, bakım saatini planlamak veya olay sonrası analiz eklemek için **Olaylar ve bakım** yolunu kullanın. Aynı olayı iki yoldan birden yayımlamak yinelenen mesajlara yol açar. Ziyaretçiye yalnızca paylaşılabilir bilgileri yazın.

### Tek mesaj yayımlayın

1. **Duyuru yayımla** alanında **Hizmet**, gerekiyorsa **Etkilenen diğer hizmetler** ve **Duyuru türü** seçin. Türler **Olay**, **Bakım**, **Çözüldü** ve **Duyuru**. Buradaki **Bakım** seçimi kendi başına bir takvim oluşturmaz.
2. Her etkin dil için en fazla 1.500 karakterle etkiyi, kullanılabilir seçenekleri ve sonraki güncelleme saatini yazın. **Diğer dilleri hazırlayın** ile ek çeviri girebilirsiniz. Hızlı formda **Yayımla**, Team ve Scale’de de bağımsız onay beklemeden yayın talebi oluşturur. Team ve Scale’de zaman çizelgesini kullanırsanız ayrı onay gerekir. Çoklu hizmette veya bildirimli **Çözüldü** işleminde tek bir açık olay ya da bakıma ait hizmetleri seçin. Farklı olayları ayrı ayrı kapatın. Durum API’si için Türkçe ve İngilizce metinleri en fazla 1.000 karakterle hazırlayın.
3. **Duyuru geçmişi → Düzelt veya çevir** ile metni düzenleyin. Ana dildeki metin değiştiğinde diğer etkin çevirileri güncelleyin veya aynı kalmaları doğruysa her birini **Düzeltmeden sonra kontrol ettim** ile teyit edip **Yayını güncelle** seçin. Ana dildeki sessiz düzeltme bekleyen veya sonucu belirsiz bir gönderime takılırsa önce teslimat kaydını inceletin.

   Gönderim açıksa **İlgili olay veya bakım abonelerine bildir** veya **Bu düzeltmeyi abonelere bildir** seçeneğini kontrol edin. Düzeltmeyi ancak ön sayfadaki ilgili kaydın ana metni değiştiğinde bildirebilirsiniz. Genel duyuru, yalnız arşivde kalan kayıt ve salt çeviri için bu seçeneği kullanmayın.

4. **Bu duyuruyu kaldır** altında **Kalıcı olarak kaldır** işlemi duyuruyu ve çevirilerini açık sayfa ve arşivden kaldırır. Daha önce ulaştırılmış kopyaları geri alamazsınız.

### Örnek olay · Arama yanıtları yavaş

1. **Duyurular → Olaylar ve bakım → Yeni olay** açın. İlk yayın **İnceleniyor** olmalıdır. **Etkilenen hizmetler** listesinden örneğin *Arama* seçin. Yalnızca doğrulanan hizmetleri dahil edin.
2. **Gerekçe** seçin. **Olası etki** yalnız inceleme aşamasında, kesin kesinti vurgusu yokken kullanılabilir. Etki biliniyorsa **Doğrulanmış etki** seçin. Açık olay için **Sonraki güncelleme · UTC** alanına ileri bir saat girin.
3. İsterseniz **Bildirilen etkiyi vurgula** altında performans sorunu, kesinti veya bilinmeyen etkiyi seçin ve en fazla 60 dakika sonrasına **Bitiş · UTC** girin. Vurguyu kaldırırken iki alanı birlikte temizleyin. Vurgu ölçümlerin yerine geçmez.
4. Örneğin saat 12.00 UTC’de “Arama sonuçları gecikebiliyor. Kayıtlı belgelerinizi açabilirsiniz. Bir sonraki bilgiyi 12.30 UTC’de paylaşacağız.” yazın. Her etkin dilde aynı kapsam ve zamanı kullanın. Bağlantısız düz metin girin. Mesaj başına 1.500 karakter üst sınırdır. [Durum API’si](customer-monitoring-tr.md) için 1.000 karakteri aşmayın.
5. **Abone bildirimi** altında **Aşama varsayılanını kullan ve sonucu incele**, **İlgili abonelere bildir** veya **Yalnızca sayfa** seçin. Taslağa kaydedilen karar gerçek e-posta gönderimini açmaz.
6. **Taslağı kaydet ve önizle** ile özel sürümü kaydedin. Yarım taslağa **Tüm kayıtlar** üzerinden dönün. **Kaydedilmemiş değişiklikler** uyarısı varsa sayfadan ayrılmadan açıkça kaydedin. Kaydetme önceki onayları kaldırır.
7. [Onay ve yayın adımlarını](#onay) izleyin. Devam ederken **Duyuru geçmişi → Zaman çizelgesini aç → Yeni sürüm hazırla** yolunu kullanın.

| Son yayımlanan aşama | Güncelleme ile sonraki adım |
| --- | --- |
| İnceleniyor | Aynı aşamada ilerleme bildirin, **Neden belirlendi** veya **İzleniyor** aşamasına geçin. |
| Neden belirlendi | Yeni bilgi verin veya **İzleniyor** seçin. Nedeni açıklamadan önce doğrulatın. |
| İzleniyor | Takibi sürdürün, tekrar **İnceleniyor** seçin veya doğruladıktan sonra **Çözüldü** ile kapatın. |
| Çözüldü | Aynı hizmetler için çözümden itibaren 30 dakika içinde **İnceleniyor** ile yeniden açılabilir. Sonrasında yeni olay açın. **Olay sonrası analiz** ile aynı hizmetleri ve çözüldü aşamasını koruyarak açıklama ekleyebilirsiniz. |

**Neden belirlendi**, **Çözüldü** ve bakımda **Tamamlandı** için müdahale sorumlusu doğrulamasını gerçekten aldıktan sonra ilgili kutuyu işaretleyin. Açık aşamalarda yeni güncelleme saatini ileri taşıyın. Kapanışta sonraki güncelleme saatini ve etki vurgusunu kullanmayın.

### Bakım planlayın

1. **Bakım planla** ile başlayın. İlk aşama **Planlandı**. Hizmetleri seçin. **Saat dilimi**, **Yerel başlangıç**, **Yerel bitiş**, **Başlangıç UTC farkı** ve **Bitiş UTC farkı** alanlarını birlikte doldurun. Örneğin İstanbul’da gelecekte seçtiğiniz gün 03.00–03.30 için `Europe/Istanbul` ve iki uçta da `+03:00` kullanın. Başlangıç yayın anında gelecekte, bitiş başlangıçtan sonra olmalıdır. Saat değişimi olan bölgelerde her iki farkı ayrı doğrulayın.
2. Planlama aşamasında sonraki güncelleme saati kullanılmaz. Metni, bildirim kararını ve varsa **Çakışan bakımlar** bağlantılarını inceleyin. Onaylayıp yayımlayın. Başlangıçtan önce aynı planı güncelleyebilir veya **İptal edildi** aşamasıyla iptal edebilirsiniz.
3. Zamanlanmış işlem çalıştığında **Bakım sürüyor**, süre sonunda **Doğrulama bekleniyor** aşamasına geçilir. Bakım sürerken aynı başlangıç ve hizmetlerle bitişi uzatabilirsiniz. Süresi bitmeden yayımlayın. Bakım tamamlanmadıysa doğrulama beklenirken yeni bilgi ve sonraki güncelleme saati paylaşın.
4. İşin gerçekten bittiğini kontrol edin. **Doğrulama bekleniyor** sonrasında müdahale doğrulamasını işaretleyip **Tamamlandı** aşamasını yayımlayın. Aşama otomatik değişirken eski bir taslağınız açıksa en son kaydı tekrar okuyup yeni sürüm hazırlayın.

**Otomatik geçiş durduysa** başlangıçtan önce yeniden planlayın veya iptal edin. Başlangıç geçtiyse aynı hizmetler ve bakım aralığıyla **Güncelleme** ve **Yalnızca sayfa** seçin. Süre içindeyseniz **Bakım sürüyor**, bitiş geçtiyse **Doğrulama bekleniyor** seçin. İleri bir **Sonraki güncelleme** saati girin. Sürümü tekrar incelemeye gönderin ve yayımlanınca aşamayı kontrol edin.

<a id="onay"></a>

### Önizleme, onay ve düzeltme

- **Önceki sürümü karşılaştır** ile içerik, zaman, hizmet, etki ve bildirim farklarını inceleyin. Her dilde **Bu metni kontrol ettim** ve genel sürüm onayını tamamlayın. Eksik çeviriler veya saatler varsa **Taslağı düzenle** ile dönün.
- **Launch** için yazar **Önizlemeyi doğrula** işlemini yapar. Yayın yetkisi olan kişi gönderilmiş sürümü **Sürümü yayımla** ile yayımlar. Yazar yayın yetkisine sahipse kendisi de yapabilir.
- **Team ve Scale** için yazar **İncelemeye gönder** seçer. Yazardan farklı bir yayıncı **Sürümü onayla** ile onaylar. Onaylı sürümü yazardan farklı bir yayıncı **Sürümü yayımla** ile yayımlar. Onaylayan kişi de bu adımı yapabilir. Yazar onaydan sonra kendi sürümünü yayımlayamaz.
- Gönderilen sürümde inceleme ve yayın için **15 dakika** vardır. Süre dolduğunda, ekip yetkisi, hedef kitle veya sayfa ayarları değiştiğinde güncel durumu kontrol edip düzenleyin ve yeniden gönderin. Bir sürüm çakışmasında kendi metninizi son kayıtla karşılaştırmadan yeni taslak açmayın.
- İnceleyen **Düzeltme iste** veya **Sürümü reddet** ile gerekçe iletebilir. Gerekçe alanına 240 karaktere kadar, özel bilgi ve bağlantı içermeyen metin yazın. Uygun durumdaki taslağı yazarı veya yetkili sahip **Taslağı iptal et** ile iptal edebilir. Açık bir kaydın tüm sürümlerini kısıtlamak gerekirse yetkili yayıncı olarak **Acil geri çekme** seçin, gerekçeyi ve onayı tamamlayın. Bekleyen gönderimler durur. Önceden ulaştırılmış kopyalar için ayrıca takip gerekir.
- **Sürüm türü** alanında gelişme için **Güncelleme**, hatalı bilgi için **Düzeltme** seçin. Düzeltmede aşamayı ve varsa bakım aralığını koruyun. Bakımı yeniden planlamak veya sürerken bitişini uzatmak için **Güncelleme** kullanın. Hizmet, etki, geçerli vurgu süresi veya sonraki bilgi saati değişiyorsa **İlgili abonelere bildir** seçimi ve müdahale teyidi gerekir. Süresi biten vurguyu kaldırmak tek başına bunu gerektirmez. Bildirimli planlanmış bakımın sessiz düzeltmesi veya çevirisi başlangıçtaki bildirim kararını korur. Yalnızca ikinci dilde içerik değişiyorsa **Yalnızca çeviri** ve **Yalnızca sayfa** kullanın. Ana metin, kapsam ve zaman aynı kalmalıdır.

### Şablonlar

Team ve Scale’de yayın yetkilileri **Duyurular → Şablonlar** altında sayfaya özel en fazla 50 şablonu yönetebilir. **Yeni şablon** veya mevcut kayıt üzerinden **Şablon adı** (en fazla 64 karakter), **Tür** (Olay veya Bakım) ve her etkin dil için bağlantısız metin girin. Dil başına 1.000 karakteri geçmeyin. **Çevirileri ve değişkenleri kontrol ettim** kutusunu işaretleyip **Şablonu kaydet** işlemini yapın.

| Değişken | Karşılığı |
| --- | --- |
| `{service}` | Seçilen hizmet adları |
| `{start}` | Yalnızca bakımda başlangıç zamanı, UTC |
| `{next}` | Sonraki güncelleme zamanı, UTC. Planlanan ve kapanan aşamalarda kullanmayın. |

Taslakta önce hizmet ve saatleri seçin. **Şablon kullan → Kayıtlı şablon → Metni değiştir ve önizle** işlemi tüm metinleri yeni bir özel sürümle değiştirir. Değişkenler açıldıktan sonra da 1.000 karakter sınırını kontrol edin. Şablonu sonradan değiştirmek mevcut taslak veya planlanmış duyuruyu güncellemez.

<a id="teslimat"></a>

## 6. Yayını, geçmişi ve abone bildirimlerini kontrol edin

1. **Duyurular → Duyuru geçmişi** bölümünde **Önceki duyurular** ve **Son duyurular** ile kayıtları tarayın. Olay ve bakım kaydında **Kayıt geçmişi**, son sürümler ve kararları inceleyin. Yönetim geçmişinde bulunan eski bir kayıt ziyaretçiye açık süre veya 512 kayıt sınırının dışında kalabilir. Açık geçmiş normalde 90 gündür. Team ve Scale’de yalnızca yalıtılmış kurulumda (`UF_DISPOSABLE=1`) o sayfa ve adres bağlama sürümü için onay verilirse duyuru arşivi 365 güne çıkabilir. Ölçüm geçmişi 90 gündür.
2. Yayıncı olarak **E-posta teslimatı** veya **E-posta teslimatı duraklatıldı** sekmesindeki **Yayın kararları** ve **Önceki kararlar** üzerinden sayfa bazında sonucu inceleyin. Yayın, alıcıların belirlenmesi ve gönderim ayrı işlemlerdir. **Yayında** mesajın sayfada olduğunu, **Gönderici kabul etti** iletimin göndericiye geçtiğini, **Teslim edildi** ayrı bir teslimat kanıtı olduğunu belirtir.
3. **Yalnızca sayfa**, **Eşleşen abonelik yok**, **Durduruldu** veya **Başarısız** kayıtlarında açıklamayı izleyin. **Belirsiz** durumunda aynı mesajı tekrar göndermeyin. İşlem zamanı ve herkese açık olmayan kayıt referansıyla destekten makbuz kontrolü isteyin.
4. Gönderi raporuna erişebilen sahip **Platform kullanımı** içinde doğrulanmış abonelikler, kabul edilen ve ayrılan e-postalar, kalan kapasite, aylık yenileme ve bekleyen en eski işin yaşını görür. Rapor özet sunar. Tek tek alıcıların e-posta adreslerini düzenleme veya adres listesi indirme aracı sunmaz.

**Canlı gönderim sınırı.** Bu sürümün paylaşımlı kurulumunda gerçek e-posta gönderimi kapalıdır. Ziyaretçi aboneliği ve tek tıkla çıkış için yapılan sentetik doğrulamalar gerçek gönderim izni sağlamaz. Gönderim ayrıca etkinleştirilen bir kurulumda hızlı formun bildirim seçeneği yalnızca uygun türleri ve eşleşen aboneleri hedefler. Genel duyurular ile çeviriler sayfada kalır. Abone kendi tercihlerini ve ayrılma işlemini kendi bağlantılarından yönetir.

### Ziyaretçi aboneliğini kontrol edin

Yalnızca izinli sentetik ortamda, ayrılmış test adresi ve test kutusu kullanın.

1. Genel sayfada **Abone ol** görünüyorsa e-posta adresini girin. **Yeni eklenenler dahil tüm hizmetler** veya **Yalnızca seçtiğim hizmetler** ile kapsam belirleyin. İkinci durumda en az bir hizmet seçin.
2. **Bildirim türleri** altında **Olaylar** veya **Bakım** türlerinden en az birini işaretleyin. E-posta dilini seçin ve isteği gönderin. En son gelen bağlantıyı 24 saat içinde açın ve **Aboneliği doğrula** düğmesine basın. Bağlantıyı açmak tek başına yeterli değildir.
3. **E-posta tercihleri** üzerinden seçimi değiştirip **Değişiklikleri kaydet** ile kaydedin. Kapsamı daraltma hemen uygulanır. Hizmet veya tür eklemek yeniden doğrulama gerektirir. Dil kaldırıldıysa yeni dil seçip kaydedin. Adres değişikliğinde yeni adresi doğrulayıp eskisinden çıkın.
4. **Abonelikten çık** yeni gönderimleri durdurur. İletilmiş bir mesaj yine ulaşabilir. Kayıtların silinmesi için ayrı **Silme talebi oluştur** işlemini kullanın.

<a id="ozel"></a>

## 7. Özel sayfalar ve izleyici girişi

**Özel sayfalar** ayrı bir okuyucu alanıdır. Burada hazırladığınız içerik genel sayfadan bağımsızdır. Bu sürümde yalnızca yalıtılmış deneme ortamında, sentetik kimliklerle kullanılabilir. Gerçek kimlik sağlayıcısını veya kişisel bilgileri girmeyin. Etkin Scale platformunun sahibi olmalısınız. Kuruluşun paylaştığı kapasite havuzunda bir özel sayfa bulunabilir. Bu sayfa toplam sayfa kotasından bir yer kullanır. Hazırlanan ve hazır platformları da hesaba katın. Tüm değişikliklerde son doğrulamanız beş dakikadan yeni olmalıdır.

1. **Özel sayfa oluştur veya değiştir** bölümünde doğru platformu seçin. **Özel sayfanın başlığı** en fazla 140, **Rapor metni** ve **Ek dosyanın metni** ayrı ayrı en fazla 16.000 karakter olabilir. Eki düz metin olarak girin. Etkin `viewer` izni olan okuyucu **Eki indir** ile bu düz metni doğrudan indirebilir.
2. Test kimlik sağlayıcısının **SAML sağlayıcısının kimlik adresi** ve **Oturum açma adresi** alanlarına sırasıyla üst verideki kimliği ve giriş adresini yazın. Örnek biçimler `https://idp.invalid/entity` ve `https://idp.invalid/login`. Tek alt adı olan `.invalid` test adresinde tam HTTPS yolunu kullanın. **İmza doğrulama sertifikası (PEM)** için başlangıç ve bitiş satırlarıyla geçerli genel RSA sertifikasını kullanın (en az 2048 bit). Yönetim girişindeki sağlayıcı kimliği ve sertifikası burada yeniden kullanılamaz. Özel anahtarı girmeyin.
3. **İnceleme özeti (SHA-256)** alanına gizlilik ve üst veri incelemesinin 64 küçük onaltılık karakterli özetini girin. **İncelemeye gönder** ile kaydedin. **Kimlik sağlayıcı ve doğrulama ayrıntıları** altından sertifika parmak izini, SP kimliğini ve ACS dönüş adresini test kurulumuyla karşılaştırın. **Sahipliği doğrula** bölümündeki hedefi, kanıtı ve son zamanı kontrol edin. Yetkili inceleyiciyle önceden anlaşın. Doğrulama ve bağımsız onay, sahibin son doğrulamasından itibaren beş dakika dolmadan tamamlanmalıdır. Bağlantı ve tek indirme onaylarında hem sahibi hem onaylayan aynı oturumları korumalıdır.
4. **Etkin** kayıtta **Erişim ver** ile sağlayıcının **Kalıcı NameID** değerini (1–256 karakter, başta ve sonda boşluk veya herhangi bir yerde kontrol karakteri olmadan), **Erişim günü** sayısını (1–90) ve rolü belirleyin. İzin platform süresini aşamaz. En fazla 100 etkin izin olabilir. Aynı kişiye ikinci izin eklemek yerine eski izni **Erişimi kaldır** ile sonlandırıp yenisini oluşturun. Okuma için **İzleyici** (`viewer`), **Yalnızca sahip için acil durdurma** (`custodian`) kullanın. Sağlayıcının tek `ufRole` değeri ve kalıcı NameID verilen izinle eşleşmelidir.
5. İzin verdiğiniz kişiye **İzleyici girişi** adresini iletin. Giriş bu adresten başlar. Kimlik sağlayıcısında yeni doğrulama gerekir. Oturum en fazla sekiz saat sürer ve 15 dakika hareketsizlikte kapanır. Yetki veya sağlayıcı oturumu daha erken bitebilir. **Erişim sağlanamadı** durumunda adresi, rolü, izin süresini ve en güncel bağlantıyı kontrol edip girişi baştan başlatın.
6. Tek kullanımlık JSON raporu gerekiyorsa yalnızca `viewer` rolündeki ilgili izleyicide **Dışa aktarma amacı** alanına en fazla 160 karakterle gerekçeyi yazıp **Tek indirme iste** işlemini kullanın. Bağımsız onaydan sonra izleyici yeni doğrulamayla **Bir kez indir** düğmesinden `report.json` dosyasını alır. Bu onay düz metin ekinden bağımsızdır. Talep, sahibin güncel doğrulama penceresi veya izleyici izni bitince geçersizleşir.

**Değiştirme ve durdurma.** Aynı platform için yenisini önerdiğinizde onayla birlikte eski bağlantı ve izinler biter. Okuyuculara yeniden izin verin. Bekleyen talep varken ikinci kez göndermeyin. **Gönderilmemiş taslağınız** görünürse saklayacağınız metni kopyalayın. Tek kişinin erişimini kaldırmak için kişinin satırını kullanın. **Bağlantıyı ve erişimi geri çek** ile tüm bağlantıyı durdurabilirsiniz. Acil durumda sahibi, özel okuyucuda yeni doğrulamayla **Sayfayı ve tüm izinleri geri çek** işlemini kullanabilir.

<a id="paket"></a>

## 8. Paket ve faturalama

**Paket ve faturalama → Paketi incele** yoluyla platformu seçin. Çalışma alanı henüz yoksa **Başvuruları aç** bağlantısından ilerleyin. Açık platformun sahibi ve platform düzeyinde faturalama rolü olan üyeler paketi görebilir. Değişiklikleri göndermeden önce son doğrulamanızın üzerinden beş dakika geçmediğinden emin olun. **Hesap geçmişi**, JSON özeti ve **Fiyat tahmini** için Faturalama rolü gerekir. Yalnızca sahip olmak bu bölümleri açmaz. Sponsorlu dönemde tahmin sunulmaz.

### Dönemi ve kapasiteyi okuyun

- Alan adı, paket, erişim türü, bitiş tarihi ve saat dilimini kontrol edin. İlk ay kaydı varsa ilk sahibi hâlâ sahipse tutar, referans ve **Havale onayı bekleniyor**, **Havale onaylandı** veya **%100 indirim** bilgisini görür. İlk ödemeye ilişkin adımlar [başvuru rehberinde](customer-start-tr.md). Panel karttan ödeme almaz ve otomatik yenileme planlamaz. Süreniz dolmuşsa **Destek al** ile yeni dönem isteyin.
- **Kullanım** altında sayfa, tek sayfadaki en yüksek hizmet sayısı, ekip, HTTP/HTTPS hedefi, trafik serisi, abone ve e-posta kapasitesini inceleyin. Ortak sınırlar kuruluşun diğer platformlarından etkilenir. Ayrılan yerler de sayılır. **Kabul edilen iletiler** ve **Ayrıldı, ücretlendirilmedi** ayrı gösterilir.
- **Fiyat tahmini** varsa ilk ay indirimiyle toplamı, sonraki ayların taban fiyatını, sınırları, katalog sürümünü ve geçerlilik sonunu kontrol edin. Tutarlar vergi hariçtir. Faturalama rolü geçerli tahmini **Tahmini onayla** ile kaydeder. Bu işlem abonelik başlatmaz ve erişimi değiştirmez. Yalnızca sahip olmak onay yetkisi vermez. Tahmin yoksa veya süresi dolmuşsa destekten yeni tahmin isteyin.
- **Hesap geçmişi → Tahmin ve simülasyonları filtrele** ile kayıtları daraltın. **Daha eski** ile devam edin. **Hesap özetini indir (JSON)** görünen kaydın ilgili sürümünü verir. Bu bölümdeki tahsilat, iade, alacak ve itiraz bilgileri simülasyondur. Resmî fatura veya banka dekontu olarak kullanmayın.

### Süre veya paket değişikliği isteyin

Etkin ve sponsorlu olmayan dönemde **faturalama rolü** ile **Dönem sonunda** bölümünden hedef paket için **Talep et** ya da **Dönem sonunda bitişi kaydet** işlemini yapın. **Son talep** satırını ve tarihi kontrol edin. Talep mevcut süreyi kısaltmaz, denemeyi yenilemez. Paket değişikliği ayrıca sözleşme gerektirir. **Düşürmeden önce inceleyin** görünüyorsa belirtilen limitleri, ayrılan kapasiteyi ve varsa özel sayfayı değerlendirin. Sırf uyarıyı kaldırmak için hizmet veya erişim silmeyin.

### Kodu doğru yerde kullanın

| Kod | İşlem ve kontrol |
| --- | --- |
| İlk ay indirimi | [Başvurunun ödeme adımında](customer-start-tr.md) kullanın. Kalan tutar sıfırsa havale onayı beklenmez. |
| Mevcut platform kampanyası | Uygun platformun sahibi olarak sayfa çalışma alanında **Paket ve kampanya → Kampanya kodu → Teklifi incele** yolunu izleyin. Son onay zamanından önce platform, paket ve sonucu kontrol edip **Kampanyayı uygula** veya **Vazgeç** seçin. Son 10 dakika içinde giriş yapmış olmanız gerekir. Tekrar girişte kodu yeniden girin. Platform başına bir hak vardır. Ek günler onay veya mevcut hizmetin bitişinden hangisi daha geçse o zaman başlar. Yüzde indirimi sadece ilk ay fiyatını kaydeder. Bu form, başvuruyla ilk ay kaydı oluşan veya sponsorlu platformlarda sunulmaz. |
| Platforma özel Scale kuponu | Sahip olarak **Ücretsiz Scale erişimi → Özel kupon kodu → Kuponu incele** yolunu izleyin. Tek kullanımlık kod yedi gün geçerlidir. Mevcut kampanya kullanımı engelleyebilir. Yeni bitişi, bütçe incelemesini ve son onay zamanını kontrol edin. Kupon sona ermeden, önizlemenin ve son doğrulamanın her ikisi de beş dakikadan yeniyken **Ücretsiz erişimi etkinleştir** ile onaylayın. Hizmet onayla başlar ve mevcut süreyi uzatmalıdır. Bitiş kodun verildiği tarihe göre hesaplanır. Geç onay bitişi ileri taşımaz. |

Teklif, sahip veya dönem değiştiyse güncel ekrandan yeniden inceleyin. Kaybolan özel kupon için yetkiliden önce eski kodu iptal etmesini isteyin. Sponsorlu erişimde sahip **Dönem sonunda bitir** seçerse kullanılmamış uzatma kodları iptal edilir ve mevcut bitişe kadar erişim sürer. Kalıcı platform kapanışı [ayrı bir işlemdir](#aktarim).

<a id="destek"></a>

## 9. Destek

### Talep oluşturun

**Destek → Yeni talep** ile başlayın. İlk talepte form doğrudan açılır. Erişilebilir platformunuz yoksa **Başvurular** veya **Davetlerim** bağlantılarını kontrol edin. Başvuru beklerken bu formu kullanmak için başka bir platformu seçmeyin.

1. **Konu ve platform** veya **Destek konusu** listesinden etkilenen alan adını, varsa doğru sayfayı ve konuyu seçin. **Hizmet**, **Erişim** ve **Hesap kapatma** kendi yetki kapsamında Sahip, Yönetici, Destek, Asıl yayıncı, Yedek yayıncı, Müdahale sorumlusu ve İzleyici rollerine açıktır. **Faturalama** için faturalama, **Gizlilik** için gizlilik rolü gerekir. Sahip için de bu koşul geçerlidir. **Hesap kapatma** konusunda talep açmak platformu kendiliğinden kapatmaz.
2. **Öncelik** için normal koşullarda **Normal** kullanın. Ziyaretçiler sayfaya erişemiyorsa veya devam eden kesintiyi duyuramıyorsanız **Acil** seçin. **Yanıt dili** olarak Türkçe veya İngilizceyi seçin.
3. **Konu başlığı** en fazla 100, **Mesaj** en fazla 3.000 karakterdir. Başlangıç zamanını saat dilimiyle, etkilenen hizmeti, belirtiyi ve denediğiniz adımları belirtin. Parola, kod, kişisel bilgi veya abone adresi eklemeyin.
4. Daha önce iletişim formunu kullandıysanız güncel kimlik doğrulamasıyla **Önceki iletiyi bağla (isteğe bağlı)** bölümüne ilk alındı belgenizdeki **İleti referansı** ve **Tek kullanımlık kod** değerlerini girin. İletinin hâlâ açık, kodun geçerli ve hesabınızın aynı doğrulanmış adreste olması gerekir. Kod yalnızca ilk yanıtta **Takip numaranız** yanında verilir. Aynı e-posta adresiyle 30 dakika içinde kullanın. Formu tekrarlamak yeni kod vermez. Mesaj kopyalanmadan ilişki kaydedilir. Formu düzeltmeniz istenirse kodu yeniden girin.
5. **Destek talebi oluştur** ile gönderin. Talep numarasını saklayın. Talebiniz ziyaretçi sayfasına bir olay veya duyuru eklemez.

### Yanıtları takip edin

**Talepleri filtrele** içinde platform alan adı, talep numarasının başlangıcı veya durumla arayın. **Filtrele**, **Filtreleri temizle** ve **Sonraki** ile sonuçları inceleyin. Bir ekip arkadaşınızın yetkileri sizinkilerle aynı olsa bile onun yazışmasını kendi hesabınızdan okuyamazsınız.

**Yanıt hedefi** hafta içi 09.00–17.00 UTC aralığına göre hesaplanır. Tatiller ayrıca düşülmez. Normal öncelikte Launch için 8, Team için 4, Scale için 2 iş saatidir. Acil öncelikte bu sürenin yarısı kullanılır. Bu süre sorunun kesin çözüm saati değildir.

- **Açık** talep sıradadır. **Atandı** durumunda görevli talebi üstlenmiştir. **İnceleniyor** durumunda son yanıtı okuyun. **Müşteri yanıtı bekleniyor** durumunda süre duraklar. **Yanıtla** ile istenen bilgiyi paylaşın.
- **Önceki mesajlar**, **Sonraki mesajlar** ve **Son mesajlar** ile uzun yazışmalarda ilerleyin. **Yazışma değişti** uyarısında son mesajları okuyun ve korunan taslağınızı düzeltip gerekirse kendiniz yeniden gönderin. **Çözüldü** veya **Kapalı** durumunda sorun sürüyorsa yeni bilgi ekleyerek **Yeniden aç** işlemini kullanın.
- Kendi yazışmanızı saklamanız gerekiyorsa **Yazışma → Yazışmayı iste → Bir kez indir** adımlarını aynı oturumda, doğrulamadan sonraki beş dakika içinde tamamlayın. JSON dosyası en fazla 500 mesaj içerir. Daha uzun yazışmalarda **Sonraki dosya** ile her parça için ayrı talep oluşturun. Süre dolarsa veya yazışma değişirse güncel kopyayı yeniden isteyin.

<a id="aktarim"></a>

## 10. Veri aktarımı ve kapanış

**Veri aktarımı → İşlemleri gör** ile sayfayı seçin. İşlemler sayfadaki yetkinize göre ayrılır. Her gönderimde beş dakikadan yeni kimlik doğrulaması gerekir. Hesap, ekip, sayfa veya paket değişirse güncel verileri yeniden inceleyin.

### Geçmişi içe aktarın

Bu işlem yayın yetkisi olan kişiler içindir. Geçmiş duyurularını arşive ekler. Hizmetlerin anlık durumunu değiştirmez ve abonelere bildirim göndermez. Başlamadan önce alan adı doğrulamasını, hizmet süresini, açık dilleri ve arşivdeki boş yeri kontrol edin. İkinci bir yayıncıyla inceleme zamanı belirleyin.

1. **İçe aktar → Geçmişi içe aktar** bölümünde **Kaynak sistem kimliği** ve **Onay kaydının referansı** alanlarını doldurun. Referanslar ve her kaydın dış kimliği 1–64 karakterdir. ASCII harf veya rakamla başlayın. Devamında nokta, alt çizgi ve tire de kullanabilirsiniz.
2. **JSON örneği** alanındaki sayfanıza özgü örneği temel alın. Yalnızca `version` (1) ve `rows` (1–25 kayıt) kullanın. Her satır yalnız şu dört alanı içermelidir.

   | Alan | Beklenen değer |
   | --- | --- |
   | `id` | Kaynakta kalıcı ve bu kaynak için benzersiz kimlik. Aynı duyuruya yeni kimlik uydurmayın. |
   | `service` | **JSON dosyasında kullanılacak hizmet anahtarları** listesindeki anahtar. Görünen ad veya kontrol adresi kullanmayın. Hizmet eşlemesinde açılan sayfanın güncel anahtarını kullanın. Başvuru dosyasındaki anahtarı burada kullanmayın. |
   | `published` | Geçerli arşiv aralığındaki geçmiş bir anı gösteren UTC Unix zamanı, milisaniye cinsinden tam sayı. |
   | `text` | Açık her dilin kodu altında o dildeki onaylı metin. Dil başına en fazla 1.500 karakter. Fazladan dil, özel veri veya abone adresi eklemeyin. |

3. **JSON dosyası seç** veya metni yapıştırın. Boyutu en fazla 48 KiB tutun. Büyük geçmişleri hem kayıt sayısına hem boyuta göre bölün. **Aktarımı önizle** ile sonuçları inceleyin. Yinelenen kimlik, geçersiz hizmet, tarih, dil, biçim ya da arşiv sınırı uyarısında paketin tamamını düzelterek yeniden gönderin.
4. Oturumunuzu açık tutun. Başka bir yayıncı **Son aktarımlar** içinden **İnceleme bekliyor** kaydını seçip tüm çevirileri ve tarihleri kontrol eder. 15 dakika içinde **Onayla ve yayımla** işlemini tamamlar. Süre dolduysa veya sayfa ya da ekip değiştiyse yeni bir önizleme oluşturun. Yayın sonrası ziyaretçi geçmişini her dilde doğrulayın.
5. Hatalı bir paket için **Değişmeyen kayıtları geri al** işlemi kullanılabilir. Sonradan değişen kayıtlar otomatik geri alınmaz. **Aktarımdan sonra değişmiş** uyarısı olan satırları tek tek inceleyin.

### Yayımlanan içeriği dışa aktarın

1. Sayfa sahibi **Dışa aktarım → Yayımlanan içeriği dışa aktar** bölümünde kayıt aralığını kontrol eder. **Dışa aktarma nedeni** alanına en fazla 100 karakterle amacı yazar ve **Dışa aktarma iste** işlemini kullanır.
2. Ayrı bir gizlilik sorumlusu **Dışa aktarma taleplerini incele** altında doğru talebi ve kapsamı kontrol edip **Aktarımı onayla** işlemini kullanır. İki oturum da açık kalmalıdır. Gerekmeyen talep **İptal et** ile geri çekilebilir.
3. Sahip, kendi doğrulamasından başlayan aynı beş dakika içinde **Bir kez indir** ile dosyayı alır. **Sayfa değişti** veya süre aşımı durumunda güncel aralığı inceleyip yeni talep oluşturun.
4. `public-history.json` onaylı ayarları, hizmet anahtarlarını ve en eskiden başlayarak en fazla 64 saklanan kaydı içerir. Kayıt yoksa ayarlar ve anahtarlar bulunur. **Sonraki dosya** ile her aralık için talep ve onayı tekrarlayın. Aralık kullanılamıyorsa **İlk dosya** ile yeniden başlayın. Dosyaları gizli tutun ve 24 saat içinde silin. Başka bir sayfaya taşırken içe aktarma şemasına ve o sayfanın hizmet anahtarlarına göre dönüştürün.

### Abone izinlerini değerlendirin

Gizlilik sorumlusu **Abone izinleri → Abone iznini incele** altında **Kaynak kimliği** ve **Varsa izin referansı** ile **Kanıtı değerlendir** işlemini kullanır. Son on değerlendirme görünür. Referans yoksa **Kanıt yok**, varsa **Yeni onay gerekli** sonucu alınır. Bu işlem adres veya abonelik taşımaz. Her abonenin yeni sayfa için yeniden onay vermesi gerekir.

### Platformu kalıcı olarak kapatın

**Önce tüm sayfaların geçmişini, gerekli hesap özetlerini ve destek yazışmalarını indirin.** Özetleri Faturalama rolündeki kişi indirmelidir. Yalnız dönem sonunda bitirmek istiyorsanız [paket işlemlerini](#paket) kullanın. Kalıcı kapanış bütün platformu etkiler.

1. Sahip olarak **Portföy → Platformu aç → Platformu kapatma → Kapanış adımlarını incele** yolunu izleyin. Gerekirse **Dışa aktarımları incele** ile geri dönün.
2. Alan adını dikkatle karşılaştırın. **Onaylamak için alan adını yazın** alanına platformun alan adını girin ve **Kapanış iste** işlemini kullanın. Oturumu açık tutun. Sahibin doğrulamasından itibaren beş dakika dolmadan farklı ve yetkili bir inceleyicinin onay vermesi gerekir. Çıkış yapmak bekleyen talebi iptal eder.
3. Onayla platform kalıcı olarak kapatılır. Açık ve özel sayfalar kaldırılır ve erişimler sonlandırılır. Abonelikten çıkış, gönderim engeli ve kullanılan deneme kayıtları korunur. **Portföy → Kapanış makbuzu** üzerinden referansı ve saklama incelemesi tarihini kaydedin. İnceleme tarihi tüm kayıtların silindiğini göstermez.

[Entegrasyon rehberine dön](customer-tr.md) · [İzlemeyi ve API erişimini yapılandır](customer-monitoring-tr.md)
