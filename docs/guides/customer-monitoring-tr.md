# Hizmet izleme ve ürün entegrasyonu

[Müşteri rehberi](customer-tr.md) · [Başvuru](customer-start-tr.md) · [Sayfanızı yönetme](customer-workspace-tr.md)

**Kimler kullanır?** Sayfa sahibi bağlantıyı ister ve düzenler. Ürün geliştiricisi sağlık adresini veya toplu trafik verisini hazırlar. UptimeFinch operasyon ekibi hedefi, üreticileri ve izinleri panel dışında tanımlar. Yetkili inceleyici değişikliği onaylar. Aşağıdaki işlemler ilgili özelliklerin açıldığı kurulumlar içindir. Paylaşımlı CX33 bakım profilinde canlı izleme kapalıdır.

## 1. Her hizmet için ölçüm yöntemini seçin

| Yanıtlamak istediğiniz soru | İzleme yöntemi | Sizin hazırlayacağınız bilgi |
| --- | --- | --- |
| Kullanıcıya hangi gelişmeyi duyurmalıyız? | Elle güncelleme | Hizmet adı, duyuru sorumlusu ve güncelleme süreci. Otomatik erişilebilirlik ölçümü oluşmaz. |
| Ürün dışarıdan yanıt veriyor mu? | HTTP / HTTPS sağlık kontrolü | Genel erişime açık ürün adresi ve başarıyı kanıtlayan yanıt. HTTPS sertifikayı da denetler. |
| Gerçek kullanıcı işlemleri sonuçlanıyor mu? | Gerçek trafik · başarılı ve hatalı istekler | Ürünün her dakika ürettiği toplu sayaçlar, seri kimliği ve kapsam. Yalnızca URL girerek bu veriyi elde edemezsiniz. |

Her hizmetin **bir birincil kaynağı** vardır. Örneğin bir yapay zekâ ürününde ağ geçidine erişimi HTTP ile, tamamlanan çıkarım isteklerini gerçek trafikle iki ayrı hizmette ölçün. Ürün ağ geçidi yanıt verirken bir modelin istekleri başarısız olabilir. Birindeki başarı diğerindeki hatayı silmez. Bağımlılığı yalnızca kullanıcının işlemi gerçekten o hizmeti gerektiriyorsa ekleyin. Döngü kurmayın.

[Paket kataloğundaki](../../src/domain/catalog.json) otomatik kontrol ve trafik serisi sınırları sırasıyla Launch için 3 ve 5, Team için 8 ve 15, Scale için 25 ve 40'tır. Ayrı sayfalar açarak platform kotasını genişletemezsiniz. Kuruluş havuzundaki etkin ve ayrılmış yerler birlikte sayılır.

## 2. HTTP veya HTTPS hedefini hazırlayın

1. Ürün alan adınız altında, doğrudan yanıt veren bir yol seçin. Örnek olarak `example.com` ürünü için `https://api.example.com/health` kullanılabilir. Örnek adreslere istek göndermeyin. Gerçek hedefin sorumlusu ve izinli adresi üzerinde operasyon ekibiyle anlaşın.
2. **Sağlık kontrolü adresi** alanına tam URL'yi girin. Alan adını küçük harflerle yazın. Adres yolu ilk `/` işaretinden sonra en fazla 239 karakter içerebilir. İngilizce harfleri, rakamları ve `_ . / -` işaretlerini kullanın. Durum sayfasının kendisini, kullanıcı adı/parolayı, sorgu parametrelerini, `#` bölümünü veya özel portu kullanmayın. HTTPS için 443 kullanılır. Düz HTTP yalnızca açıkça izin verilmiş hedeflerde 80 üzerinden çalışır ve TLS kanıtı sağlamaz.
3. **Beklenen yanıt** alanına `ready` ya da küçük İngilizce harfle başlayan, en çok 64 küçük İngilizce harf, rakam ve kısa çizgiden oluşan bir sözcük yazın. `ready` seçildiğinde yanıtın tek alanı mantıksal `true` değerli `ready` olmalıdır. Örneğin `{"ready":true}` geçer. `{"ready":"true"}` veya ek alan içeren bir nesne geçmez. `healthy` yazarsanız gövde tam olarak `healthy` olmalıdır. Fazladan satır sonu bile metin eşleşmesini bozar.
4. Uç nokta HTTP 200 dönmeli ve gövde 1.024 bayttan küçük olmalıdır. Yönlendirme izlenmez. DNS'ten gövdenin tamamlanmasına kadar sekiz saniyelik bütçe vardır. Kontrole oturum, özel anahtar veya müşteri verisi eklemeyin. Başarılı yanıtı ürünün gerçek hazır olma koşuluna bağlayın.
5. Operasyon ekibine izinli genel IPv4 adresini, hizmet anahtarını, hedefin sahibini ve planlanan DNS değişikliklerini bildirin. Sabitlenen adres DNS yanıtından çıkarsa denetçi yeni adrese kendiliğinden geçmez. Hedefi değişiklikten önce yeniden değerlendirin.

