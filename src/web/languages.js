'use strict';

// Keep edits in the DOM when a language is temporarily unchecked. Only selected fields post.
(() => {
  const form = document.querySelector('#language-editor');
  const primary = form.elements.primary;
  const switches = [...form.querySelectorAll('.language-set input')];
  const groups = [...form.querySelectorAll('[data-service-language]')];
  const tr = document.documentElement.lang === 'tr';
  function sync() {
    const previous = primary.value;
    const selected = switches.filter((input) => input.checked);
    const options = selected.map((input) => {
      const name = input.closest('label').querySelector('span');
      const option = new Option(name.textContent, name.lang);
      option.lang = name.lang;
      return option;
    });
    const retained = options.some((option) => option.value === previous);
    if (!retained && options.length !== 1) options.unshift(new Option(tr ? 'Dil seçin' : 'Choose a language', ''));
    primary.replaceChildren(...options);
    if (retained) primary.value = previous;
    if (primary.value) primary.removeAttribute('aria-invalid');
    switches[0].setCustomValidity(selected.length ? '' : tr ? 'En az bir dil seçin.' : 'Choose at least one language.');
    for (const group of groups) {
      group.hidden = group.disabled = !selected.some((input) => input.name === 'show_' + group.dataset.serviceLanguage);
    }
  }
  for (const input of switches) input.addEventListener('change', sync);
  primary.required = true;
  sync();
  form.querySelector('[value=options]').hidden = true;
})();
