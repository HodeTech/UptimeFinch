# UptimeFinch müşteri entegrasyon rehberi

**Sürüm kapsamı** · UptimeFinch `9b3ad52` · 28 Aralık 2026 · Yönetim paneli ve müşteri işlemleri

**29 Aralık 2026 · Yerel geliştirme sürümü** [Sayfa görünümü ve dört tema](customer-workspace-tr.md#marka-görünümünü-önizleyin-ve-uygulayın) ile [müşteri paneli ayarları](customer-workspace-tr.md#panel-tercihleri) henüz Master sürümüne veya canlı ortama aktarılmadı.

Ürününüzü durum sayfasına bağlamak için önce hangi hizmetleri göstereceğinizi seçin. Ardından kimlerin bunları yönetebileceğini ve her hizmetin durumunun nasıl belirleneceğini tanımlayın. İç ürünler ve dış müşteriler için alan adı, veri paylaşımı ve yayın onayları aynı titizlikle kontrol edilir.

**Başlamadan önce kurulumunuzu öğrenin.** Bu rehber özelliklerin bulunduğu yazılım sürümünü anlatır. [Sürüm kayıtlarında](../evidence/pr-9-remediation.md#merge-and-verification) paylaşımlı CX33 bakımda, müşteri işlemleri izole ortamda sınanmış, gerçek e-posta, ödeme alma ve herkese açılış beklemededir. Giriş veya başvuru kapalıysa yeni hesap açmak için farklı adresler denemeyin. Kuruluşunuzun UptimeFinch sorumlusundan etkin ortam ve yetki bilgisini alın.

## Hangi adımı arıyorsunuz?

| Yapmak istediğiniz iş | Rehber | Tamamlandığını nasıl anlarsınız? |
| --- | --- | --- |
| İç ürün veya dış müşteri olarak başlayın, daveti kullanın, sayfa ve hizmetleri girin, kuponu ve siparişi inceleyin | [1. İlk başvurudan yayına](customer-start-tr.md) | Başvuru yolunda referansı ve durumu, davetli pilotta incelemeye gönderdiğiniz sayfayı görürsünüz. |
| Ekip, yetki, hesap, marka, dil, yayın, bakım, fatura, destek ve veri işlemlerini yönetin | [2. Yönetim paneli](customer-workspace-tr.md) | Doğru platformda bekleyen ve uygulanmış değişiklikleri ayırt edebilirsiniz. |
| Sağlık kontrolü ve trafik verisini bağlayın, sonuçları okuyun, durum sayfasını kendi ürününüze bağlayın | [3. İzleme ve API](customer-monitoring-tr.md) | İlgili hizmette etkin kaynak, güncel veri ve ilk kesinleşen zaman aralığı görünür. Elle yönetilen hizmette otomatik veri beklemeyin. |

## Uygulama örneği · Bir yapay zekâ ürünü

Relavium gibi bir ürün için aşağıdaki tabloyu ekipçe doldurun. Örnek adlar ve değerler canlı yapılandırma değildir. Genel ziyaretçiye müşteri, altyapı veya sağlayıcıya ait özel bilgiler göstermeyin.

| Ziyaretçinin gördüğü hizmet | Sorumlu | Yöntem ve ilk kontrol |
| --- | --- | --- |
| API erişimi | Ağ geçidi ekibi | HTTPS adresini ve başarılı yanıtı onaylatın. İki bölgenin ölçümlerini ayrı ayrı görün. |
| Metin üretimi | Ürün geliştiricisi | `text-generation` serisinde tamamlanan işlemleri sayın. Yarıda kesilmiş akışın başarı sayılmadığını kontrol edin. |
| Destek merkezi | Yayın sorumlusu | Elle güncellemeyi seçin. Kesinti duyurusu için dil, etki, sorumlu ve bir sonraki bilgilendirme zamanını önceden hazırlayın. |

Bir kuruluşta birden fazla ürün varsa başvuru, sahiplik, ekip kapsamı, kaynak anahtarları ve ödeme koşullarını her platform için ayrı doğrulayın. Yeni başvurudan önce [ortak paket ve sahiplik koşullarını](customer-start-tr.md) kontrol edin. Başvuruda yalnızca ilk ay indirim kodu kullanılır. Mevcut platforma özel Scale sponsor kodunu sahibi **Paket ve faturalama** bölümünde kullanır. Kod, sahiplik kontrolü veya yayın onayı sağlamaz. Dış müşteride de geçerli kupon yoksa başvuru ekranındaki toplamı, ödeme yöntemini ve son tarihi kontrol edin.

## Teslim kontrolü

- [ ] **Kapsam** · Doğru kuruluş, ürün, ortam, sayfa adresi, paket ve hizmetleri seçtiniz. Test ve gerçek kullanımı ayırdınız.
- [ ] **Erişim** · İlgili ekip üyeleri davetlerini kabul etti. Sadece bir sayfaya atanmış üyenin başka platformda işlem yapamadığını yetkili deneme ortamında doğruladınız.
- [ ] **Alan adı** · Alan adı sorumlusuyla kanıtı ve yönlendirme talimatını kontrol ettiniz. Yalnızca size verilen kaydı uyguladınız. Adres değişecekse eski yönlendirmenin kaldırılmasını ve geri dönüşü planladınız.
- [ ] **İzleme** · Otomatik hizmetlerde test, onay ve veri alımını ayrı ayrı gördünüz. Veri kesildiğinde durumun nasıl gösterildiğini kontrol ettiniz. Elle güncelleme yapacak kişinin yetkisini doğruladınız.
- [ ] **Yayın** · Ziyaretçi görünümünü her açık dilde ve telefonda kontrol ettiniz. Duyuru ve düzeltme akışını güvenli bir deneme sayfasında çalıştırdınız. Genel sayfa ile varsa özel sayfanın erişimini ayrı sınadınız.
- [ ] **Bildirim** · İzin varsa sentetik hesapla abonelik, tercih, ayrılma ve geri dönüş yolunu denediniz. Mesajın kuyruğa alınması alıcıya teslim edildiği anlamına gelmez.
- [ ] **Açılış** · Sorumlu kişi ve vekili, destek kanalı, olağanüstü durumda bilgilendirme yolu ve geri alma kararı belli. Operasyon ekibiyle gerçek adres ve doğru sayfa eşleşmesini ayrıca doğruladınız.

## Takıldığınızda

Önce sayfanın alan adını, seçtiğiniz platformu, rolünüzü ve işlemin bekleyen bir onayı olup olmadığını kontrol edin. Kaydın başka bir kişi tarafından değiştirildiği uyarısını alırsanız en güncel sürümü açıp karşılaştırın. Özellikle yayın, ödeme veya silme işlemlerini sonucu görmeden tekrarlamayın.

**Destek** menüsü açıksa ilgili platform üzerinden talep oluşturun. Giriş yapamıyorsanız size bildirilen destek kanalını kullanın. UTC zamanını, işlem adını, beklediğiniz sonucu, gördüğünüz durumu ve varsa güvenli başvuru referansını iletin. Parola, tek kullanımlık kod, oturum bilgisi, kart bilgisi, anahtar ve ham kullanıcı kayıtlarını paylaşmayın.

Operasyon ekibiyle devir sırasında [entegrasyon kaydını](../templates/onboarding.md) kullanabilirsiniz. Sistemi kendi hizmetinize bağlayan ekip için [kaynak sözleşmesi](../reference/onboarding-manifest.md), [ölçüm kuralları](../reference/measurement.md) ve [okuma istemcisi](../reference/public-updates.md) ayrıca mevcuttur.
