'use strict';
(() => {
  const picker = document.querySelector('[data-file-picker]');
  if (!picker || !window.TextDecoder || !window.File?.prototype.arrayBuffer) return;
  const tr = document.documentElement.lang === 'tr';
  const choose = picker.querySelector('button');
  const file = picker.querySelector('input');
  choose.addEventListener('click', () => file.click());
  const status = picker.querySelector('[role=status]');
  const form = file.form;
  const text = form.querySelector('textarea[name=history]');
  const submit = form.querySelector('button[value=stage]');
  const sync = () => {
    choose.disabled = !!text.value;
    status.textContent = text.value
      ? tr
        ? 'Başka dosya seçmek için önce metni temizleyin.'
        : 'Clear the text before choosing another file.'
      : tr
        ? 'En fazla 48 KiB. Seçim yalnızca metni doldurur.'
        : 'Up to 48 KiB. Selecting a file only fills the text field.';
  };
  picker.hidden = false;
  text.addEventListener('input', sync);
  sync();
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected || text.value) return;
    if (selected.size > 49152) {
      status.textContent = tr ? 'Dosya 48 KiB sınırını aşıyor.' : 'File exceeds 48 KiB.';
      return;
    }
    choose.disabled = text.readOnly = submit.disabled = true;
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer());
      JSON.parse(value);
      text.value = value;
      sync();
      status.textContent = tr
        ? 'Dosya okundu. Önizlemeden önce metni kontrol edin.'
        : 'File loaded. Check the text before previewing.';
      text.focus();
    } catch {
      choose.disabled = false;
      status.textContent = tr ? 'UTF-8 biçiminde geçerli bir JSON dosyası seçin.' : 'Choose a valid UTF-8 JSON file.';
    } finally {
      text.readOnly = submit.disabled = false;
    }
  });
})();
