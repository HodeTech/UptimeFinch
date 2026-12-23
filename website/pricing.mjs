import { icon } from './icons.mjs';
import { intro, closing } from './pages.mjs';
import { languages, plans, trialDays } from './offers.mjs';

function formatPrice(t, plan) {
  const amount = '$' + plan.price;
  if (!plan.startingAt) return amount;
  return t(`From ${amount}`, `${amount}’dan başlayan`);
}

function dimensions(t) {
  return [
    ['pages', t('Status pages','Durum sayfası'), 1, 1],
    ['seats', t('Team members','Ekip üyesi'), 1, 3],
    ['subscribers', t('Verified subscriptions','Doğrulanmış abonelik'), 0, 200],
    ['emails', t('Emails per month','Aylık e-posta'), 0, 1200],
    ['components', t('Services per page','Sayfa başına hizmet'), 1, 10],
    ['hosts', t('Custom domains','Özel alan adı'), 0, 1],
    ['targets', t('HTTP check targets','HTTP kontrol hedefi'), 0, 2],
    ['series', t('Aggregate data series','Toplu ölçüm serisi'), 0, 0],
  ];
}

function highlights(t, urls, format) {
  const copy = [
    [t('One product and a small team.', 'Tek ürün yöneten küçük ekipler için.'),
      t('Your domain, logo and colors', 'Kendi alan adınız, logonuz ve renkleriniz'),
      t('Business-hours support', 'Mesai saatlerinde destek')],
    [t('Multiple services, one response team.', 'Birden çok hizmeti yöneten ekipler için.'),
      t('Incident templates and approvals', 'Olay şablonları ve onay süreci'),
      t('Guided setup and priority support', 'Rehberli kurulum ve öncelikli destek')],
    [t('Higher volume and tailored support.', 'Yüksek hacim ve özel destek ihtiyacı için.'),
      t('Brand variants across pages', 'Sayfalara özel marka seçenekleri'),
      t('Migration and support by agreement', 'İhtiyaca göre geçiş ve destek')],
  ];
  return `<div class="tiers">
    ${plans.map((plan, i) => {
      const {id, name, pages, seats, subscribers, emails, price, startingAt} = plan;
      const [audience, first, second] = copy[i];
      const features = [
        t(`${languages.length} status page languages`, `Durum sayfasında ${languages.length} dil`),
        t(`${pages} status page${pages > 1 ? 's' : ''} · ${seats} seats`, `${pages} durum sayfası · ${seats} ekip üyesi`),
        t(`${format(subscribers)} verified subscriptions`, `${format(subscribers)} doğrulanmış abonelik`),
        t(`${format(emails)} emails per month`, `Aylık ${format(emails)} e-posta`), first, second,
      ];
      return `<article class="tier tier-${id}" id="${id}" data-plan-name="${name}">
        <h2>${name}${id==='team' ? `<small>${t('Guided pilot','Rehberli pilot')}</small>` : ''}</h2>
        <p>${audience}</p>
        <div class="amount"><span>$${price}${startingAt?'+':''}</span> ${t('/ month','/ ay')}</div>
        <ul>${features.map(text => `<li>${icon('check')}${text}</li>`).join('')}</ul>
        <a class="button ${i===1?'':'outline'}" href="${urls.signup ? urls.signup(id) : urls[id]}">${urls.signup ? t(`Apply for a ${trialDays}-day trial`,`${trialDays} günlük denemeye başvur`) : t(`Preview ${name} setup`, `${name} kurulumunu incele`)}${urls.signup ? `<span class="sr"> · ${name}</span>` : ''}</a>
      </article>`;
    }).join('')}</div>`;
}