Bir uç noktanın başarılı olması giriş, ödeme, akışın son karesi veya tüm alt hizmetler hakkında tek başına kanıt sağlamaz.

## 3. Gerçek trafik serisini bağlayın

**Sayfa sahibi.** Örneğin `checkout-api` gibi benzersiz bir **Trafik serisi kimliği** belirleyin. Beklenen yanıtla aynı karakter ve uzunluk sınırları geçerlidir. **Trafik kapsamı** alanında Tüm bölgeler, Bölge A veya Bölge B seçin. Üretici ve platformdaki değerlerin aynı olması gerekir. Tüm bölgeler için tek bir toplulaştırılmış akış oluşturun. Aynı denemeyi iki kez saymayın.

**Ürün geliştiricisi.** Aşağıdaki iş, ürünün sunucu tarafında yapılır. Sayfaya tarayıcı betiği eklemeniz gerekmez.

1. Operasyon ekibiyle ürün, ortam, sayfa, adres bağlama sürümü (`binding`), hizmet anahtarı, seri, bölge, üretici, eşleme (`map`), sürüm (`release`), hedef revizyonu, sorumlu (`owner`), işaret (`marker`) ve bitiş zamanını (`expires`) eşleştirin. Her seri, kapsam ve UTC dakikası için tek mantıksal toplayıcı kullanın. Başka müşterinin veya test ortamının kimliklerini taşımayın.
2. Her denemeyi **sonucun belli olduğu** UTC dakikasında bir kere sayın. Örneğin 12.00.59'da başlayıp 12.01.01'de tamamlanan işlem 12.01 kovasına girer. Sadece ilk yanıtın gelmesi akışın başarıyla tamamlandığını göstermez.
3. Aşağıdaki sayaçlardan biriyle sınıflandırın. Aynı anda birden fazla sinyal varsa [M1 öncelik kurallarını](../reference/measurement.md) uygulayın. Kişi, IP, istek gövdesi, hata metni veya erişim anahtarı göndermeyin.
4. Dakika sona erdiğinde kovayı kapatıp gönderim kuyruğunuza kaydedin. Eksiksiz fakat boş bir dakika için sıfır sayaçlarla `complete=true` gönderin. Bir kaynak eksikse `complete=false` kullanın. Kısmi veriyi tam gibi göstermeyin.

| Sayaç | Ne zaman kullanılır? | Başarı oranı |
| --- | --- | --- |
| `ok` | Beklenen işlem, akış veya iş başarıyla tamamlandı | Pay ve payda |
| `throttle`, `supplier` | Sağlayıcının kapasite reddi veya kanıtlanmış sağlayıcı hatası | Hata |
| `service`, `timeout` | Ürünün kendi hatası veya süresi dolmuş işlem | Hata |
| `interrupted`, `uncertain` | Çıktı başladıktan sonra gerekli bitişin kaybı veya sonucu belirsiz kayıp | Hata |
| `limit`, `balance`, `invalid`, `cancel` | Hesap sınırı, bakiye reddi, geçersiz istek veya arızadan önce kullanıcının açıkça iptali | Ayrı sayılır, hesap dışında |

### Bir dakikalık üretici örneği

UptimeFinch kaynak paketinde `npm run build:monitor` komutu `artifacts/monitor/collector.mjs` ve `monitor.mjs` üretir. [TrafficMinute](../../src/collector/collect.ts) kullanacağınız modülün dizininde aşağıdaki örneği çalıştırabilirsiniz. `target`, operasyon ekibinin eşleştirdiği [trafik hedefidir](../../src/release/monitoring/types.ts). `outcomes` yalnızca kapanan dakikanın sonuçlarını içerir. Zamanlar Unix milisaniyesidir. Örnek veri göndermez.

