import type { Context, Hono } from 'hono';
import { AppError } from '../../lib/errors.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  input,
  lang,
  link,
  minute,
  page,
  t,
  url,
  type Actor,
  type Store,
} from '../core.ts';
import { frontPage } from '../publication.ts';
import { colors, languages, renderSnapshot, statusStyles, type Snapshot } from '../public.ts';
import { projection } from '../reader-data/projection.ts';
import { publicLabels } from './locale-data.ts';
import {
  affectedHosts,
  siblingTheme,
  applyTheme,
  brandScope,
  draftTheme,
  loadAsset,
  orderServices,
  savePreview,
  type Scope,
} from './model.ts';
import { defaultDesign } from './design.ts';
import { designName, designPicker } from './picker.ts';
import { decodeLogo, readLogoForm } from './codec.ts';

type Theme = Scope['v'];
const target = (scope: Scope, token = '') =>
  '?id=' + encodeURIComponent(scope.r.id) + (token ? '&preview=' + encodeURIComponent(token) : '');
const meta = (scope: Scope) => hidden('id', scope.r.id) + hidden('base', scope.base);
const checked = (b: boolean) => (b ? ' checked' : '');
function copy(c: Context) {
  const tr = t(c);
  return {
    colors: {
      forest: tr('Forest', 'Orman'),
      ocean: tr('Ocean', 'Okyanus'),
      plum: tr('Plum', 'Mürdüm'),
      graphite: tr('Graphite', 'Grafit'),
    },
    page: tr('Only this page', 'Yalnızca bu sayfa'),
    shared: tr('Shared across the platform', 'Platform genelinde ortak'),
    inherit: tr('Use the shared theme', 'Ortak temayı kullan'),
    heading: tr('Page appearance', 'Sayfa görünümü'),
  };
}

