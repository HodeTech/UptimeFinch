'use strict';

const root = document.documentElement;
const tr = root.lang === 'tr';
const nav = document.querySelector('#nav');
const menu = document.querySelector('.menu-toggle');
const language = document.querySelector('.language');

function closeMenu() {
  nav.classList.remove('pop');
  menu.setAttribute('aria-expanded', 'false');
}

menu.addEventListener('click', () => {
  if (nav.classList.contains('pop')) return closeMenu();
  nav.classList.add('pop');
  menu.setAttribute('aria-expanded', 'true');
  nav.querySelector('a').focus({ preventScroll: true });
});

document.addEventListener('click', event => {
  if (!language.contains(event.target)) language.open = false;
  if (!menu.contains(event.target)) closeMenu();
});
document.addEventListener('focusin', event => {
  if (!language.contains(event.target)) language.open = false;
  if (!menu.contains(event.target) && !nav.contains(event.target)) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (language.open) {
    language.open = false;
    language.querySelector('summary').focus();
  }
  if (nav.classList.contains('pop')) {
    closeMenu();
    menu.focus();
  }
});
matchMedia('(max-width: 50rem)').addEventListener('change', closeMenu);

const steps = document.querySelectorAll('.steps details');
const notes = document.querySelectorAll('.note');
steps.forEach((step, index) => {
  step.addEventListener('toggle', () => {
    if (!step.open) return;
    notes.forEach((note, i) => { note.hidden = i !== index; });
  });
});

document.querySelectorAll('[data-copy]').forEach(button => {
  const message = button.closest('section').querySelector('.feedback');
  let timeout;
  button.addEventListener('click', async () => {
    const value = button.dataset.copy;
    try {
      await navigator.clipboard.writeText(value);
      message.textContent = tr ? `${value} kopyalandı` : `Copied ${value}`;
    } catch {
      message.textContent = tr ? `Elle kopyalayın · ${value}` : `Copy manually · ${value}`;
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => { message.textContent = ''; }, 4000);
  });
});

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
    const status = cell.classList.contains('slow') ? 'slow' : cell.classList.contains('unknown') ? 'unknown' : 'ok';
    const label = date.format(today - (days.length - 1 - i) * 86400000);
    tip.textContent = `${label} · ${demo.dataset[status]}`;
    input.setAttribute('aria-valuetext', tip.textContent);
    track.classList.toggle('inspect', visible);
    if (!visible) return;
    track.querySelector('.selected')?.classList.remove('selected');
    cell.classList.add('selected');
    const left = cell.offsetLeft + (cell.offsetWidth - tip.offsetWidth) / 2;
    tip.style.left = `${Math.max(0, Math.min(left, track.clientWidth - tip.offsetWidth))}px`;
  }

  function adjustRange() {
    input.min = compact.matches ? '60' : '0';
    inspect(false);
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
  if (demo.classList.contains('manual-demo')) {
    const reports = demo.querySelectorAll('.report');
    const buttons = demo.querySelectorAll('.scenarios button');
    const state = demo.querySelectorAll('.state')[2];
    const today = demo.querySelector('.days li:last-child');
    const label = today.querySelector('time span');
    buttons.forEach((button,index)=>button.addEventListener('click',()=>{
      reports.forEach((report,i)=>{report.hidden = index!==i});
      buttons.forEach((item,i)=>item.setAttribute('aria-pressed',String(i===index)));
      const report = reports[index];
      state.textContent = report.dataset.label;
      state.dataset.kind = report.dataset.kind;
      // The incident takes precedence over a same-day resolution.
      const mark = reports[index === 0 ? 0 : 1];
      today.dataset.kind = mark.dataset.kind;
      label.textContent = mark.dataset.label;
      today.title = today.textContent;
      if (demo.getBoundingClientRect().top < 0) demo.scrollIntoView({block:'start'});
    }));
  } else {
    enableScenarios(demo);
    enablePreview(demo);
  }
}
root.classList.add('ready');
