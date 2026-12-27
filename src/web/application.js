'use strict';

// Native form posts also support editing, adding a row and changing the UI language.
(() => {
  const form = document.querySelector('#apply');
  const list = form.querySelector('.service-rows');
  const fields = form.elements;
  const tr = document.documentElement.lang === 'tr';
  const t = (en, turkish) => (tr ? turkish : en);
  const steps = document.querySelectorAll('.apply-progress li');
  const page = form.querySelector('#apply-page');
  const services = form.querySelector('#apply-services');
  const previous = form.querySelector('[data-prev]');
  const next = form.querySelector('[data-next]');
  const add = form.querySelector('[value=add]');
  const count = form.querySelector('.add-line small');
  const caps = JSON.parse(list.dataset.limits);
  const choices = [...form.querySelectorAll('[data-option]')];
  let primary = fields.primary.value;
  const rows = () => [...list.querySelectorAll('.service-entry')];

  function show(second, focus = true) {
    page.hidden = second;
    services.hidden = !second;
    fields.panel.value = second ? 'services' : 'page';
    for (const step of steps) step.removeAttribute('aria-current');
    steps[Number(second)].setAttribute('aria-current', 'step');
    if (focus) (second ? services : page).querySelector('h2').focus();
  }

  function syncNames(row, old) {
    const active = row.querySelector('[data-name="' + primary + '"] input');
    if (old && !active.value) active.value = row.querySelector('[data-name="' + old + '"] input').value;
    for (const field of row.querySelectorAll('[data-name]')) {
      const l = field.dataset.name;
      const main = l === primary;
      field.hidden = !main && !fields['show_' + l].checked;
      field.classList.toggle('main-name', main);
      const name = field.querySelector('input');
      name.required = main && !row.querySelector('.remove-service input').checked;
      if (!main) name.placeholder = t('Same as main name', 'Ana dildeki adla aynı');
      else name.placeholder = t('e.g. Sign in', 'Örn. Oturum açma');
    }
  }
  function removeControl(row, only) {
    const label = row.querySelector('.remove-service');
    const flag = label.querySelector('input');
    let button = row.querySelector('.remove-toggle');
    if (!button) {
      label.hidden = true;
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'remove-toggle';
      button.addEventListener('click', () => {
        flag.checked = !flag.checked;
        flag.dispatchEvent(new Event('input', { bubbles: true }));
        update();
      });
      label.after(button);
    }
    button.hidden = only && !flag.checked;
    button.textContent = label.querySelectorAll('span')[Number(flag.checked)].textContent;
    button.setAttribute('aria-label', button.textContent + ' · ' + row.querySelector('legend').textContent);
  }

  function update() {
    const old = primary;
    primary = fields.primary.value;
    if (old !== primary && fields['show_' + primary].checked) fields['show_' + old].checked = true;
    for (const option of choices) {
      option.hidden = option.dataset.option === primary;
      if (option.hidden) option.querySelector('input').checked = false;
    }
    form.querySelector('.translation-help').hidden = !choices.some((el) => el.querySelector('input').checked);
    const entries = rows();
    let n = 0;
    for (const row of entries) {
      syncNames(row, old === primary ? '' : old);
      const removed = row.querySelector('.remove-service input').checked;
      if (!removed) n++;
      removeControl(row, entries.length === 1);
    }
    const limit = caps[fields.plan.value];
    if (!Number.isInteger(limit)) {
      add.disabled = true;
      count.textContent = t('Choose a plan first.', 'Önce bir paket seçin.');
      return;
    }
    add.disabled = n >= limit || entries.length >= 50;
    count.textContent = n + ' / ' + limit + t(' services', ' hizmet');
    if (n === 0) count.textContent = t('Keep at least one service.', 'En az bir hizmet bırakın.');
    else if (n > limit)
      count.textContent += t(
        ' · Remove a service or change plans.',
        ' · Hizmet sayısını azaltın veya paketi değiştirin.'
      );
    else if (entries.length >= 50 && n < limit)
      count.textContent += t(
        ' · Review then edit to free removed rows.',
        ' · Silinen satırların yerini kullanmak için önce kontrol edip düzenlemeye dönün.'
      );
  }

  function newRow() {
    const index = Number(fields.rows.value);
    const copy = form.querySelector('#service-template').content.cloneNode(true);
    for (const el of copy.querySelectorAll('[name],[id],[for],[aria-describedby]')) {
      for (const key of ['name', 'id', 'for', 'aria-describedby']) {
        if (el.hasAttribute(key)) el.setAttribute(key, el.getAttribute(key).replace('INDEX', String(index)));
      }
    }
    copy.querySelector('legend span').textContent = String(index + 1);
    list.append(copy);
    fields.rows.value = String(index + 1);
    update();
    list.lastElementChild.querySelector('.main-name input').focus();
  }

  function validatePage() {
    const root = domain.value.trim().toLowerCase();
    const address = host.value.trim().toLowerCase();
    domain.setCustomValidity(
      root && (!root.includes('.') || /[\s@/:?#]/u.test(root))
        ? t('Enter a domain like example.com.', 'Alan adını example.com biçiminde girin.')
        : ''
    );
    host.setCustomValidity(
      address && (!address.endsWith('.' + root) || /[\s@/:?#]/u.test(address))
        ? t('Use a subdomain such as status.', 'Şu örnekteki gibi bir alt alan adı girin · status.') + root
        : ''
    );
    for (const el of page.querySelectorAll('input,select')) {
      if (!el.checkValidity()) {
        show(false, false);
        el.closest('details')?.setAttribute('open', '');
        el.reportValidity();
        return false;
      }
    }
    return true;
  }

  const domain = fields.domain;
  const host = fields.host;
  let suggestion = '';
  function suggest() {
    const value = domain.value.trim().toLowerCase();
    if (host.value && host.value !== suggestion) return;
    suggestion = value && !/[\s@/:?#]/u.test(value) && value.length < 232 ? 'status.' + value : '';
    host.value = suggestion;
  }
  domain.addEventListener('input', suggest);
  const clear = (event) => {
    host.setCustomValidity('');
    domain.setCustomValidity('');
    const marked = form.querySelector('[aria-invalid=true]');
    if (marked && marked !== event.target) return;
    if (marked) {
      marked.removeAttribute('aria-invalid');
      const hints = marked.getAttribute('aria-describedby')?.split(' ')
        .filter((id) => id !== 'application-error' && id !== 'connection-error');
      if (hints?.length) marked.setAttribute('aria-describedby', hints.join(' '));
      else marked.removeAttribute('aria-describedby');
    }
    const error = document.getElementById('application-error');
    if (error) error.hidden = true;
  };
  form.addEventListener('change', (event) => {
    if (event.target.matches('[name=primary],[name=plan],[data-option] input,.remove-service input')) update();
  });
  form.addEventListener('input', clear);
  previous.addEventListener('click', () => show(false));
  next.querySelector('button').addEventListener('click', () => {
    if (validatePage()) show(true);
  });
  add.addEventListener('click', (event) => {
    event.preventDefault();
    newRow();
  });
  form.addEventListener('submit', (event) => {
    const action = event.submitter?.value;
    if (action === 'translate') return;
    if (!validatePage()) return event.preventDefault();
    if (services.hidden) {
      event.preventDefault();
      show(true);
      return;
    }
    if (action === 'import') {
      const file = fields.manifest;
      if (!file.files.length) {
        event.preventDefault();
        file.required = true;
        file.reportValidity();
        file.required = false;
      }
      return;
    }
    if (!form.reportValidity()) event.preventDefault();
  });

  update();
  show(fields.panel.value === 'services', false);
  previous.hidden = false;
  next.hidden = false;
  form.noValidate = true;
})();
