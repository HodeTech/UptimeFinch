import { pageDecision } from './hodeconnect/operations.ts';
import { poolUsage } from './monitoring/capacity.ts';
import {
  carryRequests,
  saveRequest,
  stagedRequests,
  setupPreferences,
  type ConnectionRequest,
} from './monitoring/requests.ts';
import { setupConnections, requestSummary, connectionProblem } from './monitoring/request-fields.ts';
import type { Context, Hono } from 'hono';
import { trialDays, PLANS, type Plan } from '../domain/plans.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { randomToken } from '../lib/crypto.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import { AppError } from '../lib/errors.ts';
import { colors, languages, locales, type Setup } from './public.ts';
import {
  account,
  body,
  button,
  check,
  clean,
  day,
  field,
  form,
  hidden,
  input,
  contentLanguage,
  mailbox,
  minute,
  link,
  origins,
  page,
  t,
  url,
  translateDraft,
  type Actor,
  type Store,
} from './core.ts';
import {
  fromFields,
  getPage,
  recordName,
  validate,
  verifyDomain,
  type Contract,
  type PageRecord,
} from './publication.ts';
export const date = (n: number) => new Date(n).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
export const revision = (r: PageRecord) => hidden('id', r.id) + hidden('version', r.version);
export function select(key: string, label: string, choices: Record<string, string>, value = '', attrs = '') {
  return `<label>${esc(label)}<select name="${key}"${attrs}>${Object.entries(choices)
    .map(([k, v]) => `<option value="${esc(k)}" ${value === k ? 'selected' : ''}>${esc(v)}</option>`)
    .join('')}</select></label>`;
}
export const offers = Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, v.name]));
function colorNames(c: Context) {
  const tr = t(c);
  return {
    forest: tr('Forest', 'Orman'),
    ocean: tr('Ocean', 'Okyanus'),
    plum: tr('Plum', 'Erik'),
    graphite: tr('Graphite', 'Grafit'),
  };
}
function languageFields(c: Context, s: Setup, invalid: string, active: boolean) {
  const tr = t(c);
  if (active)
    return (
      hidden('primary', s.primary) +
      s.languages.map((l) => hidden('show_' + l, 'on')).join('') +
      '<p>' +
      s.languages.map((l) => languages[l]).join(' · ') +
      '</p>'
    );
  const choices = locales.map(
    (k) =>
      `<label><input type="checkbox" name="show_${k}" data-locale="${k}" ${s.languages.includes(k) ? 'checked' : ''}> <span lang="${k}">${languages[k]}</span></label>`
  );
  return `<p>${tr('Choose the languages visitors can read. Every update needs text in each selected language.', 'Ziyaretçilerin okuyabileceği dilleri seçin. Her duyuruda seçtiğiniz dillerin tamamı için metin girmeniz gerekir.')}</p>
  <fieldset class="language-set"${invalid}><legend>${tr('Available languages', 'Sayfada gösterilecek diller')}</legend><div>${choices.join('')}</div></fieldset>
  <noscript><button class="secondary" name="action" value="translate" formnovalidate>${tr('Refresh language choices', 'Dil seçeneklerini yenile')}</button></noscript>
  ${select('primary', tr('Default language', 'Varsayılan dil'), Object.fromEntries(s.languages.map((l) => [l, languages[l]])), s.primary)}
  <small>${tr('Choose one of the languages above. Visitors see it if their browser language is unavailable.', 'Yukarıdaki dillerden birini seçin. Ziyaretçinin tarayıcı dili desteklenmiyorsa sayfa bu dilde açılır.')}</small>`;
}
function serviceFields(c: Context, s: Setup, invalid: string, separate: boolean) {
  const tr = t(c);
  const examples = [
    tr('Sign-in', 'Oturum açma'),
    tr('Payments', 'Ödemeler'),
    'API',
    tr('File uploads', 'Dosya yükleme'),
  ];
  const limits = Object.fromEntries(Object.entries(PLANS).map(([key, p]) => [key, p.components]));
  return `<p id="service-help">${tr('A service is a part of your product that customers use. If payments slow down, you can post an update for Payments alone.', 'Hizmet, müşterinizin kullandığı bir ürün özelliğidir. Ödemeler yavaşladığında yalnızca “Ödemeler” için duyuru yayımlayabilirsiniz.')}</p>
    <label>${separate ? tr('Service identifiers · one per line', 'Hizmet kimlikleri · her satıra bir tane') : tr('Public names, one per line', 'Ziyaretçilerin göreceği adlar, her satıra bir tane')}
      <textarea name="services"${invalid} rows="5" maxlength="3300" required placeholder="${examples.slice(0, 3).join('&#10;')}">${esc(s.services.join('\n'))}</textarea></label>
    <div id="service-limit"><small>${
      separate
        ? tr(
            'Keep existing identifiers. Add each new service on a new line, up to 64 characters. Edit public names under Languages and service names.',
            'Mevcut kimlikleri koruyun. Her yeni hizmeti ayrı bir satıra, en fazla 64 karakterle ekleyin. Görünen adları Diller ve hizmet adları bölümünde düzenleyin.'
          )
        : tr(
            'Unique names, up to 64 characters each. Use the same names in all languages.',
            'Her ad farklı ve en fazla 64 karakter olmalı. Bu adlar tüm dillerde aynı görünür.'
          )
    }</small>
    <output data-limits="${esc(JSON.stringify(limits))}">${Object.values(PLANS)
      .map((p) => p.name + ' ' + p.components)
      .join(' · ')}</output></div>
    <div class="examples" hidden><strong>${tr('Add an example', 'Örnek ekle')}</strong>${examples.map((name) => `<button type="button" class="secondary" data-example="${name}">+ ${name}</button>`).join('')}</div>
    <details><summary>${tr('How should I group services?', 'Hizmetleri nasıl gruplamalıyım?')}</summary><p>${tr('List features that can have separate incidents. Combine internal components under a public name. Keep private URLs, keys and personal data out of this list.', 'Birbirinden bağımsız aksayabilen işlemleri ayrı yazın. İç bileşenleri müşterinizin bildiği tek bir ad altında toplayın. İç ağ adresleri, anahtar veya kişisel veri eklemeyin.')}</p></details>`;
}
export function editor(
  c: Context,
  s: Setup,
  active = false,
  issue?: string,
  host = 'status.example.com',
  branded = false
) {
  const tr = t(c);
  const invalid = (key: string, help = '') => {
    const ids = [key === issue ? 'setup-error' : '', help].filter(Boolean).join(' ');
    return (key === issue ? ' aria-invalid="true"' : '') + (ids ? ` aria-describedby="${ids}"` : '');
  };
  const address = active
    ? hidden('host', s.host) + hidden('plan', s.plan)
    : input(
        'host',
        tr('Public address', 'Yayın adresi'),
        s.host,
        'required placeholder="' + esc(host) + '" maxlength="238"' + invalid('host', 'host-guide')
      ) +
      `<small id="host-guide">${tr('Use a free subdomain of your invited domain, without https:// or a path.', 'Davetinizdeki alan adının boş bir alt alanını yazın. https:// veya sayfa yolu eklemeyin.')}</small>`;
  const guidance = active
    ? ''
    : `<details class="domain-tip"><summary>${tr('Which address can I use?', 'Hangi adresi kullanabilirim?')}</summary><p>${tr('Pick an unused address such as', 'Kullanılmayan bir alt alan adı seçin. Örnek')} <b>${esc(host)}</b>. ${tr('You will get two DNS records after submitting. Leave your main website unchanged.', 'Başvuru sonrası iki DNS kaydı alacaksınız. Ana sitenizin kayıtlarını değiştirmeyin.')}</p></details>`;
  const planChoice = active ? '' : select('plan', tr('Plan', 'Paket'), offers, s.plan);
  const identity = branded
    ? address +
      hidden('title', s.title) +
      hidden('color', s.color) +
      `<p><strong>${esc(s.title)}</strong></p><p>${tr(
        'Use Branding to edit the theme, title, accent color or service order. Add or remove services below.',
        'Tema, başlık, vurgu rengi veya hizmet sırası için Marka görünümü bölümünü kullanın. Aşağıda hizmet ekleyebilir veya kaldırabilirsiniz.'
      )}</p>`
    : `<p>${tr('Visitors see this name at the top of your page.', 'Ziyaretçiler bu adı durum sayfanızın en üstünde görür.')}</p>
   ${input('title', tr('Product name', 'Ürün adı'), s.title, 'required maxlength="64" placeholder="Acme"' + invalid('title'))}
   ${address}${guidance}
   <div class="pair">${planChoice}${select('color', tr('Accent color', 'Vurgu rengi'), colorNames(c), s.color, invalid('color'))}</div>`;
  const parts = [
    [tr('Page details', 'Sayfa bilgileri'), identity],
    [tr('Languages', 'Diller'), languageFields(c, s, invalid('languages'), active)],
    [tr('Services', 'Hizmetler'), serviceFields(c, s, invalid('services', 'service-help service-limit'), active)],
  ];
  const steps = parts.map(([title], i) => `<li><span>${i + 1}</span>${title}</li>`).join('');
  return `<script defer src="/ui/setup.js"></script><div class="editor" data-guided="${!active}">
    <p id="field-error" aria-live="assertive" hidden></p><ol class="progress" hidden>${steps}<li><span>4</span>${tr('Review', 'Önizleme')}</li></ol>
    ${parts.map(([title, body], i) => `<section data-step="${i}"><h2 tabindex="-1">${title}</h2>${body}</section>`).join('')}
    <div class="row switch-step" hidden><button class="secondary" type="button" data-back>← ${tr('Back', 'Geri')}</button><button type="button" data-next>${tr('Continue', 'Devam et')} →</button></div>
  </div>`;
}
export function details(c: Context, s: Setup) {
  const tr = t(c);
  return `<section class="page-preview" data-color="${s.color}"><div class="row"><span class="eyebrow">${esc(s.host)}</span><span class="tag">${PLANS[s.plan].name}</span></div>
  <h2>${esc(s.title)}</h2><p>${esc(colorNames(c)[s.color])} · ${s.languages.map((l) => languages[l] + (s.primary === l ? tr(' (default)', ' (varsayılan)') : '')).join(' · ')}</p>
  <ul>${s.services.map((v) => '<li>' + esc(v) + '</li>').join('')}</ul></section>`;
}
export function dns(c: Context, r: Pick<PageRecord, 'domain' | 'host' | 'proof'>) {
  const tr = t(c);
  const records = [
    ['TXT', recordName(r.domain), r.proof],
    ['CNAME', r.host, 'edge.uptimefinch.com'],
  ];
  const rows = records
    .map(
      ([type, name, value]) =>
        `<div class="dns-line"><strong>${type}</strong><div><small>${tr('Name', 'Ad')}</small><code>${esc(name!)}</code></div><div><small>${tr('Value', 'Değer')}</small><code>${esc(value!)}</code></div></div>`
    )
    .join('');
  return `<section class="dns"><h2>${tr('Verify ownership', 'Alan adınızı doğrulayın')}</h2><p>${tr('Ask your DNS administrator to add both records and keep them in place. HTTPS must be active before approval.', 'DNS yöneticinizden iki kaydı da eklemesini ve yayında tutmasını isteyin. Onay öncesinde HTTPS etkin olmalıdır.')}</p>
  ${rows}</section>`;
}
function resumeSetup(fields = new URLSearchParams()) {
  const isImport = fields.get('action') === 'import';
  const translating = fields.get('action') === 'translate';
  const current = translating ? field(fields, 'step') : '';
  const step = ['1', '2'].includes(current) ? current : '0';
  const draft = isImport || translating ? fields.get('document')?.replaceAll('\r\n', '\n').slice(0, 32768) : undefined;
  const expanded = isImport || (translating && fields.get('expanded') === '1');
  return { isImport, step, draft, expanded };
}
function start(
  c: Context,
  user: Actor,
  s: Setup,
  id: string,
  version: string,
  correction?: { current?: Setup; status?: 429 | 409; error?: string; fields: URLSearchParams; key?: string }
) {
  const tr = t(c),
    fields =
      hidden('id', id) +
      hidden('version', version) +
      (correction?.fields.has('connections')
        ? hidden('connections', field(correction.fields, 'connections')) +
          hidden('connectionStamp', field(correction.fields, 'connectionStamp'))
        : '');
  const error = correction?.error;
  const { isImport, step, draft, expanded } = resumeSetup(correction?.fields);
  const invited = user.scope;
  const exampleHost = invited ? 'status.' + invited : 'status.example.com';
  // Draft inputs may be incomplete. The copyable template must stay valid independently.
  const example = {
    version: 1,
    title: 'Acme',
    host: exampleHost,
    plan: s.plan,
    color: s.color,
    languages: [s.primary],
    primary: s.primary,
    services: ['API'],
  };
  const localeFields = correction
    ? new URLSearchParams(correction.fields)
    : new URLSearchParams({
        id,
        version,
        title: s.title,
        host: s.host,
        primary: s.primary,
        plan: s.plan,
        color: s.color,
        services: s.services.join('\n'),
        ...Object.fromEntries(s.languages.map((k) => ['show_' + k, 'on'])),
      });
  if (error) localeFields.set('retry', isImport ? 'import' : 'preview');
  else localeFields.delete('retry');
  const changeLanguage = (mode: 'preview' | 'import') => `<span class="native-language">
    ${mode === 'import' ? hidden('expanded', 1) : ''}
    ${error && localeFields.get('retry') === mode ? hidden('retry', mode) : ''}
    <button type="submit" class="secondary" name="action" value="translate" formnovalidate lang="${tr('tr', 'en')}" formaction="/setup?lang=${tr('tr', 'en')}">${tr('Türkçe', 'English')}</button>
  </span>`;
  const upload = `<label hidden>${tr('Select a UTF-8 file or paste below • 32 KiB', 'UTF-8 dosyası seçin veya aşağıya yapıştırın • 32 KiB')}<input id="upload" type="file" accept=".json,application/json"></label><label>${tr('JSON contents', 'JSON içeriği')}<textarea id="contents" rows="8" name="document" ${isImport && !correction?.status ? 'aria-invalid="true" aria-describedby="setup-error"' : ''} required maxlength="32768">${esc(draft ?? '')}</textarea></label>`;
  return c.html(
    page(
      c,
      'management',
      tr('Set up a status page', 'Durum sayfasını kurun'),
      (error ? `<p id="setup-error" tabindex="-1" autofocus role="alert"><strong>${esc(error)}</strong></p>` : '') +
        (correction?.current
          ? `<h2>${tr('Current application', 'Güncel başvuru')}</h2>` +
            details(c, correction.current) +
            `<h2>${tr('Your draft', 'Taslağınız')}</h2>`
          : '') +
        `<div class="setup-intro" data-resume="${step}"><p>${tr('Follow the steps or import JSON. Review before sending.', 'Adımları izleyin veya JSON yükleyin. Son adımda başvuruyu kontrol edin.')}</p><details ${expanded ? 'open' : ''}><summary>${tr('Import JSON', 'JSON aktar')}</summary><pre>${esc(JSON.stringify(example, null, 2))}</pre>${form(c, '/setup', fields + hidden('plan', s.plan) + upload + button(tr('Validate and preview', 'Doğrula ve önizle'), 'import') + changeLanguage('import'), user)}</details></div><script src="/ui/import.js" defer></script>` +
        form(
          c,
          '/setup',
          fields +
            editor(c, s, false, isImport ? undefined : correction?.key, exampleHost) +
            button(tr('Review setup', 'Kurulumu incele'), 'preview') +
            changeLanguage('preview'),
          user
        ),
      user,
      false,
      '<div id="draft-locale" hidden>' +
        translateDraft(c, user, '/setup', 'translate', localeFields, [
          'id',
          'version',
          'title',
          'host',
          'primary',
          'plan',
          'color',
          'services',
          'document',
          'step',
          'expanded',
          'retry',
          'connections',
          'connectionStamp',
          ...locales.map((k) => 'show_' + k),
        ]) +
        '</div>'
    ),
    correction?.status ?? (error ? 422 : 200)
  );
}
function planConflict(c: Context, store: Store, owner: string, s: Setup, domain: string, review = false) {
  const term = store.db.get<Contract>('SELECT * FROM platforms WHERE domain=?', [domain]);
  const tr = t(c);
  if (
    (term && term.owner !== owner) ||
    store.db.get('SELECT 1 FROM pages WHERE domain=? AND owner<>?', [domain, owner])
  )
    return review
      ? tr(
          'Domain belongs to another account. Request a correction.',
          'Alan adı başka bir hesaba ait. Düzeltme isteyin.'
        )
      : tr(
          'Ask the existing platform owner to add this page. Leave DNS records unchanged.',
          'Bu sayfayı mevcut platform sahibinin eklemesini isteyin. DNS kayıtlarını değiştirmeyin.'
        );
  if (!term) return '';
  const name = PLANS[term.plan].name;
  if (term.until <= store.now)
    return tr('Renew service before adding a page.', 'Sayfa eklemeden önce hizmeti yenileyin.');
  if (s.plan !== term.plan)
    return tr('Use the existing domain plan', 'Mevcut alan adı paketini kullanın') + ' · ' + name;
  if (
    store.db.get("SELECT 1 FROM pages WHERE domain=? AND state='active' LIMIT 1 OFFSET ?", [
      domain,
      PLANS[term.plan].pages - 1,
    ])
  )
    return tr('Page limit reached', 'Sayfa sınırına ulaşıldı') + ' · ' + name;
  return '';
}
function notify(store: Store, r: PageRecord) {
  if (store.config.hodeConnect?.operations) {
    const lang = JSON.parse(r.settings).primary === 'tr' ? 'tr' : 'en';
    pageDecision(store, r.id, r.version, r.owner, lang);
    return;
  }
  const person = store.db.get<{ email: string }>('SELECT email FROM principals WHERE id=?', [r.owner])!;
  store.enqueue(
    'decision',
    person.email,
    r.id + '-' + r.version,
    'UptimeFinch · ' + r.host,
    'Application updated / Başvurunuz güncellendi\n' + origins.management + '/'
  );
}
export function setupDraft(c: Context, f: URLSearchParams, user: Actor): Setup {
  const l = contentLanguage(c);
  return {
    title: field(f, 'title').slice(0, 64),
    host: field(f, 'host').slice(0, 238),
    plan: Object.hasOwn(PLANS, field(f, 'plan')) ? (field(f, 'plan') as Plan) : (user.plan ?? 'team'),
    version: 1,
    primary: locales.find((k) => k === field(f, 'primary')) ?? l,
    languages: locales.filter((k) => field(f, 'show_' + k)),
    services: field(f, 'services').replaceAll('\r\n', '\n').slice(0, 3300).split(/\r?\n/u),
    color: Object.hasOwn(colors, field(f, 'color')) ? (field(f, 'color') as Setup['color']) : 'forest',
  };
}
export function setupProblem(c: Context, key?: string) {
  const tr = t(c);
  if (key === 'languages')
    return tr('Include the default language in your selection.', 'Varsayılan dili seçiminize ekleyin.');
  if (key === 'host') return tr('Enter a valid public address.', 'Geçerli bir yayın adresi girin.');
  if (key === 'service-name')
    return tr(
      'Use plain names up to 64 characters, without tabs or control characters.',
      'Sekme veya denetim karakteri içermeyen, en fazla 64 karakterlik adlar yazın.'
    );
  if (key === 'services')
    return tr('Use unique service names within the plan limit.', 'Paket sınırını aşmadan farklı hizmet adları girin.');
  return tr('Invalid setup', 'Geçersiz kurulum');
}
function namespace(store: Store, address: string, host: string, root: string) {
  const scope = store.config.customers
    ?.filter(
      (x) =>
        x.access === 'owner' && (x.domain === root || x.domain.endsWith('.' + root)) && host.endsWith('.' + x.domain)
    )
    .sort((a, b) => b.domain.length - a.domain.length)[0];
  return scope?.email === address ? scope.domain : undefined;
}
function invitedLineage(store: Store, address: string, r: PageRecord) {
  const matches = store.config.customers?.filter(
    (x) => x.access === 'owner' && x.email === address && x.domain === r.domain
  );
  if (matches?.length !== 1 || !r.host.endsWith('.' + r.domain)) return;
  const { customer, platform } = matches[0]!;
  return store.hash('trial-lineage', JSON.stringify([customer, platform]));
}
function trialKey(store: Store, address: string, r: PageRecord) {
  const lineage = invitedLineage(store, address, r);
  check(lineage, 403);
  return lineage;
}
interface Vote {
  identity: string;
  reviewer: string;
  credential: string;
  email: string;
  at: number;
}
function decisionDigest(store: Store, r: PageRecord, lineage: string) {
  const requests = stagedRequests(store, r.id, r.owner);
  return store.hash(
    'decision',
    JSON.stringify([r.id, r.owner, r.version, r.domain, r.host, r.settings, r.proof, lineage, ...requests])
  );
}
function eligibleVote(store: Store, v: Vote) {
  const actor = store.person(v.email);
  return (
    actor?.roles.includes('review') &&
    v.identity === (actor.identity ?? mailbox(v.email)) &&
    v.credential === store.credential(actor)
  );
}
function currentVote(store: Store, r: PageRecord, digest: string) {
  return store.db
    .all<Vote>(
      'SELECT a.*,p.email FROM approvals a JOIN principals p ON p.id=a.reviewer WHERE a.page=? AND a.version=? AND a.digest=? AND a.at>?',
      [r.id, r.version, digest, store.now - 10 * minute]
    )
    .find((v) => eligibleVote(store, v));
}
function pendingVotes(store: Store, ids: string[]) {
  const active = new Set<string>();
  const rows = store.db.all<PageRecord & Vote & { digest: string; ownerEmail: string }>(
    `SELECT p.*,u.email AS ownerEmail,a.digest,a.at,a.credential,a.identity,a.reviewer,s.email
     FROM pages p JOIN approvals a ON a.page=p.id AND a.version=p.version
     JOIN principals u ON u.id=p.owner JOIN principals s ON s.id=a.reviewer
     WHERE p.id IN (SELECT value FROM json_each(?)) AND p.state='submitted' AND a.at>?`,
    [JSON.stringify(ids), store.now - 10 * minute]
  );
  for (const row of rows) {
    const lineage = invitedLineage(store, row.ownerEmail, row);
    if (lineage && row.digest === decisionDigest(store, row, lineage) && eligibleVote(store, row)) active.add(row.id);
  }
  return active;
}
function voteMarker(store: Store, user: Actor, digest: string, vote?: Vote) {
  return store.hash('review-marker', JSON.stringify([user.csrf, digest, vote?.reviewer, vote?.at, vote?.credential]));
}
function recordApproval(store: Store, user: Actor, r: PageRecord, lineage: string, expected: string) {
  const { db } = store;
  const person = store.person(user.email)!;
  const identity = person.identity ?? mailbox(user.email);
  const digest = decisionDigest(store, r, lineage);
  const previous = currentVote(store, r, digest);
  if (expected !== voteMarker(store, user, digest, previous)) return 'changed';
  check(!previous || (previous.identity !== identity && previous.reviewer !== user.id), 409);
  if (!previous) db.run('DELETE FROM approvals WHERE page=? AND version=?', [r.id, r.version]);
  db.run('INSERT INTO approvals VALUES(?,?,?,?,?,?,?)', [
    r.id,
    r.version,
    digest,
    user.id,
    identity,
    store.credential(person),
    store.now,
  ]);
  store.event(user.id, 'review_vote', r.id, 'setup');
  return previous ? 'final' : 'first';
}
function correction(c: Context, r: PageRecord, user: Actor, f: URLSearchParams) {
  const tr = t(c);
  try {
    clean(field(f, 'reason'), 500, 4);
  } catch (error) {
    if (!(error instanceof AppError) || error.status !== 422) throw error;
    return c.html(
      page(
        c,
        'admin',
        tr('Request changes', 'Düzeltme iste'),
        details(c, JSON.parse(r.settings)) +
          `<p role="alert" id="reason-error">${tr('Write 4–500 characters.', '4–500 karakter yazın.')}</p>` +
          form(
            c,
            '/reviews',
            revision(r) +
              input(
                'reason',
                tr('Reason', 'Neden'),
                field(f, 'reason'),
                'required autofocus minlength="4" maxlength="500" aria-invalid="true" aria-describedby="reason-error"'
              ) +
              button(tr('Request changes', 'Düzeltme iste'), 'changes'),
            user
          ),
        user
      ),
      422
    );
  }
}
function validateSubmission(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const action = field(f, 'action');
  const fail = (s: Setup, error: string, key?: string) => ({
    response: start(c, user, s, field(f, 'id'), field(f, 'version'), { error, fields: f, key }),
  });
  let config: ReturnType<typeof validate>;
  try {
    config = action === 'preview' ? fromFields(f) : validate(parseStrictJson(field(f, 'document'), 32768, 5));
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    const key = typeof e.detail?.key === 'string' ? e.detail.key : undefined;
    return fail(setupDraft(c, f, user), setupProblem(c, key), key === 'service-name' ? 'services' : key);
  }
  const { settings: s } = config;
  const domain = namespace(store, user.email, s.host, config.domain);
  if (!domain)
    return fail(
      s,
      t(c)('Use a subdomain of the domain in your invitation.', 'Davetinizdeki alan adının bir alt alanını kullanın.'),
      'host'
    );
  const conflict = planConflict(c, store, user.id, s, domain);
  if (conflict) return fail(s, conflict);
  return { s, domain };
}
function freshReviewer(c: Context, store: Store, f: URLSearchParams) {
  const actor = account(c, store, 'admin', f);
  check(actor.roles.includes('review'), 403);
  check(store.now - actor.issued < 10 * minute, 401);
  return actor;
}
function checkSetupVersion(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const id = field(f, 'id');
  if (!id) return;
  const version = field(f, 'version'),
    action = field(f, 'action'),
    tr = t(c);
  c.set('editingPage', true);
  const { r, role, settings } = getPage(store, id, user);
  check(role === 'owner' && r.state !== 'active', 403);
  if (String(r.version) !== version) {
    const fields = new URLSearchParams(f);
    if (action === 'edit' || action === 'submit') fields.set('action', 'import');
    fields.set('version', String(r.version));
    return start(c, user, setupDraft(c, fields, user), id, String(r.version), {
      fields,
      current: settings,
      status: 409,
      error: tr(
        'The application has changed. Compare the current version with your draft and preview again before submitting.',
        'Başvuru değişti. Taslağınızı güncel sürümle karşılaştırın ve göndermeden önce tekrar önizleyin.'
      ),
    });
  }
}
function translateSetup(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const retry = field(f, 'retry');
  if (retry === 'preview' || retry === 'import') {
    const current = new URLSearchParams(f);
    current.set('action', retry);
    const checked = validateSubmission(c, store, user, current);
    if ('response' in checked) return checked.response;
  }
  return start(c, user, setupDraft(c, f, user), field(f, 'id'), field(f, 'version'), { fields: f });
}
function setupFailure(c: Context, user: Actor, f: URLSearchParams, status: 409 | 429) {
  const id = field(f, 'id'),
    version = field(f, 'version'),
    action = field(f, 'action'),
    tr = t(c);
  const fields = new URLSearchParams(f);
  if (action === 'edit' || action === 'submit') fields.set('action', 'import');
  return start(c, user, setupDraft(c, fields, user), id, version, {
    fields,
    status,
    error:
      status === 429
        ? tr(
            'Request limit reached. Wait before retrying and check your pending applications.',
            'İstek sınırına ulaşıldı. Tekrar denemeden önce bekleyin ve bekleyen başvurularınızı kontrol edin.'
          )
        : tr(
            'Review the address and preview your application again.',
            'Adresi kontrol edin ve başvurunuzu tekrar önizleyin.'
          ),
  });
}
function approvalControl(c: Context, eligible: boolean, same: boolean, voted: boolean) {
  const tr = t(c);
  if (!eligible)
    return `<p class="notice">${tr('The owner invitation is no longer valid. Confirm ownership before approving.', 'Sahip daveti artık geçerli değil. Onaydan önce sahipliği kontrol edin.')}</p>`;
  if (same)
    return `<p class="notice">${tr('Your approval is recorded. A different reviewer must complete this decision.', 'Onayınız kaydedildi. Kararı başka bir yetkili tamamlamalı.')}</p>`;
  return button(voted ? tr('Give final approval', 'Son onayı ver') : tr('Record approval', 'Onay ver'), 'approve');
}
function ownershipResult(c: Context, user: Actor, id: string, ok: boolean) {
  const tr = t(c);
  return c.html(
    page(
      c,
      'admin',
      ok
        ? tr('Ownership confirmed', 'Sahiplik doğrulandı')
        : tr('Check the configured host, TXT and CNAME', 'Tanımlı adresi, TXT ve CNAME kayıtlarını kontrol edin'),
      link(c, '/reviews?id=' + id, tr('Review', 'İncele')),
      user
    ),
    ok ? 200 : 422
  );
}
export function setup(management: Hono, admin: Hono, store: Store) {
  const { db } = store;
  management.get('/ui/import.js', (c) =>
    c.body(
      String.raw`const el=document.getElementById('upload'),out=document.getElementById('contents');
       el.parentElement.hidden=false;
       out.oninput=()=>{el.value='';el.setCustomValidity('')};
       el.onchange=async()=>{const f=el.files[0];out.value='';el.setCustomValidity('');if(!f)return;try{if(!/\.json$/i.test(f.name)||f.size>32768)throw new Error('Invalid JSON file');const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());if(f===el.files[0])out.value=text}catch{if(f!==el.files[0])return;el.setCustomValidity('JSON · UTF-8 · 32 KiB');el.reportValidity()}}`,
      200,
      { 'Content-Type': 'application/javascript' }
    )
  );
  management.get('/setup', (c) => {
    const user = account(c, store, 'management'),
      id = c.req.query('id') ?? '';
    check(user.scope, 403);
    if (id) {
      const { r, settings, role } = getPage(store, id, user);
      check(role === 'owner' && r.state !== 'active', 403);
      return start(c, user, settings, id, String(r.version));
    }
    const choices = c.req.queries('plan') ?? [];
    const contract = db.get<Contract>('SELECT * FROM platforms WHERE owner=? AND domain=?', [user.id, user.scope]);
    const selected =
      contract?.plan ?? (choices.length === 1 && Object.hasOwn(PLANS, choices[0]!) ? (choices[0] as Plan) : user.plan);
    return start(
      c,
      user,
      {
        title: '',
        host: '',
        plan: selected ?? 'team',
        version: 1,
        primary: contentLanguage(c),
        languages: [contentLanguage(c)],
        services: [],
        color: 'forest',
      },
      '',
      '0'
    );
  });
  management.post('/setup', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 160000),
      user = account(c, store, 'management', f),
      id = field(f, 'id'),
      version = field(f, 'version'),
      action = field(f, 'action'),
      tr = t(c);
    check(user.scope, 403);
    const conflict = checkSetupVersion(c, store, user, f);
    if (conflict) return conflict;
    try {
      store.limit('setup', user.id, 60);
      if (action === 'translate') return translateSetup(c, store, user, f);
      const result = validateSubmission(c, store, user, f);
      if ('response' in result) return result.response;
      const { s, domain } = result;
      let requested: ConnectionRequest[] = [],
        problem = '',
        issue = '';
      try {
        requested = setupPreferences(store, f, user.id, s.services, domain, s.host, s.plan);
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 422) throw error;
        issue = typeof error.detail?.path === 'string' ? error.detail.path : '';
        problem =
          connectionProblem(c, issue) ||
          tr('Review the monitoring method and its settings.', 'İzleme yöntemini ve ayarlarını kontrol edin.');
      }
      if (action === 'edit' && !problem) {
        const raw = JSON.stringify(requested);
        return start(c, user, s, id, version, {
          fields: new URLSearchParams({
            connections: raw,
            connectionStamp: store.hash('setup-connections', JSON.stringify([user.id, id, raw])),
          }),
        });
      }
      const document = JSON.stringify(s),
        stamp = store.hash('preview', JSON.stringify([user.id, id, version, document]));
      if (problem || action === 'preview' || action === 'import') {
        return c.html(
          page(
            c,
            'management',
            tr('Review your application', 'Başvurunuzu inceleyin'),
            `<p class="eyebrow">${tr('Step 4 of 4 · Review', 'Adım 4 / 4 · Önizleme')}</p> <p>${tr('After submission we will show the DNS records. Your page stays private until two reviewers approve it.', 'Başvuruyu gönderdiğinizde DNS kayıtlarını göreceksiniz. İki yetkili onaylayana kadar sayfanız yayımlanmaz.')}</p>` +
              details(c, s) +
              (problem ? '<p id="connection-error" role="alert" tabindex="-1" autofocus>' + problem + '</p>' : '') +
              `<form id="setup-review" method="post" action="${esc(url(c, '/setup'))}">` +
              hidden('csrf', user.csrf) +
              hidden('id', id) +
              hidden('version', version) +
              hidden('document', document) +
              hidden('stamp', stamp) +
              setupConnections(c, s.services, requested, problem && f.has('kind0') ? f : undefined, issue) +
              button(tr('Edit', 'Düzenle'), 'edit', true) +
              button(tr('Send for review', 'İncelemeye gönder'), 'submit') +
              '</form>',
            user,
            false,
            `<button form="setup-review" lang="${tr('tr', 'en')}" formaction="/setup?lang=${tr('tr', 'en')}" name="action" class="secondary" value="import" formnovalidate>${tr('Türkçe', 'English')}</button>`
          ),
          problem ? 422 : 200
        );
      }
      check(action === 'submit' && stamp === field(f, 'stamp'), 409);
      store.limit('submission', user.id, 15);
      const key = id || randomToken(18);
      db.transaction(() => {
        check(!db.get('SELECT 1 FROM pages WHERE domain=? AND owner<>?', [domain, user.id]), 409);
        check(!db.get('SELECT 1 FROM pages WHERE host=? AND owner=? AND id<>?', [s.host, user.id, key]), 409);
        const proof =
          db.get<{ proof: string }>(
            'SELECT proof FROM pages WHERE domain=? AND owner=? ORDER BY verified DESC LIMIT 1',
            [domain, user.id]
          )?.proof ?? 'uf-' + randomToken();
        if (id) {
          const { r, role } = getPage(store, id, user, version);
          check(role === 'owner' && r.state !== 'active', 403);
          db.run(
            "UPDATE pages SET settings=?,host=?,domain=?,proof=?,state='submitted',reason='',updated=?,version=version+1 WHERE id=?",
            [document, s.host, domain, proof, store.now, key]
          );
        } else {
          check(!db.get("SELECT 1 FROM pages WHERE owner=? AND state<>'active' LIMIT 1 OFFSET 19", [user.id]), 429);
          db.run(
            "INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES(?,?,?,?,?,'submitted',?,?)",
            [key, user.id, domain, s.host, document, proof, store.now]
          );
        }
        db.run('DELETE FROM monitor_request WHERE page=? AND binding=0', [key]);
        for (const request of requested) saveRequest(store, key, 0, user.id, request.key, request.preference);
        store.event(user.id, 'submit', key, 'setup');
      });
      return c.redirect(url(c, '/page?id=' + key), 303);
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 429 && error.status !== 409)) throw error;
      return setupFailure(c, user, f, error.status);
    }
  });
  if (store.config.operations) return;
  admin.get('/reviews', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('review'), 403);
    const id = c.req.query('id');
    if (!id) {
      const after = c.req.query('after') ?? '';
      check(!after || /^\d{13}\.[\w-]{24}$/u.test(after));
      const rows = db.all<Pick<PageRecord, 'id' | 'host' | 'updated'>>(
        `SELECT p.id,p.host,p.updated
        FROM pages p WHERE p.state='submitted' AND (p.updated,p.id)>(?,?) ORDER BY p.updated,p.id LIMIT 51`,
        [Number(after.slice(0, 13)), after.slice(14)]
      );
      const pending = pendingVotes(
        store,
        rows.map((r) => r.id)
      );
      const more =
        rows.length > 50
          ? link(c, '/reviews?after=' + rows[49]!.updated + '.' + rows[49]!.id, tr('Next', 'Sonraki'))
          : '';
      return c.html(
        page(
          c,
          'admin',
          tr('Setup reviews', 'Kurulum incelemeleri'),
          `<p class="lead">${tr('Oldest first. Check ownership and review each application with a second reviewer.', 'En eski başvuru üstte. Alan adı sahipliğini doğrulayın ve başvuruyu ikinci bir yetkiliyle inceleyin.')}</p>` +
            (rows
              .slice(0, 50)
              .map(
                (r) =>
                  `<section class="record request"><div>${link(c, '/reviews?id=' + r.id, r.host)}<small>${date(r.updated)}</small></div><span class="tag">${pending.has(r.id) ? tr('First vote recorded', 'İlk onay kaydedildi') : tr('Awaiting review', 'İnceleme bekliyor')}</span></section>`
              )
              .join('') + more || `<section class="empty">${tr('Queue clear', 'Bekleyen başvuru yok')}</section>`),
          user
        )
      );
    }
    const { r, settings } = getPage(store, id);
    const owner = db.get<{ email: string }>('SELECT email FROM principals WHERE id=?', [r.owner])!;
    const lineage = invitedLineage(store, owner.email, r);
    const digest = lineage && r.state === 'submitted' ? decisionDigest(store, r, lineage) : undefined;
    const vote = digest ? currentVote(store, r, digest) : undefined;
    const same =
      vote &&
      (vote.reviewer === user.id || vote.identity === (store.person(user.email)?.identity ?? mailbox(user.email)));
    const voteStatus = vote
      ? tr('First approval received.', 'İlk onay alındı.') +
        ' ' +
        tr('Second approval before', 'İkinci onay için son saat') +
        ' ' +
        new Date(vote.at + 10 * minute).toISOString().slice(0, 19).replace('T', ' ') +
        ' UTC'
      : '';
    const expectedVote = digest ? hidden('expectedVote', voteMarker(store, user, digest, vote)) : '';
    const approval = approvalControl(c, !!lineage, !!same, !!vote);
    return c.html(
      page(
        c,
        'admin',
        tr('Review application', 'Başvuruyu inceleyin'),
        `<p>${esc(owner.email)} · ${date(r.updated)} · v${r.version}</p>` +
          details(c, settings) +
          requestSummary(c, stagedRequests(store, id, r.owner)) +
          dns(c, r) +
          (r.state === 'submitted'
            ? `<section class="decision"><h2>${tr('Review decision', 'İnceleme kararı')}</h2>` +
              form(
                c,
                '/reviews',
                revision(r) +
                  expectedVote +
                  button(tr('Check DNS', 'DNS kontrolü'), 'check', true) +
                  approval +
                  `<p>${tr('Two independent approvals within 10 minutes are required. Sign in again before approving if needed.', '10 dakika içinde iki bağımsız onay gerekir. Gerekirse önce yeniden giriş yapın.')} ${voteStatus}</p>`,
                user
              ) +
              `<details><summary>${tr('Request changes', 'Düzeltme iste')}</summary>` +
              form(
                c,
                '/reviews',
                revision(r) +
                  input(
                    'reason',
                    tr('Correction needed', 'İstenen düzeltme'),
                    '',
                    'required minlength="4" maxlength="500"'
                  ) +
                  button(tr('Request changes', 'Düzeltme iste'), 'changes', true),
                user
              ) +
              '</details></section>'
            : link(c, '/reviews', tr('Queue', 'Kuyruk'))),
        user
      )
    );
  });
  admin.post('/reviews', async (c) => {
    account(c, store, 'admin');
    const f = await body(c),
      user = freshReviewer(c, store, f),
      action = field(f, 'action'),
      id = field(f, 'id'),
      version = field(f, 'version'),
      tr = t(c);
    check(user.roles.includes('review'), 403);
    const { r } = getPage(store, id, undefined, version);
    check(r.state === 'submitted', 409);
    const owner = db.get<{ email: string }>('SELECT email FROM principals WHERE id=?', [r.owner])!;
    check(mailbox(owner.email) !== mailbox(user.email), 403);

    if (action === 'changes') {
      const invalid = correction(c, r, user, f);
      if (invalid) return invalid;
    }
    if (action !== 'changes') {
      check(['approve', 'check'].includes(action));
      store.limit('proof', user.id, 60);
      const ok = await verifyDomain(store, r);
      freshReviewer(c, store, f);
      getPage(store, id, undefined, version);
      if (!ok || action === 'check') return ownershipResult(c, user, id, ok);
    }
    if (action === 'approve') {
      const conflict = planConflict(c, store, r.owner, JSON.parse(r.settings) as Setup, r.domain, true);
      if (conflict)
        return c.html(page(c, 'admin', conflict, link(c, '/reviews?id=' + id, tr('Review', 'İncele')), user), 409);
    }
    const outcome = db.transaction(() => {
      const { r, settings } = getPage(store, id, undefined, version);
      check(r.state === 'submitted', 409);
      if (action === 'changes') {
        db.run("UPDATE pages SET state='changes',version=version+1,reason=?,updated=? WHERE id=?", [
          clean(field(f, 'reason'), 500, 4),
          store.now,
          id,
        ]);
      } else {
        const lineage = trialKey(store, owner.email, r);
        const result = recordApproval(store, user, r, lineage, field(f, 'expectedVote'));
        if (result !== 'final') return result;
        const term = db.get<Contract>('SELECT * FROM platforms WHERE domain=?', [r.domain]);
        const started = store.now;
        const until = started + trialDays * day;
        if (term) {
          check(term.owner === r.owner && term.plan === settings.plan && term.until > store.now, 409);
          check(db.get('SELECT 1 FROM trial_history WHERE domain=? AND lineage=?', [r.domain, lineage]), 409);
        } else {
          check(!db.get('SELECT 1 FROM trial_history WHERE domain=? OR lineage=?', [r.domain, lineage]), 409);
          db.run('INSERT INTO trial_history VALUES(?,?,?)', [lineage, r.domain, started]);
          db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [r.domain, r.owner, settings.plan, until, until]);
        }
        check(
          !db.get("SELECT 1 FROM pages WHERE host=? AND state='active'", [r.host]) &&
            !db.get("SELECT 1 FROM pages WHERE domain=? AND state='active' LIMIT 1 OFFSET ?", [
              r.domain,
              PLANS[settings.plan].pages - 1,
            ]),
          409
        );
        db.run("UPDATE pages SET state='active',updated=?,verified=?,version=version+1,dirty=1 WHERE id=?", [
          store.now,
          store.now,
          id,
        ]);
        const pending = stagedRequests(store, id, r.owner);
        if (pending.length) {
          const { pool } = db.get<{ pool: string }>('SELECT pool FROM platform_term WHERE domain=?', [r.domain])!;
          const live = poolUsage(store, pool, store.now);
          const cap = PLANS[settings.plan];
          check(
            live.checks + pending.filter((x) => x.preference.kind === 'probe').length <= cap.checks &&
              live.series + pending.filter((x) => x.preference.kind === 'traffic').length <= cap.series,
            409
          );
        }
        carryRequests(store, id, r.owner, pending);
      }
      store.event(user.id, action, id, 'setup');
      db.run('UPDATE pages SET decision=version WHERE id=?', [id]);
      notify(store, getPage(store, id).r);
    });
    if (outcome === 'changed')
      return c.html(
        page(
          c,
          'admin',
          tr('Approval changed or expired', 'Onay değişti veya süresi doldu'),
          `<p role="alert">${tr('No vote was recorded. Reopen the application and review the current decision.', 'Onay kaydedilmedi. Başvuruyu yeniden açıp güncel durumu kontrol edin.')}</p>` +
            link(c, '/reviews?id=' + id, tr('Review application', 'Başvuruyu incele'), true),
          user
        ),
        409
      );
    return c.redirect(url(c, outcome === 'first' ? '/reviews?id=' + id : '/reviews'), 303);
  });
}
