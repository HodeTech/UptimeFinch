'use strict';

// Leave every destination visible when scripts are unavailable.
(() => {
  const toggle = document.querySelector('.section-menu');
  const nav = document.getElementById('portal-nav');
  if (!toggle || !nav) return;
  const narrow = matchMedia('(max-width:68rem)');
  const setOpen = (open) => toggle.setAttribute('aria-expanded', String(open));
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  function closeOnEscape(event) {
    if (event.key !== 'Escape' || !narrow.matches) return;
    setOpen(false);
    toggle.focus();
  }
  nav.addEventListener('keydown', closeOnEscape);
  toggle.addEventListener('keydown', closeOnEscape);
  function closeOutside(event) {
    if (narrow.matches && !nav.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
  }
  document.addEventListener('click', closeOutside);
  document.addEventListener('focusin', closeOutside);
  narrow.addEventListener('change', () => setOpen(nav.contains(document.activeElement)));
  setOpen(nav.contains(document.activeElement));
  toggle.hidden = false;
})();