```js
import { TrafficMinute } from './collector.mjs';

export function finishMinute(target, startMs, outcomes, complete, nowMs) {
  const bucket = new TrafficMinute(target, startMs);
  for (const { outcome, terminalMs } of outcomes) {
    bucket.record(outcome, terminalMs);
  }
  return bucket.close(complete, nowMs);
}
```

`startMs` tam dakika başına denk gelmelidir. `nowMs` en erken `startMs + 60000` olabilir. Başka dakikanın sonucunu eklemek veya ikinci kez kapatmak hata verir. Bir dakikada her bir sayaç en fazla 1.000.000 sonuç alabilir. Eksik kovada yardımcı sınıf bütün sayaçları sıfırlar. Bu `TrafficMinute` örneği yalnızca sayaç üretir. İsteğe bağlı `performance.finishMs` üreten bir entegrasyonda `20 ≤ n ≤ counts.ok` ve `0 ≤ p50 ≤ p95` olmalıdır. Değerler tam sayı, süreler milisaniyedir.

**Teslim.** Yetkilendirilmiş üretici, özel ağ ve kısa ömürlü izinler hazır olduğunda [operatör yapılandırmasına](../runbooks/service-monitoring.md#transport-and-scheduling) uygun `node monitor.mjs traffic /etc/uf-export/series.json` komutuna standart girdiden **bir** kapalı v1 olayının JSON'unu verir. Yapılandırmadaki `target` ile `ca`, `cert`, `key` ve `bearer` dosya yolları özel kanalla yönetilir. Üreticinin kimliği, hedef sürümü, seri, bölge, eşleme ve sürüm iki tarafta uyuşmalıdır. Mutlak yapılandırma yolu kullanın. Tek olay en çok 8.192 UTF-8 baytı olabilir. Taşıma özel ağda karşılıklı TLS 1.3 kullanır. Genel durum sayfası adresine veri göndermeyin.

- Yalnızca `stored` veya `duplicate` teslimi doğrular. `diagnostic` ile `inactive` komutu çıkış kodu 2 ile bitirir. Etkinlik öncesindeki veya kayıt kapsamı dışındaki kovaları ayrı kaydedip kuyruktan çıkarın. Bunları teslim saymayın ve sürekli yeniden denemeyin. Beklenen etkin dakikada bu durum sürüyorsa kaydı kontrol ettirin.
- Yanıt kaybolursa ilk hedefle ürettiğiniz olay ve kimliği aynen koruyun. Hedef süresini yenileyip olayı baştan üretmek aynı dakika için farklı bir kimlik verir. Yetki, zaman ve veri uyuşmazlıklarını giderin. Düzeltme gerektiğinde [v1 gözlem sözleşmesinin](../reference/contracts.md#private-observation-submission) revizyon, süre ve tekrar kurallarını uygulayın. Yeni bir kimlikle aynı isteği tekrar saymayın. Yeni olay ve revizyon için son sınır dakika başlangıcından itibaren 24 saattir. Değişiklikte son kovanın teslimi için eski hedefi ve izni teslim onayına kadar geçerli tutmayı planlayın.
- İlk denemede tam, boş, eksik, gecikmiş ve yinelenen birer dakikayı ayrı ayrı izleyin. Yanlış ortam veya farklı sayfa için gönderim kabul edilmemelidir. Bu provaları yalnızca yetkili ve izole ortamda yapın.

## 4. Bağlantıyı isteyin, doğrulayın ve değiştirin

Başvuruda **Hizmetler** bölümünde yöntemi seçebilirsiniz. Açılmış sayfada sayfa sahibi **İzleme** menüsünden ilgili sayfayı seçer. Önce alan adı doğrulamasının ve hizmet süresinin geçerli olduğunu kontrol edin. **Limitler ve hizmet kimlikleri** bölümünden sayfa kimliğini, adres bağlama sürümünü ve hizmet anahtarını kopyalayın.

1. **Hizmet bağlantıları** bölümünde doğru hizmeti bulun. **Bağlantı ekle** veya **Bağlantıyı düzenle** ile bilgileri girin. **Bağlantı talebi gönder** ile kaydedin. Bu aşamada kayıt özeldir. Formu göndermek bir kontrol başlatmaz.
2. **Operasyon ekibinin doğrulaması bekleniyor** durumunda izinli hedef veya üretici eşleştirmesi gerekir. **Düzeltme istendi** görünürse belirtilen adresi, beklenen yanıtı, seri/bölgeyi ya da yetkiyi kontrol edip yeniden gönderin.
3. **Teste hazır** göründüğünde **Doğrulamayı önizle** ile hizmeti ve hedefi karşılaştırın. Gelişmiş değişiklikte **Kaynağı değiştir** bölümünden hizmet ve onaylı kaynağı seçin, gereken bağımlılıkları ve UTC etkinleştirme dakikasını belirleyin. Zaman, şimdiden sonra ve on dakika dolmadan önce olmalıdır. Kısayol bağımlılıkları korur ve içinde bulunduğunuz UTC dakikasının başından iki dakika sonrasını seçer. Gelişmiş form beş dakika sonrasıyla ve ilk hizmetin bağımlılıklarıyla açılır. Hizmeti değiştirdiğinizde kutuları yeniden kontrol edin. **Değişikliği önizle** ile önceki ve yeni kaydı karşılaştırın.
4. **Gelişmiş · JSON ile hizmeti içe aktar** seçeneği görünüyorsa aynı ekrandaki şablondan başlayın. Örnek URL ve üretici kimliklerini onaylı olanlarla değiştirin. **JSON önizlemesi** ile inceleyin. Burada [tek hizmetlik taslak](../reference/onboarding-manifest.md#existing-page-source-draft) kullanılır. İlk başvurunun tamamını yapıştırmayın.
5. **Kaynak önizlemesi** doğruysa dış izleme profilinde **Doğrulamaya gönder**, izole profilde **Çevrimdışı test için gönder** ile ilerleyin. **Testler ve onaylar** bölümünü kontrol edin. Başarılı testten sonra ayrı bir yetkili inceleyicinin zamanında onay vermesi gerekir. **Planlandı** aşamasından sonra **Uygulandı** sonucunu arayın. Aynı hedef revizyonu için yeniden gönderimden önce bir dakika bekleyin. Hedef, işaret veya sorumlu değiştiğinde operasyon ekibiyle yeni `targetRevision` ve aynı seri için yeni `map` belirleyin. HTTP ve HTTPS için A ile B, trafik için seçilen kapsam doğrulanır. Çevrimdışı testte operatörün önceden kaydettiği tanılama sonuçları kullanılır. Dış izleme profilinde trafik doğrulaması sırasında kapanalı en fazla 60 saniye olan, `complete=true` işaretli bir kova ulaşmalıdır.
6. **Veri alınıyor** durumunu ve **Hizmet sağlığı** bölümünde ilk kesinleşmiş dakikayı kontrol edin. İlk dakika başlangıcından 120 saniye sonra kapanır. Testler erişilebilirlik hesabına katılmaz.

**Geri alma.** Bekleyen isteği **Talebi geri çek** ile durdurabilirsiniz. İsteği değiştirmek, geri çekmek veya düzeltmeye göndermek o hizmetin bekleyen doğrulama ve geçişini iptal eder. Etkin eski kayıt başarılı değişikliğe kadar sürer. Otomatik ölçümü bırakmak için **Elle güncellemeye geçişi önizle** seçeneğiyle ayrı bir kaynak değişikliği başlatın. Süresi geçen veya çatışan önizlemeyi yeniden oluşturun. Bu kısayol etkin kayıtta bekleyen istek veya doğrulama yokken görünür. Başka hizmetler bu kaynağı zorunlu tutuyorsa önce onların bağımlılıklarını onaylı bir değişiklikle kaldırın.

## 5. Sonucu yorumlayın

- Bağlantı, son dört dakikadaki veri akışını gösterir. **Veri alınıyor** ile birlikte bir kesinti görülebilir. Bir bölge eksikse o ölçüm noktasının çalışmasını ve yetkisini kontrol ettirin. Veri yoksa bağlantının doğru kayda, sürüme ve bölgeye bağlı olduğunu doğrulayın.
- **Yetki gerekiyor** kaynak onayını ve üretici iznini, **Veri bekleniyor** ilk dört dakikayı, **Güncel veri yok** son dört dakikada veri gelmediğini belirtir. **Eksik veri** son trafik kovasının eksik olduğunu, **Kontrol yapılamadı** o dakika kullanılabilir bölge ölçümü olmadığını gösterir.
- HTTP denetiminde iki başarı çalışır, iki hata kesinti, tek hata ile diğer bölgede başarı veya eksik ölçüm kısmi bozulma sinyalidir. Hata olmadan eksik ölçüm varsa sonuç bilinmiyor olur. DNS, TLS, bağlantı, yanıt ve zaman aşımı sonuçlarını bölgeye göre okuyun.
- Eksiksiz trafik dakikasında 20'den az uygun deneme varsa durum bilinmiyor olur. En az 20 denemede hata oranı %5'e ulaştığında bozulma, %80'e ulaştığında kesinti sinyali oluşur. Örneğin 19 başarı ve 1 hata %95 başarılı istektir. Devam eden işlem veya kullanıcı kaynaklı retleri paydaya eklemeyin.
- İlk kesinleşen kesinti sinyali bozulma, ikinci ardışık sinyal kesinti olarak görünür. Toparlanma üç ardışık sağlıklı dakika ister. Bilinmeyen zaman seriyi keser. Zorunlu bağımlılıklar görünen durumu etkileyebilir. Müşteriye açıklama yazmak için [yayın akışını](customer-workspace-tr.md) kullanın.
- Ölçüm özetine elle yönetilen hizmetler katılmaz. Ölçülenlerin hepsi kesintideyse özet kesintidir. Aksi halde en az bir kesinti veya bozulma varsa kısmi bozulma, geriye kalan durumlarda bilinmeyen varsa bilinmiyor, tümü sağlıklıysa çalışıyor görünür. Ölçülen hizmet yoksa sonuç bilinmiyor olur. Son duyuruya kadarki 30 günlük duyuru şeritlerinden erişilebilirlik oranı çıkarmayın.
- Bugün, 7, 30 veya 90 günlük UTC dönemlerinden birini seçin. Günlük geçmişi açın. Son 60 dakikanın başarılı kontrol süreleri p50 ve p95 ile gösterilir. p95, örneklerin en az %95'inin aşmadığı süredir. Başarılı HTTPS kontrolünde bildirilen sertifikanın bitimine 14 gün veya daha az kaldığında **Yenilemeyi kontrol edin** görünür. Trafik kaynağı tamamlanma süresi de gönderiyorsa son dört dakikadaki en yeni tam kovada örnek sayısına, p50 ve p95 değerlerine bakın. Süre ölçümü tek başına bir hata oyu üretmez.
- 100 beklenen dakikanın 90'ı biliniyor, 9'u kesintiyse ölçüm kapsamı %90, gözlenen erişilebilirlik ise 81/90 yani %90'dır. Bilinmeyen 10 dakikayı başarılı saymayın. Gerçek istek başarısı ise tam kovaların toplam başarılı denemesinin uygun denemelere oranıdır. Günlük yüzdelerin ortalamasını almayın.
- Genel sayfada yüzdeler varsayılan olarak kapalıdır. Yayın için hizmet ve sürümle eşleşen ayrı inceleme ve iki yetkili kararı gerekir. Yeterli örnek olmadan oran beklemeyin. [Ölçüm kuralları](../reference/measurement.md) ve [yüzdeleri açma veya geri alma](../runbooks/service-monitoring.md#public-percentages-and-removal) ayrıntıları operatörler içindir. Oranlar günlük HTML geçmişinde gösterilir. Erişilebilirlik için en az 20 bilinen dakika, kapsam için 20 beklenen dakika, trafik başarısı için 20 uygun deneme gerekir.

## 6. Genel durum sayfasını ürününüzde okuyun

Kullanıcınıza doğrulanmış durum sayfasının HTTPS bağlantısını verebilirsiniz. Onaylanmış bir entegrasyonda kendi istemcinizle [okuma sözleşmesini](../reference/public-updates.md) uygulayın. Aşağıdaki yollar **o sayfanın alan adındadır**. Oturum çerezi veya kimlik bilgisi göndermeyin. Yönlendirmeleri izlemeyin. Ürününüzün çalışmasını bu sorgulara bağlamayın.

| İstek | Kullanım |
| --- | --- |
| `GET /v1/status?lang=tr` | Tüm paketlerde güncel durum. `tr` ve `en` desteklenir, varsayılan `en`. İki dilde tam yayın gerekir. Geçerli HTML sayfası olsa bile eksik çeviri veya kapasite sınırı nedeniyle 503 alabilirsiniz. |
| `GET /v1/updates?lang=tr&limit=20` | Team ve Scale paketlerinde onaylanmış rapor referansları. Açık dillerden `en`, `tr`, `de`, `fr`, `es` kullanılabilir. Sayfa başına 1–50 kayıt, varsayılan 20. |

Açık sayfanın yayıncısı veya müdahale sorumlusu olarak **Duyurular** bölümünde **Durum API’si için düzenleme gerekiyor** uyarısı görürseniz 20 güncel duyuru sınırını, Türkçe ve İngilizce metinlerin güncelliğini ve her metnin en çok 1.000 karakterlik yalın metin olmasını kontrol edin. Team ve Scale’de **Durum API’si ve güncellemeleri izleme** yardımını açabilirsiniz.

1. Anlık durumda `expires` sınırını aşan veya eskimiş veriyi güncel gibi göstermeyin. JSON günlük oran, gecikme veya istek sayılarını içermez. `no-store` yanıtını saklamayın. Diğerlerinde en fazla 30 saniye ve kalan geçerlilik süresini aşmadan, her yeniden kullanım öncesi `ETag` ile `If-None-Match` kullanın. 304 yalnızca taze, duyurusuz ve önbellek süresi kalan eşleşmede döner. Bilinen son durumu, ölçülmüş çalışma süresi veya gerçekleşmiş istek yüzdesi yerine kullanmayın.
2. Güncelleme akışını imleçsiz başlatın. Aynı kaynağın döndürdüğü `snapshot` yollarını `more=false` olana kadar izleyin. Aynı alan adı ve dil için ilk `next` imlecini, `through` değerini ve geçici listeyi birlikte tutun. Son sayfada `catchUp:true` varsa ilk `next` ile aşağıdaki olay akışını `more=false` olana kadar tüketin. Ancak bundan sonra tamamlanan listeyi gösterin.
3. Sonraki istekte `after` olarak o imleci URL kodlamasıyla iletin. `snapshot` ile `after` değerlerini aynı istekte kullanmayın. Rapor kimliği üzerinden `publish` ve `correct` olaylarını güncelleyin. `remove` ile eski kopyayı kaldırın. Önbellekteki kopyaları da silin. Boş sayfa dahil her `events` yanıtında değişiklikleri, `through` ve `next` değerlerini tek işlemde kaydedin. `more=true` ise yeni imleçle devam edin. Metin için dönen göreli `href` yolunu kullanın.
4. Beklenmeyen veya yinelenen parametre için 400, geçersiz `limit` için 422 alırsanız isteği düzeltin. 410 yanıtında eski veriyi temizleyip baştan eşitleyin. 403 veya 404 yanıtında temizleyip durun. 429 veya 503 yanıtında `Retry-After` süresini bekleyin. Aynı adres ve istemci ağı için iki uç birlikte 10 saniyede 30, kayan bir dakikada 120 istek ile sınırlıdır.

[Örnek Node istemcisi](../../src/release/reader-data/api-client.ts) SQLite üzerinde imleç tutar. Genel okuma, özel ölçüm gönderimi ve [oturum gerektiren duyuru komutları](../reference/contracts.md) ayrı işlemlerdir. Genel okuma yolları üzerinden duyuru yayımlayamazsınız.

## 7. Yönetim oturumuyla duyuru komutu

[Komut örneği ve alanlar](../reference/contracts.md#editorial-command) üzerinden ilerleyin. Bu işlem müşterinin **yönetim adresinde** çalışır ve oturum gerektirir.

1. `POST /v1/pages/{page}/updates` isteğinde aynı kaynağın `Origin` değerini, geçerli oturum ve `X-CSRF-Token` bilgisini, `Content-Type: application/json` başlığını kullanın. Gövdeyi sıkıştırmayın ve 8 KiB sınırında tutun.
2. `If-Match` için raporun çift tırnaklı editoryal sürümünü (başlangıçta `"0"`), her yeni işlem için ayrı bir `Idempotency-Key` verin. Aynı isteğin sonucundan emin değilseniz anahtarı ve içeriği koruyun.
3. `draft` özeldir. `submit` yalnızca sayfasının tek dili İngilizce veya Türkçe olan Launch yazarı içindir. Çok dilli içerik ve onaylarda paneli kullanın. Yayın için ilgili sayfanın yayın yetkisi gerekir. Launch’ta yazarın gönderdiği aday, Team ve Scale’de bağımsız incelemeden geçen onaylı aday eşleşmelidir. Team ve Scale’de yazar onaylı sürümü kendisi yayımlayamaz.
4. 201 ile `projection: pending` aldıysanız ziyaretçi görünümünü ayrıca kontrol edin. 412 alırsanız güncel sürümü açıp değişikliği karşılaştırın.
