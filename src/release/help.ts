import { customerAccess } from './customer-access.ts';
import type { Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { account, lang, link, page, t, url, type Actor, type Store } from './core.ts';
type Chapter = readonly [string, string, string, string];
function operationsGuide(c: Context, store: Store, user: Actor, legacy: readonly Chapter[]) {
  const tr = t(c);
  const chapters: Chapter[] = [];
  const links = new Map<string, string>();
  function add(key: string, path: string, title: string, steps: string, recovery: string) {
    chapters.push([key, title, steps, recovery]);
    links.set(key, path);
  }
  const { duties, owner, member, scale, transfer } = customerAccess(store, user.id);
  add(
    'access',
    '/account',
    tr('Account and access', 'Hesap ve giriş'),
    tr(
      'Check your verified address and sign-in method before accepting an invitation. Use your own authenticator on the same device throughout sign-in.',
      'Daveti kabul etmeden önce doğrulanmış adresinizi ve giriş yönteminizi kontrol edin. Giriş boyunca aynı cihazı ve kendi doğrulayıcınızı kullanın.'
    ),
    tr(
      'If a sensitive action asks for verification, sign in again and review the latest record. Never share a code with support.',
      'Hassas bir işlem için doğrulama istenirse yeniden giriş yapın ve güncel kaydı inceleyin. Destekle asla kod paylaşmayın.'
    )
  );
  if (!user.enterpriseLinked) add(
    'apply',
    '/applications',
    tr('Apply and correct a draft', 'Başvuru ve taslağı düzeltme'),
    tr(
      'Choose a plan and prepare a private draft. For example, use status.example.org and a single service named Search. Save and continue to payment. Apply your coupon here. A 100% discount skips payment approval. Otherwise use the exact amount and transfer reference for bank transfer or SWIFT.',
      'Bir paket seçip özel bir taslak hazırlayın. Örneğin status.example.org adresini ve Arama adlı tek hizmeti kullanın. Kaydet ve ödemeye geç ile kuponunuzu uygulayın. %100 indirimde ödeme onayı gerekmez. Kalan tutar varsa gösterilen tutar ve açıklamayla havale veya SWIFT yapın.'
    ),
    tr(
      'For a returned application, read the reason in Applications, correct the draft and resubmit. A private workspace still needs a separate public opening.',
      'İade edilen başvurunun nedenini Başvurular bölümünde okuyun, taslağı düzeltip tekrar gönderin. Özel çalışma alanının yayına açılması ayrıca gerekir.'
    )
  );
  if (owner || duties.includes('admin'))
    add(
      'people',
      '/team',
      tr('Staff your team', 'Ekibinizi oluşturun'),
      tr(
        'Choose a platform in Team access. Ask your teammate for My account code. Select Invite member, choose the platform or one page, then select roles. The recipient accepts under My invitations after independent review.',
        'Ekip erişiminde platformu seçin. Ekip arkadaşınızdan Hesap kodum bölümündeki kodu isteyin. Üye davet et ile kapsamı ve rolleri seçin. Bağımsız onaydan sonra ekip arkadaşınız Davetlerim bölümünden kabul eder.'
      ),
      tr(
        'Manage existing roles from Members. Check Duties before removing a role. Expired invitations release their seats automatically. To switch roles, let the member accept the new role before removing the old one.',
        'Mevcut rolleri Üyeler bölümünden yönetin. Rolü kaldırmadan önce Görevler bölümünü kontrol edin. Süresi dolan davetin yeri otomatik açılır. Rol değiştirirken önce yeni rolün kabul edilmesini bekleyin.'
      )
    );
  else
    add(
      'invitation',
      '/team',
      tr('Review invitations', 'Davetleri inceleyin'),
      tr(
        'Check the platform, pages and duties before accepting the invitation with the intended account.',
        'Daveti belirtilen hesapla kabul etmeden önce platformu, sayfaları ve görevleri inceleyin.'
      ),
      tr(
        'Ask the administrator for a new invitation if the scope is wrong or the invitation has expired.',
        'Kapsam yanlışsa veya davetin süresi dolduysa yöneticiden yeni bir davet isteyin.'
      )
    );
  if (member)
    add(
      'support',
      '/support',
      tr('Track a support case', 'Destek talebini izleme'),
      tr(
        'Choose the platform or page and topic. Set the priority and reply language. Describe the issue, its impact and when it started in UTC. Leave out personal details and secrets. Keep the case reference to find replies.',
        'İlgili platformu veya sayfayı ve konuyu seçin. Önceliği ve yanıt dilini belirleyin. Sorunu, etkisini ve UTC olarak başlangıç saatini yazın. Kişisel ve gizli bilgileri paylaşmayın. Yanıtları bulmak için talep numarasını saklayın.'
      ),
      tr(
        'Link a previous inquiry only with the original code and the same verified address. If the issue returns, reopen the case with new details.',
        'Önceki iletiyi sadece ilk kod ve aynı doğrulanmış adresle bağlayın. Sorun tekrarlanırsa talebi yeni bilgilerle tekrar açın.'
      )
    );
  if (owner || duties.includes('billing'))
    add(
      'billing',
      '/billing',
      tr('Plan and deadlines', 'Paket ve süreler'),
      tr(
        'Open Portfolio for pages, usage and Term details and changes. Enter first-month discounts when applying. Scale owners can redeem a separate free access code in Plans and billing before publication. Check the new end date before confirming.',
        'Portföyde platformu seçin. Durum sayfalarını, kullanımı ve süre ayrıntılarını burada bulabilirsiniz. İlk ay indirimini başvuru sırasında girin. Scale platform sahipleri ayrıca özel kullanım kodunu yayından önce Paket ve faturalama bölümünde kullanabilir. Onaylamadan önce yeni bitiş tarihini kontrol edin.'
      ),
      tr(
        'If a date looks wrong, keep the reference and contact support. Expiry alone does not close the platform.',
        'Tarih yanlış görünüyorsa referansı saklayın ve desteğe ulaşın. Sürenin dolması platformu tek başına kapatmaz.'
      )
    );
  if (scale)
    add(
      'restricted',
      '/restricted',
      tr('Private pages', 'Özel sayfalar'),
      tr(
        'Select your Scale platform, then enter the test SAML metadata, public signing certificate and review digest. Replacing a page ends its prior access on approval.',
        'Scale platformunuzu seçin. Test ortamına ait SAML bilgilerini, genel sertifikayı ve inceleme özetini girin. Mevcut sayfa değiştirildiğinde onayla birlikte eski izinler sona erer.'
      ),
      tr(
        'If a reader loses access, check the grant and the current address. Keep private content out of public updates.',
        'Okuyucu erişimi kesilirse yetkiyi ve güncel adresi kontrol edin. Özel içeriği herkese açık duyurulara eklemeyin.'
      )
    );
  if (transfer)
    add(
      'migration',
      '/migration',
      tr('Import and export', 'Veri aktarımı'),
      tr(
        'Publishers can paste JSON or choose a local file to preview before review. Check dates, service keys and translations. Owners request exports and another person with the privacy role approves each file.',
        'Yayıncılar JSON metnini yapıştırabilir veya dosya seçebilir. Önizlemede tarihleri, hizmet anahtarlarını ve çevirileri kontrol edin. Dışa aktarımı sayfa sahibi ister. Her dosyayı gizlilik rolü olan başka bir kişi onaylar.'
      ),
      tr(
        'If approval expires, start a new request against the current version. Keep downloaded files private.',
        'Onayın süresi dolarsa güncel sürümle yeni bir istek başlatın. İndirilen dosyaları gizli tutun.'
      )
    );
  if (owner)
    add(
      'retirement',
      '/portfolio',
      tr('Before closure', 'Kapanış öncesi'),
      tr(
        'Export the records you need first. In Portfolio select the platform and review closure. Approval permanently ends access to the platform and its pages.',
        'Önce gereken kayıtları dışa aktarın. Portföyde platformu seçin ve kapanışı inceleyin. Onay, platforma ve sayfalarına erişimi kalıcı olarak sonlandırır.'
      ),
      tr(
        'If the scope changes during review, check every affected page again before requesting closure.',
        'İnceleme sırasında kapsam değişirse kapanış istemeden önce etkilenen tüm sayfaları yeniden kontrol edin.'
      )
    );
  chapters.push(...legacy.filter(([key]) => key === 'monitoring'));
  if (owner || duties.some((role) => ['publisher', 'backup'].includes(role)))
    chapters.push(...legacy.filter(([key]) => ['services', 'language', 'updates', 'translations'].includes(key)));
  return { chapters, links };
}

export function help(c: Context, store: Store) {
  const user = account(c, store, 'management'),
    tr = t(c);
  const legacy = [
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
        'For an invited setup, choose Create a page or continue your existing page from Overview. Use a dedicated address such as status.example.com. Choose a default language and the additional languages your team can maintain.',
        'Davetli kurulumda Sayfa oluştur’u seçin veya Genel bakıştan mevcut sayfanıza devam edin. status.example.com gibi ayrı bir adres kullanın. Varsayılan dili ve ekibinizin güncel tutabileceği ek dilleri seçin.'
      ),
      tr(
        'For repeatable setup use the JSON example provided in the wizard. Keep the schema version and field names intact. Compare the preview to the intended services before submitting. Never include tokens, addresses of internal systems or customer information.',
        'Kurulumu yeniden kullanmak için sihirbazdaki JSON örneğini izleyin. Şema sürümünü ve alan adlarını koruyun. Göndermeden önce önizlemedeki hizmetleri kontrol edin. Erişim anahtarlarını, iç sistem adreslerini ve müşteri bilgilerini eklemeyin.'
      ),
    ],
    [
      'services',
      tr('Choosing services', 'Hizmetleri belirleme'),
      tr(
        'In your application, name each customer-facing function. For example, start with Sign in, select Manual updates and choose Add service for Search or Payments. You can connect monitoring later.',
        'Başvuruda müşterinizin kullandığı her işleme ayrı bir ad verin. Örneğin ilk hizmete Oturum açma yazın ve Elle güncelleme seçin. Arama veya Ödemeler için Hizmet ekle düğmesini kullanın. İzlemeyi daha sonra bağlayabilirsiniz.'
      ),
      tr(
        'The main name is required. For each additional language, enter a translated name or leave it blank to use the main name. Check all names before saving the draft, then submit it for review.',
        'Ana dildeki hizmet adı zorunludur. Ek dil seçtiyseniz çeviriyi girebilir veya aynı adı kullanmak için alanı boş bırakabilirsiniz. Tüm adları kontrol edip taslağı kaydedin, ardından incelemeye gönderin.'
      ),
    ],
    [
      'monitoring',
      tr('Automatic monitoring and connections', 'Otomatik izleme ve bağlantılar'),
      tr(
        'Choose one method per service in your application. For HTTP or HTTPS, enter a public address and the expected response. HTTPS checks the TLS certificate too. For real traffic, select a region and the series your product will send each minute. You can start with manual updates.',
        'Başvuruda her hizmet için bir yöntem seçin. HTTP veya HTTPS için herkese açık adresi ve beklenen yanıtı girin. HTTPS ile TLS sertifikası da kontrol edilir. Gerçek trafik için ürününüzün her dakika göndereceği seriyi ve bölgeyi seçin. Elle güncellemeyle de başlayabilirsiniz.'
      ),
      tr(
        'After the page opens, the owner can edit connections in Monitoring. Follow verification, testing and approval there. If data stops, check the address or exporter. Receiving data means the connection works. Check service health separately for response times, outages and uptime over the last 90 days. Unknown minutes are excluded.',
        'Sayfa açıldığında sahibi İzleme bölümünden bağlantıyı düzenleyebilir, doğrulama, test ve onay adımlarını izleyebilir. Veri kesilirse adresi veya trafik aktarımını kontrol edin. “Veri alınıyor” bağlantının çalıştığını gösterir. Yanıt süreleri, kesintiler ve son 90 günün erişilebilirliği için hizmet durumuna bakın. Ölçülemeyen süreler yüzdeye katılmaz.'
      ),
    ],
    [
      'domain',
      tr('DNS and review', 'DNS ve inceleme'),
      tr(
        'Copy both DNS records from the application. TXT proves ownership and CNAME points your status address to UptimeFinch. Keep existing records. Wait for DNS propagation. Two independent reviewers check ownership and the scope of the application. You can correct your request during review. A correction requires another review.',
        'Başvuruda verilen iki kaydı DNS sağlayıcınıza ekleyin. TXT alan adının size ait olduğunu doğrular. CNAME durum adresini UptimeFinch’e yönlendirir. Mevcut kayıtları koruyun. DNS yayılımını bekleyin. İki ayrı yetkili başvurunun kapsamını ve alan adı sahipliğini kontrol eder. İnceleme sırasında başvurunuzu düzeltebilirsiniz. Her düzeltme yeniden incelenir.'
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
        'The page includes the latest 30 updates plus the last status of each service. Edit translations under Languages and service names. You may append services. Preserve names referenced by past updates.',
        'Son 30 duyuru ile her hizmetin son durumu gösterilir. Çevirileri Diller ve hizmet adları bölümünden düzenleyin. Hizmet ekleyebilirsiniz. Geçmiş duyurularda kullanılan isimleri koruyun.'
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
  const guide = user.operations ? operationsGuide(c, store, user, legacy) : undefined;
  const chapters: Chapter[] = [...(guide?.chapters ?? legacy), [
    'settings', tr('Account, display and page settings','Hesap, görünüm ve sayfa ayarları'),
    tr('Open Settings and choose a status page by address. Available tools depend on your role. Page owners can preview themes and change visitor languages when publishing is available.',
      'Ayarlar bölümünde adresine göre bir durum sayfası seçin. Araçlar rolünüze göre değişir. Yayın açıkken sayfa sahipleri temaları önizleyebilir ve ziyaretçi dillerini değiştirebilir.'),
    tr('Save the default portal language under Display. This preference applies to everyone using this browser and can be reset at any time.',
      'Varsayılan panel dilini Görünüm bölümünden kaydedin. Bu tarayıcıyı kullanan herkes için geçerli olan tercihi istediğiniz zaman sıfırlayabilirsiniz.')
  ]];
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const normalize = (value: string) =>
    value.toLocaleLowerCase(lang(c)).normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
  const query = normalize(q);
  const matches = chapters.filter(([, ...body]) => normalize(body.join(' ')).includes(query));
  if (query) matches.sort((a, b) => Number(normalize(b[1]).includes(query)) - Number(normalize(a[1]).includes(query)));
  const requested = c.req.query('topic');
  const current = matches.findIndex(([id]) => id === requested);
  const article = matches[Math.max(0,current)];
  const route = (id: string) => esc(url(c, '/help?topic=' + id + (q ? '&q=' + encodeURIComponent(q) : '')));
  const navigation = matches
    .map(([id, name]) => `<a href="${route(id)}"${article?.[0] === id ? ' aria-current="page"' : ''}>${name}</a>`)
    .join('');
  const search = `<form method="get" action="/help"><input type="hidden" name="lang" value="${lang(c)}"><label>${tr('Search guide', 'Rehberde ara')}
    <input name="q" type="search" maxlength="80" placeholder="${tr('Try DNS or monitoring', 'DNS veya izleme')}" value="${esc(q)}"></label>
    <button>${tr('Search', 'Ara')}</button></form>`;
  const chapter = article?.[0] ?? chapters.find(([id]) => id === requested)?.[0];
  const clear = q ? link(c, chapter ? '/help?topic=' + chapter : '/help', tr('Clear search', 'Aramayı temizle')) : '';
  const topics = tr('Chapters', 'Konular');
  const menu = `<nav aria-label="${topics}">${navigation}</nav>`;
  const aside = `<aside>${search}${clear}${navigation ? `<details><summary>${topics} · ${matches.length}</summary>${menu}</details>${menu}` : ''}</aside>`;
  const next = matches[Math.max(0, current) + 1];
  let destination = article && guide?.links.get(article[0]);
  if (article?.[0] === 'settings') destination = '/settings';
  if (article?.[0] === 'monitoring' && user.monitored) destination = '/sources';
  const supportPath = guide?.links.get('support');
  const helpPath = supportPath ?? guide?.links.get('apply');
  const inlineHelp = !!helpPath && destination === helpPath;
  const helpLabel = supportPath
    ? tr('View support cases', 'Destek taleplerini aç')
    : tr('View applications', 'Başvuruları aç');
  const support =
    (helpPath ? link(c, helpPath, helpLabel, inlineHelp) : '') +
    (supportPath
      ? ''
      : ` <a href="https://uptimefinch.com/${tr('contact', 'iletisim')}.html?topic=general">${tr('Contact support', 'Destek ekibine ulaşın')}</a>`);
  const openSection = destination ? link(c, destination, tr('Open this section', 'Bölümü aç'), true) : '';
  const primaryLink = inlineHelp ? support : openSection;
  const nextLink = next ? `<a href="${route(next[0])}">${next[1]} →</a>` : '';
  const steps = article
    ? `<section class="chapter"><div class="eyebrow">${tr('Guide', 'Rehber')} · ${Math.max(0, current) + 1} / ${matches.length}</div>
    <h2>${article[1]}</h2><p>${article[2]}</p><div class="tip"><strong>${tr('Good to know', 'İpucu')}</strong><p>${article[3]}</p></div>
    <div class="doc-links">${primaryLink} ${link(c, '/', tr('Open overview', 'Genel bakışa dön'))}
    ${nextLink}</div></section>`
    : `<section><h2>${tr('No matching topics.', 'Eşleşen konu yok.')}</h2><p>${tr('Try a shorter phrase or clear the search.', 'Daha kısa bir sözcük deneyin veya aramayı temizleyin.')}</p></section>`;
  const alternate = tr('tr', 'en');
  const localeLink = `<a hreflang="${alternate}" lang="${alternate}" href="/help?lang=${alternate}${chapter ? '&amp;topic=' + chapter : ''}${q ? '&amp;q=' + esc(encodeURIComponent(q)) : ''}">${tr('Türkçe', 'English')}</a>`;
  return c.html(
    page(
      c,
      'management',
      tr('Management guide', 'Yönetim rehberi'),
      `<div class="manual">${aside}<div>${steps}${inlineHelp ? '' : '<p>' + support + '</p>'}</div></div>`,
      user,
      false,
      localeLink
    )
  );
}
