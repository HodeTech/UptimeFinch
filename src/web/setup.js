// Enhance the server-rendered form. Submissions always use the same server validation.
function enhance(editor) {
  const form = editor.closest('form');
  const tr = document.documentElement.lang === 'tr';
  const text = (en, turkish) => (tr ? turkish : en);
  const fields = form.elements;
  const locales = [...editor.querySelectorAll('[data-locale]')];
  const primary = fields.primary;
  const summary = editor.querySelector('#field-error');
  let marked;
  function clearError() {
    if (!marked) return;
    marked.removeAttribute('aria-invalid');
    const ids = (marked.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== summary.id);
    if (ids.length) marked.setAttribute('aria-describedby', ids.join(' '));
    else marked.removeAttribute('aria-describedby');
    summary.hidden = true;
    marked = undefined;
  }
  function explain(field) {
    clearError();
    marked = field;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute(
      'aria-describedby',
      [field.getAttribute('aria-describedby'), summary.id].filter(Boolean).join(' ')
    );
    summary.hidden = false;
    summary.textContent = field.validationMessage;
    field.focus();
  }
  editor.addEventListener('input', () => {
    if (marked?.validity.valid) clearError();
  });
  editor.addEventListener('invalid', (event) => explain(event.target), true);
  const all = locales.map((box) => new Option(box.labels?.[0]?.textContent.trim() || box.dataset.locale, box.dataset.locale));
  function syncLanguages() {
    if (!locales.length) return;
    const previous = primary.value;
    const selected = locales.filter((box) => box.checked).map((box) => box.dataset.locale);
    primary.replaceChildren(...all.filter((option) => selected.includes(option.value)));
    primary.disabled = selected.length === 0;
    primary.value = selected.includes(previous) ? previous : selected[0] || '';
    if (marked === locales[0] && selected.length) clearError();
    locales[0].setCustomValidity(selected.length ? '' : text('Select at least one language.', 'En az bir dil seçin.'));
  }
  for (const box of locales) box.addEventListener('change', syncLanguages);
  const output = editor.querySelector('output');
  const limits = JSON.parse(output.dataset.limits);
  const services = fields.services;
  const lines = () =>
    services.value
      .split(/\r?\n/u)
      .map((line) => line.trim().normalize('NFC'))
      .filter(Boolean);
  const examples = editor.querySelector('.examples');
  examples.hidden = false;
  function count() {
    const names = lines();
    const normalized = new Set(names.map((name) => name.replace(/\s+/gu, ' ').toLowerCase()));
    const limit = limits[fields.plan.value];
    let error = '';
    if (!names.length) error = text('Enter at least one service.', 'En az bir hizmet girin.');
    else if (names.length > limit)
      error = text('Remove a service or choose a larger plan.', 'Hizmet sayısını azaltın veya paketi büyütün.');
    else if (names.some((name) => /[\p{Cc}\p{Cf}\p{Cs}\uFFFD\u2028\u2029]/u.test(name)))
      error = text('Remove tabs and control characters.', 'Sekme ve denetim karakterlerini kaldırın.');
    else if (names.some((n) => n.length > 64))
      error = text('Limit each name to 64 characters.', 'Her ad en fazla 64 karakter olabilir.');
    else if (normalized.size !== names.length) error = text('Remove duplicate names.', 'Tekrarlanan adları kaldırın.');
    services.setCustomValidity(error);
    if (marked === services && !error) clearError();
    output.value = names.length + ' / ' + limit;
    for (const button of examples.querySelectorAll('button')) {
      button.disabled = names.length >= limit || normalized.has(button.dataset.example.toLowerCase());
    }
  }
  examples.addEventListener('click', (event) => {
    const example = event.target.closest('button')?.dataset.example;
    if (!example) return;
    services.value += (services.value && !services.value.endsWith('\n') ? '\n' : '') + example;
    count();
    services.focus();
  });
  fields.plan.addEventListener('change', count);
  services.addEventListener('input', count);
  function refresh() {
    syncLanguages();
    count();
  }
  refresh();
  window.addEventListener('pageshow', refresh);
  if (editor.dataset.guided !== 'true') return;
  const panels = [...editor.querySelectorAll('[data-step]')];
  const progress = editor.querySelector('.progress');
  const controls = editor.querySelector('.switch-step');
  const back = controls.querySelector('[data-back]');
  const next = controls.querySelector('[data-next]');
  const submit = form.querySelector('button[value=preview]');
  controls.append(submit);
  progress.hidden = controls.hidden = false;
  let index = 0;
  function show(i, focus = true) {
    clearError();
    index = i;
    panels.forEach((panel, n) => {
      panel.hidden = n !== index;
    });
    [...progress.children].forEach((row, n) => {
      if (n === i) row.setAttribute('aria-current', 'step');
      else row.removeAttribute('aria-current');
      row.classList.toggle('done', n < i);
    });
    back.hidden = i === 0;
    next.hidden = i === panels.length - 1;
    submit.hidden = !next.hidden;
    if (focus) panels[i].querySelector('h2').focus();
  }
  function advance() {
    const invalid = panels[index].querySelector(':invalid:not(fieldset)');
    if (invalid) explain(invalid);
    else if (index < panels.length - 1) show(index + 1);
  }
  back.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', advance);
  // An implicit submit (Enter) moves one step and never skips the review screen.
  form.noValidate = true;
  form.addEventListener('submit', (event) => {
    if (index < panels.length - 1) {
      event.preventDefault();
      advance();
      return;
    }
    refresh();
    const invalid = panels.findIndex((panel) => panel.querySelector(':invalid:not(fieldset)'));
    if (invalid !== -1) {
      event.preventDefault();
      show(invalid);
      explain(panels[invalid].querySelector(':invalid:not(fieldset)'));
    }
  });
  const intro = document.querySelector('.setup-intro');
  const upload = intro.querySelector('form');
  upload.addEventListener('formdata', ({ formData }) => formData.set('plan', fields.plan.value));
  const translate = document.querySelector('header form[action^="/setup"]');
  document.querySelector('#draft-locale').hidden = false;
  for (const native of document.querySelectorAll('.native-language')) native.remove();
  translate.addEventListener('formdata', ({ formData }) => {
    // Submit only this form's current inputs. Never put draft content in a URL or browser storage.
    for (const input of translate.querySelectorAll('input:not([name=retry])')) formData.delete(input.name);
    for (const [key, value] of new FormData(form)) formData.set(key, value);
    formData.set('step', String(index));
    formData.set('document', intro.querySelector('#contents').value);
    formData.set('expanded', intro.querySelector('details').open ? '1' : '0');
  });
  show(
    Math.max(
      Number(intro.dataset.resume),
      panels.findIndex((panel) => panel.querySelector('[aria-invalid=true]'))
    ),
    false
  );
}
for (const editor of document.querySelectorAll('.editor')) enhance(editor);
