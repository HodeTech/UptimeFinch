import type { Context } from 'hono';
import { t } from '../core.ts';
import { artwork } from '../../web/artwork.mjs';
import { designs, type Design } from './design.ts';

export function designName(c: Context, key: Design) {
  const tr = t(c);
  return {
    layers: tr('Layers', 'Katmanlar'),
    comic: tr('Is it just me?', 'Sadece bende mi?'),
    desktop: tr('Desktop 95', 'Masaüstü 95'),
    xray: tr('X-ray', 'Röntgen'),
  }[key];
}

export function designPicker(c: Context, current: string) {
  const tr = t(c);
  const description = {
    layers: tr('Translucent layers and soft edges', 'Saydam katmanlar ve yumuşak hatlar'),
    comic: tr('Speech bubbles and bold outlines', 'Konuşma balonu ve kalın çizgiler'),
    desktop: tr('Pixel landscape and classic windows', 'Piksel manzara ve klasik pencereler'),
    xray: tr('Technical drawings and sharp lines', 'Teknik çizimler ve keskin hatlar'),
  };
  const choices = designs.map(key => `<label class="design-choice">
    <span class="design-art ${key}" aria-hidden="true">${artwork[key]}</span>
    <span><input type="radio" name="design" value="${key}" required${key === current ? ' checked' : ''}>
    <strong>${designName(c, key)}</strong></span><small>${description[key]}</small>
  </label>`);
  return `<fieldset class="design-picker"><legend>${tr('Status page theme', 'Durum sayfası teması')}</legend>
    <p>${tr('Choose a layout, then preview it with your services before applying.', 'Bir tasarım seçin. Uygulamadan önce kendi hizmetlerinizle önizleyin.')}</p>
    <div>${choices.join('')}</div></fieldset>`;
}
