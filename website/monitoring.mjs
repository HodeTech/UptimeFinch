import { icon } from './icons.mjs';

// All site variants describe the same capability, but have different entry points.
export function monitoringAccess(t, urls) {
  if (urls.shared) return t('Live checks and new applications are paused.', 'Canlı kontroller ve yeni başvurular şu anda kapalı.');
  if (!urls.release) return t('This preview runs no live checks.', 'Bu önizlemede canlı kontrol çalışmaz.');
  return t('Live checks require a verified source and separate approval.', 'Canlı kontroller için kaynağın doğrulanması ve ayrıca onaylanması gerekir.');
}

export function monitoringQuestions(t, urls) {
  return [t('Monitoring', 'İzleme'), [
    ['monitoring', t('How do I set up automatic monitoring?', 'Otomatik izlemeyi nasıl kurarım?'),
      t('Choose one method per service during setup or in Management → Monitoring. You can start manually. A connection request needs verification, a successful test and approval before checks start.',
        'Başvuruda veya Yönetim Paneli → İzleme bölümünde her hizmet için bir yöntem seçin. Elle başlayabilirsiniz. Kontrollerin başlaması için bağlantının doğrulanması, testten geçmesi ve onaylanması gerekir.')+' '+monitoringAccess(t,urls)],
    ['checks', t('What do HTTP and HTTPS checks measure?', 'HTTP ve HTTPS kontrolleri neyi ölçer?'),
      t('Two regions check the public health endpoint every minute. We check whether it responds with HTTP 200 and the expected content. The panel shows response times for successful checks. HTTPS also verifies the TLS certificate and shows its expiry date, with a warning in the last 14 days.',
        'Sağlık kontrolü adresine iki bölgeden her dakika istek gönderilir. HTTP 200 kodu ve beklenen içerik doğrulanır. Panelde başarılı kontrollerin yanıt süreleri görünür. HTTPS kullanıldığında SSL/TLS sertifikası da doğrulanır ve bitiş tarihi gösterilir. Son 14 günde yenileme uyarısı görünür.')],
    ['traffic', t('Where do request success and error rates come from?', 'Trafikteki başarı ve hata oranları nereden gelir?'),
      t('Your product sends totals for each completed minute. Choose a traffic series and region. No individual request logs are needed. To follow both reachability and real traffic, set up two services.',
        'Ürününüz her dakika sonunda başarılı ve hatalı istek sayılarını toplu olarak gönderir. Trafik serisini ve bölgeyi seçersiniz. Tek tek istek kayıtları gerekmez. Hem erişimi hem gerçek trafiği izlemek için iki ayrı hizmet tanımlayın.')],
    ['outage', t('How are outages and recovery detected?', 'Kesinti ve iyileşme nasıl tespit edilir?'),
      t('The first failed minute signals a disruption. Two consecutive down minutes confirm an outage. Three healthy minutes confirm recovery. Your team decides when to publish an incident update.',
        'İlk başarısız dakikada kısmi aksama gösterilir. Sorun iki dakika üst üste yaşanırsa kesinti doğrulanır. Art arda üç sağlıklı dakikadan sonra hizmet normale döner. Olay duyurusunu ne zaman yayımlayacağınıza ekibiniz karar verir.')],
    ['uptime',t('How do I read uptime and coverage?', 'Uptime ve ölçüm kapsamı nasıl okunur?'),
      t('Review today or the last 7, 30 or 90 days in UTC. Uptime is the share of known time without an outage. Partial disruptions count as available. Coverage shows how much time could be measured. Unknown minutes stay visible and are excluded from uptime.',
        'Bugünü veya son 7, 30 ya da 90 günü UTC üzerinden inceleyin. Erişilebilirlik, ölçülebilen sürenin kesintisiz geçen kısmıdır. Kısmi aksamalar erişilebilir sayılır. Kapsam, sürenin ne kadarının ölçüldüğünü gösterir. Bilinmeyen dakikalar geçmişte görünür ve erişilebilirlik hesabına katılmaz.')],
    ['connection', t('How can I fix a connection?', 'Bağlantıyı nasıl düzeltebilirim?'),
      t('Open Monitoring → Connections. Check the address and expected response, or the series and region. Edit the request and follow its test result. The existing source stays in place until a replacement passes review and becomes active.',
        'İzleme → Bağlantılar bölümünü açın. Adresi ve beklenen yanıtı ya da trafik serisini ve bölgeyi kontrol edin. Talebi düzenleyip test sonucunu izleyin. Yeni bağlantı onaylanıp etkinleşene kadar mevcut kaynak korunur.')+' '+monitoringAccess(t,urls)],
    ['visibility', t('Which measurements can visitors see?', 'Ziyaretçiler hangi ölçümleri görebilir?'),
      t('Visitors can see service status and history. Daily percentages appear only with separate approval and enough measurements. Endpoint addresses, traffic counts and certificate details stay private.',
        'Ziyaretçiler hizmet durumunu ve geçmişi görebilir. Günlük yüzdeler yalnızca ayrıca onaylanan hizmetlerde yeterli veri varsa gösterilir. Kontrol adresleri, istek sayıları ve sertifika ayrıntıları gizli kalır.')],
  ]];
}

export function monitoringSection(t, urls) {
  const features = [
    ['pulse','checks',t('HTTP &amp; HTTPS checks','HTTP ve HTTPS kontrolü'),
      t('Check each service every minute from two regions. Track response time and see when a TLS certificate needs renewal.',
        'Her hizmeti iki bölgeden dakikada bir kontrol edin. Yanıt süresini ve HTTPS sertifikasının bitiş tarihini takip edin.')],
    ['api','traffic',t('Real traffic','Gerçek trafik'),
      t('See successful and failed requests side by side using minute totals sent by your product.',
        'Ürününüzün dakika bazında gönderdiği toplu verilerle başarılı ve hatalı istekleri yan yana görün.')],
    ['history','uptime',t('90 days of history','90 günlük geçmiş'),
      t('Follow outages and recovery automatically. Read uptime alongside coverage so gaps in the data stay visible.',
        'Kesintileri ve normale dönüşü otomatik izleyin. Ölçülemeyen süreleri de görmek için erişilebilirliği ölçüm kapsamıyla birlikte inceleyin.')],
  ];
  return `<section id="monitoring" class="monitoring wrap" aria-labelledby="monitoring-title">
    <p class="overline">${t('Automatic monitoring','Otomatik izleme')}</p>
    <h2 id="monitoring-title">${t('How is each <em>service doing?</em>', 'Hangi hizmet <em>nasıl çalışıyor?</em>')}</h2>
    <div class="signals">${features.map(([symbol,key,title,text]) =>
      `<div>${icon(symbol)}<h3><a href="${urls.faq}#q-${key}">${title}<span aria-hidden="true"> ↗</span></a></h3><p>${text}</p></div>`).join('')}</div>
    <div class="monitor-links"><a class="more" href="${urls.faq}#q-monitoring">${t('Setting up monitoring','İzleme nasıl kurulur?')}</a>
      <span>${monitoringAccess(t,urls)}</span></div>
  </section>`;
}

export function monitoringLimits(t, plan) {
  return t(`${plan.targets} HTTP/HTTPS targets · ${plan.series} traffic series`,
    `${plan.targets} HTTP/HTTPS hedefi · ${plan.series} trafik serisi`);
}
