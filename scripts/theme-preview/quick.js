(() => {
  const box = document.querySelector('.design-picker') || document.querySelector('section.themes');
  if (!box) return;
  const portal = box.matches('.design-picker');
  const t = (tr, en) => (document.documentElement.lang === 'tr' ? tr : en);
  // The preference applies only to this synthetic customer page in this browser.
  const localKey = 'uf.demo.service-view.v1.atlas';
  let prefs = { chart: true, rate: true };
  if (portal) {
    try {
      const saved = JSON.parse(localStorage.getItem(localKey));
      if (typeof saved?.chart === 'boolean' && typeof saved?.rate === 'boolean') prefs = saved;
    } catch {}
    const settings = document.createElement('div');
    settings.className = 'uf-pref';
    settings.setAttribute('role', 'group');
    settings.setAttribute('aria-label', t('Hizmet görünümü', 'Service display'));
    const toggle = (key, title, sub) =>
      '<label class="uf-row"><span><strong>' +
      title +
      '</strong><small id="uf-help-' + key + '">' +
      sub +
      '</small></span><input id="uf-' +
      key +
      '" type="checkbox" role="switch" aria-describedby="uf-help-' + key + '" aria-label="' +
      title +
      '"></label>';
    settings.innerHTML =
      '<div class="uf-pref-top"><strong>' +
      t('Hizmetler', 'Services') +
      '</strong><small role="status"></small></div><div class="uf-switch-grid">' +
      toggle(
        'chart',
        t('Hizmet geçmişi', 'Service history'),
        t('30 veya 90 günlük durum şeritlerini göster.', 'Show 30 or 90 days of service status.')
      ) +
      toggle(
        'rate',
        t('Kullanılabilirlik yüzdeleri', 'Availability percentages'),
        t(
          'Seçili dönemin oranını her hizmetin yanında göster.',
          'Show availability beside each service for the selected period.'
        )
      ) +
      '</div>';
    const note = document.createElement('p');
    note.className = 'uf-sample';
    note.textContent = t('Yalnızca önizleme · Örnek veriler · Canlı sayfanız değişmez.', 'Preview only · Sample data · Your live page stays unchanged.');
    settings.prepend(note);
    box.after(settings);
    const chart = settings.querySelector('#uf-chart'),
      rate = settings.querySelector('#uf-rate'),
      message = settings.querySelector('[role=status]');
    const sync = () => {
      chart.checked = prefs.chart;
      rate.disabled = !prefs.chart;
      rate.checked = prefs.rate && prefs.chart;
      rate.closest('label').querySelector('small').textContent = prefs.chart
        ? t(
            'Seçili dönemin oranını her hizmetin yanında göster.',
            'Show availability beside each service for the selected period.'
          )
        : t('Önce hizmet geçmişini açın.', 'Enable service history first.');
      rate.closest('label').classList.toggle('uf-muted', !prefs.chart);
    };
    message.textContent = t('Bu tarayıcıdaki önizleme', 'Local preview');
    settings.addEventListener('change', (e) => {
      if (e.target === chart) prefs.chart = chart.checked;
      if (e.target === rate) prefs.rate = rate.checked;
      sync();
      try {
        localStorage.setItem(localKey, JSON.stringify(prefs));
        message.textContent = t('Önizleme tercihi kaydedildi', 'Preview preference saved');
      } catch {
        message.textContent = t('Bu sekmede güncellendi', 'Updated in this tab');
      }
    });
    sync();
  }
  const keys = ['layers', 'comic', 'desktop', 'xray'];
  const labels = [
    t('Katmanlar', 'Layers'),
    t('Sadece bende mi?', 'Is it just me?'),
    t('Masaüstü 95', 'Desktop 95'),
    t('Röntgen', 'X-ray'),
  ];
  const icon = (x) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' +
    x +
    '</svg>';
  const eye = icon('<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>');
  const deskIcon = icon('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M8 21h8"/>');
  const phoneIcon = icon('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 19h2"/>');
  const heading = t('Tema önizlemesi', 'Theme preview');
  const close = t('Kapat', 'Close');
  const d = document.createElement('dialog');
  d.id = 'uf-demo';
  d.setAttribute('aria-labelledby', 'uf-title');
  d.innerHTML =
    '<div class="uf-line"><div class="uf-heading" id="uf-title">' +
    heading +
    '<small>' +
    t('Atlas · Önizleme · Örnek veriler', 'Atlas · Preview · Sample data') +
    '</small></div>' +
    '<div class="uf-switches" role="group" aria-label="' +
    t('Tema', 'Theme') +
    '">' +
    labels.map((s, i) => '<button type="button" data-index="' + i + '">' + s + '</button>').join('') +
    '</div>' +
    '<select class="uf-select-theme" aria-label="' +
    t('Tema', 'Theme') +
    '">' +
    labels.map((s, i) => '<option value="' + i + '">' + s + '</option>').join('') +
    '</select>' +
    '<div class="uf-options">' +
    [
      ['wide', deskIcon, t('Masaüstü', 'Desktop')],
      ['phone', phoneIcon, t('Telefon', 'Mobile')],
    ]
      .map(
        ([id, ic, s]) =>
          '<button type="button" aria-label="' +
          s +
          '" title="' +
          s +
          '" data-device="' +
          id +
          '">' +
          ic +
          '<span>' +
          s +
          '</span></button>'
      )
      .join('') +
    '<button type="button" class="uf-close" aria-label="' +
    close +
    '" title="' +
    close +
    '">×</button></div></div>' +
    '<div class="uf-stage"><iframe sandbox="" title="' +
    heading +
    '"></iframe></div><div class="uf-actions"><select class="uf-scene" aria-label="' +
    t('Örnek olay', 'Scenario') +
    '"><option value="issue">' +
    t('API sorunu var', 'API incident') +
    '</option><option value="resolved">' +
    t('Sorun çözüldü', 'Incident resolved') +
    '</option></select>' +
    '<small aria-live="polite"></small><button class="uf-confirm" type="button">' +
    (portal ? t('Bu temayı seç', 'Choose theme') : t('İncelemeyi bitir', 'Done')) +
    '</button></div>';
  document.body.append(d);
  const $ = (s) => d.querySelector(s),
    frame = $('iframe'),
    scene = $('.uf-scene'),
    stage = $('.uf-stage');
  let index = 0,
    mode = innerWidth < 680 ? 'phone' : 'wide',
    trigger;
  const device = () => {
    for (const b of d.querySelectorAll('button[data-device]'))
      b.setAttribute('aria-pressed', b.dataset.device === mode);
    frame.dataset.device = mode;
    if (mode === 'wide' && innerWidth <= 630) {
      const scale = stage.clientWidth / 980;
      frame.style.transform = 'scale(' + scale + ')';
      frame.style.height = stage.clientHeight / scale + 'px';
      stage.style.overflow = 'hidden';
    } else {
      frame.style.removeProperty('transform');
      frame.style.removeProperty('height');
      stage.style.removeProperty('overflow');
    }
  };
  const change = (i) => {
    index = i;
    for (const b of d.querySelectorAll('[data-index]'))
      b.setAttribute('aria-pressed', Number(b.dataset.index) === index);
    $('.uf-select-theme').value = String(i);
    $('.uf-actions small').textContent =
      labels[index] +
      ' · ' +
      (portal
        ? t('Seçim formda kalır. Yayın değişmez.', 'Selection stays in the form. Nothing is published.')
        : t('Örnek veriler · 30 ve 90 günlük geçmiş', 'Sample data · 30 and 90 days'));
    frame.title = labels[i] + ' · ' + t('Örnek durum sayfası', 'Sample status page');
    let suffix = prefs.rate ? '' : '-bars';
    if (!prefs.chart) suffix = '-compact';
    const source =
      '../view/' +
      keys[index] +
      '-' +
      document.documentElement.lang +
      '-' +
      scene.value +
      suffix +
      '.html';
    if (frame.getAttribute('src') !== source) frame.src = source;
    device();
  };
  box.querySelector('p').textContent = portal
    ? t(
        'Dört temayı örnek sayfada deneyin. “Bu temayı seç” ile tercihinizi forma aktarabilirsiniz. Hizmet görünümünü kartların altından ayarlayın.',
        'Try each theme with sample data. Choose a theme to update the form. Set service visibility below the cards.'
      )
    : t(
        'Aynı örnek durum sayfasını dört temada inceleyin. Telefon ve masaüstü arasında geçiş yapın.',
        'Explore the same status page in four themes. Switch between mobile and desktop.'
      );
  const cards = box.querySelectorAll(portal ? '.design-choice' : 'li');
  cards.forEach((card, i) => {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'uf-peek';
    action.innerHTML = eye + t('Önizle', 'Preview');
    action.setAttribute('aria-label', labels[i] + ' · ' + t('Önizle', 'Preview'));
    action.setAttribute('aria-haspopup', 'dialog');
    if (portal) {
      const wrap = document.createElement('div');
      wrap.className = 'uf-candidate';
      card.before(wrap);
      wrap.append(card, action);
    } else card.append(action);
    action.onclick = () => {
      trigger = action;
      d.showModal();
      change(i);
      $('.uf-close').focus({ preventScroll: true });
    };
  });
  for (const b of d.querySelectorAll('[data-index]')) b.onclick = () => change(Number(b.dataset.index));
  for (const b of d.querySelectorAll('button[data-device]'))
    b.onclick = () => {
      mode = b.dataset.device;
      device();
    };
  $('.uf-select-theme').onchange = (e) => change(Number(e.target.value));
  scene.onchange = () => change(index);
  $('.uf-close').onclick = () => d.close();
  d.addEventListener('close', () => {
    trigger?.focus({ preventScroll: true });
  });
  $('.uf-confirm').onclick = () => {
    if (portal) {
      const choice = cards[index].querySelector('input');
      choice.checked = true;
      choice.dispatchEvent(new Event('change', { bubbles: true }));
      trigger = choice;
    }
    d.close();
  };
  addEventListener('resize', () => {
    if (d.open) device();
  });
  if (location.search.includes('tema=1') || location.pathname.endsWith('/temalar.html')) {
    const go = () =>
      box.scrollIntoView({ block: portal || box.offsetHeight > innerHeight ? 'start' : 'center', behavior: 'instant' });
    requestAnimationFrame(go);
    document.fonts.ready.then(go, go);
  }
})();
