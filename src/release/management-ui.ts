import type { Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { url, t, day } from './core.ts';

export function destinationRow(c: Context, path: string, name: string, description: string, action: string) {
  return `<li><a class="work-link" href="${esc(url(c, path))}">
    <span><strong>${esc(name)}</strong><small>${esc(description)}</small></span>
    <span class="work-action">${esc(action)} <span aria-hidden="true">→</span></span>
  </a></li>`;
}

export function views(c: Context, label: string, items: [string, string, boolean][]) {
  return `<nav class="work-views" aria-label="${esc(label)}">${items
    .map(
      ([target, title, selected]) =>
        `<a href="${esc(url(c, target))}"${selected ? ' aria-current="page"' : ''}>${esc(title)}</a>`
    )
    .join('')}</nav>`;
}

export function meter(label: string, used: number, limit: number, note = '') {
  return `<div class="work-meter"><div><span>${esc(label)}</span><strong>${used} / ${limit}</strong></div>
    <progress aria-label="${esc(label)}" max="${limit}" value="${Math.min(used, limit)}"></progress>
    ${note ? '<small>' + esc(note) + '</small>' : ''}</div>`;
}

// Show a short local deadline in the summary. Precise timestamps are available in the term details.
export const zones = ['Europe/Istanbul', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'UTC'];
export function preserveZone(c: Context, target: string) {
  return c.req.query('zone') ? target + (target.includes('?') ? '&' : '?') + 'zone=' + termZone(c) : target;
}
export function termZone(c: Context) {
  const zone = c.req.query('zone') ?? c.get('displayZone') ?? '';
  return zones.includes(zone) ? zone : 'Europe/Istanbul';
}
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatted(c: Context, at: number, zone: string, timeStyle: 'short' | 'long') {
  const locale = t(c)('en-GB', 'tr-TR');
  const selected = zones.includes(zone) ? zone : 'UTC';
  const key = locale + selected + timeStyle;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle, timeZone: selected });
    formatters.set(key, formatter);
  }
  return formatter.format(at);
}
export function localDeadline(c: Context, at: number, zone: string) {
  return formatted(c, at, zone, 'short');
}
export function instant(c: Context, at: number, zone: string) {
  const iso = new Date(at).toISOString();
  const local = formatted(c, at, zone, 'long');
  return `<time datetime="${iso}">${esc(local)} · ${esc(zone)}</time> <small class="utc-reference">${iso} · UTC</small>`;
}
export function remaining(c: Context, until: number, now: number) {
  const tr = t(c),
    delta = until - now;
  if (delta <= 0) return tr('Expired', 'Süresi doldu');
  const days = Math.floor(delta / day);
  const hours = Math.floor((delta % day) / 3600000);
  if (days >= 1) {
    const date = days + tr(days === 1 ? ' day' : ' days', ' gün');
    const remainder = hours ? ' ' + hours + tr(hours === 1 ? ' hour' : ' hours', ' saat') : '';
    return date + remainder + tr(' left', ' kaldı');
  }
  return hours
    ? hours + tr(hours === 1 ? ' hour left' : ' hours left', ' saat kaldı')
    : tr('Less than an hour left', 'Bir saatten az kaldı');
}