function edit(c: Context, scope: Scope, user: Actor, f?: URLSearchParams) {
  const { v, s, sharedTheme, local, shared } = scope;
  const tr = t(c),
    words = copy(c);
  const value = (key: string, live = '') => f?.get(key) ?? live;
  const option = (mode: Theme['mode']) =>
    `<option value="${mode}"${value('mode', v.mode) === mode ? ' selected' : ''}>${words[mode]}</option>`;
  const fontColor = (Object.keys(colors) as (keyof typeof colors)[])
    .map(
      (key) =>
        `<option value="${key}"${value('color', v.color) === key ? ' selected' : ''}>${words.colors[key]} · ${colors[key]}</option>`
    )
    .join('');
  const position = `type="number" min="1" max="${scope.active.length}" required`;
  const services = orderServices(scope, v)
    .map(
      ({ publicKey: key, label }, i) =>
        `<div class="brand-service"><strong>${esc(label)}</strong>${input('order_' + key, tr('Position', 'Sıra'), value('order_' + key, String(i + 1)), position)}${input('group_' + key, tr('Group', 'Grup'), value('group_' + key, v.groups[key]), 'maxlength="48"')}</div>`
    )
    .join('');
  const logoLabel = sharedTheme?.asset ? tr('Logo', 'Logo') : tr('No logo', 'Logo yok');
  const hide = f ? f.has('hide') : v.hideBadge;
  const badge =
    s.plan === 'launch'
      ? ''
      : `<label><input type="checkbox" name="hide"${checked(hide)}> ${tr('Hide the UptimeFinch badge', 'UptimeFinch rozetini gizle')}</label>`;
  const clear = v.asset
    ? `<label><input type="checkbox" name="remove"${checked(!!f?.has('remove'))}> ${tr('Remove logo', 'Logoyu kaldır')}</label>`
    : '';
  const old =
    local.length > 1
      ? button(tr('Preview previous page settings', 'Önceki sayfa ayarlarını incele'), 'undo', true)
      : '';
  const oldShared =
    shared.length > 1
      ? button(tr('Preview previous shared theme', 'Önceki ortak temayı incele'), 'undoShared', true)
      : '';
  return `<section><h2>${tr('Identity', 'Kimlik')}</h2>
    <p>${esc(s.host)} · ${words[v.mode]} · v${local[0]?.revision ?? 1}${s.plan === 'launch' ? '' : ' / ' + tr('Shared', 'Ortak') + ' v' + (shared[0]?.revision ?? 1)}</p>
    ${sharedTheme ? `<p>${words.shared} · ${designName(c, sharedTheme.design ?? defaultDesign)} · ${words.colors[sharedTheme.color]} · ${esc(sharedTheme.alt || logoLabel)}</p>` : ''}
    <form enctype="multipart/form-data" action="${esc(url(c, '/brand/upload'))}" method="post">
      ${meta(scope)}${hidden('csrf', user.csrf)}
      ${input('title', tr('Page title', 'Sayfa başlığı'), value('title', s.title), 'required maxlength="64"')}
      <label>${tr('Apply theme, logo, accent and badge to', 'Tema, logo, vurgu rengi ve rozetin kapsamı')}<select name="mode">${s.plan === 'team' ? '' : option('page')}${s.plan === 'launch' ? '' : option('shared')}${s.plan === 'scale' && sharedTheme ? option('inherit') : ''}</select></label>
      ${s.plan === 'launch' ? '' : `<p>${tr('Shared changes affect', 'Ortak değişikliklerden etkilenenler')} · ${scope.affected.map((x) => esc(x.host)).join(', ')}</p>`}
      ${s.plan === 'scale' && sharedTheme ? '<p>' + tr('When using the shared theme, leave the design, accent, logo, description and badge unchanged. Choose a page theme to edit them here.', 'Ortak temayı kullanırken tasarım, vurgu rengi, logo, açıklama ve rozeti değiştirmeyin. Bunları yalnızca bu sayfada düzenlemek için sayfa temasını seçin.') + '</p>' : ''}
      ${designPicker(c, value('design', v.design ?? defaultDesign))}
      <label>${tr('Accent', 'Vurgu rengi')}<select name="color">${fontColor}</select></label>
      <label>${tr('Logo file', 'Logo dosyası')} · PNG / WebP · ≤ 1 MiB · ≤ 2048 × 2048<input type="file" name="logo" accept="image/png,image/webp"></label>
      ${clear}${input('alt', tr('Description · leave blank if the title describes the logo', 'Açıklama · başlık logoyu tanımlıyorsa boş bırakın'), value('alt', v.alt), 'maxlength="120"')}${badge}
      <fieldset><legend>${tr('Services on this page', 'Bu sayfadaki hizmetler')}</legend><p>${tr('Use each position once. Group names are optional and visible in every language.', 'Her sırayı bir kez kullanın. İsteğe bağlı grup adları tüm dillerde görünür.')}</p>${services}</fieldset>
      <p>${tr('Private until you apply. A new preview replaces the last one.', 'Uygulayana kadar gizlidir. Yeni önizleme öncekinin yerini alır.')}</p>
      ${button(tr('Preview changes', 'Değişiklikleri önizle'), 'preview')}</form></section>
      ${old || oldShared ? form(c, '/brand', meta(scope) + old + oldShared, user) : ''}`;
}
function review(c: Context, scope: Scope, user: Actor, token: string, theme: Theme) {
  const { s, v } = scope;
  const tr = t(c),
    words = copy(c),
    query = target(scope, token);
  const compare = (item: Theme) =>
    `<strong>${esc(item.title)}</strong> · ${designName(c, item.design ?? defaultDesign)} · ${words.colors[item.color]} · ${item.hideBadge ? tr('No badge', 'Rozet yok') : tr('With badge', 'Rozetli')} · ${esc(item.alt || (item.asset ? tr('Decorative logo', 'Dekoratif logo') : tr('No logo', 'Logo yok')))}<ol>${orderServices(
      scope,
      item
    )
      .map((x) => '<li>' + esc([item.groups[x.publicKey], x.label].filter(Boolean).join(' · ')) + '</li>')
      .join('')}</ol>`;
  const targets = affectedHosts(scope, theme);
  const unavailable = targets.filter((x) => scope.blocked.includes(x.id));
  const viewLabel = (width: number) => {
    if (!width) return tr('Without logo', 'Logosuz');
    return (width === 320 ? tr('Mobile', 'Telefon') : tr('Desktop', 'Masaüstü')) + ' · ' + width + ' px';
  };
  const views = targets
    .map(
      ({ id, host, settings }) =>
        `<li>${esc(host)}<ul>${(JSON.parse(settings) as Scope['s']).languages
          .map(
            (l) =>
              `<li><strong lang="${l}">${languages[l]}</strong> ${[320, 1360, 0].map((width) => link(c, '/brand/view' + query + '&site=' + encodeURIComponent(id) + '&locale=' + l + '&width=' + width, viewLabel(width))).join(' ')}</li>`
          )
          .join('')}</ul></li>`
    )
    .join('');
  const hosts = targets.map((x) => x.host);
  return `<p>${tr('Private preview · 30 minutes', 'Özel önizleme · 30 dakika')}</p>
    <div class="brand-comparison"><section><h2>${tr('Current', 'Mevcut')}</h2>${compare(v)}</section>
    <section><h2>${tr('Proposed', 'Önerilen')}</h2>
    ${theme.asset ? `<img src="${esc('/brand/asset' + query)}" alt="${esc(theme.alt)}" width="64" height="64">` : ''}
    ${compare(theme)}</section></div>
    <section><h2>${tr('Preview by language and screen size', 'Dile ve ekran boyutuna göre önizle')}</h2>
      <ul class="brand-views">${views}</ul></section>
    <section><h2>${words[theme.mode]}</h2><p>${hosts.map((x) => esc(x)).join(', ')}</p>
    <p>${tr('Title and services change only on', 'Başlık ve hizmetlerin değişeceği tek sayfa')} ${esc(s.host)}</p>
    ${unavailable.length ? `<p role="alert">${tr('Verify these hosts before applying', 'Uygulamadan önce bu adresleri doğrulayın')} · ${unavailable.map((x) => esc(x.host)).join(', ')}</p>` : form(c, '/brand', meta(scope) + hidden('preview', token) + `<label><input type="checkbox" required name="confirm"> ${tr('I reviewed all affected pages', 'Etkilenen tüm sayfaları inceledim')}</label>` + button(tr('Apply appearance', 'Görünümü uygula'), 'apply'), user)}
    ${link(c, '/brand' + target(scope), tr('Return without applying', 'Uygulamadan dön'), true)}</section>`;
}

