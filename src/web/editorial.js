// Save one version at a time. A conflict stops background writes until the
// author compares both copies. No private text goes to browser storage.
(() => {
  const draft = document.getElementById('draft');
  const output = document.getElementById('autosave');
  if (!draft || !output || draft.dataset.conflict !== undefined) return;
  const tr = (en, turkish) => (document.documentElement.lang === 'tr' ? turkish : en);
  let edits = draft.dataset.unsaved !== undefined ? 1 : 0,
    saved = 0,
    timer,
    saving,
    submitting = false,
    paused = false,
    leaving = false;
  const dirty = tr('Unsaved changes', 'Kaydedilmemiş değişiklikler');
  async function save() {
    if (paused || saving || leaving || saved === edits) return;
    const revision = edits;
    const body = new URLSearchParams(new FormData(draft));
    body.set('action', 'save');
    output.textContent = tr('Saving privately…', 'Taslak kaydediliyor…');
    try {
      const response = await fetch(draft.getAttribute('action'), {
        method: 'POST',
        body,
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        paused = response.status !== 422;
        if (response.status === 412 || response.status === 409)
          output.textContent = tr(
            'Another change needs review. Save to compare revisions.',
            'Başka bir değişiklik var. Sürümleri karşılaştırmak için kaydedin.'
          );
        else if (response.status === 401)
          output.textContent = tr(
            'Session expired. Sign in again to open your last saved draft.',
            'Oturum sona erdi. Son kayıtlı taslağı açmak için tekrar giriş yapın.'
          );
        else
          output.textContent = tr(
            'Unsaved. Save manually to check details.',
            'Kaydedilmedi. Ayrıntılar için elle kaydedin.'
          );
        return;
      }
      const result = await response.json();
      draft.elements.namedItem('version').value = result.version;
      draft.elements.namedItem('operation').value = result.operation;
      saved = revision;
      output.textContent =
        revision === edits ? tr('Private draft saved', 'Özel taslak kaydedildi') + ' · v' + result.version : dirty;
      history.replaceState(null, '', result.location);
      const toggle = document.querySelector('button[form="draft"][value="language"]');
      if (toggle) {
        const target = new URL(location.href);
        target.searchParams.set('lang', toggle.lang);
        toggle.formAction = '/updates' + target.search;
      }
      const version = draft.querySelector('[data-version]');
      if (version) version.textContent = 'v' + result.version;
    } catch {
      paused = true;
      output.textContent = tr(
        'Save unconfirmed. Check updates before retrying.',
        'Kayıt doğrulanamadı. Yeniden denemeden önce duyuruları kontrol edin.'
      );
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (saving) {
        schedule();
        return;
      }
      saving = save().finally(() => {
        saving = undefined;
      });
    }, 2500);
  }
  draft.addEventListener('input', () => {
    edits++;
    if (!paused) {
      output.textContent = dirty;
      schedule();
    }
  });
  draft.addEventListener('submit', (event) => {
    clearTimeout(timer);
    if (!saving) {
      leaving = true;
      return;
    }
    event.preventDefault();
    if (submitting) return;
    submitting = true;
    saving.then(() => {
      submitting = false;
      if (!paused) draft.requestSubmit(event.submitter);
    });
  });
  window.addEventListener('beforeunload', (event) => {
    if (!leaving && edits !== saved) event.preventDefault();
  });
})();
