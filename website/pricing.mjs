import { monitoringAccess, monitoringLimits } from './monitoring.mjs';
import { icon } from './icons.mjs';
import { intro, closing } from './pages.mjs';
import { languages, plans as catalogPlans, trialDays } from './offers.mjs';

function formatPrice(t, plan) {
  const amount = '$' + plan.price;
  if (!plan.startingAt) return amount;
  return t(`From ${amount}`, `${amount}’dan başlayan`);
}

function dimensions(t) {
  return [
    ['pages', t('Status pages','Durum sayfası'), 1, 1],
    ['seats', t('Team members','Ekip üyesi'), 1, 3],
    ['components', t('Services per page','Sayfa başına hizmet'), 1, 10],
    ['targets', t('HTTP/HTTPS targets','HTTP/HTTPS hedefi'), 0, 2],
    ['series', t('Traffic series','Trafik serisi'), 0, 0],
  ];
}

function highlights(t, urls) {
  const copy = [
    [t('One product and a small team.', 'Tek ürün yöneten küçük ekipler için.'),
      t('Four themes, your domain, logo and colors', 'Dört tema, alan adınız, logonuz ve renkleriniz'),
      t('90 days of service status reports', '90 günlük hizmet durum raporları')],
    [t('Multiple services, one response team.', 'Birden çok hizmeti yöneten ekipler için.'),
      t('Incident templates and approvals', 'Olay şablonları ve onay süreci'),
      t('Service history and incident archive', 'Hizmet geçmişi ve olay arşivi')],
    [t('Higher volume and tailored support.', 'Yüksek hacim ve özel destek ihtiyacı için.'),
      t('Brand variants across pages', 'Sayfalara özel marka seçenekleri'),
      t('Private pages with verified access', 'Doğrulanmış erişimle özel sayfalar')],
  ];
  return `<div class="tiers">
    ${catalogPlans.map((plan, i) => {
      const {id, name, pages, seats, price, startingAt} = plan;
      if (urls.applicationPlans && !urls.applicationPlans.includes(id)) return '';
      const [audience, first, second] = copy[i];
      const features = [
        t(`${languages.length} status page languages`, `Durum sayfasında ${languages.length} dil`),
        t(`${pages} status page${pages > 1 ? 's' : ''} · ${seats} seats`, `${pages} durum sayfası · ${seats} ekip üyesi`),
        monitoringLimits(t, plan), first, second,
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

function estimator(t, urls, fields, plans) {
  const action = urls.release ? t('Request an invite', 'Davet iste') : t('Preview setup', 'Kurulumu incele');
  const destination = urls.release ? urls.invite(plans[0].id) : urls[plans[0].id];

  const input = ([key, label, min, value]) => `<label>${label}
    <input required type="number" name="${key}" inputmode="numeric" value="${value}" min="${min}" step="1" data-label="${label}" data-caps="${plans.map(plan=>plan[key]).join(',')}"></label>`;
  return `<section id="finder" class="finder js page-tool">
    <div>
      <p class="overline">${t('Plan finder', 'Paket seçimi')}</p>
      <h2>${t('What <em>fits?</em>', 'Hangi <em>paket?</em>')}</h2>
      <p>${t('Count your whole team and the services on your largest page. Include each URL you want checked and each traffic series you will send. Use 0 for manual monitoring.', 'Tüm ekibinizi ve en büyük sayfanızdaki hizmetleri sayın. Kontrol edilecek adreslerin ve göndereceğiniz trafik serilerinin sayılarını girin. Elle güncelleme için son iki alana 0 yazın.')}</p>
    </div>
    <form id="estimate">
      <div class="split">${fields.map(input).join('')}</div>
      <div class="suggestion" aria-live="polite" aria-atomic="true">
        ${plans.map((plan,i) => `<p ${i?'hidden':''}><strong>${plan.name}</strong>${formatPrice(t, plan)} ${t('/ month', '/ ay')}</p>`).join('')}
        <p hidden><strong>${t('Custom quote', 'Özel teklif')}</strong>${t('Your needs exceed the plans shown here.', 'İhtiyacınız listedeki paketlerin kapasitesini aşıyor.')}</p>
        <p hidden id="estimate-error">${t('Use whole numbers. Enter at least 1 page, member and service. Enter 0 for checks or traffic you don’t need.', 'Sayfa, üye ve hizmet için en az 1 girin. İhtiyacınız olmayan kontrol veya trafik için 0 yazın. Tam sayı kullanın.')}</p>
        <a class="button" data-action="${action}" ${urls.signup ? 'data-journey ' : ''}data-custom="${urls.contact}?plan=custom" href="${urls.signup ? urls.signup(plans[0].id) : destination}">${urls.signup ? t('Apply for a trial','Denemeye başvur') : action}</a>
        ${urls.release ? `<a class="invited" href="${urls.signin(plans[0].id)}">${t('Sign in', 'Giriş yap')}</a>` : ''}
        <span class="reason" hidden></span>
      </div>
      <button class="plain reset" type="reset">${t('Reset', 'Sıfırla')}</button>
    </form>
  </section>`;
}

export function pilotTools(t, urls, trial, plans = catalogPlans) {
  const fields = dimensions(t);
  const days = n => t(`${n} days`,`${n} gün`);
  const included = enabled => enabled ? t('Yes','Var') : t('No','Yok');
  const rows = [
    [t('Monthly price (USD)', 'Aylık fiyat (USD)'), ...plans.map(p=>`$${p.price}${p.startingAt ? '+' : ''}`)],
    ...fields.map(([key, title])=>[title, ...plans.map(plan=>plan[key])]),
    [t('Page addresses','Sayfa adresi'), ...plans.map(p=>p.hosts)],
    [t('Service status reports', 'Hizmet durum raporları'), ...plans.map(()=>days(90))],
    [t('Incident archive', 'Olay arşivi'), ...plans.map(p=>p.archive > 90 ? t(`Up to ${p.archive} days`, `${p.archive} güne kadar`) : days(p.archive))],
    [t('Templates and independent approval','Şablon ve bağımsız onay'), ...plans.map(p=>included(p.id!=='launch'))],
    [t('Private status pages','Özel durum sayfaları'), ...plans.map(p=>included(p.id==='scale'))],
    [t('Status page languages','Durum sayfası dilleri'), ...plans.map(() => languages.length)],
    [t('Free trial', 'Ücretsiz deneme'), ...plans.map(() => t(`${trialDays} days`, `${trialDays} gün`))],
    [t('Setup', 'Kurulum'), ...plans.map(() => t('Form or JSON', 'Form veya JSON'))],
  ];
  const summary = t('Every plan supports automatic monitoring, multilingual notices, custom branding, a JSON status feed and two-step verification. Prices are estimates per platform domain before tax. A plus sign marks a starting price.', 'Tüm paketlerde otomatik izleme, çok dilli duyurular, marka ayarları, JSON durum verisi ve iki adımlı doğrulama desteği vardır. Tahmini aylık ücretler platform alan adı başınadır, vergiler hariçtir. + işareti başlangıç fiyatını gösterir.');
  const terms = `<div class="terms"><div><h3>${t('What counts?', 'Nasıl hesaplanır?')}</h3>
     <p>${t('Each page has one verified address within your platform domain. Count services on your largest page. A target is a URL checked every minute. A traffic series carries your product’s request totals. Extending the archive beyond 90 days requires an approved retention policy.', 'Her sayfanın platform alan adınız altında doğrulanmış bir adresi olur. En çok hizmet içeren sayfanızı esas alın. Hedef, her dakika kontrol edilen adrestir. Trafik serisi, ürününüzün gönderdiği toplu istek sayılarını içerir. Arşivi 90 günden uzun tutmak için saklama onayı gerekir.')}</p></div>
     <div><h3>${t('When does the trial start?', 'Deneme ne zaman başlar?')}</h3><p>${trial}</p></div></div>`;
  return (urls.shared ? '' : estimator(t, urls, fields, plans)) + comparisonTable(t,rows,summary+' '+monitoringAccess(t, urls),terms,plans);
}

function comparisonTable(t, rows, summary, terms, plans) {
  const feature = (cell, plan) =>
    `<td${plan.id === 'team' ? ' class="team-limit"' : ''}><span aria-hidden="true">${plan.name}</span>${cell}</td>`;
  return `<section class="comparison" id="compare" data-plans="${plans.length}">
    <h2>${t('Compare <em>plans.</em>', 'Paketleri <em>karşılaştırın.</em>')}</h2>
    <p>${summary}</p>
    <table>
      <caption class="sr">${t('Plan comparison', 'Paket karşılaştırması')}</caption>
      <thead><tr><th scope="col">${t('Features and limits','Özellikler ve sınırlar')}</th>${plans.map(p=>`<th scope="col">${p.name}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([title,...cells])=>`<tr><th scope="row">${title}</th>${cells.map((cell, i) => feature(cell, plans[i])).join('')}</tr>`).join('')}</tbody>
    </table>
    ${terms}
  </section>`;
}

export function pricing(t, urls) {
  const available = catalogPlans.filter(p=>!urls.applicationPlans || urls.applicationPlans.includes(p.id));
  if (!available.length) return `<main id="main">${intro(
    t('Applications are paused', 'Başvurular duraklatıldı'),
    t('New applications and trials are unavailable.', 'Yeni başvurular ve denemeler geçici olarak kapalı.'))}
    ${closing(t, urls, false)}</main>`;
  return `<main id="main">
    ${intro(t('Plans &amp; <em>pricing.</em>', 'Paketler ve <em>fiyatlar.</em>'),
      t('Proposed monthly prices per platform domain in USD, before tax. Live checks and subscriber email are paused in this preview.', 'Önerilen aylık fiyatlar platform alan adı başına ABD doları cinsindendir. Vergiler hariçtir. Bu önizlemede canlı kontrol ve abone e-postaları kapalıdır.'),
      `<div class="quick-links"><a href="#compare">${t('Compare features','Özellikleri karşılaştır')}</a><a class="js page-tool" href="#finder">${t('Find my plan','Paketimi bul')}</a></div>`)}
    <div class="wrap inset">
      <div class="trial-strip">
        <strong>${t(`${trialDays} days free on every plan`, `Her pakette ${trialDays} gün ücretsiz deneme`)}</strong>
        <p>${urls.local ? t('Use test data only. Your trial starts once your workspace is ready. No automatic charge.', 'Yalnızca test verisi kullanın. Tek seferlik denemeniz çalışma alanı hazır olunca başlar. Otomatik ödeme alınmaz.') : t('Each customer can try a platform once. The clock starts when your workspace is approved and activated. No automatic charge.', 'Her müşteri aynı platform için bir kez deneyebilir. Süre, çalışma alanınız onaylanıp etkinleştirildiğinde başlar. Otomatik ödeme alınmaz.')}</p>
      </div>
      ${highlights(t, urls)}
      ${pilotTools(t, urls, t('Your trial starts when the approved workspace is ready.', 'Deneme süreniz, onaylanan çalışma alanı hazır olduğunda başlar.'), available)}
    </div>
    ${closing(t, urls, false)}
  </main>`;
}
