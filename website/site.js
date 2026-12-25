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
  if (!menu.contains(event.target) && (!nav.contains(event.target) || event.target.closest('a'))) closeMenu();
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
matchMedia('(max-width: 56rem)').addEventListener('change', closeMenu);

const steps = document.querySelectorAll('.tour .steps details');
const notes = document.querySelectorAll('.note');
steps.forEach((step, index) => {
  if (notes[index]) notes[index].hidden = !step.open;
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
root.classList.add('ready');
