'use strict';

(() => {
  const turkish = document.documentElement.lang === 'tr';
  const t = (en, tr) => turkish ? tr : en;

  function switcher(group, onChange) {
    const buttons = group.querySelectorAll('button');
    function select(index) {
      buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(index === i)));
      onChange(index);
    }
    buttons.forEach((btn, index) => btn.addEventListener('click', () => select(index)));
    select(0);
    return select;
  }

  function finder(form) {
    const inputs = [...form.querySelectorAll('input')];
    const tiers = [...document.querySelectorAll('.tier')];
    const choices = form.querySelectorAll('.suggestion p');
    const link = form.querySelector('.suggestion a');
    const reason = form.querySelector('.reason');
    const signin = form.querySelector('.invited');
    const limits = inputs.map(input => input.dataset.caps.split(',').map(Number));

    // Only non-sensitive capacity choices travel between translations, in the fragment.
    const languages = [...document.querySelectorAll('.language a')];
    let saved = location.hash.startsWith('#finder=') ? location.hash.slice(8).split('.') : [];
    // Links saved before the monitoring fields were added.
    if (signin && saved.length === 3) saved.push('0','0');
    if (!signin && saved.length === 8) saved = [saved[0],saved[1],saved[4],saved[6],saved[7]];
    if (saved.length===inputs.length && saved.every(v=>/^\d{1,16}$/u.test(v) && Number.isSafeInteger(Number(v)))) {
      inputs.forEach((input,i)=>{input.value=saved[i];});
      form.closest('#finder').scrollIntoView();
    }
    function estimate() {
      let valid = true;
      for (const input of inputs) {
        const invalid = !input.validity.valid || !Number.isSafeInteger(input.valueAsNumber);
        if (invalid) {
          valid = false;
          input.setAttribute('aria-invalid','true');
          input.setAttribute('aria-describedby','estimate-error');
        } else {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        }
      }
      const changed = inputs.some(input=>input.value!==input.defaultValue);
      for (const language of languages) {
        language.hash = valid && changed ? 'finder='+inputs.map(input=>input.valueAsNumber).join('.') : '';
      }
      const match = tiers.findIndex((_, i) =>
        inputs.every((input, j) => input.valueAsNumber <= limits[j][i]));
      const suggested = match < 0 ? tiers.length : match;
      const index = valid ? suggested : tiers.length + 1;
      choices.forEach((item,i) => { item.hidden = index !== i; });
      reason.hidden = !valid || index === 0;
      if (!reason.hidden) {
        const lower = tiers[index - 1].dataset.planName;
        const exceeded = inputs.filter((input, j) => input.valueAsNumber > limits[j][index - 1]);
        const labels = exceeded.map(input => input.dataset.label).join(', ');
        reason.textContent = t(`Above the ${lower} limit · ${labels}`, `${lower} sınırını aşan değerler · ${labels}`);
      }
      link.hidden = !valid;
      if (signin) {
        signin.hidden = !valid || match < 0;
        if (!signin.hidden) signin.href = tiers[match].querySelector('.invited').href;
      }
      if (valid) {
        const tier = tiers[index];
        link.href = tier ? tier.querySelector('a').href : link.dataset.custom;
        const setup = link.dataset.journey !== undefined ? t('Apply for a trial', 'Denemeye başvur') : link.dataset.action;
        link.textContent = tier ? setup : t('Request a quote', 'Teklif iste');
      }
    }

    function afterEdit() {
      // Retire the imported values on the first change so refresh cannot resurrect them.
      if (location.hash.startsWith('#finder=')) history.replaceState(history.state, '', '#finder');
      estimate();
    }
    form.addEventListener('input', afterEdit);
    form.addEventListener('reset', () => requestAnimationFrame(afterEdit));
    form.addEventListener('submit', event => event.preventDefault());
    window.addEventListener('pageshow', estimate);
    estimate();
  }

  function searchable(container) {
    const search = container.querySelector('input');
    const count = container.querySelector('.count');
    const clear = container.querySelector('.clear');
    const sections = [...container.querySelectorAll('.faq')];
    const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı','i');
    const groups = sections.map(section => [...section.querySelectorAll('details')].map(row =>
      ({ row, content: normalize(row.querySelector('summary').textContent + ' ' + row.querySelector('p').textContent) })));
    let category = 0;

    function filter() {
      const terms = normalize(search.value.trim()).split(/\s+/);
      let total = 0;
      groups.forEach((group, i) => {
        let visible = false;
        for (const {row, content} of group) {
          row.hidden = (category !== 0 && category !== i + 1) || !terms.every(term => content.includes(term));
          if (!row.hidden) {
            total++;
            visible = true;
          }
        }
        sections[i].hidden = !visible;
      });
      clear.hidden = !category && !search.value;
      const noun = total === 1 ? 'question' : 'questions';
      count.textContent = total
        ? t(`${total} ${noun}`, `${total} soru`)
        : t('No matching questions. Try another term or topic.', 'Eşleşen soru yok. Farklı bir kelime veya konu deneyin.');
    }
    const choose = switcher(container.querySelector('.pills'), index => { category = index; filter(); });
    function showQuestion() {
      const target = document.getElementById(location.hash.slice(1));
      const match = target?.matches('.answers details') && container.contains(target);
      for (const language of document.querySelectorAll('.language a')) language.hash = match ? target.id : '';
      if (!match) return;
      if (target.hidden) { search.value = ''; choose(0); }
      target.open = true;
      target.scrollIntoView();
    }
    window.addEventListener('hashchange', showQuestion);
    showQuestion();
    search.addEventListener('input', filter);
    clear.addEventListener('click', () => { search.value = ''; choose(0); search.focus(); });
  }

  const stories = document.querySelector('.stories');
  if (stories) {
    const cards = stories.querySelectorAll('article');
    switcher(stories.querySelector('.pills'), index => {
      cards.forEach((card, i) => { card.hidden = i !== index; });
    });
  }
  const form = document.querySelector('#estimate');
  if (form) finder(form);
  const questions = document.querySelector('.answers');
  if (questions) searchable(questions);
  const contact = document.querySelector('#compose');
  if (contact) {
    const params = new URLSearchParams(location.search);
    const requested = params.get('plan');
    const select = contact.querySelector('#plan');
    if (requested && select.options && [...select.options].some(option => option.value === requested)) {
      select.value = requested;
      contact.querySelector('#subject').value = 'plans';
    }
    const topic = contact.querySelector('#subject');
    if ([...topic.options].some(option => option.value === params.get('topic'))) topic.value = params.get('topic');
    const preserveChoices = () => {
      document.querySelectorAll('.language a').forEach(link => {
        const url = new URL(link.href);
        url.search = new URLSearchParams({plan: select.value, topic: topic.value});
        link.href = url.href;
      });
    };
    contact.addEventListener('change', preserveChoices);
    preserveChoices();
  }
  document.documentElement.classList.add('pages-ready');
})();