function preview(c: Context, store: Store, parent: Scope, token: string, proposed: Theme) {
  const site = c.req.query('site') ?? parent.r.id;
  check(
    affectedHosts(parent, proposed).some((x) => x.id === site),
    403
  );
  const scope = site === parent.r.id ? parent : brandScope(store, site, account(c, store, 'management'));
  const { s, r, binding } = scope;
  const theme = site === parent.r.id ? proposed : siblingTheme(scope.v, proposed, s.color);
  const locale = c.req.query('locale');
  const requestedWidth = c.req.query('width');
  const l = s.languages.find((language) => language === locale);
  const width = ['0', '320', '1360'].find((value) => value === requestedWidth);
  check(l && width, 400);
  const data = projection(store, r.id, binding, s.languages, s.plan, true);
  const ordered = orderServices(scope, theme);
  const components = new Map(data.components.map((item) => [item.key, item]));
  check(components.size === ordered.length, 409);
  data.components = ordered.map((x) => {
    const component = components.get(x.publicKey);
    check(component?.label === x.label, 409);
    return component;
  });
  const logo = theme.asset && width !== '0' ? '0'.repeat(64) : undefined;
  const items = frontPage(store, r.id, s.plan).filter((n) => !n.stale?.includes(l) && n.translations[l]);
  const snap: Snapshot = {
    ...s,
    title: theme.title,
    color: theme.color,
    services: ordered.map((x) => x.label),
    items,
    data,
    version: r.version,
    expires: store.now + minute,
    labels: publicLabels(store, r.id, binding),
    brand: { design: theme.design, logo, alt: theme.alt, hideBadge: theme.hideBadge, groups: theme.groups, ordered: !!theme.order.length },
  };
  const image = esc('/brand/asset' + target(parent, token));
  let html = renderSnapshot(snap, l, store.now);
  if (logo)
    html = html
      .replace('src="/brand/' + logo + '/small"', () => `src="${image}"`)
      .replace('srcset="/brand/' + logo + '/large 2x"', () => `srcset="${image}&amp;size=large 2x"`);
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  );
  // An isolated viewport gives the actual media queries the requested layout width.
  if (width !== '0' && !c.req.query('frame')) {
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self'; font-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    );
    const view = '/brand/view' + target(parent, token) + '&site=' + encodeURIComponent(r.id) + '&locale=' + l + '&width=';
    const frame = view + width + '&frame=1';
    const tr = t(c);
    const next = width === '320' ? '1360' : '320';
    return c.html(
      `<!doctype html><html lang="${esc(l)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(theme.title)} · ${width} px</title><link rel="stylesheet" href="/ui/portal.css"></head>
      <body class="portal preview-window"><header lang="${lang(c)}"><nav class="portal-bar">
        ${link(c, '/brand' + target(parent, token), '← ' + tr('Back to preview', 'Önizlemeye dön'))}
        <strong>${designName(c, theme.design ?? defaultDesign)} · <span lang="${l}">${languages[l]}</span> · ${width} px</strong>
        ${link(c, view + next, next === '320' ? tr('Mobile view', 'Telefon görünümü') : tr('Desktop view', 'Masaüstü görünümü'), true)}
      </nav></header>
      <main tabindex="0" aria-label="${esc(s.host)}"><iframe title="${esc(theme.title)}" src="${esc(frame)}" width="${width}" height="780"></iframe></main></body></html>`
    );
  }
  if (c.req.query('frame')) {
    c.header('X-Frame-Options', 'SAMEORIGIN');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'"
    );
  }
  return c.html(html.replaceAll(/(<a\b[^>]*?) href="[^"]*"/gu, '$1 aria-disabled="true"'));
}