function estimator(t, urls, fields) {
  const action = urls.release ? t('Request an invite', 'Davet iste') : t('Preview setup', 'Kurulumu incele');
  const destination = urls.release ? urls.invite('launch') : urls.launch;
  const hint = urls.release ? t('Each page has one address under your platform domain. Count your team once and use the service count from your largest page.', 'Her sayfanın alan adınız altında bir adresi olur. Toplam ekip üyesi sayısını ve en çok hizmet içeren sayfadaki hizmet sayısını girin.') : undefined;
  const input = ([key, label, min, value]) => `<label>${label}
    <input required type="number" name="${key}" inputmode="numeric" value="${value}" min="${min}" step="1" data-label="${label}" data-caps="${plans.map(plan=>plan[key]).join(',')}"></label>`;
  return `<section id="finder" class="finder js">
    <div>
      <p class="overline">${t('Plan finder', 'Paket seçimi')}</p>
      <h2>${t('What <em>fits?</em>', 'Hangi <em>paket?</em>')}</h2>
      <p>${hint ?? t('Change the example numbers to find the smallest plan that fits. Check support and features in the comparison below.', 'Örnek değerleri değiştirerek kapasite ihtiyacınıza uyan en küçük paketi bulun. Destek ve özellikleri ayrıca karşılaştırın.')}</p>
    </div>
    <form id="estimate">
      <div class="split">${fields.slice(0,4).map(input).join('')}</div>
      ${fields.length > 4 ? `<details><summary>${t('Services, domains and checks', 'Hizmetler, alan adları ve kontroller')}${icon('plus')}</summary>
        <div class="split">${fields.slice(4).map(input).join('')}</div>
      </details>` : ''}
      <div class="suggestion" aria-live="polite" aria-atomic="true">
        ${plans.map((plan,i) => `<p ${i?'hidden':''}><strong>${plan.name}</strong>${formatPrice(t, plan)} ${t('/ month', '/ ay')}</p>`).join('')}
        <p hidden><strong>${t('Custom quote', 'Özel teklif')}</strong>${t('Your needs exceed Scale capacity.', 'İhtiyacınız Scale kapasitesini aşıyor.')}</p>
        <p hidden id="estimate-error">${urls.release ? t('Enter a whole number of at least 1 in every field.', 'Her alana en az 1 olacak şekilde tam sayı girin.') : t('Enter whole numbers at or above each minimum. Use at least one page, team member and service.', 'En az bir sayfa, bir ekip üyesi ve bir hizmet girin. Tüm değerler sıfır veya daha büyük tam sayı olmalıdır.')}</p>
        <a class="button" data-action="${action}" ${urls.signup ? 'data-journey ' : ''}data-custom="${urls.contact}?plan=custom" href="${urls.signup ? urls.signup('launch') : destination}">${urls.signup ? t('Apply for a trial','Denemeye başvur') : action}</a>
        ${urls.release ? `<a class="invited" href="${urls.signin('launch')}">${t('Sign in', 'Giriş yap')}</a>` : ''}
        <span class="reason" hidden></span>
      </div>
      <button class="plain reset" type="reset">${t('Reset', 'Sıfırla')}</button>
    </form>
  </section>`;
}

export function pilotTools(t, urls, trial) {
  const fields = dimensions(t).filter(([key]) => ['pages','seats','components','hosts'].includes(key)).map(field => field[0] === 'hosts' ? ['hosts', t('Page addresses','Sayfa adresi'), 1, 1] : field);
  const rows = [
    [t('Monthly price (USD)', 'Aylık fiyat (USD)'), ...plans.map(p=>`$${p.price}${p.startingAt ? '+' : ''}`)],
    ...fields.map(([key, title])=>[title, ...plans.map(plan=>plan[key])]),
    [t('Status page languages','Durum sayfası dilleri'), ...plans.map(() => languages.length)],
    [t('Free trial', 'Ücretsiz deneme'), ...plans.map(() => t(`${trialDays} days`, `${trialDays} gün`))],
    [t('Setup', 'Kurulum'), ...plans.map(() => t('Wizard or JSON', 'Sihirbaz veya JSON'))],
  ];
  const summary = t('Every plan includes multilingual updates and corrections, team roles and two-step verification. Prices are estimates per platform domain before tax. A plus sign marks a starting price.', 'Her pakete çok dilli duyuru ve düzeltme, ekip rolleri ve iki adımlı doğrulama dahildir. Tahmini aylık ücretler platform alan adı başınadır, vergiler hariçtir. + işareti başlangıç fiyatını gösterir.');
  const terms = `<div class="terms"><div><h3>${t('What counts?', 'Nasıl hesaplanır?')}</h3>
     <p>${t('Each page has one verified address within your platform domain. Verified organizations share page and seat limits across their included platforms. Count the most services on any one page.', 'Her sayfanın platform alan adınız altında doğrulanmış bir adresi olur. Doğrulanmış kuruluşlar kapsam dahilindeki platformlarda ortak sayfa ve ekip sınırlarını kullanır. Hizmet sayısı için en kalabalık sayfanızı esas alın.')}</p></div>
     <div><h3>${t('When does the trial start?', 'Deneme ne zaman başlar?')}</h3><p>${trial}</p></div></div>`;
  // A release page always has exactly one address. Ask for the capacity only once.
  return (urls.shared ? '' : estimator(t, urls, fields.filter(([key]) => key !== 'hosts'))) + comparisonTable(t,rows,summary,terms);
}

