import { icon } from './icons.mjs';

function history(t, service, index, labels, release) {
  const days = Array.from({ length: 90 }, (_, day) => {
    const state = service.events[day];
    return state ? `<i class="${state}"></i>` : '<i></i>';
  }).join('');
  return `<article class="service" data-service="${index}">
    <div class="row"><h3>${icon(service.icon)}${service.name}</h3>
      <span class="state" data-state="ok">${labels.ok}</span></div>
    <div class="history">
      <div class="bars" aria-hidden="true">${days}</div>
      <input type="range" class="js" min="0" max="89" value="89" aria-label="${service.name} · ${release ? t('Illustrative timeline', 'Örnek zaman çizelgesi') : t('Daily history', 'Günlük geçmiş')}">
      <span class="tip" aria-hidden="true"></span>
    </div>
    <noscript><p>${service.caption}</p></noscript>
  </article>`;
}

function notifications(t, services) {
  return `<dialog aria-labelledby="follow-title" aria-describedby="follow-description">
    <form method="dialog">
      <button class="dismiss" aria-label="${t('Close', 'Kapat')}">${icon('close')}</button>
      <p class="overline">${t('Email preview', 'E-posta önizlemesi')}</p>
      <h2 id="follow-title">${t('Choose your services', 'Hizmetlerinizi seçin')}</h2>
      <p id="follow-description">${t('Try a sample notification. No email will be sent and no subscription will be created.', 'Örnek bir bildirimi deneyin. E-posta gönderilmez ve abonelik oluşturulmaz.')}</p>
      <fieldset>
        <legend class="sr">${t('Services to follow','Takip edilecek hizmetler')}</legend>
        ${services.map((service,i)=>`<label><input type="checkbox" ${i===2?'checked':''}>${service.name}</label>`).join('')}
      </fieldset>
      <div class="email-preview" aria-live="polite">
        <strong>${icon('mail')}${t('Example email','Örnek e-posta')}</strong>
        <p hidden>${t('Choose a service to preview an update.', 'Örneği görmek için bir hizmet seçin.')}</p>
        ${services.map((service,i)=>`<p ${i===2?'':'hidden'}><b>${service.name}</b> · ${service.update}</p>`).join('')}
      </div>
      <button class="button">${t('Done','Tamam')}</button>
    </form>
  </dialog>`;
}

export function example(t, release = false) {
  const labels = {
    ok: t('Operational', 'Çalışıyor'),
    slow: t('Degraded', 'Yavaşladı'),
    unknown: t('Unknown', 'Bilinmiyor'),
  };
  const services = [
    { icon:'api', name:'API', events:{23:'slow',68:'slow'},
      caption:t('Degraded on 7 April and 22 May. Otherwise operational.', '7 Nisan ve 22 Mayıs’ta yavaşladı. Diğer günlerde normal çalıştı.'),
      update:t('Scheduled maintenance begins on 15 June at 07:00 UTC.', 'Planlı bakım 15 Haziran’da saat 07:00 UTC’de başlayacak.') },
    { icon:'web', name:t('Web app','Web uygulaması'), events:{},
      caption:t('Operational throughout the period.', 'Tüm dönem boyunca normal çalıştı.'),
      update:t('Sign-in maintenance is complete. You can sign in as usual.', 'Oturum açma bakımı tamamlandı. Her zamanki gibi giriş yapabilirsiniz.') },
    { icon:'cloud', name:t('File uploads','Dosya yükleme'), events:{42:'slow',73:'unknown'},
      caption:t('Degraded on 26 April. Unknown on 27 May. Otherwise operational.', '26 Nisan’da yavaşladı. 27 Mayıs’ta ölçüm yok. Diğer günlerde normal çalıştı.'),
      update:t('Uploads are back to normal as of 10:32 UTC. No action is needed.', 'Yüklemeler 10:32 UTC’de normale döndü. İşlem yapmanız gerekmiyor.') },
  ];
  // The four scenarios are snapshots of the same fictional UTC day.
  const scenarios = [
    { name:t('Normal','Normal'), heading:t('All systems operational','Tüm sistemler çalışıyor'), time:'10:00', state:'ok', day:'ok' },
    { name:t('Incident','Olay'), heading:t('Partial disruption','Kısmi aksama'), time:'10:10', state:'slow', day:'slow',
      detail:t('File uploads are slower than usual. You can still open existing files. Next update by 10:40 UTC.', 'Dosya yükleme yavaşladı. Mevcut dosyalarınızı açabilirsiniz. Sonraki duyuru en geç 10:40 UTC’de.') },
    { name:t('Recovery','Çözüm'), heading:t('Service restored','Hizmet normale döndü'), time:'10:32', state:'ok', day:'slow',
      detail:t('Uploads are back to normal. The history still shows the slowdown earlier today.', 'Yüklemeler normale döndü. Örnek zaman çizelgesite bugünkü yavaşlama görünmeye devam eder.') },
    { name:t('Missing data','Eksik veri'), heading:t('Status unknown','Durum bilinmiyor'), time:'10:10', state:'unknown', day:'unknown',
      detail:t('Upload measurements are delayed. Last verified at 10:00 UTC. Other services are reporting normally.', 'Dosya yükleme ölçümleri gecikti. Son doğrulama 10:00 UTC’de yapıldı. Diğer hizmetler normal çalışıyor.') },
  ];
  return `<section class="demo" id="demo" aria-label="${t('Interactive status page demo','Etkileşimli durum sayfası demosu')}"
    data-ok="${labels.ok}" data-slow="${labels.slow}" data-unknown="${labels.unknown}" data-day="2026-06-12">
    <div class="demo-content">
      <div class="summary">
        <div aria-live="polite" aria-atomic="true" class="reports">
          ${scenarios.map(({heading,state,day,time,detail},i)=>`<div class="report" data-state="${state}" data-worst="${day}" ${i?'hidden':''}>
            <div class="badge">${icon({ok:'check',slow:'alert',unknown:'unknown'}[state])}</div>
            <div><h2>${heading}</h2><p>${release ? t('Simulated example','Temsili örnek') : t('Example page','Örnek sayfa')} <span>·</span> ${t('12 Jun', '12 Haz')} 2026, ${time} UTC</p></div>
            ${detail?`<p class="explanation">${detail}</p>`:''}
          </div>`).join('')}
        </div>
        ${release ? '<a class="follow" href="#how">' + icon('feather') + t('How it works','Nasıl çalışır?') + '</a>' : `<button type="button" class="follow js"  aria-haspopup="dialog">${icon('bell')}${t('Get updates','Bildirimler')}</button>`}
      </div>
      ${services.map((service,i)=>history(t,service,i,labels,release)).join('')}
      <div class="scale"><span><span class="long">90</span><span class="short">30</span> ${t('days','gün')}</span>
        <div class="legend">${Object.entries(labels).map(([state,title])=>`<span data-state="${state}">${title}</span>`).join('')}</div>
        <span>${t('Today','Bugün')}</span>
      </div>
    </div>
    <div class="controls js">
      <strong>${icon('tune')}${t('Demo scenario', 'Demo senaryosu')}</strong>
      <div class="scenarios" role="group" aria-label="${t('Select scenario', 'Senaryo seçin')}">
        ${scenarios.map(({name},i)=>`<button type="button" aria-pressed="${i===0}">${name}</button>`).join('')}
      </div>
    </div>
    ${release ? '' : notifications(t,services)}
  </section>`;
}
