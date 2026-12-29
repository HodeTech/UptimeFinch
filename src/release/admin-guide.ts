import type { Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { adminTopics, type GuideTopic } from './admin-guide-content.ts';
import { account, lang, link, page, portalRoutes, t, url, type Store } from './core.ts';

type Locale = 'en' | 'tr';
const normalize = (text: string, locale: Locale) =>
  text.toLocaleLowerCase(locale).normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

function index(locale: Locale) {
  const topics = adminTopics((en, tr) => locale === 'tr' ? tr : en);
  return new Map(topics.map(topic => [topic.path, {
    ...topic,
    key: topic.path.slice(1) || 'overview',
    text: normalize([topic.title, topic.intro, ...topic.steps.flat()].join(' '), locale),
  }]));
}
const guides = { en: index('en'), tr: index('tr') };

function article(c: Context, topic: GuideTopic, label: string, words: string[]) {
  const tr = t(c);
  const shortcuts: string[] = [];
  const steps = topic.steps.map(([title, text], i) => {
    const id = 'step-' + (i + 1);
    if (words.length) {
      const copy = normalize(title + ' ' + text, lang(c));
      if (words.every(word => copy.includes(word))) shortcuts.push(`<li><a href="#${id}">${esc(title)}</a></li>`);
    }
    return `<li id="${id}"><h3>${esc(title)}</h3><p>${esc(text)}</p></li>`;
  }).join('');
  const jumps = shortcuts.length
    ? `<h3>${tr('Matching steps', 'Eşleşen adımlar')}</h3><ul>${shortcuts.join('')}</ul>`
    : '';
  return `<article class="chapter work-panel" id="topic">
    <span class="eyebrow">${esc(label)}</span>
    <h2>${esc(topic.title)}</h2><p>${esc(topic.intro)}</p>
    ${link(c, topic.path, tr('Open ', '') + label + tr('', ' ekranını aç'), true)}
    ${jumps}<ol class="guide-steps">${steps}</ol>
    <div class="doc-links">${link(c, '/help', tr('All topics', 'Tüm konular'))}</div>
  </article>`;
}

export function adminGuide(c: Context, store: Store) {
  const user = account(c, store, 'admin');
  const tr = t(c);
  const locale = lang(c);
  const q = Array.from(c.req.query('q')?.trim() ?? '').slice(0, 80).join('');
  const words = normalize(q, locale).split(/\s+/u).filter(Boolean);
  const requested = c.req.query('topic');
  // Resolve visible sections before matching text or constructing any link.
  const matches = portalRoutes(c, user).flatMap(({ path, label }) => {
    const topic = guides[locale].get(path);
    if (!topic || (q && !words.length)) return [];
    const title = normalize(label + ' ' + topic.title, locale);
    if (!words.every(word => title.includes(word) || topic.text.includes(word))) return [];
    return [{ topic, label, rank: Number(words.every(word => title.includes(word))) }];
  });
  if (q) matches.sort((a, b) => b.rank - a.rank);
  const current = matches.find(({ topic }) => topic.key === requested) ?? matches[0];
  const topics = tr('Guide topics', 'Rehber konuları');
  const links = matches.map(({ topic, label }) => {
    const params = new URLSearchParams({ topic: topic.key });
    if (q) params.set('q', q);
    return `<a href="${esc(url(c, '/help?' + params))}#topic"${topic === current?.topic ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  }).join('');
  const nav = `<nav aria-label="${topics}">${links}</nav>`;
  const search = `<form method="get" action="/help" role="search">
    <input type="hidden" name="lang" value="${locale}">
    <label>${tr('Search guide', 'Rehberde ara')}
    <input type="search" name="q" maxlength="80" value="${esc(q)}" placeholder="${tr('Enter a task', 'İşlem adı girin')}"></label>
    <button>${tr('Search', 'Ara')}</button></form>`;
  const summary = q ? `<p role="status">${tr('Matching topics', 'Eşleşen konu')} · ${matches.length}</p>` +
    link(c, '/help', tr('Clear search', 'Aramayı temizle')) : '';
  const aside = `<aside>${search}${summary}${links ? '<details><summary>' + topics + ' · ' + matches.length + '</summary>' + nav + '</details>' + nav : ''}</aside>`;
  const content = current ? article(c, current.topic, current.label, words)
    : `<p>${tr('No matching topics. Try a shorter search or clear the filter.', 'Konu bulunamadı. Daha kısa bir ifade deneyin veya aramayı temizleyin.')}</p>`;
  const intro = tr(
    'Only topics for your current menus appear here. Your assigned scope and the record status determine which actions are available.',
    'Burada yalnızca menülerinizle ilgili konular görünür. Yapabileceğiniz işlemler görev kapsamınıza ve kaydın durumuna bağlıdır.'
  );
  const other = tr('tr', 'en');
  const alternate = '/help?lang=' + other + (current ? '&topic=' + current.topic.key : '');
  const language = `<a lang="${other}" hreflang="${other}" href="${esc(alternate)}">${tr('Türkçe', 'English')}</a>`;
  return c.html(page(c, 'admin', tr('Admin guide', 'Admin rehberi'),
    `<p class="lead">${intro}</p><div class="manual">${aside}<div>${content}</div></div>`, user, false, language));
}