function comparison(t, fields, format) {
  const rows = fields.map(([key, title]) => [title, ...plans.map(plan=>format(plan[key]))]);
  const days = t('90 days','90 gün');
  const scale = plans.find(plan => plan.id === 'scale');
  rows.push(
    [t('Status page languages','Durum sayfası dilleri'), ...plans.map(() => languages.join(' · ').toUpperCase())],
    [t('Free trial', 'Ücretsiz deneme'), ...plans.map(() => t(`${trialDays} days`, `${trialDays} gün`))],
    [t('Daily measurements', 'Günlük ölçümler'), days, days, days],
    [t('Incident archive', 'Olay arşivi'), ...plans.map(p=>p.archive===90 ? days : t(`Up to ${p.archive} days`, `${p.archive} güne kadar`))],
    [t('Branding','Markalama'), t('Logo and colors','Logo ve renkler'), t('Shared theme, no badge','Ortak tema, etiketsiz'), t('Per-page variants','Sayfaya özel temalar')],
    [t('Publishing', 'Yayın süreci'), t('Incident updates and corrections','Olay duyuruları ve düzeltmeler'), t('Templates and approvals','Şablonlar ve onaylar'), t('Templates and approvals','Şablonlar ve onaylar')],
    [t('Setup', 'Kurulum'), ...plans.map(() => t('Wizard or JSON', 'Sihirbaz veya JSON'))],
    [t('Setup assistance','Kurulum desteği'), t('Self-service','Kendi kendine'), t('Guided setup','Rehberli kurulum'), t('Migration assistance','Taşıma desteği')],
    [t('Support','Destek'), t('Business hours','Mesai saatlerinde'), t('Priority in business hours','Mesai saatlerinde öncelikli'), t('By agreement','Sözleşmeye göre')],
  );
  return comparisonTable(t, rows, t('All proposed plans include status pages in five languages, planned maintenance, service-specific email, a separate backup bulletin, a JSON status feed and multi-factor sign-in for staff.', 'Tüm paketlerde beş dilde durum sayfaları, planlı bakım, hizmete özel e-posta, ayrı bir yedek duyuru sayfası, JSON durum verisi ve ekip üyeleri için çok faktörlü giriş planlanıyor.'), `<div class="terms">
      <div><h3>${t('What counts?', 'Nasıl hesaplanır?')}</h3>
        <p>${t('Limits are shared across the platform domain unless listed per page. Email volume counts messages accepted for delivery. An HTTP target is a checked URL. A series tracks one aggregated measurement over time.', 'Sayfa başına belirtilenler dışındaki sınırlar platformun ana alan adı genelinde geçerlidir. Gönderim için kabul edilen e-postalar sayılır. HTTP hedefi kontrol edilen adrestir. Bir seri, toplu bir ölçümün zaman içindeki değerlerini izler.')}</p></div>
      <div><h3>${t('What needs a quote?', 'Ne zaman teklif gerekir?')}</h3>
        <p>${t('Extra capacity and custom migration are priced separately. Scale starts at $' + scale.price + '. Private pages, SAML and audit exports are subject to review. Confirm availability and support hours before a pilot.', 'Ek kapasite ve özel taşıma çalışmaları ayrıca fiyatlandırılır. Scale ' + scale.price + ' dolardan başlar. Özel sayfalar, SAML ve denetim kayıtlarının dışa aktarımı değerlendirmeye tabidir. Pilot öncesi kapsam ve destek saatleri netleştirilir.')}</p></div>
    </div>`);
}

function comparisonTable(t, rows, summary, terms) {
  return `<section class="comparison" id="compare">
    <h2>${t('Compare <em>plans.</em>', 'Paketleri <em>karşılaştırın.</em>')}</h2>
    <p>${summary}</p>
    <table>
      <caption class="sr">${t('Plan comparison', 'Paket karşılaştırması')}</caption>
      <thead><tr><th scope="col">${t('Features and limits','Özellikler ve sınırlar')}</th>${plans.map(p=>`<th scope="col">${p.name}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([title,...cells])=>`<tr><th scope="row">${title}</th>${cells.map((cell,i)=>`<td><span aria-hidden="true">${plans[i].name}</span>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
    ${terms}
  </section>`;
}

export function pricing(t, urls) {
  const fields = dimensions(t);
  const format = new Intl.NumberFormat(t('en-US','tr-TR')).format;
  return `<main id="main">
    ${intro(t('Plans &amp; <em>pricing.</em>', 'Paketler ve <em>fiyatlar.</em>'),
      t('Proposed monthly prices per platform domain in USD, before tax. Automatic monitoring and subscriber email are planned. The limits below are estimates.', 'Önerilen aylık fiyatlar platform alan adı başına ABD doları cinsindendir. Vergiler hariçtir. Otomatik izleme ve abone e-postaları planlanıyor. Aşağıdaki sınırlar tahminidir.'),
      `<div class="quick-links"><a href="#compare">${t('Compare features','Özellikleri karşılaştır')}</a><a class="js" href="#finder">${t('Find my plan','Paketimi bul')}</a></div>`)}
    <div class="wrap inset">
      <div class="trial-strip">
        <strong>${t(`${trialDays} days free on every plan`, `Her pakette ${trialDays} gün ücretsiz deneme`)}</strong>
        <p>${urls.local ? t('Use test data only. Your trial starts once your workspace is ready. No automatic charge.', 'Yalnızca test verisi kullanın. Tek seferlik denemeniz çalışma alanı hazır olunca başlar. Otomatik ödeme alınmaz.') : t('Each customer can try a platform once. The clock starts when your workspace is approved and activated. No automatic charge.', 'Her müşteri aynı platform için bir kez deneyebilir. Süre, çalışma alanınız onaylanıp etkinleştirildiğinde başlar. Otomatik ödeme alınmaz.')}</p>
      </div>
      ${highlights(t, urls, format)}
      ${estimator(t, urls, fields)}
      ${comparison(t, fields, format)}
    </div>
    ${closing(t, urls, false)}
  </main>`;
}
