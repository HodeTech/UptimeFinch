import type { Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { account, lang, link, page, t, type Store } from './core.ts';
export function help(c: Context, store: Store) {
  const user = account(c, store, 'management'),
    tr = t(c);
  const chapters = [
    [
      'access',
      tr('Account and access', 'Hesap ve giriş'),
      tr(
        'Use your invitation to choose a plan, enter your verified work email and use the eight-digit code within ten minutes in the same browser. On first sign-in scan the QR code with your authenticator and enter the six-digit code. Keep the manual key in a secure location.',
        'Davetinizle paketinizi seçin, doğrulanmış iş e-postanızı girin ve sekiz haneli kodu on dakika içinde aynı tarayıcıda kullanın. İlk girişte QR kodunu doğrulayıcınıza okutun ve altı haneli kodu girin. Elle kurulum anahtarını güvenli yerde saklayın.'
      ),
      tr(
        'If the email is missing, check spam and the address before requesting another code. Sync your device clock if an authenticator code fails. Signing in again ends the previous session. Never send a verification code to support.',
        'E-posta gelmezse yeni kod istemeden önce spam klasörünü ve adresi kontrol edin. Doğrulayıcı kodu çalışmıyorsa cihaz saatini eşitleyin. Yeni giriş önceki oturumu kapatır. Destek ekibiyle doğrulama kodu paylaşmayın.'
      ),
    ],
    [
      'apply',
      tr('Create a status page', 'Durum sayfası oluşturma'),
      tr(
        'From Overview choose a plan and enter the product name and the root domain your team controls. Use a dedicated address such as status.example.com. Choose a default language and the additional languages your team can maintain.',
        'Genel bakışta paketinizi seçin, ürün adını ve ekibinizin yönettiği ana alan adını girin. status.example.com gibi ayrı bir adres kullanın. Varsayılan dili ve ekibinizin güncel tutabileceği ek dilleri seçin.'
      ),
      tr(
        'For repeatable setup use the JSON example provided in the wizard. Keep the schema version and field names intact. Compare the preview to the intended services before submitting. Never include tokens, addresses of internal systems or customer information.',
        'Kurulumu yeniden kullanmak için sihirbazdaki JSON örneğini izleyin. Şema sürümünü ve alan adlarını koruyun. Göndermeden önce önizlemedeki hizmetleri kontrol edin. Erişim anahtarlarını, iç sistem adreslerini ve müşteri bilgilerini eklemeyin.'
      ),
    ],
    [
      'domain',
      tr('DNS and review', 'DNS ve inceleme'),
      tr(
        'Copy the ownership TXT record from the application to your DNS provider. Keep existing records. Wait for DNS propagation. Two independent reviewers check ownership and the scope of the application. You can correct your request during review. A correction requires another review.',
        'Başvurudaki sahiplik TXT kaydını DNS sağlayıcınıza ekleyin. Mevcut kayıtları koruyun. DNS yayılımını bekleyin. İki ayrı yetkili başvurunun kapsamını ve alan adı sahipliğini kontrol eder. İnceleme sırasında başvurunuzu düzeltebilirsiniz. Her düzeltme yeniden incelenir.'
      ),
      tr(
        'Domain changes and HTTPS activation require operator coordination. Check the public address from a separate network before linking it from your product. Contact support before moving or retiring a domain.',
        'Alan adı değişikliklerini ve HTTPS etkinleştirmesini operasyon ekibiyle planlayın. Ürününüzden bağlantı vermeden önce adresi ayrı bir ağdan kontrol edin. Alan adını taşımadan veya kullanımdan kaldırmadan önce desteğe ulaşın.'
      ),
    ],
    [
      'language',
      tr('Languages and appearance', 'Dil ve görünüm'),
      tr(
        'Select English, Turkish, German, French or Spanish on every plan. Include the default language among the visible options. Check the page title, service names and the preview before publication.',
        'Her pakette İngilizce, Türkçe, Almanca, Fransızca ve İspanyolca arasından seçim yapın. Varsayılan dili görünür seçeneklere ekleyin. Yayımlamadan önce sayfa başlığını, hizmet adlarını ve önizlemeyi kontrol edin.'
      ),
      tr(
        'Your portal language is independent of the visitor’s language. Adding a language requires translations for visible messages. If you cannot supply a translation yet, keep the previously published language set.',
        'Panel dili ziyaretçilerin dilinden bağımsızdır. Dil eklediğinizde görünür duyuruların çevirilerini de ekleyin. Çeviri hazır değilse mevcut dil seçimini koruyun.'
      ),
    ],
    [
      'updates',
      tr('Incidents and maintenance', 'Olaylar ve bakım'),
      tr(
        'Select the affected service. Describe who is affected, what people can still do and when you will share another update. Provide a complete message in every selected language. Use UTC for timing and avoid confidential details.',
        'Etkilenen hizmeti seçin. Kimlerin etkilendiğini, hangi işlemlerin yapılabildiğini ve sonraki duyurunun zamanını belirtin. Her seçili dilde eksiksiz bir mesaj yazın. Saatleri UTC olarak belirtin ve gizli bilgi paylaşmayın.'
      ),
      tr(
        'Add a resolution after verifying recovery. For scheduled work give the maintenance window and expected impact. A manual report does not establish measured uptime.',
        'Hizmetin düzeldiğini doğruladıktan sonra çözüm duyurusu ekleyin. Planlı çalışmalar için bakım aralığını ve beklenen etkiyi yazın. Elle girilen bildirimler ölçülen çalışma süresini belirlemez.'
      ),
    ],
    [
      'billing',
      tr('Plans, trials and promotions', 'Paketler, denemeler ve kampanyalar'),
      tr(
        'The 15-day trial starts at approval and cannot restart with another email address. Compare page, service and seat capacity before choosing a plan. There is no automatic charge at expiry.',
        '15 günlük deneme onayla başlar. Başka bir e-posta adresiyle tekrar başlatılamaz. Seçimden önce sayfa, hizmet ve ekip kapasitesini karşılaştırın. Süre sonunda otomatik tahsilat yapılmaz.'
      ),
      tr(
        'Use the account named in your promotion. Check the deadline, eligible plan and displayed amount. Free service is separate from trial time. If rejected, check the code and your account with support without sharing the code publicly.',
        'Kampanyada belirtilen hesabı kullanın. Son tarihi, uygun paketi ve görünen tutarı kontrol edin. Ücretsiz hizmet süresi denemeden ayrıdır. Kod reddedilirse herkese açık alanda paylaşmadan destek ekibine danışın.'
      ),
    ],
    [
      'people',
      tr('Team permissions', 'Ekip yetkileri'),
      tr(
        'Open an approved page and choose Team. Ask the teammate to register with their work address and finish authenticator setup. Add the exact verified address. The seat limit includes the owner and counts each account once across the platform.',
        'Onaylanan sayfada Ekip sekmesini açın. Ekip arkadaşınız iş adresiyle kaydolup doğrulayıcı kurulumunu bitirdikten sonra doğrulanmış adresini ekleyin. Koltuk sayısına sahip dahildir. Aynı hesap platformda bir kez sayılır.'
      ),
      tr(
        'Viewers can read updates. Publishers can also create and correct messages. Save the address again to change access. Remove access on every page when someone leaves.',
        'Okuyucu duyuruları görür. Yayıncı ayrıca mesaj yayımlar ve düzeltir. Yetki değiştirmek için adresi tekrar kaydedin. Ayrılan kişinin erişimini tüm sayfalardan kaldırın.'
      ),
    ],
    [
      'translations',
      tr('Add a new language', 'Yeni dil ekleme'),
      tr(
        'Open Updates and expand Correct or translate on each visible update. Use Prepare additional languages to save a translation for the new language. It stays private until you include that language in Page settings and publish the change.',
        'Duyurular sekmesinde görünen her duyurunun Düzelt veya çevir bölümünü açın. Diğer dilleri hazırlayın alanından yeni çeviriyi kaydedin. Sayfa ayarlarında dili seçip yayımlayana kadar çeviri gizli kalır.'
      ),
      tr(
        'The page includes the latest 30 updates plus the last status of each service. Product and service names are shared across languages. You may append services. Preserve names referenced by past updates.',
        'Son 30 duyuru ile her hizmetin son durumu gösterilir. Ürün ve hizmet isimleri diller arasında ortaktır. Hizmet ekleyebilirsiniz. Geçmiş duyurularda kullanılan isimleri koruyun.'
      ),
    ],
    [
      'support',
      tr('Troubleshooting', 'Sorun giderme'),
      tr(
        'An unavailable action may require an approved application or a different role. If a teammate edited the page, reload it and compare the current version before trying again. After a timeout check the last published version first.',
        'Kullanılamayan bir işlem onay veya farklı bir rol gerektirebilir. Ekip arkadaşınız sayfayı değiştirdiyse yeniden yükleyin ve güncel sürümü karşılaştırın. Zaman aşımında önce son yayınlanan sürümü kontrol edin.'
      ),
      tr(
        'Include the UTC time, page address and request reference when reporting a problem. Remove personal information, passwords, authenticator keys and private logs.',
        'Sorun bildirirken UTC saatini, sayfa adresini ve istek numarasını ekleyin. Kişisel bilgileri, parolaları, doğrulama anahtarlarını ve özel günlükleri çıkarın.'
      ),
    ],
  ] as const;
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const matches = chapters.filter((a) =>
    a
      .join(' ')
      .toLocaleLowerCase(lang(c))
      .includes(q.toLocaleLowerCase(lang(c)))
  );
  const support = lang(c) === 'tr' ? 'iletisim' : 'contact';
  const navigation = matches.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('');
  const sections = matches
    .map(([id, name, ...body]) => {
      const paragraphs = body.map((p) => `<p>${p}</p>`).join('');
      return `<section tabindex="-1" id="${id}"><h2>${name}</h2>${paragraphs}</section>`;
    })
    .join('');
  return c.html(
    page(
      c,
      'management',
      tr('Management guide', 'Yönetim rehberi'),
      `<div class="manual"><aside><form method="get" action="/help"><input type="hidden" name="lang" value="${lang(c)}"><label>${tr('Search guide', 'Rehberde ara')}<input name="q" type="search" maxlength="80" value="${esc(q)}"></label><button>${tr('Search', 'Ara')}</button></form><nav aria-label="${tr('Chapters', 'Konular')}">${navigation}</nav>${q ? link(c, '/help', tr('Clear filters', 'Filtreyi temizle')) : ''}<p><a href="https://uptimefinch.com/${support}.html?topic=general">${tr('Contact support', 'Destek ekibine ulaşın')}</a></p></aside><div>${sections || tr('No matching topics.', 'Eşleşen konu yok.')}</div></div>`,
      user
    )
  );
}
