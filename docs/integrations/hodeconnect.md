# UptimeFinch · HodeConnect entegrasyonu teslim formu

**27 Aralık 2026 · REST v2 · Yerel doğrulama.** [Sahip kararı](../reviews/owner.md#hodeconnect-integration) · [ADR-23](../decisions/23-hodeconnect.md) · [F06-02](../roadmap/current.md#engineering-tasks). Özel bağlantı ve gerçek e-posta gönderimi kapalı.

## Kimlik ve sorumluluk

HodeTech/UptimeFinch, development, başlangıç `596a2a4`, REST v2 uygulaması `ae1f18f`, incelenen düzeltmeler `d2c7f81` ve `5865133`. HodeConnect `7937775cd39571388b7abdc15ee44fdae268b1ed`, `docs/integrations/README.md`, bağlantılı 14 rehber ve `contracts/v2.openapi.json` (OpenAPI 3.1, API 2.0.0). [Yerel doğrulama](../evidence/hodeconnect.md) düzeltmeleri ve son kanıtı kaydeder.

| Alan | Yerel geliştirme | Staging | Üretim |
| --- | --- | --- | --- |
| Dağıtım ve kapsam | Portal yazıcısında her profil için ayrı `hodetech/uptimefinch/<profil>/development` | Platform tahsisi bekliyor, son bölüm `staging` | Platform tahsisi bekliyor, son bölüm `production`. Paylaşımlı bakım paketinde özellik kapalı |
| API ve keşif | Dört profilde `apiVersion=2`, tam kapsam ve tekil haklar eşleşti. Mesaj politikası 1, işletme kotası kapalı, revizyon 0. Makbuz saklama 32 gün | İmzalı bağ, politika ve kota sürümü bekliyor | İmzalı bağ, politika, bütçe ve rota onayı bekliyor |
| Ağ, çalışma kimliği ve teslim kaydı | Geçici yerel HTTPS, özel test CA, tek kullanımlık mTLS paketi, yalnız sink | Altyapı ekibinden ürün eşi, özel DNS, SNI ve güven paketi kaydı bekliyor | Her kapsam için ayrı özel giriş ve eş, güvenlik duvarı ve sınırlı kayıt referansı Platform ve Altyapı ekiplerinden bekleniyor |
| Hacim ve maliyet | Her niyette bir alıcı. 30 içerik denemesi ve bir gerçek uygulama akışı sentetik kutuda. Ücretli trafik yok | Tepe hızı ve deneme bütçesi Finans onayı bekliyor | Dönemsel hacim ve maliyet tavanı Finans onayı bekliyor |
| Sorumluluk | Ürün sahibi Cemil ILIK, mühendislik sorumluları Kimlik ve Mesajlaşma | Operasyon nöbetçisi, yedek ve bağımsız alarm hedefi bekliyor | İsimli nöbet, olay kanalı, kişisel veri ve içerik onayları bekliyor |

Her ortamın kaydı ayrıdır. Aşağıdaki ürün kuralları her akışta geçerlidir. Staging ve üretim için yetki, denetim veya alıcı grubu bu çalışmada doğrulanmadı.

## İş akışları ve içerik

[Ürün metinleri](../../src/release/hodeconnect/templates.json) ve [sunucu oluşturucusu](../../src/release/hodeconnect/content.ts) sürüm 1. Her içerik `tr-TR` ve `en-US` düz metin ve HTML taşır. HodeConnect yönetilen şablon, çeviri, yayın ve düzenleme sürümü uygulanmaz. İstek `content` kullanır. Uygulama tam dili ve göndericiyi saklar. Eksik metin için başka dile veya sağlayıcıya geçmez. `npm run mail:templates` sentetik `artifacts/hodeconnect/direct-v2.json` ve `preview.html` üretir. [Örnekler](../../scripts/check-hodeconnect.mjs) iki dili de sınar. Dış bağlantılar yalnız sabit yönetim ve yönetici kökenlerine gider. Davet bağlantısı seçilen kayıt paketine gider. Diğer bağlantılar giriş gerektiren bölümleri doğrudan açmadan kullanıcının dilindeki paneli açar. E-posta hiçbir yetki vermez.

| Profil ve yerel metin | Tetikleyici, ilk kanal ve tekil iş | Alıcı, veri kaynağı ve geçerlilik |
| --- | --- | --- |
| accounts · sign-in-code | Açık giriş isteği, eski erişim mektubu yerine portal ve doğrulama isteğinin özeti | Uygun hesap veya doğrulanmış personel cihazı, istek dili. Altı ondalık karakter, baştaki sıfır korunur. On dakika, beş e-posta denemesi, yenileme için 60 saniye. Ayrı doğrulayıcı zorunlu |
| accounts · verify-account | Kayıt isteği, erişim mektubu yerine kayıt doğrulaması | Davet veya uygun başvuru planı, personel adresi hariç. Sekiz hane ve on dakika. Adres doğrulaması tek başına üyelik oluşturmaz |
| accounts · recover-access | Kurtarma isteği, erişim mektubu yerine kurtarma doğrulaması | Kurtarma yetkisi ve kimliği yeniden denetlenir. Sekiz haneli kod en çok on dakika geçerlidir. Kurtarma kanıtının süresi daha önce dolarsa kod da geçersiz olur. Kurtarma kanıtı ve cihaz koşulları ayrıca uygulanır |
| alerts · monitor-change | Ekip gelen kutusuna ek olarak ölçülen etki değişimi veya teyitli iyileşme. Hizmet, alıcı, vaka nesli, gözlem ve durum | Yalnız açık `alertLocale` tercihi olan alan sorumlusu. Kayıtlı personel hesabı etkin olmalı. Kaynak, güncellik ve kapsam yeniden denetlenir. Opak hizmet, sayısal vaka ve nesil, down/degraded/recovered. En çok 15 dakika |
| billing · renewal-reminder | Paneldeki süre bildirimiyle birlikte alan, hizmet bitişi ve 7/3/1 günlük eşik | Etkin sahip ve başvuru dili, geçerli paket ve dönem. Katalog paket adı ve UTC takvim tarihi. Deneme, sponsorluk ve hediye süre hariç. En çok bir gün, sonraki eşiği geçmez. Otomatik tahsilat yok |
| operations · owner-invite | Satış davetinin panel kaydı ve davet kimliği | Doğrulanmış biçimdeki davet adresi, seçilen dil, yetkili satış görevlisi, davet süresi ve kabul kontrolü |
| operations · application-received | Başvuru gönderimi ve başvuru sürümü | Başvuru sahibi, başvuru dili ve hâlen incelemede olan sürüm |
| operations · application-decision | Değişiklik, ret, onay veya kurulu pilotun sayfa karar mektubu. Kayıt, karar ve sürüm | Güncel sahip, durum ve sürüm. Başvuru dili veya pilot sayfasının ana dili. Karar gerekçesi ve müşteri içeriği eklenmez |
| operations · workspace-ready | Özel çalışma alanı hazır kaydı ve başvuru sürümü | Hazır başvurunun sahibi ve dili. Erişim portalda doğrulanır |
| operations · team-invite | Bağımsız onaydan sonra kabul bekleyen rol daveti, istek ve nesil | Etkin hedef üye, geçerli onaylar, sayfa ve süre. Son başvuru dili, tercih kaydı yoksa İngilizce |
| operations · support-reply | Personelin müşteriye açık yanıt kaydı ve konuşma sırası | Destek sahibi, kayıt dili, güncel kategori ve sayfa erişimi. Özel not, konu ve yazışma taşınmaz |
| operations · term-correction | Onaylanmış süre düzeltme kaydı ve karar kimliği | Güncel sahip ve süre sürümü. Son başvuru dili, tercih kaydı yoksa İngilizce. Sebep ve ücret e-postaya eklenmez |
| operations · staff-inquiry | İletişim kaydı ve görevli başına bir niyet, eski personel mektubu yerine | Açık başvuru, geçerli görev ve personel kimliği. Personel dili veya İngilizce. Gönderenin adresi, konusu ve metni taşınmaz |

**Ortak veri politikası.** Alıcı e-postası kişisel veridir, tek alıcı `to[0]` ile sınırlıdır. Kod gizlidir. İşlem metinleri sabittir. Hizmet ve paket alanları sunucudan, en çok 80 güvenli karakterden gelir. Kimlikler ve tercih kanıtları yalnız yetkili yazıcıdadır. İşlem bildirimlerinde son süre en çok 23 saat veya daha kısa iş süresidir. Değişen karar, rol kaybı, kapatılan talep, yenilenen kod veya geri çekilmiş izin eski işi geçersiz kılar. Her iş için gönderen `sender.profile` tam profil adı, `sender.address` yapılandırılan ve keşifte aynı yazımla izinli tek adrestir. Sınıflar sırasıyla identity, notification, transactional ve transactional. Kopya, yanıt profili, özel başlık, ek, etiket ve ileri zamanlama kullanılmaz.

**Aboneler.** Doğrulama, olay, bakım, düzeltme ve çözüm için beş dilde 25 metin örneği ayrı tutulur. [Abone defteri](../../src/release/subscribers/ledger.ts) ve [iptal işlemleri](../runbooks/delivery.md) bağımsızdır. Bu sürümde HodeConnect gönderim isteği tek tıkla ayrılma başlıklarını desteklemiyor. Ürün defterinin gerektirdiği sağlayıcı kabul kimliği ve UTC kabul zamanı da v2 makbuzundan çıkarılamıyor. Platform ve Gizlilik ekiplerinden bu yeteneklerin ve bağımsız geri bildirimin doğrulanması bekleniyor. Yeni alıcı kuyruğu, gerçek gönderim ve kullanım kaydı açılmadı.

## İşletim ve gözlemlenebilirlik

**Kanal seçimi.** Varsayılan olarak `hodeConnect` yoktur. Kurulu pilotun ayarları korunur. Her profil için `mode=send` yalnız yeni kararları seçer. `drain` yeni kabulü kapatır, eski işlerde iptal isteğini kalıcılaştırır. Başlamış işi başka kapsama veya Resend’e yönlendirmeyin. Eski `letters` kuyruğu boşalıp sonuçları uzlaştırılana kadar eski erişimi koruyun. Müşteri işlemleri hâlen tek kullanımlık yeterlilik ortamıyla sınırlı. Bakım paketi HodeConnect ayarını reddeder.

Aşağıdaki örnekteki hız sınırları yalnız yalıtılmış test kurulumu içindir. İki depolu provada dakikada 600, alıcı başına saatte 50 üst sınırı kullanıldı. Operatör özel kimlikleri ve kullanıcı verilerini bu dosyaya eklememelidir.

```json
{
  "hodeConnect": {
    "accounts": {
      "mode": "send",
      "scope": "hodetech/uptimefinch/accounts/development",
      "origin": "https://127.0.0.1:3100",
      "address": "accounts@uptimefinch.example.org",
      "policyRevision": 1,
      "perMinute": 60,
      "perHour": 5
    }
  }
}
```

- **Özel erişim.** Platform işlemleri için yalnız ürünün onaylı ağı, özel HTTPS DNS kökü, birebir özel IPv4 eşleşmesi (`ip`), TLS 1.3 ve karşılıklı doğrulama kullanılır. Personel erişimi kullanılmaz. [İstemci](../../src/release/hodeconnect/client.ts) tam kapsamı, politika revizyonunu, içeriği ve kimlik süresini kontrol eder. Yazma, olay, durum ve iptal kimliklerinin her biri tek haklıdır. Sırasıyla `messages.write`, `events.read`, `messages.read`, `messages.cancel`. Panel ve şablon yönetim anahtarı yüklenmez.
- **Dosya teslimi.** [Yazıcının](../../infra/release/uf-writer.service) mevcut birimi iki yapılandırma dosyası yükler. Yetkili özel kurulumda yalnız bu birimin ek ayarına her profil ve her hak için beş ayrı `LoadCredential` satırı eklenir. Örnek biçim `LoadCredential=hc-accounts-messages.read-token:/etc/uptimefinch/credentials/hc-accounts-messages.read-token`. Kimlik biçimi `hc-<profil>-<hak>-<son ek>`. Son ekler `token` (43 base64url karakter, satır sonu yok), `ca.pem`, `client.pem`, `client-key.pem`, `expires` (bağın UTC bitişi). Özel kurulumda uygulama yalnız systemd tarafından sağlanan `CREDENTIALS_DIRECTORY` içinden okur. Normal dosya, sahibi hizmet kullanıcısı veya root, dizin 0700, dosyalar 0400 veya 0600. Dosya veya üst dizin sembolik bağ olamaz.
- **Yenileme.** Kimlik ekibi sertifika, anahtar ve bağın en erken bitişinden en az bir saat önce tüm seti hazırlar. Uç sertifika ömrü en çok 24 saat. Yalnız yetkili değişiklikte paket birlikte değiştirilir, yazıcı yeniden başlatılır. İptal edilen kimliğin reddini ve yeni kapsamı kontrol edin. Yetki veya güven reddinde ilgili kimlikle tekrar durur. İş anahtarı ve imleç korunur.
- **İlk doğrulama.** Özel kurulumda platform panelden her hak için ayrı denetim başlatır. Ürün ağında aynı kimlikle HodeConnect `pnpm mail:check --probe` kullanılır. İki dakika içinde iki çağrıdaki makbuz, hak, kapsam ve politika karşılaştırılır. Kayıp yanıtta önce panel sonucu incelenir. Ayrı `active` bağı ve açılış onayı beklenir. Normal keşif panel kontrolü yerine geçmez.

| İşletim kararı | Uygulanan mekanizma |
| --- | --- |
| İşlem ve tekilleştirme | [Karar](../../src/release/hodeconnect/intent.ts) ve `hc_outbox` aynı SQLite işleminde. Alıcı ve seri özetleri, API sürümü, kapsam, içerik sürümü, dil, politika, her biri 24 rastgele bayttan üretilen ayrı referans ve anahtar. Şifreli değişmez gövde ve anahtar özeti, kapsam içinde benzersiz anahtar, işlem ve mesaj. Ağ çağrısı işlem dışında |
| Kabul | [İşçi](../../src/release/hodeconnect/worker.ts) ilk bağlantıda anahtarsız `messages/validate`, sonra özgün anahtar ve aynı baytlarla `messages`. Makbuzda doğrudan içerik, profil, tam dil, politika, zaman ve tek `to[0]` denetlenir. İlk `sub_`, seçim, ilk durum ve `msg_` eşlemesi kalır. Güncel durum ve revizyon ayrı ilerler. Teslim, ödeme veya erişim sonucu çıkarılmaz |
| Bütçe | İstek 5 saniye, işçi kilidi 15 saniye. Mesaj başına en çok 6 kabul denemesi ve normal çalışmada 12 anahtar uzlaştırma işlemi. Artan 1–30 saniye bekleme, rastgele 500 ms altı ek süre ve varsa daha uzun Retry-After. Kabul hızı kapsam başına `perMinute`, adres başına `perHour` ile sınırlı. Olay okuma kabul hızını tüketmez. Olay yetkisinin kaybı yeni kabulleri durdurur. Canlı kapsamdaki bağımsız durum ve iptal yetkileri çalışmaya devam eder. Son geçerliliğe 5 saniye veya daha az kalmışsa yeni kabul yok |
| Kayıp yanıt ve iptal | Anahtarla `submissions/lookup`, 404 tek başına ret sayılmaz. Süre ve izin uygunsa birebir tekrar. İzin veya süre kaybında belirsiz kabul için `submissions/cancel`, kabul öncesi engel veya işlem ve alıcı kimliğiyle sonuç karşılaştırması. Bilinen mesaj iptali gövdesiz, gecikmiş veya kayıp yanıtta önce durum sorgusu. `unknown` için ilgili seri bekler, yeni anahtar üretilemez |
| Olaylar ve kalıcılık | [Tüketici](../../src/release/hodeconnect/feed.ts) her kapsamda tek kontrol noktası kullanır. İlk sorgu imleçsiz, sonraki sorgular 50 kayıt. Dolu sayfada devam, boş sayfada da imleç kaydı, normal aralık 10 saniye. Olay kimliği nesil içinde tekil. Erken olay eşleme bekler. İmleç, en yüksek revizyon ve etkiler aynı işlemde. Geri dönüş, şikâyet veya engel kapsam ve alıcı başına tek kalıcı `hc_stop` kaydı üretir |
| Saklama | Kesin kabulde veya kesin ret sonrasında artık gerekmeyen gövde silinir. Süresi geçen belirsiz gövde için en çok bir ek gün. Sonuçlanmış kayıtlar bitiş ve son değişiklikten sonra 33 gün, işlenmiş olaylar 8 gün. Açık veya gecikmiş sonuç, eşleşmeyen olay, inceleme anahtarı ve engeller korunur. Özel saklama, yedek silme ve günlük süresi Gizlilik onayı bekliyor |
| İzleme | Yetkili [tanı ekranı](../../src/release/diagnostics.ts) ve [UptimeFinchMailIntegration](../../infra/release/alerts.yml). Hedef kabul süresi giriş, kayıt ve kurtarma için 30 saniye, diğer işlemler için 300 saniyedir. Üç kaçan sorgu, 60 saniye olay gecikmesi veya eşleşmeme, bir saatten az kimlik ömrü, yakın dönem hata, belirsizlik ve duraklatma alarm nedenidir. Önerilen nöbet düzeninde Mesajlaşma ekibi derhal inceleme başlatır, Kimlik ekibi yedektir. Aynı e-posta yolunu tek alarm kanalı yapmayın |
| Ölçüm ve maliyet | Sabit işlem ve profil, süre, HTTP durumu ve güvenli istek kimliği. Adres, kod, gövde, sertifika, anahtar ve ham hata kaydedilmez. Ürün göstergeleri saklanan kayıtları kapsam bazında sayar. Her kabulde tek alıcı bulunur. `submissions` bilinen işlem kimliklerini, `delivered` güncel durumu teslim edilmiş olan iletileri sayar. Finans ve Platform ekiplerinin UTC dönemine göre kabul, alıcı, sağlayıcıya aktarım, teslim ve maliyet raporlarını uzlaştırması bekleniyor |

## Qualification and reversal

1. [Şema v21–v23](../../src/release/hodeconnect/schema.ts) sırasıyla eski kayıtları tanır, uyumsuz işleri karantinaya alır ve doğrulama kodunun kaynağı ile işçi kontrollerini kalıcılaştırır. Önceki REST sürümüyle uyumluluk penceresi yoktur. Eski istek, imleç veya erişim ayarını yeni sürümde kullanmayın. Önce kapalı kopya, yedek ve [geri dönüş provasını](../runbooks/cx33-production.md#customer-operations-rehearsal) doğrulayın.
2. `410` alındığında aynı nesilde bilinen durumlar okunur ve ilk saklanan olaydan itibaren tarama yapılır. Geri yüklemede `410` beklenmez. Nesil artırılır, eski yetki silinir, düşük sürüm yeni taban olabilir. Belirsiz işlemler gövde oluşturulmadan özgün anahtarla sorgulanır. Eksik veya çelişkili sonuç incelemeye ayrılır. Gönderimi yalnız bağımsız alıcı engeli, açık iptal, bilinmeyen işler, abone defteri ve olay kaybı karşılaştırıldıktan sonra değerlendirin.
3. [Çevrimdışı araç](../../scripts/reconcile-hodeconnect.mjs) yalnız durdurulmuş, ayrı ve doğrulanmış bir kopyada kullanılır. Mevcut nesil ve sürüm ile özel inceleme kanıtının SHA-256 özetini verin. Önceki API’ye ait her iş için dış sonucu ayrıca doğrulayın ve son argümana ilgili yerel iş kimliğini ekleyin. Bu adım işi yeniden göndermez. Eski bir olayı ancak referans, ileti kimliği ve son zaman aynı kayıtla eşleştiğinde kapatır. Şikâyet, geri dönüş ve engel kayıtları korunur. Her işlem sürümü ilerletir. Yetkili okuyucu ile yeni konumu kaydedip yeniden durdurun. Son kontrolde iş kimliğini atlayın. Eşleşmeyen kayıt, eksik durum ve belirsizlikler çözülmeden kapı açılmaz. Üretim veritabanına bu aracı doğrudan uygulamayın.

```sh
node scripts/reconcile-hodeconnect.mjs "$COPY" "$SCOPE" "$GENERATION" "$VERSION" "$EVIDENCE_SHA256" "$RETIRED_JOB"
node scripts/reconcile-hodeconnect.mjs "$COPY" "$SCOPE" "$GENERATION" "$VERSION" "$EVIDENCE_SHA256"
```

4. Geri alma için etkilenen profili `drain` durumuna alın. Önceki işler özgün kanallarında uzlaştırılır. Yeni işe eski kanalı seçmek ayrıca onay gerektirir. Şemayı yerinde düşürmeyin. Eski ikili dosyaya yalnız uyumlu ve doğrulanmış tüm depolarla dönün. Çift gönderim, kimlik kaybı, engel süreksizliği, politika uyumsuzluğu veya maliyet aşımında kapsam genişletilmez.

## Kanıt ve açılış kararı

[Tarihli sonuçlar, test komutları, eksikler ve teslim özeti](../evidence/hodeconnect.md). **Gerçek gönderim kapalıdır.** Yerel testler özel ağ denetimi, sağlayıcı yeterliliği veya canlı trafik onayı vermez.
