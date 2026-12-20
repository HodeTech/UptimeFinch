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
    const limits = inputs.map(input => input.dataset.caps.split(',').map(Number));

    function estimate() {
      const valid = inputs.every(input => input.validity.valid && Number.isSafeInteger(input.valueAsNumber));
      const match = tiers.findIndex((_, i) =>
        inputs.every((input, j) => input.valueAsNumber <= limits[j][i]));
      const index = valid ? (match < 0 ? tiers.length : match) : tiers.length + 1;
      choices.forEach((item,i) => { item.hidden = index !== i; });
      reason.hidden = !valid || index === 0;
      if (!reason.hidden) {
        const lower = tiers[index - 1].dataset.planName;
        const exceeded = inputs.filter((input, j) => input.valueAsNumber > limits[j][index - 1]);
        const labels = exceeded.map(input => input.dataset.label).join(', ');
        reason.textContent = t(`Above the ${lower} limit · ${labels}`, `${lower} sınırını aşan değerler · ${labels}`);
      }
      link.hidden = !valid;
      if (valid) {
        const tier = tiers[index];
        link.href = tier ? tier.querySelector('a').href : link.dataset.custom;
        link.textContent = tier ? (link.hasAttribute('data-journey') ? t('Apply for a trial', 'Denemeye başvur') : t('Preview setup', 'Kurulumu incele')) : t('Request a quote', 'Teklif iste');
      }
    }

    form.addEventListener('input', estimate);
    form.addEventListener('reset', () => requestAnimationFrame(estimate));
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
      count.textContent = total
        ? t(`${total} question${total===1?'':'s'}`, `${total} soru`)
        : t('No matching questions. Try another term or topic.', 'Eşleşen soru yok. Farklı bir kelime veya konu deneyin.');
    }
    const choose = switcher(container.querySelector('.pills'), index => { category = index; filter(); });
    search.addEventListener('input', filter);
    clear.addEventListener('click', () => { search.value = ''; choose(0); search.focus(); });
  }

  function compose(form) {
    const subject = form.querySelector('#subject');
    const plan = form.querySelector('#plan');
    const message = form.querySelector('#message');
    const result = form.querySelector('#mail-result');
    const manual = form.querySelector('#manual');
    const address = document.querySelector('.recipient a').textContent;
    const requested = new URLSearchParams(location.search).get('plan');
    if (requested && [...plan.options].some(option => option.value === requested)) {
      plan.value = requested;
      subject.value = 'plans';
    }

    function update() {
      message.setCustomValidity(message.value.trim() ? '' : t('Please write a message.', 'Lütfen bir mesaj yazın.'));
      result.textContent = '';
      manual.hidden = true;
      manual.value = '';
      for (const link of document.querySelectorAll('.options a')) {
        const next = new URL(link.href);
        next.search = plan.value ? '?plan=' + plan.value : '';
        link.href = next.href;
      }
    }
    form.addEventListener('input', update);
    update();

    function draft() {
      const title = ['UptimeFinch', subject.selectedOptions[0].textContent];
      if (plan.value) title.push(plan.selectedOptions[0].textContent);
      const headline = title.join(' · ');
      const body = message.value.trim().replaceAll('\n','\r\n').toWellFormed();
      return {
        text: [headline, body].join('\n\n'),
        url: `mailto:${address}?subject=${encodeURIComponent(headline)}&body=${encodeURIComponent(body)}`,
      };
    }
    function showManual(text) {
      manual.hidden = false;
      manual.value = text;
      manual.focus();
      manual.select();
      result.textContent = t('Copy the draft below into an email to ', 'Aşağıdaki taslağı kopyalayıp bu adrese gönderin · ') + address;
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const {url, text} = draft();
      if (url.length > 1900) return showManual(text);
      result.textContent = t('If your email app didn’t open, copy the message and send it to ', 'E-posta uygulamanız açılmadıysa mesajı kopyalayıp bu adrese gönderin · ') + address;
      location.href = url;
    });
    form.querySelector('#copy-message').addEventListener('click', async () => {
      if (!form.reportValidity()) return;
      const {text} = draft();
      try {
        await navigator.clipboard.writeText(text);
        result.textContent = t('Message copied. Send it to ', 'Mesaj kopyalandı. Alıcı adresi · ') + address;
      } catch {
        showManual(text);
      }
    });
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
  if (contact) compose(contact);
})();
