'use strict';
(() => {
  const tr = document.documentElement.lang === 'tr';
  const text = (en, turkish) => (tr ? turkish : en);
  const copy = document.querySelector('.team-space [data-copy]');
  if (copy && navigator.clipboard?.writeText) {
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      const status = copy.parentElement.querySelector('[role=status]');
      try {
        await navigator.clipboard.writeText(copy.previousElementSibling.textContent);
        status.textContent = text('Copied.', 'Kopyalandı.');
      } catch {
        status.textContent = text('Select and copy the code above.', 'Yukarıdaki kodu seçip kopyalayın.');
      }
    });
  }

  const search = document.querySelector('.team-search');
  if (search) {
    const people = [...document.querySelectorAll('.team-person')];
    const field = search.querySelector('input');
    search.hidden = people.length < 2;
    const filter = () => {
      const query = field.value.trim().toLowerCase();
      for (const row of people)
        row.hidden = !row.querySelector('.team-identity strong').textContent.toLowerCase().includes(query);
      const count = people.filter((row) => !row.hidden).length;
      document.querySelector('[data-members]').textContent = String(count);
      document.querySelector('.team-empty').hidden = count > 0;
    };
    field.addEventListener('input', filter);
    filter();
  }

  const scope = document.querySelector('.team-editor [name=page]');
  if (scope) {
    const form = scope.form;
    const sync = () => {
      form.querySelector('[data-review-scope]').textContent = scope.selectedOptions[0].textContent;
      const assigned = new Set(scope.selectedOptions[0].dataset.held.split(' '));
      const inherited = new Set(scope.options[0].dataset.held.split(' '));
      const platform = form.querySelector('[data-platform-only]');
      platform.hidden = !!scope.value;
      for (const box of form.querySelectorAll('.role-set input')) {
        const note = box.closest('label').querySelector('[data-role-state]');
        const held = assigned.has(box.value);
        box.disabled = held || (platform.hidden && platform.contains(box));
        if (box.disabled) box.checked = false;
        note.hidden = !held && !(scope.value && inherited.has(box.value));
        note.textContent = held
          ? text('Already assigned', 'Zaten atanmış')
          : text('Also assigned on the platform', 'Platformda da atanmış');
      }
      const full = !form.querySelector('.role-set input:enabled');
      form.querySelector('[data-complete]').hidden = !full;
      form.querySelector('button[value=invite]').disabled = full;
    };
    scope.addEventListener('change', sync);
    sync();
  }
  for (const form of document.querySelectorAll('#team-invite,.role-removal form')) {
    const boxes = [...form.querySelectorAll('input[type=checkbox][name=role]')];
    form.addEventListener('change', () => boxes.forEach((input) => input.setCustomValidity('')));
    form.addEventListener('submit', (event) => {
      if (event.submitter?.value === 'scope') return;
      if (boxes.some((box) => box.checked && !box.disabled)) return;
      event.preventDefault();
      const first = boxes.find((box) => !box.disabled);
      if (first) {
        first.setCustomValidity(text('Choose at least one role.', 'En az bir rol seçin.'));
        first.reportValidity();
      }
    });
  }
})();
