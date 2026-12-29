function dailyHistory(demo, track) {
  const input = track.querySelector('input');
  const days = [...track.querySelectorAll('i')];
  const tip = track.querySelector('.tip');
  const compact = matchMedia('(max-width: 42rem)');
  const date = new Intl.DateTimeFormat(root.lang, { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' });
  const today = Date.parse(demo.dataset.day);

  function inspect(visible) {
    const i = input.valueAsNumber;
    const cell = days[i];
    const status = ['slow', 'unknown'].find(name => cell.classList.contains(name)) ?? 'ok';
    const label = date.format(today - (days.length - 1 - i) * 86400000);
    tip.textContent = `${label} · ${demo.dataset[status]}`;
    input.setAttribute('aria-valuetext', tip.textContent);
    track.classList.toggle('inspect', visible);
    if (!visible) return;
    track.querySelector('.selected')?.classList.remove('selected');
    cell.classList.add('selected');
    const position = (i - Number(input.min)) / (days.length - 1 - Number(input.min));
    if (position < .3) tip.dataset.align = 'start';
    else if (position > .7) tip.dataset.align = 'end';
    else tip.dataset.align = 'center';
  }

  function adjustRange() {
    input.min = compact.matches ? '60' : '0';
    inspect(document.activeElement === input);
  }
  compact.addEventListener('change', adjustRange);
  adjustRange();
  input.addEventListener('input', () => inspect(true));
  input.addEventListener('focus', () => inspect(true));
  input.addEventListener('blur', () => inspect(false));
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') inspect(false);
  });
  function point(event) {
    const rect = track.getBoundingClientRect();
    const start = Number(input.min);
    const position = (event.clientX - rect.left) / rect.width;
    input.value = String(start + Math.floor(position * (days.length - start)));
    inspect(true);
  }
  input.addEventListener('pointermove', point);
  input.addEventListener('pointerup', point);
  input.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && document.activeElement !== input) inspect(false);
  });
  return adjustRange;
}

function enableScenarios(demo) {
  const reports = demo.querySelectorAll('.report');
  const buttons = demo.querySelectorAll('.scenarios button');
  const uploads = demo.querySelector('[data-service="2"]');
  const label = uploads.querySelector('.state');
  const histories = [...demo.querySelectorAll('.history')].map(track => dailyHistory(demo, track));

  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      buttons.forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
      reports.forEach((report, i) => { report.hidden = i !== index; });
      const {state, worst} = reports[index].dataset;
      label.dataset.state = state;
      label.textContent = demo.dataset[state];
      uploads.querySelector('i:last-child').className = worst;
      histories.forEach(reset => reset());
      if (demo.getBoundingClientRect().top < 0) demo.scrollIntoView({ block: 'start' });
    });
  });
}

function enablePreview(demo) {
  const dialog = demo.querySelector('dialog');
  const updates = dialog.querySelectorAll('.email-preview p');
  const choices = [...dialog.querySelectorAll('input')];
  demo.querySelector('.follow').addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('change', () => {
    updates[0].hidden = choices.some(choice => choice.checked);
    choices.forEach((choice, i) => { updates[i+1].hidden = !choice.checked; });
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

const demo = document.querySelector('.demo');
if (demo) {
  enableScenarios(demo);
  enablePreview(demo);
  document.documentElement.classList.add('preview-ready');
}
