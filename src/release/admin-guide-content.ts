import type { Route } from './navigation.ts';

export type GuideTopic = {
  path: Route;
  title: string;
  intro: string;
  steps: [string, string][];
};

// Keep the two languages together, in the same order as the staff workflow.
export function adminTopics(tr: (en: string, tr: string) => string): GuideTopic[] {
  return [
    {
      path: '/',
      title: tr('Start a staff shift', 'Ekip oturumunu başlatın'),
      intro: tr('Use your assigned staff identity. The available queues depend on the installation, your duties and the scope granted for each platform.', 'Size tanımlı ekip kimliğini kullanın. Görebileceğiniz kuyruklar kuruluma, görevlerinize ve platform bazındaki yetkilerinize bağlıdır.'),
      steps: [
        [
          tr('Identify the environment', 'Ortamı belirleyin'),
          tr(
            'The invitation pilot uses Setup reviews and Platforms. The separate customer operations environment adds application orders, private placement and account controls. Shared CX33 maintenance blocks portal use. A working test environment gives no permission to open access, send live mail or collect funds.',
            'Davetli pilotta Başvurular menüsü kurulum incelemelerini, Platformlar menüsü mevcut platformları gösterir. Ayrı müşteri operasyonları ortamında başvuru siparişleri, özel kurulum ve hesap kontrolleri bulunur. Paylaşımlı CX33 bakımda portalı kapalı tutar. Test ortamının çalışması erişim açma, gerçek e-posta gönderme veya tahsilat yetkisi vermez.'
          ),
        ],
        [
          tr('Sign in on the authorized device', 'Yetkili cihazdan giriş yapın'),
          tr(
            'At Staff sign-in use your work email and Email my code. Enter the single-use email code in the same browser within ten minutes, then the current six-digit Google Authenticator code. Obtain the device and enrollment material separately from your administrator. Use Sign in with your organization for a linked account when offered. The invited pilot session lasts 30 minutes.',
            'Ekip girişi ekranında iş e-postanızı yazıp Kod gönder’i seçin. Tek kullanımlık e-posta kodunu on dakika içinde aynı tarayıcıda, ardından güncel altı haneli Google Authenticator kodunu girin. Cihaz ve kurulum bilgilerini yöneticinizden ayrı alın. Sağlayıcıya bağlı hesaplarda sunuluyorsa Kuruluşunuzla giriş yapın’ı kullanın. Davetli pilotta oturum 30 dakika sürer.'
          ),
        ],
        [
          tr('Pick a queue', 'İş kuyruğunu seçin'),
          tr(
            'Overview opens your tools. The pilot review count covers submitted pages. Inquiries counts open messages for your teams. Both stop at 99+. Open the list to check the actual records. The admin duty for transfers does not automatically grant review, support or finance access.',
            'Genel bakış’tan araçlarınıza ulaşın. Pilot inceleme sayacı gönderilen sayfaları, İletişim kutusu sayacı ekiplerinizin açık mesajlarını kapsar. İkisi de 99+ ile sınırlıdır. Kayıtları listeden inceleyin. Havale onayındaki admin görevi kendiliğinden inceleme, destek veya finans yetkisi vermez.'
          ),
        ],
        [
          tr('Before changing a record', 'Bir kaydı değiştirmeden önce'),
          tr(
            'Check the organization, domain, reference and current version. If access is denied, confirm your duty and scope. If the record changed, reopen it and compare the decision before retrying. For a timeout, check the resulting state first. Respect any wait shown on screen. Sign out at the end of the shift. If an action expands to show Confirm · …, check the details and use this second button to submit.',
            'Kuruluşu, alan adını, referansı ve güncel sürümü kontrol edin. Erişim reddedilirse görevinizi ve yetki kapsamını doğrulayın. Kayıt değişmişse yeniden açıp kararı karşılaştırın. Zaman aşımında tekrar denemeden önce sonucu kontrol edin. Ekrandaki bekleme süresine uyun. Vardiya bitiminde çıkış yapın. Bir işlem açıldığında Onayla · … düğmesi görünüyorsa bilgileri kontrol edip bu ikinci düğmeyle gönderin.'
          ),
        ],
      ],
    },
    {
      path: '/account',
      title: tr('Verify identity and manage sessions', 'Kimliğinizi doğrulayın ve oturumları yönetin'),
      intro: tr('In customer operations, Account controls your own session. Identity custody appears only for staff with the custody duty.', 'Müşteri operasyonlarında Hesap bölümünden kendi oturumunuzu yönetirsiniz. Kimlik yönetimi yalnızca custody görevi olan ekibe görünür.'),
      steps: [
        [
          tr('Renew verification', 'Doğrulamayı yenileyin'),
          tr(
            'Read Account reference and the verification time in Session and verification. For sensitive actions requiring a recent session, verification must be less than five minutes old. Use a new six-digit authenticator code and Verify again, or the organization link on a linked account. Sign in again after expiry. In customer operations, inactivity of 15 minutes or a total session length of eight hours ends access at the latest. Signing in again or verifying by code or passkey replaces the session. Verify before starting. Keep the same session through team votes, percentage and subscriber decisions and until a source goes live. Across 15 minutes allow up to 15 account form actions, 20 identity management actions and 20 passkey starts per actor, counted separately.',
            'Oturum ve doğrulama’da Hesap referansı ile doğrulama zamanını okuyun. Yakın tarihli doğrulama isteyen hassas işlemlerde beş dakika dolmamış olmalıdır. Yeni altı haneli kodla Yeniden doğrula’yı, bağlı hesapta kuruluş bağlantısını kullanın. Süre dolduysa yeniden giriş yapın. Müşteri işlemlerinde en geç 15 dakikalık hareketsizlikte veya toplam sekiz saatte oturum sona erer. Tekrar giriş, kodla veya geçiş anahtarıyla doğrulama oturumu değiştirir. Başlamadan önce doğrulayın. Ekip oylaması, yüzde ve abone kararı tamamlanana veya kaynak etkinleşene kadar aynı oturumu koruyun. 15 dakikada kişi başına hesap formları 15, kimlik yönetimi 20 ve geçiş anahtarı başlatma 20 işlemle ayrı ayrı sınırlıdır.'
          ),
        ],
        [
          tr('Manage passkeys', 'Geçiş anahtarlarını yönetin'),
          tr(
            'On an unlinked account verify recently, choose Add a passkey and complete the device prompt. Up to four keys can be stored. Use Verify with passkey in an existing session. Match the creation date before Remove passkey. Keep another working verification method available. In a supported browser with JavaScript enabled select Continue with your passkey and verify on the same session within two minutes. Removal also requires recent verification.',
            'Sağlayıcıya bağlı olmayan hesapta kimliğinizi yenileyip Geçiş anahtarı ekle’yi seçin ve cihazdaki adımı tamamlayın. En fazla dört anahtar saklanır. Açık oturumda Geçiş anahtarıyla doğrula’yı kullanın. Geçiş anahtarını kaldır’dan önce oluşturma tarihini karşılaştırın. Başka bir çalışan doğrulama yöntemi bulundurun. JavaScript açık, desteklenen tarayıcıda Geçiş anahtarınızla devam edin’i seçip aynı oturumda iki dakika içinde doğrulayın. Kaldırmak için de güncel doğrulama gerekir.'
          ),
        ],
        [
          tr('Lost device or unexpected change', 'Cihaz kaybı veya beklenmeyen değişiklik'),
          tr(
            'Check the Factors replaced alert and timestamp. Terminate all sessions also signs you out. Report unexpected changes through your trusted channel. Use Recover access for local accounts when offered. Keep the staff identity and replace both the device certificate and authenticator. Linked staff complete recovery through the same verified organization sign-in. Linked customers recover their factors with their provider.',
            'Doğrulayıcılar değiştirildi uyarısını ve zamanını kontrol edin. Tüm oturumları kapat sizi de çıkarır. Beklenmeyen değişikliği güvenilir kanalınızdan bildirin. Yerel hesap için sunuluyorsa Erişimi kurtar’ı kullanın. Personel kimliği sabit kalır. Cihaz sertifikası ve doğrulayıcı birlikte yenilenmelidir. Bağlı personel hesabında aynı doğrulanmış sağlayıcıyla kuruluş girişini kullanın. Bağlı müşteri doğrulayıcısını sağlayıcısında kurtarır.'
          ),
        ],
        [
          tr('Record another account’s identity evidence', 'Başka bir hesabın kimlik kanıtını kaydedin'),
          tr(
            'Custodians must verify again and enter the verified account reference and the reviewed SHA-256 evidence digest as 64 lowercase hexadecimal characters. Never paste the evidence itself or use your own account as target. Terminate sessions or Suspend applies immediately to an active account. Suspension blocks access and cannot target another staff custodian. Suspending an owner, starting recovery or transferring ownership withdraws active private access, including reader sessions, grants and downloads. Reinstatement needs a new proposal. Terminating sessions alone invalidates pending proposals but preserves active access.',
            'Kimlik yetkilisi tekrar doğrulanıp Doğrulanmış hesap referansı ile incelenen kanıtın SHA-256 özetini 64 küçük onaltılık karakter olarak girer. Kanıtın kendisini yapıştırmayın, kendi hesabınızı hedeflemeyin. Oturumları kapat veya Askıya al etkin hesaba hemen uygulanır. Askıya alma erişimi engeller ve başka bir ekip kimlik yetkilisine uygulanamaz. Sahibin askıya alınması, kurtarmaya geçmesi veya sahiplik devri özel bağlantıyı geri çeker. İzleyici oturumları, izinleri ve indirmeleri düşer. Yeniden etkinleştirme sonrası yeni öneri gerekir. Yalnızca oturumları sonlandırmak bekleyen öneriyi geçersiz kılar, etkin bağlantıyı korur.'
          ),
        ],
        [
          tr('Complete a two-person decision', 'İki kişilik kararı tamamlayın'),
          tr(
            'Use Reinstate for a suspended account or Recover factors to initiate replacement. Two different custodians must submit identical reviewed details and the same action within five minutes with both verifications still valid. Wait for Decision recorded. Standard recovery gives 15 minutes to complete verification. Successful dual decisions clear existing passkeys.',
            'Askıdaki hesap için Yeniden etkinleştir’i, değişim başlatmak için Doğrulayıcıları kurtar’ı kullanın. İki farklı yetkili beş dakika içinde, iki doğrulama da geçerliyken aynı inceleme bilgilerini ve işlemi göndermelidir. Karar kaydedildi sonucunu bekleyin. Standart kurtarmada doğrulama için 15 dakika vardır. İkili karar tamamlanınca mevcut geçiş anahtarları silinir.'
          ),
        ],
        [
          tr('Link an issuer', 'Sağlayıcıyı bağlayın'),
          tr(
            'For Link issuer, enter the exact verified subject of the configured issuer. Enter a Scale SAML domain only for the corresponding customer staff migration, when enabled. Follow the two-person procedure. The link lasts 90 days. Arrange renewal before expiry and test organization sign-in. An expired link needs review and does not restore local sign-in. Use 1–255 visible ASCII characters without spaces for the subject. Renewing an existing staff link during recovery requires a new two-person recovery decision.',
            'Sağlayıcıyı bağla için tanımlı sağlayıcının doğrulanmış kimliğini aynen girin. Scale SAML alan adını yalnızca özellik açıksa ve ilgili müşteri ekibinin geçişinde kullanın. İki kişilik onay adımlarını izleyin. Bağlantı 90 gün geçerlidir. Süre dolmadan yenilemeyi planlayıp kuruluş girişini sınayın. Süresi dolan bağlantı incelenmelidir, yerel giriş kendiliğinden açılmaz. Kimlik için boşluksuz 1–255 görünür ASCII karakteri kullanın. Kurtarma sırasında mevcut personel bağlantısını yenilerseniz iki kişilik kurtarma kararı tekrar gerekir.'
          ),
        ],
      ],
    },
    {
      path: '/applications',
      title: tr('Take an application to private setup', 'Başvuruyu özel kuruluma taşıyın'),
      intro: tr('Customer operations separates invitations (sales), transfer decisions (admin or scoped finance) and setup (review). Verify again in Account before acting. A fully discounted order skips the transfer queue.', 'Müşteri operasyonlarında davetleri sales, havale kararlarını admin veya yetkili finance, kurulumu review yürütür. İşlemden önce Hesap’tan yeniden doğrulayın. Tam indirimli sipariş havale kuyruğuna girmez.'),
      steps: [
        [
          tr('Invite an owner', 'Platform sahibi davet edin'),
          tr(
            'In Invite an owner enter Owner email, an available Plan and Language, then Invite owner. A new invitation lasts one day. The same pending invitation requires the same plan and language. A local inbox receipt proves recording only. New recipients register. Existing users sign in with the invited email. Resending does not extend expiry. An open application or Scale SAML team link prevents a second draft. An invitation alone grants no platform access. Up to 20 owner invitation attempts per staff member in 15 minutes.',
            'Platform sahibi davet et altında Sahibin e-postası, başvuruya açık Paket ve Dil’i seçip Sahibi davet et’e basın. Yeni davet bir gün geçerlidir. Bekleyen aynı davette paket ve dil eşleşmelidir. Yerel kutu kaydı yalnızca davetin kaydedildiğini gösterir. Yeni alıcı kaydolur, mevcut kullanıcı davet adresiyle giriş yapar. Tekrar davet süreyi uzatmaz. Açık başvuru veya Scale SAML ekip bağı varken ikinci taslak oluşmaz. Davet tek başına platform erişimi sağlamaz. Her görevli 15 dakikada en çok 20 sahip daveti deneyebilir.'
          ),
        ],
        [
          tr('Find the order', 'Siparişi bulun'),
          tr(
            'In Bank transfers select Pending transfers, Confirmed transfers or Closed orders. Use Find transfer with the reference or domain. Continue with Next transfers or reset the list. Finance sees assigned domains. The admin duty covers all transfer domains. For pending transfers open Check transfer and compare the expected USD amount, reference and deadline with the bank credit. Use View confirmation for confirmed transfers and View order for closed orders. If the form is missing, verify again in Account and return within five minutes. Bank transaction IDs are stored in uppercase. Changing case does not make a new ID.',
            'Havale onayları bölümünde Onay bekleyenler, Onaylananlar veya Kapatılan siparişler’i seçin. Referans veya alan adıyla Havale ara’yı kullanın. Sonraki havalelere geçin veya listeyi sıfırlayın. Finans yalnızca atanan alanları, admin tüm havale alanlarını görür. Bekleyenlerde Havaleyi kontrol et ile beklenen USD tutarını, referansı ve son tarihi bankaya geçen işlemle karşılaştırın. Onaylananlarda Onayı görüntüle, kapatılanlarda Siparişi görüntüle seçeneğini kullanın. Form yoksa Hesap bölümünden yeniden doğrulayıp beş dakika dolmadan dönün. Banka işlem numarası büyük harfe çevrilir. Harflerin büyüklüğünü değiştirmek farklı bir numara oluşturmaz.'
          ),
        ],
        [
          tr('Confirm a received transfer', 'Alınmış havaleyi onaylayın'),
          tr(
            'Confirm only a submitted application before the seven-day deadline. For Application being edited wait for resubmission. Enter the exact Received amount (USD), with up to two decimal places. Use the unique Bank transaction ID, 4–64 characters starting with a letter or digit, followed by ASCII letters, digits, dots, slashes, underscores or hyphens. Keep account data out. The application reference cannot serve as the transaction ID.',
            'Yalnızca gönderilmiş başvuruyu yedi günlük süre dolmadan onaylayın. Başvuru düzenleniyor durumunda yeniden gönderilmesini bekleyin. Gelen tutar (USD) alanına tam tutarı en çok iki ondalık basamakla girin. Benzersiz Banka işlem numarası 4–64 karakter olmalı, harf veya rakamla başlamalıdır. ASCII harf, rakam, nokta, eğik çizgi, alt çizgi ve tire kullanılır. Hesap bilgisi girmeyin. Başvuru referansını işlem numarası olarak kullanamazsınız.'
          ),
        ],
        [
          tr('Check the result', 'Sonucu kontrol edin'),
          tr(
            'Tick the bank credit, currency and reference confirmation and select Confirm transfer. Verify again if prompted. Transfer confirmed releases the application for setup review. If a transaction is already used or the record changed, compare the order and bank record before any new decision. Never invent an alternative ID.',
            'Banka kaydı, para birimi ve havale açıklamasını doğrulayan kutuyu işaretleyin ve Havaleyi onayla’yı seçin. İstenirse kimliğinizi yenileyin. Havale onaylandı sonucunda başvuru kurulum incelemesine açılır. İşlem kullanılmışsa veya kayıt değişmişse yeni karardan önce siparişle banka kaydını karşılaştırın. Alternatif işlem numarası üretmeyin.'
          ),
        ],
        [
          tr('Close without payment', 'Ödeme gelmemiş siparişi kapatın'),
          tr(
            'Only after verifying no payment arrived, expand Close unpaid order, confirm and select Close order. An unconfirmed order also closes on expiry. Closing releases the address and coupon allocation. For a late or uncertain payment use the retained reference to reconcile with support. Do not request another payment.',
            'Ödeme gelmediğini doğruladıktan sonra Ödenmemiş siparişi kapat’ı açın, kutuyu işaretleyin ve Siparişi kapat’ı seçin. Onaylanmayan sipariş süre dolunca da kapanır. Kapanış adres ve kupon tahsisini serbest bırakır. Geç veya belirsiz ödeme için kayıtlı referansla destek ekibinden mutabakat isteyin. İkinci ödeme istemeyin.'
          ),
        ],
        [
          tr('Claim the current version', 'Güncel sürümü üstlenin'),
          tr(
            'In Setup review search by reference, organization, domain or plan. Review only cleared applications. Open the organization and plan link and choose Claim review. The claim is tied to your session for 15 minutes at most. Check the preview, changed fields, domain, page address, language, service scope and plan before deciding. After changing sessions, reclaim the case and repeat evidence collection and recommendation. The first reviewer must stay signed in until the decision. Search with up to 80 characters. Use Next after 25 records.',
            'Kurulum incelemesi bölümünde numara, kuruluş, alan adı veya paketle arayın. Yalnızca ödeme koşulu tamamlanmış başvurular incelenir. Kuruluş ve paket bağlantısını açıp İncelemeyi üstlen’i seçin. Görev en çok 15 dakika boyunca oturumunuza bağlıdır. Karar öncesinde önizlemeyi, değişen alanları, alan adını, sayfa adresini, dili, hizmet kapsamını ve paketi inceleyin. Oturum değişirse tekrar üstlenin, kanıtı ve öneriyi yenileyin. İlk inceleyici karar verilene kadar aynı oturumda kalmalıdır. Aramada en fazla 80 karakter kullanın. 25 kayıttan sonra Sonraki ile ilerleyin.'
          ),
        ],
        [
          tr('Confirm ownership and sources', 'Sahipliği ve kaynakları doğrulayın'),
          tr(
            'Enter Verified organization ID and Verified product lineage from the reviewed records. Use stable IDs of 1–64 lowercase ASCII letters, digits or hyphens, starting with a letter. Choose Check ownership and sources. If blocked, verify domain proof, prior trial, owner, plan capacity and required diagnostic results with the responsible team. Allow one minute between recorded checks. Expect one ownership check per version per minute and 100 review actions per person per minute. Confirm matching diagnostics for both probe regions or the selected traffic scope.',
            'İncelenmiş kayıtlardan Doğrulanmış kuruluş kimliği ile Doğrulanmış ürün kimliği’ni girin. Harfle başlayan, 1–64 karakterlik kalıcı kimliklerde yalnızca küçük ASCII harf, rakam ve tire kullanın. Sahipliği ve kaynakları kontrol et’i seçin. Engel varsa alan adı kanıtını, önceki denemeyi, sahibi, paket sınırlarını ve gerekli tanılama sonuçlarını sorumlu ekiple doğrulayın. Kayda geçen kontroller arasında bir dakika bekleyin. Sürüm başına dakikada bir sahiplik kontrolü, kişi başına dakikada 100 inceleme işlemi yapılabilir. Sağlık kontrolünde iki bölge, trafikte seçilen kapsam için eşleşen tanılamaları doğrulayın.'
          ),
        ],
        [
          tr('Return or decline', 'Düzeltme isteyin veya reddedin'),
          tr(
            'Enter a specific 4–500 character Reason visible to applicant without internal notes. Request changes lets the applicant correct and resubmit a new version. Decline ends review of that application. Coordinate any financial adjustment separately.',
            'Başvuru sahibine gösterilecek neden alanına iç notları eklemeden 4–500 karakterlik somut açıklama yazın. Düzeltme iste ile başvuru sahibi düzenleyip yeni sürümü gönderebilir. Reddet bu başvurunun incelemesini bitirir. Mali düzeltme gerekiyorsa ayrıca koordine edin.'
          ),
        ],
        [
          tr('Obtain independent approval', 'Bağımsız onay alın'),
          tr(
            'Check the displayed proof expiry. Proof lasts ten minutes with actual probe or traffic sources in the manifest, otherwise one day. Form preferences alone are connection requests and leave services manual. Select Recommend approval while the claim and proof are valid. A different authorized person must inspect the same version and select Approve private placement before both claim and proof expire and less than five minutes after recommendation. Keep the first session active. Recheck stale proof before recommending again.',
            'Kanıtın gösterilen bitişini kontrol edin. Dosyada gerçek sağlık kontrolü veya trafik kaynağı varsa kanıt on dakika, aksi halde bir gün geçerlidir. Formdaki izleme tercihi bir bağlantı talebidir. Tek başına hizmeti elle yönetimden çıkarmaz. Görev ve kanıt geçerliyken Onay öner’i seçin. Farklı bir yetkili aynı sürümü inceleyip görev ve kanıt geçerliyken, öneriden itibaren beş dakika dolmadan Özel kurulumu onayla’yı seçmelidir. İlk oturumu açık tutun. Süresi dolan kanıtı yeniden öneriden önce doğrulayın.'
          ),
        ],
        [
          tr('Resolve interrupted placement', 'Kesilen kurulumu tamamlayın'),
          tr(
            'During Preparing the approver can use Resume private placement when offered. For an expired review without a recorded placement use Reopen expired review, then claim and inspect again. Never recreate a placement to restart a trial. A ready workspace is private. Public opening has separate conditions. The 15-day trial begins at readiness. An order, including 100% off, adds one calendar month, clamped to the last UTC day when necessary. Staff cannot correct that ordered term with the trial tool. The owner opens the page separately. Opening does not start monitoring or email. With independently recorded placement, the same approver can resume in a fresh session even past five minutes. Preserve the original trial start. Without it the original session and deadlines still apply.',
            'Hazırlanıyor durumunda onaylayan kişi sunuluyorsa Özel kuruluma devam et’i kullanabilir. Kayda geçmiş yerleştirme yoksa süresi dolan incelemede Süresi biten incelemeyi yeniden aç’ı seçip tekrar üstlenin ve inceleyin. Denemeyi başlatmak için ikinci kayıt oluşturmayın. Hazır çalışma alanı özeldir. Herkese açık yayın ayrı koşullara bağlıdır. Hazır olunca 15 günlük deneme başlar. Sipariş varsa %100 indirimde de ardından bir takvim ayı eklenir. Gün yoksa ayın son UTC günü kullanılır. Siparişli dönem deneme düzeltmesiyle değiştirilemez. Sayfayı sahibi ayrıca açar. Açılış izlemeyi veya e-postayı başlatmaz. Bağımsız yerleştirme kaydı varsa aynı onaylayan güncel oturumla beş dakika geçmiş olsa da devam edebilir. İlk deneme başlangıcı korunur. Kayıt yoksa ilk oturum ve süreler geçerli olmalıdır.'
          ),
        ],
      ],
    },
    {
      path: '/reviews',
      title: tr('Review an invited pilot page', 'Davetli pilot sayfasını inceleyin'),
      intro: tr('Review duty in the invitation pilot. The two votes here authorize a page. Use a session less than ten minutes old for each action.', 'Davetli pilotta review görevidir. Buradaki iki onay sayfayı etkinleştirir. Her işlemde on dakikadan yeni bir oturum kullanın.'),
      steps: [
        [
          tr('Inspect the oldest requests', 'En eski isteklerden başlayın'),
          tr(
            'Open a host in Setup reviews. Next advances through groups of 50. Check the owner’s invitation, domain, services, plan and language. The owner cannot approve their own request. Use Check DNS to verify the host, TXT and CNAME. Correct the records outside this screen and repeat if necessary. Keep TXT and CNAME records published. Confirm HTTPS separately before approval. The pilot review limit is 60 attempts per actor in 15 minutes.',
            'Kurulum incelemeleri’nde adresi açın. Sonraki ile 50’şer kayıt ilerleyin. Sahip davetini, alan adını, hizmetleri, paketi ve dili inceleyin. Sahip kendi başvurusunu onaylayamaz. Adresi, TXT ve CNAME kayıtlarını DNS kontrolü ile doğrulayın. Gerekirse kayıtları bu ekranın dışında düzeltip yeniden kontrol edin. TXT ve CNAME kayıtlarını yayında tutun. Onaydan önce HTTPS erişimini ayrıca doğrulayın. Pilot incelemede kişi başına 15 dakikada en çok 60 işlem yapılabilir.'
          ),
        ],
        [
          tr('Return a page', 'Sayfayı geri gönderin'),
          tr(
            'Expand Request changes. Write 4–500 characters in Correction needed and submit. Wait for the owner to resubmit. If the invitation is invalid, verify the ownership assignment before approving.',
            'Düzeltme iste’yi açın. İstenen düzeltme alanına 4–500 karakterlik açıklama girip gönderin. Sahibin yeniden göndermesini bekleyin. Davet geçersizse onaydan önce sahiplik atamasını doğrulayın.'
          ),
        ],
        [
          tr('Give two votes', 'İki bağımsız onayı tamamlayın'),
          tr(
            'Use Record approval. A different reviewer reopens the same request and selects Give final approval within ten minutes. Each approval rechecks DNS. If the vote changed or expired, reopen and review the current decision. Final approval marks the page active for publication and starts the first 15-day platform trial where eligible. A further page uses the existing term.',
            'Onay ver’i seçin. Farklı bir yetkili aynı başvuruyu yeniden açıp on dakika dolmadan Son onayı ver’i seçer. Her onayda DNS yeniden kontrol edilir. Oy değiştiyse veya süresi dolduysa kaydı yeniden açıp kararı inceleyin. Son onay sayfayı yayın için etkinleştirir ve uygunsa platformun ilk 15 günlük denemesini başlatır. Ek sayfada mevcut süre kullanılır.'
          ),
        ],
      ],
    },
    {
      path: '/customers',
      title: tr('Read pilot platform status', 'Pilot platform durumunu okuyun'),
      intro: tr('Operations duty in the invitation pilot. This is a read-only list of platform terms and active page hosts.', 'Davetli pilotta operations görevidir. Platform sürelerini ve etkin sayfa adreslerini gösteren salt okunur listedir.'),
      steps: [
        [
          tr('Check the access period', 'Erişim süresini inceleyin'),
          tr(
            'Find the domain in alphabetical order, using Next after 50 entries. Confirm the owner email, plan, trial and access dates. Active or Expired refers to platform access.',
            'Alan adını alfabetik sırada bulun, 50 kayıttan sonra Sonraki’yi kullanın. Sahip e-postasını, paketi, deneme ve erişim tarihlerini doğrulayın. Etkin veya Süresi doldu etiketi platform erişimini gösterir.'
          ),
        ],
        [
          tr('Check each host', 'Her adresi kontrol edin'),
          tr(
            'Compare the DNS timestamp or Unconfirmed label with publication state for each host. Escalate missing proof or delayed publication to the responsible operator with the domain and time. Confirm external readability separately.',
            'Her adresin DNS zamanını veya Doğrulanmadı etiketini yayın durumuyla karşılaştırın. Eksik doğrulamayı ya da geciken yayını alan adı ve saatle sorumlu operatöre iletin. Dışarıdan okunabildiğini ayrıca doğrulayın.'
          ),
        ],
      ],
    },
    {
      path: '/inbox',
      title: tr('Triage website inquiries', 'Site mesajlarını yönetin'),
      intro: tr('Sales, support and integrations staff see inquiries routed to their duties. This queue records ownership and follow-up status. It has no reply composer.', 'Sales, support ve integrations görevleri kendi ekiplerine yönlendirilen mesajları görür. Bu kuyruk sorumluluğu ve takip durumunu kaydeder. Burada yanıt yazma alanı yoktur.'),
      steps: [
        [
          tr('Find and claim', 'Bulun ve üstlenin'),
          tr(
            'Choose Open, Assigned to me or Closed. Use Previous and Next for groups of 25. Open a subject and check time, email, any plan, message and assignee. Choose Assign to me if unassigned or the assignee has lost the relevant duty.',
            'Açık, Bana atananlar veya Kapalı görünümünü seçin. Önceki ve Sonraki ile 25’er kayıt ilerleyin. Konuyu açıp zamanı, e-postayı, varsa paketi, mesajı ve görevliyi kontrol edin. Atanmamışsa veya görevli ilgili yetkisini kaybettiyse Üstlen’i seçin.'
          ),
        ],
        [
          tr('Follow up', 'Takip edin'),
          tr(
            'Use the approved contact channel. After requesting information choose Await reply, then Resume when it arrives. Release returns an open inquiry to the queue. Close when finished. The assignee can Reopen a closed inquiry unless an equivalent open request exists. Reopen the record after a conflict.',
            'Onaylı iletişim kanalını kullanın. Bilgi istediğinizde Yanıt bekle’yi, bilgi geldiğinde Devam et’i seçin. Atamayı kaldır açık iletiyi kuyruğa döndürür. Bitince Kapat’ı seçin. Eşdeğer açık istek yoksa görevli Yeniden aç ile kapalı iletiyi açabilir. Çakışmada kaydı tekrar inceleyin.'
          ),
        ],
        [
          tr('Read activity', 'Geçmişi inceleyin'),
          tr(
            'Activity lists the last 40 actions with names and UTC times. Counts by outcome cover email notifications only. Acceptance or delivery to a mail server cannot establish that the person read the message. Refer uncertain outcomes for investigation before repeating contact. Inbox actions allow 120 attempts per actor per minute.',
            'İşlem geçmişi son 40 işlemi ad ve UTC zamanıyla listeler. Sonuca göre yalnızca e-posta bildirimleri sayılır. Kabul veya posta sunucusuna teslim kişinin iletiyi okuduğunu kanıtlamaz. Tekrar iletişime geçmeden önce belirsiz sonuçların incelenmesini isteyin. İletişim kutusunda kişi başına dakikada 120 işlem yapılabilir.'
          ),
        ],
      ],
    },
    {
      path: '/promotions',
      title: tr('Issue or stop a promotion', 'Kampanya kodu üretin veya kullanımı durdurun'),
      intro: tr('Promotions staff issue codes. The revokePromotions duty stops new uses. Issuance requires an active revoker. Verify less than ten minutes before either action.', 'Promotions görevlisi kod üretir. revokePromotions görevlisi yeni kullanımları durdurur. Kod üretmek için etkin bir iptal yetkilisi gerekir. Her iki işlemde doğrulama üzerinden on dakika geçmemiş olmalıdır.'),
      steps: [
        [
          tr('Choose the benefit', 'Avantajı seçin'),
          tr(
            'Expand Create a promotion. Give it an Internal name of 1–64 characters on one line. For a new application choose First month discount (%) from 1 to 100. Only 100% waives the transfer. Free days from 1 to 365 apply to eligible existing platforms. Choose one plan or All. Free days exclude platforms with a first-month order, sponsorship or a prior promotion. Campaign actions share a limit of 30 per actor in 15 minutes.',
            'Kampanya oluştur’u açın. İç kullanım adı için tek satırda 1–64 karakter girin. Yeni başvuruda İlk ay indirimi (%) için 1–100 seçin. Yalnızca %100 indirim havaleyi kaldırır. 1–365 arası Ücretsiz gün, uygun mevcut platformlarda kullanılır. Bir paket veya Tümü’nü seçin. İlk ay siparişli, sponsorlu veya daha önce kampanyadan yararlanmış platformlara ücretsiz gün uygulanmaz. Kampanya işlemleri için kişi başına 15 dakikalık sınır toplam 30’dur.'
          ),
        ],
        [
          tr('Limit access and time', 'Erişimi ve zamanı sınırlayın'),
          tr(
            'Leave Only this email blank for a shared code or enter a specific customer email and set Distinct accounts to 1. Staff addresses cannot receive targeted codes. Set both dates in UTC. Expiry must be later than the start and still in the future. The interval cannot exceed 366 days.',
            'Ortak kod için Sadece bu e-posta alanını boş bırakın. Belirli müşteri adresinde Farklı hesap sayısı 1 olmalıdır. Ekip adreslerine özel kod oluşturulamaz. İki tarihi UTC girin. Bitiş, başlangıçtan sonra ve gelecekte olmalıdır. Aralık 366 günü geçemez.'
          ),
        ],
        [
          tr('Set usage limits', 'Kullanım sınırlarını belirleyin'),
          tr(
            'Enter whole numbers from 1 to 10,000. Distinct accounts and Uses per account must each fit within Total uses. Total uses cannot exceed their product. For one named customer to redeem once, set all three to 1.',
            '1–10.000 arası tam sayı girin. Farklı hesap sayısı ve Hesap başına kullanım ayrı ayrı Toplam kullanım’ı aşamaz. Toplam kullanım bu iki değerin çarpımını geçemez. Tek müşteriye tek kullanım için üçünü de 1 yapın.'
          ),
        ],
        [
          tr('Save the code once', 'Kodu gösterildiği anda saklayın'),
          tr(
            'Select Issue code. Save the one-time display securely and deliver it privately to the intended recipient. Record the campaign reference separately. If Code already issued appears, find the original record. If the code was lost, request revocation before replacing it.',
            'Kod üret’i seçin. Yalnızca bir kez gösterilen kodu güvenli saklayıp alıcıya özel kanaldan iletin. Kampanya referansını ayrıca kaydedin. Kod zaten üretildi uyarısında ilk kaydı bulun. Kodu kaybettiyseniz yenisini oluşturmadan önce iptal isteyin.'
          ),
        ],
        [
          tr('Review and revoke', 'İnceleyin ve iptal edin'),
          tr(
            'Compare the reference suffix, period, plan, shared or restricted recipient, uses and accounts. Next displays more records. For an unexpired campaign open Stop new redemptions and confirm Revoke permanently. This clears pending promotion holds and blocks future uses. Existing orders and granted periods remain in effect. The reference shows the last eight characters. Revocation permission alone does not reveal a restricted recipient address.',
            'Referans sonunu, tarihleri, paketi, ortak veya kısıtlı alıcıyı, kullanım ve hesap sayılarını karşılaştırın. Sonraki ile devam edin. Süresi dolmamış kampanyada Yeni kullanımları durdur’u açıp Kalıcı olarak iptal et’i onaylayın. Bekleyen kampanya rezervasyonları kalkar, yeni kullanımlar durur. Mevcut sipariş ve verilmiş süreler korunur. Referansın son sekiz karakteri gösterilir. Yalnızca iptal yetkisi olan kişi kısıtlı alıcının adresini göremez.'
          ),
        ],
      ],
    },
    {
      path: '/support',
      title: tr('Manage a customer support case', 'Müşteri destek talebini yönetin'),
      intro: tr('Support duty requires a matching domain assignment. Billing also needs finance and assignment under financeDomains. Privacy needs privacy and assignment under privacyDomains. The customer’s conversation becomes available during your assignment.', 'Support görevinde ilgili alan adına yetki gerekir. Ayrıca faturalama taleplerinde finance rolü ve financeDomains ataması, gizlilik için privacy rolü ve privacyDomains ataması gerekir. Müşteriyle yazışma atamanız süresince erişilebilir.'),
      steps: [
        [
          tr('Prioritize cases', 'Talepleri sıralayın'),
          tr(
            'Under Filter cases enter Platform domain, Reference starts with or State, then Filter. Use Overdue and Escalated to focus attention. Clear filters to restore the list. Check priority, requested language and response target. The pilot calendar uses weekdays 09:00–17:00 UTC. Urgent cases use half the normal response hours. Support and team actions have separate limits of 90 per actor in 15 minutes.',
            'Talepleri filtrele altında Platform alan adı, Talep numarasının başlangıcı veya Durum girip Filtrele’yi seçin. Gecikmiş ve İletildi görünümlerini inceleyin. Filtreleri temizle ile listeye dönün. Öncelik, yanıt dili ve hedef süreyi kontrol edin. Pilot takvimi hafta içi 09.00–17.00 UTC’dir. Acil talepte normal yanıt süresinin yarısı uygulanır. Destek ve ekip işlemlerinde kişi başına 15 dakikada ayrı ayrı 90 işlem yapılabilir.'
          ),
        ],
        [
          tr('Take temporary access', 'Geçici erişim alın'),
          tr(
            'Verify again and choose Take this case for 30 min on an available case. Check Access ends, Linked inquiry when present, and Shared history. Use Previous messages, Next messages and Latest messages before composing a reply.',
            'Kimliğinizi yenileyip uygun kayıtta Talebi 30 dk üstlen’i seçin. Erişim bitişi, varsa Bağlı ileti ve Paylaşılan yazışma’yı kontrol edin. Yazmadan önce Önceki mesajlar, Sonraki mesajlar ve Son mesajlar ile konuşmayı inceleyin.'
          ),
        ],
        [
          tr('Send a visible response', 'Görünür yanıt gönderin'),
          tr(
            'Write up to 3,000 characters. Check Visible to the author of this case and choose Reply, Ask customer for more details or Wait for platform while investigating. If the thread changed, reread it and review any preserved draft before submitting. Do not put internal notes in the shared response. Asking the customer pauses the target. Waiting for the platform sets a new one. Targets are 8, 4 and 2 working hours for Launch, Team and Scale, halved for urgent cases. Count weekdays 09:00–17:00 UTC without holiday exceptions.',
            'En çok 3.000 karakter yazın. Bu talebin sahibine görünür kutusunu işaretleyin. Yanıtla, bilgi gerekiyorsa Müşteriye sor, inceleme sürüyorsa Platformu bekle’yi seçin. Yazışma değiştiyse tekrar okuyun, korunan taslağı gönderim öncesi kontrol edin. İç notları paylaşılan yanıta koymayın. Müşteriye sor hedefi duraklatır. Platformu bekle yeni hedef belirler. Launch, Team ve Scale için sırasıyla 8, 4 ve 2 iş saati, acil taleplerde yarısı uygulanır. Hafta içi 09.00–17.00 UTC aralığı tatil istisnası olmadan sayılır.'
          ),
        ],
        [
          tr('Write a private note or escalate', 'Özel not yazın veya iletin'),
          tr(
            'Enter the reason and next action under Private notes. Use Save private note or Escalate to incident review. Check Older notes. Escalation records a flag without sending an automatic alert. Start the separate incident procedure for urgent failures.',
            'Özel notlar altında gerekçe ve sonraki adımı girin. Özel not kaydet veya Olay incelemesine ilet’i seçin. Önceki notlar’ı inceleyin. İletim bir işaret kaydeder, otomatik uyarı göndermez. Acil arızalarda ayrıca olay sürecini başlatın.'
          ),
        ],
        [
          tr('Resolve, close or hand off', 'Çözün, kapatın veya devredin'),
          tr(
            'Explain the outcome in a visible message and use Resolve. Close becomes available for a resolved case. The author can reopen with details. In Assignment select an eligible New assignee and Hand off after verification, or End access. A handoff gives the new assignee a fresh 30-minute window. Recheck the queue when your access expires. Closing also requires a new visible message and the visibility checkbox.',
            'Görünür mesajla sonucu açıklayıp Çöz’ü seçin. Çözülen talep için Kapat kullanılabilir. Talep sahibi ayrıntı ekleyip yeniden açabilir. Atama bölümünde uygun Yeni görevli’yi seçip doğrulamadan sonra Devret’i veya Erişimi bitir’i kullanın. Devir yeni görevliye 30 dakika tanır. Erişiminiz bitince kuyruğu kontrol edin. Kapatırken de yeni mesaj yazın ve müşteriye görünürlük kutusunu işaretleyin.'
          ),
        ],
      ],
    },
    {
      path: '/portfolio',
      title: tr('Inspect a platform and correct a trial', 'Platformu inceleyin ve deneme süresini düzeltin'),
      intro: tr('Check the service window, page readiness and usage before changing a deadline.', 'Bir tarihi değiştirmeden önce hizmet süresini, sayfaların durumunu ve kullanımı doğrulayın.'),
      steps: [
        [
          tr('Select the platform', 'Platformu seçin'),
          tr(
            'In customer operations, operations opens the menu. To see records these staff also need review and assignment to the relevant domains. Staff with the terms role can see all platforms and manage trial corrections. Use Service status for active, next seven days, expired or closed records, select Time zone and Apply. Next advances the list. Show all platforms clears the selection.',
            'Müşteri operasyonlarında operations rolü menüyü açar. Bu kişilerin kayıt görebilmesi için ayrıca review rolü ve ilgili alan adı ataması gerekir. terms yetkilileri tüm platformları görebilir ve deneme düzeltmelerini yönetebilir. Hizmet durumu ile etkin, önümüzdeki yedi gün içinde bitecek, süresi dolan veya kapalı kayıtları süzün. Saat dilimi seçip Uygula ile listeleyin. Sonraki ile ilerleyin. Tüm platformları göster ile seçimi kaldırın.'
          ),
        ],
        [
          tr('Read the detail', 'Ayrıntıları okuyun'),
          tr(
            'Choose View platform. Check used and reserved seats, subscriber and monitoring counts under Usage. Under Status pages compare service counts, hosts, DNS and pending publication. Distinguish expired service from closure. Closure receipts require separate permission. Retired platforms omit usage and pages. After expiry, existing pages with valid proof may remain visible for up to 24 hours. Review billing requires finance and the corresponding domain assignment.',
            'Platformu aç seçeneğini kullanın. Kullanım bölümünde kullanılan ve ayrılan ekip koltuklarını, abone ve izleme sayılarını inceleyin. Durum sayfaları altında hizmet sayılarını, adresleri, DNS ve bekleyen yayını kontrol edin. Süresi dolmuş hizmet ile kapanışı ayırın. Kapanış makbuzu için ayrıca yetki gerekir. Kapatılan platformda kullanım ve sayfa listesi yoktur. Süre bitiminden sonra kanıtı geçerli mevcut sayfalar en çok 24 saat daha görünebilir. Faturalamayı incele için finance rolü ve alan adı ataması gerekir.'
          ),
        ],
        [
          tr('Check the trial', 'Deneme koşullarını kontrol edin'),
          tr(
            'Read Term details and changes for the start, latest permitted end, trial deadline and service end. Only terms staff see the latest adjustment here. Trial corrections require an eligible open trial without an overriding benefit or hold. The service end must still match the trial deadline.',
            'Süre ayrıntıları ve değişiklikler bölümünde başlangıç, izin verilen son tarih, deneme ve hizmet bitişlerini karşılaştırın. Son düzeltme burada yalnızca terms görevlilerine gösterilir. Deneme düzeltmeleri için platform açık olmalı, deneme süresini geçersiz kılan bir avantaj veya işlemi durduran kısıtlama bulunmamalı ve hizmet bitişi deneme bitişiyle eşleşmelidir.'
          ),
        ],
        [
          tr('Propose a date', 'Tarih önerin'),
          tr(
            'With terms authority enter a different future New UTC end (ISO 8601) in YYYY-MM-DDTHH:mm:ss.sssZ format, even if viewing local time. Stay within the original upper bound. Enter a single line of 5–240 characters in Reason shown to the customer. Select Propose for independent review.',
            'terms yetkisiyle Yeni UTC bitişi (ISO 8601) alanına, görünüm yerel saatte olsa da YYYY-MM-DDTHH:mm:ss.sssZ biçiminde gelecekteki farklı bir tarih girin. İlk üst sınırı aşmayın. Müşteriye gösterilecek neden alanına tek satırda 5–240 karakter yazın. Bağımsız incelemeye gönder seçeneğini kullanın.'
          ),
        ],
        [
          tr('Confirm independently', 'Bağımsız onay verin'),
          tr(
            'A different terms operator checks ownership separately and uses Review change to verify the reason and both dates before Confirm new deadline. Act within five minutes with both sessions still verified less than five minutes ago. Shortening withdraws current publications for rebuilding. Recheck the dates and publication state. If the record or authority changed, reload and reassess. Limit term actions to 30 per actor per minute.',
            'Başka bir terms görevlisi sahipliği ayrıca, Değişikliği incele ile nedeni ve iki tarihi doğruladıktan sonra Yeni bitişi onayla seçeneğini kullanır. Beş dakika içinde ilerleyin. Her iki oturumun doğrulamasının üzerinden de beş dakikadan az geçmiş olmalıdır. Kısaltmada mevcut yayınlar yeniden oluşturulmak üzere geri çekilir. Tarihleri ve yayın durumunu tekrar inceleyin. Kayıt veya yetki değiştiyse sayfayı yenileyip tekrar değerlendirin. Dönem işlemlerinde kişi başına dakikada 30 işlem sınırı vardır.'
          ),
        ],
      ],
    },
    {
      path: '/retirement',
      title: tr('Verify a closure and retain the receipt', 'Kapanışı doğrulayın ve makbuzu saklayın'),
      intro: tr('Closure ends access for the whole platform. Check the owner\'s request before confirming.', 'Kapanış tüm platformun erişimini sonlandırır. Onaydan önce platform sahibinin talebini inceleyin.'),
      steps: [
        [
          tr('Find the request', 'Talebi bulun'),
          tr(
            'In customer operations, reviewers with the review role see assigned domains. The owner initiates closure in the management portal. Use Closure filters to choose All, Awaiting approval or Closure receipts. Use Next or First page to navigate.',
            'Müşteri operasyonlarında review yetkilileri kendilerine atanmış alan adlarını görür. Kapanışı platform sahibi yönetim panelinde başlatır. Kapanış filtreleri ile Tümü, Onay bekleyenler veya Kapanış makbuzları görünümünü seçin. Sonraki veya İlk sayfa ile ilerleyin.'
          ),
        ],
        [
          tr('Check the deadline', 'Son onay zamanına bakın'),
          tr(
            'Choose Review closure and verify the domain, owner and any required export with the owner first. Confirm before in the list is an upper limit of five minutes. Signing out or verifying again invalidates the request. Both sessions need verification less than five minutes old and the owner must stay signed in. The record and scope must still match and continuity must allow the action. Closure actions allow 12 attempts per actor per minute.',
            'Kapanışı incele ile alan adını, sahibini ve gerekli veri aktarımının tamamlandığını önce platform sahibiyle doğrulayın. Listedeki Son onay zamanı en fazla beş dakikalık üst sınırdır. Sahibin çıkış yapması veya yeniden doğrulaması talebi geçersiz kılar. Her iki oturum da son beş dakika içinde doğrulanmış olmalı ve platform sahibi oturumunu açık tutmalıdır. Kayıt ve kapsam değişmemiş olmalı, süreklilik durumu işleme izin vermelidir. Kapanış işlemlerinde kişi başına dakikada 12 deneme yapılabilir.'
          ),
        ],
        [
          tr('Withdraw access', 'Erişimi sonlandırın'),
          tr(
            'Type the exact domain in Type the domain to confirm and use Confirm withdrawal only after independent review. This permanently closes the platform and withdraws public and private pages. For a changed or expired request check the current state and have the owner initiate a new request if needed.',
            'Onaylamak için alan adını yazın alanına adı birebir girin. Erişimi sonlandır seçeneğini yalnız bağımsız incelemeden sonra kullanın. Platform kalıcı olarak kapanır, herkese açık ve özel sayfalar geri çekilir. Değişen veya süresi dolan taleplerde güncel durumu inceleyin ve gerekirse sahibinden yeniden talep açmasını isteyin.'
          ),
        ],
        [
          tr('Retain the receipt', 'Makbuzu saklayın'),
          tr(
            'Select View receipt and keep the reference privately. Track the UTC Retention review date for follow-up. This date does not confirm erasure. Unsubscribe and suppression records and trial history remain relevant after closure.',
            'Makbuzu görüntüle ile referansı alın ve gizli tutun. UTC olarak belirtilen Saklama incelemesi tarihini takip edin. Bu tarih silme işleminin tamamlandığını göstermez. Abonelikten çıkma, gönderim engelleme ve kullanılmış deneme kayıtları kapanıştan sonra da geçerlidir.'
          ),
        ],
      ],
    },
    {
      path: '/billing',
      title: tr('Manage finance reviews and sponsored access', 'Finans incelemelerini ve sponsorlu erişimi yönetin'),
      intro: tr('Keep estimates, simulated movements, free access and actual transfer approvals distinct.', 'Tahminleri, simülasyon hareketlerini, ücretsiz erişimi ve gerçek havale onayını ayrı değerlendirin.'),
      steps: [
        [
          tr('Choose the queue', 'Kuyruğu seçin'),
          tr(
            'In customer operations, finance staff see their assigned domains. Start with All platforms, Finance review or Due within 14 days or expired. Transfer approvals opens Applications. Select View plan and compare the platform, plan, benefit, term and expiry. Check usage, reservations and any next-term request. A request alone does not change the plan.',
            'Müşteri operasyonlarında finance görevlileri kendilerine atanan alan adlarını görür. Tüm platformlar, Finans incelemesi veya 14 gün içinde bitecek veya süresi dolmuş ile başlayın. Havale onayları sizi Başvurular ekranına götürür. Paketi incele ile platformu, paketi, avantajı, dönemi ve bitişi karşılaştırın. Kullanımı, ayrılan kapasiteyi ve varsa sonraki dönem talebini inceleyin. Talep tek başına paketi değiştirmez.'
          ),
        ],
        [
          tr('Prepare to act', 'İşlem öncesi hazırlanın'),
          tr(
            'For changes, sign in again if five minutes have passed. Continuity must be available and changes must be enabled. Billing form submissions share limits of 20 per account and 80 per IP in 15 minutes. If a version or access changes, reopen the plan and check the result before repeating any action.',
            'Değişiklik için beş dakika geçtiyse yeniden giriş yapın. Süreklilik hizmeti kullanılabilir ve değişikliklere açık olmalıdır. Faturalama formları 15 dakikada hesap başına 20 ve IP başına 80 gönderim sınırını paylaşır. Sürüm veya yetki değişirse herhangi bir işlemi yinelemeden önce paketi tekrar açıp sonucu kontrol edin.'
          ),
        ],
        [
          tr('Fund a Scale term', 'Scale dönemini finanse edin'),
          tr(
            'Under Free Scale access check eligibility. An existing campaign prevents sponsorship. For an eligible platform with no pending code, enter Funding owner and budget reference on one line using 3–100 characters. Set Days from issue between 30 and 730 so the new end exceeds the current one. Choose Issue one coupon.',
            'Ücretsiz Scale erişimi altında uygunluğu kontrol edin. Mevcut kampanya sponsorluğu engeller. Bekleyen kodu olmayan uygun bir platform için Bütçe sorumlusu ve referansı alanına tek satırda 3–100 karakter girin. Düzenleme tarihinden itibaren gün değerini 30–730 arasında ve mevcut bitişi uzatacak şekilde seçin. Tek kullanımlık kupon oluştur seçeneğini kullanın.'
          ),
        ],
        [
          tr('Hand off or revoke', 'Kodu iletin veya iptal edin'),
          tr(
            'Save the code when shown once. Verify the domain, funding, Redeem by and new end. Share privately with the current owner, who must review and confirm within seven days. Access starts on confirmation. Plan a review 14 days before expiry. For a lost code use Revoke unused coupon before replacing it. This action cannot reverse redeemed access.',
            'Yalnızca bir kez gösterilen kodu kaydedin. Alan adını, bütçeyi, Son kullanım ve yeni bitiş tarihlerini doğrulayın. Kodu güvenli şekilde mevcut sahibe iletin. Sahibi yedi gün içinde inceleyip onaylamalıdır. Erişim onayla başlar. Bitişten 14 gün önce gözden geçirin. Kod kaybolduysa yenisini üretmeden önce Kullanılmamış kuponu iptal et seçeneğini kullanın. Bu işlem kullanılmış kuponla kazanılan erişimi geri almaz.'
          ),
        ],
        [
          tr('Issue a price estimate', 'Fiyat tahmini oluşturun'),
          tr(
            'Where Price estimate is available, check the catalog and term. For Scale enter Agreed monthly base in USD cents as an integer from 19,900 to 999,999,999. Select Issue a 24-hour estimate. Review the pre-tax first and later months and expiry. Customer acknowledgment records interest only and does not charge, renew or change access. No estimates for sponsored terms. Only customer billing staff can acknowledge a current estimate. Changes to staff, domain authority or underlying terms can invalidate it early.',
            'Fiyat tahmini sunuluyorsa kataloğu ve dönemi kontrol edin. Scale için Aylık taban fiyat (ABD senti) alanına 19.900–999.999.999 arasında tam sayı olarak anlaşılan tutarı yazın. 24 saatlik tahmin oluştur seçeneğini kullanın. Vergi öncesi ilk ayı, sonraki ayları ve son tarihi inceleyin. Müşteri onayı yalnızca ilgiyi kaydeder. Ücret alınmaz, dönem yenilenmez ve erişim değişmez. Sponsorlu dönemde tahmin sunulmaz. Geçerli tahmini yalnızca müşterinin Faturalama rolü onaylar. Görevli, alan yetkisi veya dayanaklar değişirse tahmin erken geçersizleşebilir.'
          ),
        ],
        [
          tr('Estimate operating costs', 'İşletim maliyetini hesaplayın'),
          tr(
            'Open Estimate this month under Operating cost estimate. Enter whole USD cents for hosting allocation, other supplier charges, each target and each GiB of brand assets. Enter staff and support time in whole minutes. The model values time at USD 60 per hour and accepted messages at USD 0.10 per thousand. Select Record estimate and compare Revised total with Earlier estimates. Use 0–9,999,999 in each of the six fields, up to seven digits.',
            'İşletim maliyeti tahmini altında Bu ayı hesapla bölümünü açın. Barındırma payı, diğer tedarikçi giderleri, hedef başına ve marka dosyaları için GiB başına değerleri tam ABD sentiyle girin. Personel ve destek sürelerini tam dakika yazın. Hesaplama saatte 60 ABD doları ve kabul edilen bin ileti için 0,10 ABD doları kullanır. Tahmini kaydet ile Güncel toplam ve Önceki tahminler değerlerini karşılaştırın. Altı alanın her birinde en fazla yedi basamakla 0–9.999.999 aralığını kullanın.'
          ),
        ],
        [
          tr('Read the statement', 'Hesap özetini okuyun'),
          tr(
            'In Statement history use Filter estimates and simulations and Earlier. Check simulated amounts, credits, refunds, disputes, fees, deposits, settlement movements and any difference. These records do not establish payment or issue invoices. Use Download statement (JSON) for a private copy. Finance downloads require fresh verification and are limited to 20 per account in 15 minutes.',
            'Hesap geçmişi bölümünde Tahmin ve simülasyonları filtrele ve Daha eski seçeneklerini kullanın. Simülasyondaki tutarları, alacakları, iadeleri, itirazları, kesintileri, yatırılan tutarları, mutabakat hareketlerini ve varsa farkı inceleyin. Bu kayıtlar ödeme kanıtı sağlamaz veya fatura düzenlemez. Özel kopya için Hesap özetini indir (JSON) seçeneğini kullanın. Finans indirmelerinde güncel doğrulama gerekir ve hesap başına 15 dakikada 20 indirme sınırı vardır.'
          ),
        ],
        [
          tr('Resolve a discrepancy', 'Farkı inceleyip sonuçlandırın'),
          tr(
            'For Review required enter an Internal reference of 3–64 ASCII letters, digits, dots, underscores or hyphens. Select Take review for 24 hours and check the assignee and next check. Only the current assignee can resolve the unchanged item during that window. As offered, acknowledge rejected evidence or exclude an invalid movement without changing amounts. Reload if the assignment expires or changes. Only exceptions have a resolution button. Track and reconcile open movements, discrepancies, disputes or grace periods separately.',
            'İnceleme gerekiyor işaretli kayıtta Dahili referans alanına 3–64 karakter girin. ASCII harfleri, rakam, nokta, alt çizgi veya kısa çizgi kullanın. İncelemeyi 24 saatliğine üstlen ile görevliyi ve sonraki kontrolü doğrulayın. Bu süre içinde yalnızca mevcut görevli değişmemiş kaydı sonuçlandırabilir. Sunulan işleme göre Reddedilen kaydın incelemesini tamamla veya Tutarları değiştirmeden geçersiz hareketi dışla seçeneğini kullanın. Görev süresi biterse veya atama değişirse yenileyin. Yalnızca istisna kayıtlarında çözüm düğmesi vardır. Açık hareket, fark, itiraz veya ek süre durumunda kaydı izleyin ve mutabakat yapın.'
          ),
        ],
      ],
    },
    {
      path: '/team',
      title: tr('Review team and ownership changes', 'Ekip ve sahiplik değişikliklerini onaylayın'),
      intro: tr('The staff queue shows requests requiring two independent reviews. Customer administrators manage assignments.', 'Personel kuyruğunda iki bağımsız onay gerektiren istekler görünür. Atamaları müşteri yöneticileri yapar.'),
      steps: [
        [
          tr('Find requests awaiting you', 'Onayınızı bekleyenleri bulun'),
          tr(
            'In customer operations, staff with the review role open Access reviews. Search by all or part of a platform domain. Use Reset, Next requests and First page. The list shows up to 25 open requests per page, ordered by expiry. Requests you have approved in the current round leave your queue.',
            'Müşteri operasyonlarında review yetkilileri Erişim onayları bölümünü açar. Platform alan adına göre filtrele alanına adın tümünü veya bir bölümünü yazıp Ara seçeneğini kullanın. Sıfırla, Sonraki istekler ve İlk sayfa ile gezinin. Açık istekler bitiş zamanına göre sayfada en fazla 25 adet listelenir. Bu turda onay verdikleriniz kuyruğunuzdan çıkar.'
          ),
        ],
        [
          tr('Read the scope', 'Kapsamı okuyun'),
          tr(
            'Custodian changes and ownership transfers require staff review. Role invitations and removals also come here when no other eligible platform administrator can review. Compare Requested by, Recipient, Previous custodian if present, the page or Entire platform and each role description against the authorized change. Request details includes the reference, generation and UTC expiry.',
            'Kurtarma sorumlusu değişikliği ve sahiplik devri personel onayı gerektirir. İnceleyebilecek başka uygun platform yöneticisi yoksa rol daveti ve kaldırma istekleri de buraya gelir. İsteyen, Alıcı, varsa Önceki sorumlu, ilgili sayfa veya Tüm platform kapsamı ile her rolün açıklamasını izin verilen değişiklikle karşılaştırın. İstek bilgileri altında referans, sürüm ve UTC bitişini kontrol edin.'
          ),
        ],
        [
          tr('Record one approval', 'Tek onay verin'),
          tr(
            'If correct, use Approve with a verification less than five minutes old. Check Your approval was recorded and the reference. Two different staff identities must approve, separate from the parties. Check Operations review progress. Requests last 24 hours. After the first vote, reviews and any acceptance must finish within 15 minutes and before expiry. Keep the relevant sessions open.',
            'İstek doğruysa doğrulamanın üzerinden beş dakika geçmeden Onayla seçeneğini kullanın. Onayınız kaydedildi mesajını ve işlem numarasını doğrulayın. Taraflardan bağımsız iki ayrı personel kimliği onay vermelidir. Operasyon onayı sayacına bakın. İstek 24 saat geçerlidir. İlk onaydan itibaren 15 dakika içinde ve istek süresi dolmadan inceleme ve gerekiyorsa kabul tamamlanmalıdır. İlgili oturumları açık tutun.'
          ),
        ],
        [
          tr('Check the effect', 'Etkisini doğrulayın'),
          tr(
            'Final approval immediately removes the selected roles and ends that member\'s sessions for a removal. Other changes need recipient acceptance in Team access. Ownership transfer clears roles, withdraws subscriptions and pauses monitoring. The new owner must verify addresses again.',
            'Rol kaldırmada son onay seçilen rolleri hemen kaldırır ve üyenin oturumlarını kapatır. Diğer değişiklikleri alıcı Ekip erişimi bölümünde kabul etmelidir. Sahiplik devrinde roller kaldırılır, abonelikler sonlandırılır ve izleme durur. Yeni sahip adresleri yeniden doğrulamalıdır.'
          ),
        ],
        [
          tr('Stop if details differ', 'Bilgiler uyuşmuyorsa durun'),
          tr(
            'There is no staff edit or decline control here. For Needs new review or a changed session, role or seat count, reload and ask the requester to restart review or create a corrected request. Restarting invalidates earlier approvals.',
            'Bu ekranda personel için düzenleme veya ret işlemi yoktur. Yeniden inceleme gerekli uyarısında veya oturum, rol ya da koltuk sayısı değiştiğinde sayfayı yenileyin. İsteyenden incelemeyi yenilemesini veya düzeltilmiş yeni bir istek oluşturmasını isteyin. Yeniden başlatma önceki onayları geçersiz kılar.'
          ),
        ],
      ],
    },
    {
      path: '/restricted',
      title: tr('Verify private pages and one-time downloads', 'Özel sayfaları ve tek indirmeleri doğrulayın'),
      intro: tr('Review synthetic restricted access separately from public pages. Hosted private access still requires qualification.', 'Sentetik kısıtlı erişimi açık sayfalardan ayrı inceleyin. Barındırılan ortamda özel erişimin ayrıca doğrulanması gerekir.'),
      steps: [
        [
          tr('Locate the binding', 'Bağlantıyı bulun'),
          tr(
            'In customer operations, reviewers with the review role and matching domain open Private pages. Restricted access lists pending reviews and active bindings in groups of ten. Use Next and First page. An active Scale owner submits the proposal and manages individual grants. A hold can make this screen unavailable.',
            'Müşteri operasyonlarında ilgili alan adına atanmış review görevlileri Özel sayfalar bölümünü açar. Kısıtlı erişim ekranı bekleyen incelemeleri ve etkin bağlantıları onarlı listeler. Sonraki ve İlk sayfa ile gezinin. Öneriyi etkin Scale platformunun sahibi gönderir ve bireysel izinleri o yönetir. İşlemler durdurulduğunda ekran kullanılamayabilir.'
          ),
        ],
        [
          tr('Cross-check metadata', 'Üst verileri karşılaştırın'),
          tr(
            'Open Identity provider and verification details. Compare the SAML issuer, sign-in URL, certificate SHA-256 fingerprint and Evidence digest with the independent privacy and metadata review. Verify the SP identifier and ACS address. Check Verify control for the required status host, proof value and expiry. Keep these details private.',
            'Kimlik sağlayıcı ve doğrulama ayrıntıları bölümünü açın. SAML sağlayıcı kimliğini, giriş adresini, sertifikanın SHA-256 parmak izini ve Kanıt özetini bağımsız gizlilik ve üst veri incelemesiyle karşılaştırın. SP kimliğini ve ACS adresini doğrulayın. Sahipliği doğrula satırındaki durum adresini, kanıt değerini ve bitişi inceleyin. Bu bilgileri gizli tutun.'
          ),
        ],
        [
          tr('Approve the proposal', 'Öneriyi onaylayın'),
          tr(
            'Coordinate before submission. The proposal lasts five minutes. Both sign-ins must still be less than five minutes old. Choose Verify and approve only for a matching proposal. The service checks control and the current binding. Confirm Active after refresh. On replacement, previous access ends and the owner must grant viewers access again.',
            'Gönderimden önce sahibiyle zamanlamayı belirleyin. Öneri beş dakika geçerlidir. Her iki girişin de üzerinden beş dakikadan az geçmiş olmalıdır. Yalnızca eşleşme varsa Doğrula ve onayla seçeneğini kullanın. Hizmet sahiplik kanıtını ve güncel bağlantıyı denetler. Yeniledikten sonra Etkin durumunu doğrulayın. Değiştirmede eski erişimler sona erer ve sahip her izleyiciye yeniden izin vermelidir.'
          ),
        ],
        [
          tr('Allow one download', 'Tek indirmeye izin verin'),
          tr(
            'For an active binding, compare the viewer reference, purpose and expiry with the owner\'s request. Select Allow one download only for the matching viewer. This permits one use by that viewer. The request expires no later than the owner\'s verification window or viewer grant. Both sessions must stay freshly verified through use.',
            'Etkin bağlantıda izleyici referansını, amacı ve bitişi sahibin talebiyle karşılaştırın. Tek indirmeye izin ver seçeneğini yalnızca ilgili izleyici için kullanın. İzin o izleyiciye tek kullanım sağlar. Talep en geç sahibin doğrulama süresi veya izleyici izni bittiğinde geçersiz olur. Kullanıma kadar iki oturumun da doğrulaması güncel kalmalıdır.'
          ),
        ],
        [
          tr('Withdraw or recover', 'Geri çekin veya yeniden inceleyin'),
          tr(
            'Use Withdraw binding and access to stop the selected pending or active binding and its access. Recovery requires a new proposal and review. If proof, timing, capacity or scope no longer matches, reload and coordinate with the owner before proceeding. Changes are limited to 60 per account per minute.',
            'Seçili bekleyen veya etkin bağlantı ile erişimini durdurmak için Bağlantıyı ve erişimi geri çek seçeneğini kullanın. Yeniden açmak için yeni öneri ve inceleme gerekir. Kanıt, süre, kapasite veya kapsam değişmişse yenileyin ve ilerlemeden önce sahibiyle görüşün. Değişiklikler hesap başına dakikada 60 ile sınırlıdır.'
          ),
        ],
      ],
    },
    {
      path: '/sources',
      title: tr('Verify monitoring and daily percentages', 'İzleme bağlantılarını ve günlük yüzdeleri doğrulayın'),
      intro: tr('Separate connection requests, test results, active observations and the decision to share rates.', 'Bağlantı talebini, test sonucunu, etkin ölçümleri ve yüzdeleri paylaşma kararını ayrı inceleyin.'),
      steps: [
        [
          tr('Choose a page', 'Sayfayı seçin'),
          tr(
            'Review staff need the review role and assigned monitoring domains. Open Monitoring and select All pages or Connection requests. Use Next and First page. Compare the service, registered source and pending counts. Open Review page. Resolve expired service or domain verification warnings before proceeding.',
            'İnceleyicide review rolü ve atanmış izleme alan adları gerekir. İzleme bölümünde Tüm sayfalar veya Bağlantı talepleri görünümünü seçin. Sonraki ve İlk sayfa ile gezinin. Hizmet, kayıtlı kaynak ve bekleyen talep sayılarını karşılaştırın. Sayfayı incele seçeneğini açın. Süresi dolan hizmet veya alan adı doğrulaması uyarılarını ilerlemeden önce ele alın.'
          ),
        ],
        [
          tr('Check the request', 'Talebi kontrol edin'),
          tr(
            'In Connections compare the active source with the requested public HTTP or HTTPS health address and expected HTTP 200 response, or the traffic series and region. Check ownership, permission and Limits and service identifiers. A request alone starts no checks. Waiting for operator verification requires a matching authorized configuration outside this form. When Ready to test appears, the owner can preview and submit verification.',
            'Bağlantılar bölümünde etkin kaynağı, talep edilen herkese açık HTTP veya HTTPS sağlık adresi ve beklenen HTTP 200 yanıtıyla ya da trafik serisi ve bölgeyle karşılaştırın. Sahipliği, izni ve Limitler ve hizmet kimlikleri bölümünü inceleyin. Talep tek başına kontrol başlatmaz. Operasyon ekibinin doğrulaması bekleniyor durumunda bu formun dışında eşleşen yetkili yapılandırma gerekir. Teste hazır olduğunda sahip doğrulamayı önizleyip gönderebilir.'
          ),
        ],
        [
          tr('Return an incorrect request', 'Yanlış talebi geri gönderin'),
          tr(
            'In Correction needed select Health address, Expected response, Series or region or Permission. Choose Return for correction. The owner sees the reason and can edit the request. This replaces any pending test or scheduled activation for that service. The existing live source stays in place.',
            'Gereken düzeltme alanında Kontrol adresi, Beklenen yanıt, Seri veya bölge ya da Yetki seçin. Düzeltme iste ile geri gönderin. Sahibi nedeni görebilir ve talebi düzenleyebilir. Hizmetin bekleyen testi veya planlanmış etkinleştirmesi geçersiz olur. Mevcut etkin kaynak korunur.'
          ),
        ],
        [
          tr('Read the test', 'Testi değerlendirin'),
          tr(
            'Open Tests and check the previous and proposed source, page binding, service ID, dependencies, version, target owner, expected marker, capacity and UTC activation minute. Tests are excluded from uptime. For DNS, TLS, connection, timeout, response or marker failures, correct the cause with the owner and request another test. Refresh to check a pending result. For a proposed manual service, passing does not signal a successful external check. On approval the automatic source stops at the scheduled transition.',
            'Testler bölümünde önceki ve önerilen kaynağı, sayfa bağlantısını, hizmet kimliğini, bağımlılıkları, sürümü, hedef sahibini, beklenen işareti, kotayı ve UTC etkinleştirme dakikasını inceleyin. Testler erişilebilirlik hesabına katılmaz. DNS, TLS, bağlantı, zaman aşımı, yanıt veya işaret hatasında nedeni sahibiyle düzeltip yeni test isteyin. Bekleyen sonuç için Yenile seçeneğini kullanın. Önerilen kaynak elle yönetimse test başarısı dış kontrol yapıldığı anlamına gelmez. Onay verilirse planlanan geçiş anında otomatik kayıt kapanır.'
          ),
        ],
        [
          tr('Approve activation', 'Etkinleştirmeyi onaylayın'),
          tr(
            'For Test passed check Valid until. The ten-minute test window must include the future activation minute. Use Approve activation before that minute with a session less than five minutes old. Look for Scheduled, then Applied and fresh data. For On hold, Replaced or expiry, review the latest authority, target, capacity and timing before the owner resubmits.',
            'Test başarılı ise Geçerlilik sonu alanına bakın. On dakikalık test geçerliliği gelecekteki etkinleştirme dakikasını kapsamalıdır. O dakikadan önce beş dakikadan yeni oturumla Etkinleştirmeyi onayla seçeneğini kullanın. Önce Planlandı, ardından Uygulandı durumunu ve yeni verileri kontrol edin. Beklemede, Değiştirildi veya süresi dolmuş durumlarında sahip yeniden göndermeden önce güncel yetki, hedef, kota ve zamanı inceleyin.'
          ),
        ],
        [
          tr('Interpret health', 'Hizmet sağlığını yorumlayın'),
          tr(
            'When data is available, compare Today or 7, 30 and 90 days under Service health. Check Evaluated through, uptime, coverage, downtime, partial disruption and unknown time. Unknown carries no conclusion about availability. Daily history can change with late evidence. For probes compare regions, successful checks in the last hour, p50, p95, sample count and reported certificate expiry. HTTP alone has no TLS validation. Review renewal appears on a successful HTTPS check with reported certificate expiry within 14 days.',
            'Veri varsa Hizmet sağlığı bölümünde Bugün veya 7, 30 ve 90 günlük dönemleri karşılaştırın. Son değerlendirme, erişilebilirlik, kapsam, kesinti, kısmi aksama ve bilinmeyen süreyi inceleyin. Bilinmeyen süre hizmetin çalışıp çalışmadığını göstermez. Geç gelen ölçümler günlük geçmişi değiştirebilir. Kontrollerde bölgeleri, son saatte başarılı kontrolleri, p50, p95, örnek sayısı ve bildirilen sertifika bitişini karşılaştırın. HTTP tek başına TLS doğrulaması sağlamaz. Başarılı HTTPS kontrolünde bildirilen sertifika bitimine 14 gün veya daha az kaldığında Yenilemeyi kontrol edin uyarısı görünür.'
          ),
        ],
        [
          tr('Trace missing data', 'Eksik veriyi izleyin'),
          tr(
            'Receiving data describes the connection. Check the health result separately. For real traffic compare successful and failed requests, complete buckets and the last bucket. For incomplete or stale traffic confirm that the exporter submits each closed minute. For missing regional checks verify collector coverage. Manual updates have no automatic measurements.',
            'Veri alınıyor bağlantı durumunu gösterir. Hizmet sağlığını ayrıca değerlendirin. Gerçek trafikte başarılı ve hatalı istekleri, tam veri aralıklarını ve son aralığı karşılaştırın. Eksik veya eski trafik verisinde dışa aktarıcının kapanan her dakikayı gönderdiğini doğrulayın. Bölgesel ölçüm eksikse ölçüm noktalarının kapsamını inceleyin. Elle güncellemede otomatik ölçüm yoktur.'
          ),
        ],
        [
          tr('Decide on public rates', 'Yüzdelerin paylaşımına karar verin'),
          tr(
            'Only the two named reviewers of a current eligible policy see the Daily percentages decision controls. Check the version, Review record and expiry. With a session under five minutes old, enter a new six-digit authenticator code and Request either Publish percentages or Withdraw percentages. The other reviewer must Confirm the same action within five minutes using their own new code. Check Approved or Private after refresh. After approval, visitors can see eligible service rates from the first midnight UTC at or after registration starts. Approval covers at most 90 days.',
            'Günlük yüzdeler için karar ekranı yalnızca güncel ve uygun kuralda belirlenmiş iki inceleyiciye görünür. Sürümü, İnceleme kaydı ve bitişi doğrulayın. Beş dakikadan yeni oturumla altı haneli Yeni doğrulama kodu girip Yüzdeleri yayımla veya Yüzdeleri kaldır için Talep et seçeneğini kullanın. Diğer inceleyici beş dakika içinde kendi yeni koduyla aynı işlem için Onayla seçeneğini kullanmalıdır. Yeniledikten sonra Onaylı veya Gizli durumunu kontrol edin. Onaydan sonra ziyaretçiler uygun hizmet oranlarını görebilir. Kayıt tam 00.00 UTC’de başlarsa o gün, aksi halde sonraki UTC gününden itibaren veriler uygundur. Karar en fazla 90 gün geçerlidir.'
          ),
        ],
        [
          tr('Check visibility and limits', 'Görünürlüğü ve sınırları kontrol edin'),
          tr(
            'Daily public rates depend on eligible UTC data. Uptime needs at least 20 known minutes, coverage 20 expected minutes and request success 20 attempts. Code checks allow five attempts in five minutes. Monitoring changes allow 120 attempts per actor per rolling minute, including failed or conflicting submissions counted after session and form verification. Reload changed decisions before retrying.',
            'Günlük açık yüzdeler uygun UTC verisine bağlıdır. Erişilebilirlik için en az 20 bilinen dakika, kapsam için 20 beklenen dakika ve istek başarısı için 20 deneme gerekir. Kod kontrolü beş dakikada beş denemeyle sınırlıdır. İzleme değişikliklerinde kişi başına kayan bir dakikada 120 deneme yapılabilir. Oturum ve form doğrulamasından sonra sayılan başarısız veya çakışan denemeler de buna dahildir. Karar değiştiyse tekrar denemeden önce yenileyin.'
          ),
        ],
      ],
    },
    {
      path: '/cases',
      title: tr('Coordinate an investigation', 'İncelemeyi koordine edin'),
      intro: tr('These alerts and drafts are private to responders. A public notice requires a separate workflow.', 'Uyarılar ve taslaklar müdahale ekibine özeldir. Kamuya duyuru ayrı yayın süreci gerektirir.'),
      steps: [
        [
          tr('Triage the queue', 'Kuyruğu değerlendirin'),
          tr(
            'Operations staff with the operations role and assigned monitoring domains use Investigations. Filter by All, In progress or Closed. Check Older cases and the separate Missing regional checks list with Older warnings. Select Review case to distinguish service impact, coverage gaps and low-traffic failures.',
            'operations rolü ve atanmış izleme alan adları olan görevliler İncelemeler bölümünü kullanır. Tümü, Devam edenler veya Kapatılanlar ile süzün. Daha eski incelemeler ile ayrı Eksik bölgesel kontroller listesindeki Daha eski uyarılar bağlantılarını kontrol edin. İncelemeyi aç ile hizmet etkisi, kapsama boşluğu ve düşük trafikte hatayı ayırt edin.'
          ),
        ],
        [
          tr('Read the evidence', 'Kanıtları okuyun'),
          tr(
            'Compare the affected service, dependency, owner, opening time, last symptom, first and last evidence and clean checks. Check Next check and escalation. Under Duty inbox distinguish delivered signals, pending attempts and held signals. Monthly evidence separates As observed and Revised, provisional and sealed periods. Check known versus expected minutes, coverage, availability and request success before interpreting partial periods. On-call inbox delivery records an entry for the assigned team. It does not confirm email delivery. When the next check is overdue on an open case, the worker signals escalation every 30 minutes.',
            'Etkilenen hizmeti, bağımlılığı, sorumluyu, açılışı, son belirtiyi, ilk ve son kanıtı ve sağlıklı kontrolleri karşılaştırın. Sonraki kontrol ve üst ekibe bildirim durumunu inceleyin. Nöbetçi kutusu altında teslim edilen, bekleyen ve durdurulan bildirimleri ayırın. Aylık kanıtlar bölümünde İlk ölçüm ve Düzeltilmiş değerleri ile geçici ve kesinleşmiş dönemler ayrılır. Kısmi dönemleri yorumlarken bilinen ve beklenen dakikaları, kapsamı, erişilebilirliği ve istek başarısını kontrol edin. Nöbetçi kutusuna teslim, ilgili ekip için kayıt oluşturulduğunu belirtir. E-posta teslimi doğrulanmaz. Açık kayıtta sonraki kontrol saati aşılırsa görev süreci 30 dakikada bir üst ekibe yeni sinyal üretir.'
          ),
        ],
        [
          tr('Take responsibility', 'Sorumluluğu alın'),
          tr(
            'Use Take ownership, then Start mitigation or Watch recovery. From mitigation enter observation with Watch recovery. Return to mitigation if symptoms recur. A stage change records the acting responder as owner and schedules the next check 30 minutes later for an open case. Keep the handoff explicit.',
            'Üstlen ile başlayıp Müdahaleye başla veya İyileşmeyi izle ile devam edin. Müdahaleden gözleme İyileşmeyi izle ile geçin. Belirti tekrarlarsa müdahaleye dönün. Aşama değiştiğinde işlemi yapan görevli sorumlu olur ve açık kaydın sonraki kontrolü 30 dakika sonrasına ayarlanır. Devir sırasında sorumluluğu açıkça belirtin.'
          ),
        ],
        [
          tr('Link related cases', 'İlgili kayıtları bağlayın'),
          tr(
            'When available, select an open Coordinating case for the same page and binding. Compare its number, generation, service and symptom. Use Link cases and verify Linked cases. Only one level is supported. Reopened cases require a fresh coordination decision.',
            'Sunuluyorsa aynı sayfa ve bağlantı için açık bir Koordinasyon kaydı seçin. Numarayı, sürümü, hizmeti ve belirtiyi karşılaştırın. Kayıtları bağla ile ilerleyip Bağlı kayıtlar bölümünden doğrulayın. Tek düzey desteklenir. Yeniden açılan incelemeler için koordinasyona tekrar karar verin.'
          ),
        ],
        [
          tr('Record a private update', 'Özel güncellemeyi kaydedin'),
          tr(
            'Open Private draft. Under Affected service write the verified impact and next update time within 1,000 characters. Use Save private draft. It remains internal. If the state or evidence changes, compare the current detail and draft before submitting again.',
            'Özel taslak bölümünü açın. Etkilenen hizmet altında doğrulanmış etkiyi ve sonraki güncelleme zamanını en fazla 1.000 karakterle yazın. Özel taslağı kaydet seçeneğini kullanın. Metin ekip içinde kalır. Durum veya kanıt değişirse tekrar göndermeden önce güncel ayrıntıları ve taslağı karşılaştırın.'
          ),
        ],
        [
          tr('Close after recovery', 'İyileşmeyi doğrulayıp kapatın'),
          tr(
            'During observation wait for Ready for review, at least three clean checks and fresh matching evidence including dependencies. Use Confirm recovery and close only when appropriate. If Fresh evidence required appears, keep monitoring. A case closed because monitoring scope ended carries no verified recovery.',
            'İzleme sırasında İncelemeye hazır durumunu, en az üç sağlıklı kontrolü ve bağımlılıklar dahil güncel ve eşleşen kanıtı bekleyin. Uygunsa İyileşmeyi doğrula ve kapat seçeneğini kullanın. Güncel kanıt gerekiyor uyarısında izlemeyi sürdürün. Ölçüm kapsamı sona erdiği için kapanan kayıtta iyileşme doğrulanmamıştır.'
          ),
        ],
        [
          tr('Review a false alert', 'Yanlış alarmı inceleyin'),
          tr(
            'Enter a Review reference starting with false-alert- followed by 1–40 lowercase ASCII letters, digits or hyphens. Choose Record review. Check Pending second review and Until. A different responder must confirm the same reference within 30 minutes with unchanged evidence. Invalidated reviews start again. Investigations have their own limit of 120 attempts per actor per rolling minute, including failures and conflicts after session and form checks. In customer operations each responder needs verification under five minutes old when voting. The first session must remain valid.',
            'İnceleme referansı alanına false-alert- ile başlayan ve ardından 1–40 küçük ASCII harfi, rakam veya kısa çizgi gelen bir referans girin. İncelemeyi kaydet seçeneğini kullanın. İkinci inceleme bekleniyor ve Son tarih bilgilerini kontrol edin. Başka bir görevli aynı referansı kanıt değişmeden 30 dakika içinde doğrulamalıdır. Geçersizleşen inceleme yeniden başlar. İncelemelerde kişi başına kayan bir dakikada ayrı 120 deneme sınırı vardır. Oturum ve form doğrulamasından sonraki başarısız ve çakışan denemeler de sayılır. Müşteri işlemlerinde her müdahale sorumlusu oy verirken doğrulaması beş dakikadan yeni olmalıdır. İlk oturum geçerli kalmalıdır.'
          ),
        ],
      ],
    },
    {
      path: '/diagnostics',
      title: tr('Diagnose service and delivery delays', 'Sistem ve teslimat gecikmelerini inceleyin'),
      intro: tr('Read process health and queues first. Subscriber recovery decisions need independent evidence and separate authority for live operation.', 'Önce süreç sağlığını ve kuyrukları okuyun. Abone gönderimlerini kurtarmak için bağımsız kanıt, canlı kullanım için ayrıca izin gerekir.'),
      steps: [
        [
          tr('Start with service state', 'Sistem durumuyla başlayın'),
          tr(
            'Operations staff with the operations role see Service health when telemetry is enabled. Start with Review first when present. Check continuity, planned maintenance and paused writes against the active release and recovery log. Keep changes paused until independent records agree. A quiet screen alone cannot establish readiness.',
            'Telemetri açıkken operations rolündeki görevliler Sistem sağlığı bölümünü görür. Varsa Önce kontrol edin bölümüyle başlayın. Süreklilik kilidi, planlı bakım ve duraklatılmış yazma durumunu etkin sürüm ve kurtarma kaydıyla karşılaştırın. Bağımsız kayıtlar uyuşana kadar değişiklikleri kapalı tutun. Ekranda uyarı bulunmaması tek başına hazır olunduğunu göstermez.'
          ),
        ],
        [
          tr('Read process signals', 'Süreç göstergelerini okuyun'),
          tr(
            'Read the first 12 characters of the revision. Statistics accumulate since the last restart. Compare recent errors, slow requests and rejections with Requests and jobs counts, mean milliseconds, errors and rejections. Review resident and heap memory, CPU time, event loop p99 and utilization, worker failures, cleanup lag, open applications, inquiry age and pending publications. Reload for a new reading.',
            'Sürümün ilk 12 karakterini okuyun. İstatistikler son başlatmadan itibaren birikir. Son hataları, yavaş işlemleri ve retleri İstekler ve işler altındaki sayılar, milisaniye cinsinden ortalama, hata ve retlerle karşılaştırın. Yerleşik ve öbek belleğini, işlemci süresini, olay döngüsü p99 ve kullanım oranını, görev hatalarını, temizleme gecikmesini, açık başvuruları, ileti yaşını ve yayın bekleyenleri inceleyin. Yeni ölçüm için sayfayı yenileyin.'
          ),
        ],
        [
          tr('Separate missing measurements from outages', 'Eksik ölçümü kesintiden ayırın'),
          tr(
            'At 60 seconds or more of evaluation delay check the worker and latest completed minute. For missing checks compare both observers and queues. For traffic check the exporter and receipts. Refer coverage issues to monitoring duty. For repeated publication attempts or overdue DNS checks verify domain control and request the authorized two-network comparison. Refer held maintenance to the affected workspace.',
            'Değerlendirme 60 saniye veya daha fazla gecikirse görev sürecini ve son tamamlanan dakikayı inceleyin. Eksik kontrollerde iki gözlemciyi ve kuyruklarını, trafikte dışa aktarıcıyı ve makbuzları karşılaştırın. Kapsam sorunlarını izleme sorumlusuna iletin. Tekrarlanan yayın denemesi veya geciken DNS kontrolünde alan adı doğrulamasını inceleyin ve yetkili iki ağ karşılaştırmasını isteyin. Durdurulan bakımı ilgili çalışma alanına yönlendirin.'
          ),
        ],
        [
          tr('Review HodeConnect', 'HodeConnect durumunu inceleyin'),
          tr(
            'If present, start with Email review · oldest 10 jobs. Compare Access, Operations, Alerts and Billing separately. Check poll age, event lag, credential lifetime, content permission, quota revision, warning and enforcement, rate limits and unmatched events. Compare acceptance with confirmed delivery, missing evidence, cancellation requests and unknown outcomes. Acknowledgment alone cannot prove delivery. Do not resend an uncertain message.',
            'Varsa E-posta incelemesi · en eski 10 iş ile başlayın. Erişim, İşlemler, Uyarılar ve Faturalama kanallarını ayrı ayrı inceleyin. Son sorguyu, olay gecikmesini, kimliğin kalan süresini, içerik iznini, kota sürümünü, uyarı ve uygulama durumunu, hız sınırını ve eşleşmeyen olayları kontrol edin. Kabulü doğrulanmış teslimatla, eksik kanıtlarla, iptal istekleriyle ve belirsiz sonuçlarla karşılaştırın. Kabul tek başına teslimatı kanıtlamaz. Belirsiz iletiyi yeniden göndermeyin.'
          ),
        ],
        [
          tr('Prepare a subscriber decision', 'Abone işlemini hazırlayın'),
          tr(
            'Use Subscriber decisions only where offered. Limit exercises to the isolated synthetic sink. Check the oldest job and unresolved submission, withdrawals, complaints, failures and unmatched receipts. Read Delivery exceptions and Earlier exceptions without resending. Actions require a session less than five minutes old. The limit is 120 attempts per account per minute. Where requested, Evidence SHA-256 takes 64 lowercase hexadecimal characters from the independent record.',
            'Abone işlemleri bölümünü yalnızca sunulduğu yerde kullanın. Provaları yalıtılmış sentetik alıcıyla sınırlayın. En eski işi ve belirsiz gönderimi, çıkışları, şikâyetleri, hataları ve eşleşmeyen makbuzları inceleyin. Gönderim istisnaları ve Önceki istisnalar kayıtlarını tekrar göndermeden okuyun. İşlem için beş dakikadan yeni oturum gerekir. Sınır hesap başına dakikada 120 denemedir. İstendiğinde Kanıt SHA-256 alanına bağımsız kayıttan 64 küçük onaltılık karakter girin.'
          ),
        ],
        [
          tr('Handle uncertainty and reservations', 'Belirsizliği ve ayrılmış kotayı yönetin'),
          tr(
            'Permanent cancellation, release of a reservation, reconciliation, sender change and restoration each require two distinct operators confirming the same decision within five minutes. Second operator required means the decision is pending. Use Cancel permanently without resend only after reconciliation. Sending remains paused and unresolved usage stays reserved. Only with documented non-acceptance use Confirm documented non-acceptance and release reservation separately. Reconcile pending usage before permanent cancellation or releasing a reservation.',
            'Kalıcı iptal, ayrılan kotanın bırakılması, mutabakat, gönderici değişikliği ve yeniden açma işlemlerinin her birinde aynı kararı beş dakika içinde iki ayrı operatör doğrulamalıdır. İkinci operatör gerekli ifadesi kararın beklediğini gösterir. Tekrar göndermeden kalıcı olarak iptal et seçeneğini yalnız incelemeden sonra kullanın. Gönderim durur ve belirsiz kullanım kotadan ayrılmış kalır. Yalnızca kabul edilmediği belgelenmişse ayrıca Belgelenmiş reddi onayla ve kotayı serbest bırak seçeneğini kullanın. Kullanım mutabakatı beklerken kalıcı iptal veya kota bırakma yapılamaz. Önce mutabakatı tamamlayın.'
          ),
        ],
        [
          tr('Reconcile after recovery', 'Kurtarma sonrasında karşılaştırın'),
          tr(
            'Under Journal continuity compare the anchor, witness, cursor, checkpoint and latest entry with independent records offline. Check the batch and evidence. If an independent result is required, enter refused for a documented refusal or the 13-digit UTC acceptance timestamp in milliseconds, a slash and the receipt SHA-256. Use Reconcile this batch and keep paused. Repeat for remaining batches. Missing or inconsistent evidence requires investigation under pause. The digest requires 64 lowercase hexadecimal characters. Acceptance can range from five minutes before the send started through one minute after current system time, inclusive.',
            'Günlük tutarlılığı altında kök, tanık, sıra, yedek ve son kaydı bağımsız kayıtlarla çevrimdışı karşılaştırın. Grubu ve kanıtı doğrulayın. Bağımsız sonuç istenirse belgeli ret için refused yazın. Kabul için 13 haneli UTC milisaniye zamanı, eğik çizgi ve makbuzun SHA-256 özetini girin. Bu grubu doğrula ve duraklatmayı sürdür seçeneğini kullanın. Kalan gruplar için yineleyin. Kanıt eksik veya tutarsızsa gönderimi kapalı tutarak inceleyin. Özet 64 küçük onaltılık karakter olmalıdır. Kabul zamanı gönderim başlangıcından beş dakika öncesi ile güncel sistem saatinin bir dakika sonrası arasında, sınırlar dahil olmalıdır.'
          ),
        ],
        [
          tr('Check a sender change', 'Gönderici değişikliğini doğrulayın'),
          tr(
            'If a different sender is configured, compare the old and new identifiers before Approve sender change under pause. Journal positions must agree. Pending work, unresolved reservations, sends or acceptances within 90 days and outstanding feedback records can block the change. A changed sender requires a verified post-rotation checkpoint for restoration.',
            'Farklı bir gönderici yapılandırıldıysa Duraklatılmış gönderici değişimini onayla işleminden önce eski ve yeni kimlikleri karşılaştırın. Günlük konumları eşleşmelidir. Bekleyen işler, çözümlenmemiş kota ayırmaları, son 90 gün içindeki gönderimler veya kabuller ve kalan geri bildirim kayıtları işlemi engelleyebilir. Değişiklikten sonra yeniden açma için doğrulanmış yeni yedek gerekir.'
          ),
        ],
        [
          tr('Verify restoration separately', 'Yeniden açmayı ayrıca doğrulayın'),
          tr(
            'Restore sending is a separate decision for an authorized environment. Confirm the sender match, journal position, complete usage accounting and absence of uncertain submissions first. Supply the verified checkpoint digest after a sender change. If the record changed, reload and compare evidence again. A cleared internal pause grants no production approval.',
            'Gönderimi yeniden aç yetkili ortamda ayrı bir karardır. Önce gönderici eşleşmesini, günlük konumunu, kullanım mutabakatının tamamlandığını ve belirsiz gönderim kalmadığını doğrulayın. Gönderici değiştiyse doğrulanmış yedeğin özetini girin. Kayıt değiştiyse yenileyip kanıtı tekrar karşılaştırın. İç duraklatmanın kaldırılması üretim izni sağlamaz.'
          ),
        ],
        [
          tr('Confirm independent erasure evidence', 'Bağımsız silme kanıtını doğrulayın'),
          tr(
            'Two operations reviewers who also have privacy authority for the domain must independently verify the deletion receipt, domain, page and evidence within five minutes. Select Purpose · backup erasure and Confirm backup erasure with another reviewer using matching evidence. This records the review of completed erasure. The form does not erase a backup.',
            'Alan adı için ayrıca privacy yetkisi olan iki operations görevlisi silme makbuzunu, alan adını, sayfayı ve kanıtı beş dakika içinde bağımsız doğrulamalıdır. Eşleşen kanıtla Amaç · yedek silme kutusunu işaretleyip Yedek silme işlemini ikinci inceleyen ile doğrula seçeneğini kullanın. Bu işlem tamamlanan silmenin incelemesini kaydeder. Form yedeği silmez.'
          ),
        ],
        [
          tr('Retain protections', 'Korumaları sürdürün'),
          tr(
            'The additional privacy role covers withdrawals in assigned domains. The suppression role covers suppression records. For eligible records at least 90 days old, check the reference and supply evidence for Retain protection for review in 90 days. This single-review action preserves protection. Use More protected records to continue.',
            'Ek privacy rolü atanmış alan adlarındaki çıkışları, suppression rolü gönderim engellerini kapsar. En az 90 günlük uygun kayıtlarda referansı doğrulayın ve Korumayı sürdür ve 90 gün sonra incele için kanıtı girin. Tek inceleyiciyle yapılan bu işlem korumayı sürdürür. Diğer korunan kayıtlar ile devam edin.'
          ),
        ],
      ],
    },
  ];
}