export function brandRoutes(app: Hono, store: Store) {
  app.get('/status.css', statusStyles);
  const read = (c: Context) => brandScope(store, c.req.query('id') ?? '', account(c, store, 'management'));
  app.get('/brand/asset', (c) => {
    const scope = read(c);
    const { asset } = draftTheme(store, scope, c.req.query('preview') ?? '');
    check(asset, 404);
    c.header('Content-Type', 'image/png');
    return c.body(
      new Uint8Array(loadAsset(store, scope.r, asset)[c.req.query('size') === 'large' ? 'large' : 'small'])
    );
  });
  app.get('/brand/view', (c) => {
    const scope = read(c),
      token = c.req.query('preview') ?? '';
    return preview(c, store, scope, token, draftTheme(store, scope, token));
  });
  app.get('/brand', (c) => {
    const user = account(c, store, 'management');
    const scope = brandScope(store, c.req.query('id') ?? '', user);
    const token = c.req.query('preview');
    const status = scope.r.dirty ? `<p role="status">${t(c)('Publication pending', 'Yayın bekliyor')}</p>` : '';
    const content = token ? review(c, scope, user, token, draftTheme(store, scope, token)) : edit(c, scope, user);
    return c.html(
      page(
        c,
        'management',
        copy(c).heading,
        link(c, '/page?id=' + encodeURIComponent(scope.r.id), scope.s.title) + status + content,
        user
      )
    );
  });
  app.post('/brand/upload', async (c) => {
    const actor = account(c, store, 'management');
    store.limit('brand-upload', actor.id, 20, minute);
    const { fields: f, file } = await readLogoForm(c, actor.id);
    const user = account(c, store, 'management', f),
      id = field(f, 'id');
    const scope = brandScope(store, id, user);
    check(field(f, 'base') === scope.base && field(f, 'action') === 'preview', 409);
    const names = new Set([
      'action',
      'csrf',
      'id',
      'base',
      'alt',
      'mode',
      'design',
      'color',
      'hide',
      'remove',
      'title',
      ...scope.active.flatMap((s) => ['order_' + s.publicKey, 'group_' + s.publicKey]),
    ]);
    check(
      [...f.keys()].every((key) => names.has(key)),
      400
    );
    try {
      const image = file ? await decodeLogo(file, user.id) : undefined;
      const token = store.db.transaction(() => {
        const current = account(c, store, 'management', f);
        return savePreview(store, brandScope(store, id, current), f, image);
      });
      return c.redirect(url(c, '/brand' + target(scope, token)), 303);
    } catch (e) {
      if (!(e instanceof AppError) || e.status !== 422) throw e;
      const tr = t(c);
      let alert =
        e.detail?.key === 'logo'
          ? tr('Select a valid, static PNG or WebP.', 'Geçerli bir sabit PNG veya WebP seçin.')
          : tr(
              'Check the text, theme and unique service positions. Select the file again.',
              'Metni, temayı ve benzersiz hizmet sıralarını kontrol edin. Dosyayı yeniden seçin.'
            );
      if (e.detail?.key === 'inherit')
        alert = tr(
          'Select a page theme to keep your edits, or restore the original appearance fields to use the shared theme.',
          'Düzenlemelerinizi korumak için sayfa temasını seçin. Ortak temayı kullanmak için görünüm alanlarını önceki değerlerine döndürün.'
        );
      return c.html(
        page(
          c,
          'management',
          copy(c).heading,
          `<p role="alert" tabindex="-1" autofocus>${alert}</p>` +
            edit(c, brandScope(store, id, account(c, store, 'management', f)), user, f),
          user
        ),
        422
      );
    }
  });
  app.post('/brand', async (c) => {
    account(c, store, 'management');
    const f = await body(c);
    const actor = account(c, store, 'management', f);
    store.limit('brand', actor.id, 120);
    return store.db.transaction(() => {
      const scope = brandScope(store, field(f, 'id'), actor);
      const action = field(f, 'action');
      const allowed = new Set(['action', 'csrf', 'id', 'base', ...(action === 'apply' ? ['confirm', 'preview'] : [])]);
      check(
        [...f.keys()].every((k) => allowed.has(k)),
        400
      );
      if (action === 'apply') {
        check(field(f, 'confirm') === 'on');
        applyTheme(store, scope, actor, field(f, 'preview'), field(f, 'base'));
        return c.redirect(url(c, '/brand' + target(scope)), 303);
      }
      check(action === 'undo' || action === 'undoShared');
      return c.redirect(url(c, '/brand' + target(scope, savePreview(store, scope, f))), 303);
    });
  });
}
