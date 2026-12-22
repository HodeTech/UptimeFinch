// Static Management Portal help. Rendering it never contacts the public host.
export function pollingExample(lang: 'en' | 'tr'): string {
  const tr = lang === 'tr';
  return `<details><summary>${tr ? 'Durum API’si ve güncellemeleri izleme' : 'Status API and polling example'}</summary>
  <p>${tr ? 'Doğrulanmış durum alan adınızda çalıştırın. Durum verisi için Türkçe ve İngilizce metinler onaylanmış olmalı. Süresi geçen veriyi bilinmiyor olarak gösterin.' : 'Use your verified status host. Current status requires approved English and Turkish copy. Treat expired observations as unknown.'}</p>
  <pre>GET /v1/status?lang=${lang}</pre>
  <p>${tr ? 'Team ve Scale paketlerinde güncellemeleri arka planda izleyin. Önce snapshot bağlantılarını izleyerek tüm sayfaları alın. Listeyi yenileyin ve başlangıçtaki next değerini saklayın.' : 'On Team and Scale, poll for updates in the background. Follow each snapshot link, replace the full list and save the initial next cursor.'}</p>
  <pre>GET /v1/updates?lang=${lang}
GET /v1/updates?lang=${lang}&amp;after={next}</pre>
  <p>${tr ? 'Her sayfayı sırayla uygulayın. Düzeltmede eski kaydı değiştirin. remove için tüm sürümleri silin. Değişiklikleri ve yeni next değerini birlikte kaydedin. more true ise sonraki sayfayı alın. Aksi halde 30 saniye bekleyin.' : 'Apply each page in order. Replace corrected entries. On remove, delete every revision. Save changes and the next cursor together. Continue while more is true, then wait 30 seconds.'}</p>
  <p>${tr ? '410 durumunda kayıtları temizleyip baştan başlayın. 403 veya 404 durumunda temizleyip durun. 429 veya 503 için Retry-After süresini bekleyin. Uygulamanız bu istekleri beklemeden çalışmalı.' : 'On 410 clear local data and restart. On 403 or 404 clear it and stop. On 429 or 503 wait for Retry-After. Keep application requests independent of polling.'}</p></details>`;
}
