import { poolUsage, reservedUsage } from '../monitoring/capacity.ts';
import { carryRequests, preference } from '../monitoring/requests.ts';
import type { Candidate } from '../admissions/proposal.ts';
import type { Context, Hono } from 'hono';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import type { OnboardingManifest } from '../../integrations/manifest.ts';
import { checkProbeHost } from '../admissions/proposal.ts';
import { freshActor } from '../accounts/sessions.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  input,
  link,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { applyPageRoles, checkCapacity, staffed } from '../team/authority.ts';
import { identity, services } from '../identity.ts';
import { getPage, oneLine, recordName, validate, type PageRecord } from '../publication.ts';
import { languages, type Setup } from '../public.ts';
import { labelBlockers, type Labels } from '../branding/locale-data.ts';

interface Ready {
  id: string;
  domain: string;
  host: string;
  proof: string;
  manifest: string;
  settings: string;
  receipt: string;
  plan: Plan;
  until: number;
  pool: string;
  organization: string;
}

function ready(store: Store, owner: string, id: string) {
  const item = store.db.get<Ready>(
    `SELECT w.*,p.plan,p.until,t.pool FROM admission_workspace w
    JOIN platforms p USING(domain,owner) JOIN platform_term t USING(domain)
    WHERE w.id=? AND w.owner=? AND t.retired IS NULL`,
    [id, owner]
  );
  check(item, 403);
  return item;
}

function gates(store: Store, item: Ready) {
  const used = store.db.get<{ n: number }>(
    `SELECT EXISTS(SELECT 1 FROM restricted_binding WHERE pool=? AND state IN ('active','pending') AND (state='active' OR expires>?)) + count(*) n FROM pages p JOIN platform_term t USING(domain)
    WHERE t.pool=? AND t.retired IS NULL AND p.state='active'`,
    [item.pool, store.now, item.pool]
  )!.n;
  return {
    staff: staffed(store, item.domain),
    host: !!store.config.hosts?.includes(item.host) && !!store.config.prove,
    term: item.until > store.now && used < PLANS[item.plan].pages && !store.onHold(),
  };
}

function bind(store: Store, item: Ready, user: Actor) {
  const { db } = store;
  const { id, domain, host } = item;
  const { components } = JSON.parse(item.manifest) as OnboardingManifest;
  const { labels, ...copy } = JSON.parse(item.settings);
  const { settings } = validate({ ...copy, version: 1, host, services: components.map((c) => c.key) });
  check(settings.plan === item.plan && host.endsWith('.' + domain), 409);
  checkProbeHost(store, id, host);
  checkCapacity(store, domain);
  const live = poolUsage(store, item.pool, store.now);
  const reserved = reservedUsage(store, item.organization, item.pool);
  const cap = PLANS[item.plan];
  check(live.checks + reserved.checks <= cap.checks && live.series + reserved.series <= cap.series, 409);
  check(!db.get('SELECT 1 FROM pages WHERE id=? OR host=?', [id, host]), 409);
  const now = store.now;
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,checked,dirty)
    VALUES(?,?,?,?,?,'active',?,?,?,?,1)`,
    [id, user.id, domain, host, JSON.stringify(settings), item.proof, now, now, now]
  );
  const { binding } = identity(store, id);
  const catalog = services(store, id);
  const mapped = Object.fromEntries(
    catalog.map(({ publicKey, label }) => {
      db.run('INSERT INTO opening_service VALUES(?,?,?,?)', [id, binding, label, publicKey]);
      return [publicKey, labels[label]];
    })
  );
  check(!labelBlockers(catalog, { ...settings, labels: mapped }).length, 409);
  db.run(
    `INSERT INTO page_locale(page,binding,revision,liveRevision,labels,updated)
    VALUES(?,?,1,1,?,?)`,
    [id, binding, JSON.stringify(mapped), now]
  );
  const record = db.get<{ candidate: string; version: number; owner: string }>(
    'SELECT a.candidate,a.version,a.owner FROM admission_application a JOIN admission_workspace w ON w.application=a.id AND w.digest=a.digest WHERE w.id=?',
    [id]
  );
  check(record, 409);
  const candidate = JSON.parse(record.candidate) as Candidate;
  // Use the reviewed label-to-key mapping once. A new host claim starts empty.
  const pending = [...(candidate.requests ?? [])];
  for (const { key, source } of components) {
    if (source.kind === 'manual') continue;
    const policy = store.config.monitoring?.targets.find(
      (x) =>
        x.page === id &&
        x.binding === record.version &&
        x.key === key &&
        x.source.targetRevision === source.targetRevision
    );
    if (source.kind === 'probe')
      check(policy && policy.expires > now && policy.source.kind === 'probe' && policy.source.url === source.url, 409);
    pending.push({ key, preference: preference(source, policy?.marker ?? '') });
  }
  if (record.owner === user.id) carryRequests(store, id, user.id, pending);
  applyPageRoles(store, domain, id);
  store.event(user.id, 'public_opening', id, 'operations', { page: id });
}

function opened(store: Store, item: Ready) {
  return !!store.db.get("SELECT 1 FROM pages WHERE id=? AND domain=? AND host=? AND state='active'", [
    item.id,
    item.domain,
    item.host,
  ]);
}

// The original manifest suggests names only for the same immutable service.
// A replacement claim has no locale approvals. An ordinary proof refresh
// keeps the current binding's settings and the pilot's shared names intact.
function renewalCatalog(store: Store, r: PageRecord) {
  const workspace = store.db.get<{ settings: string; binding: number }>(
    `SELECT w.settings,i.binding FROM admission_workspace w JOIN page_identity i ON i.page=w.id
     WHERE w.id=? AND w.domain=? AND w.owner=?
       AND NOT EXISTS (SELECT 1 FROM page_locale WHERE page=i.page AND binding=i.binding)`,
    [r.id, r.domain, r.owner]
  );
  if (!workspace) return;
  const catalog = store.db.all<{ publicKey: string; label: string; component: string | null }>(
    `SELECT s.publicKey,s.label,o.component FROM service s LEFT JOIN opening_service o
       ON o.page=s.page AND o.publicKey=s.publicKey
       AND o.binding=(SELECT min(binding) FROM opening_service WHERE page=?)
     WHERE s.page=? AND s.retiredAt IS NULL ORDER BY s.serviceId`,
    [r.id, r.id]
  );
  return { ...workspace, catalog };
}

export function renewalFields(c: Context, store: Store, r: PageRecord, settings: Setup) {
  const review = renewalCatalog(store, r);
  if (!review) return '';
  const { labels } = JSON.parse(review.settings) as { labels: Labels };
  const tr = t(c);
  const fields = review.catalog.flatMap(({ publicKey, label, component }) =>
    settings.languages.map((l) =>
      input(
        publicKey + '_' + l,
        ((component && labels[component]?.[l]) || label) + ' · ' + languages[l],
        (component && labels[component]?.[l]) || '',
        'required maxlength="240"'
      )
    )
  );
  return (
    '<fieldset><legend>' +
    tr('Review public service names', 'Herkese açık hizmet adlarını inceleyin') +
    '</legend>' +
    fields.join('') +
    '<label><input type="checkbox" name="reviewLabels" value="on" required> ' +
    tr('I approve these names for publication.', 'Bu adların yayımlanmasını onaylıyorum.') +
    '</label></fieldset>'
  );
}

function confirmLabels(store: Store, r: PageRecord, settings: Setup, f: URLSearchParams) {
  const review = renewalCatalog(store, r);
  if (!review) return;
  check(field(f, 'reviewLabels') === 'on', 409);
  const { catalog, binding } = review;
  const labels: Labels = {};
  for (const { publicKey, component } of catalog) {
    labels[publicKey] = Object.fromEntries(
      settings.languages.map((l) => [l, oneLine(field(f, publicKey + '_' + l), 240)])
    );
    if (component) store.db.run('INSERT INTO opening_service VALUES(?,?,?,?)', [r.id, binding, component, publicKey]);
  }
  check(catalog.length === settings.services.length && !labelBlockers(catalog, { ...settings, labels }).length);
  store.db.run('INSERT INTO page_locale(page,binding,revision,liveRevision,labels,updated) VALUES(?,?,1,1,?,?)', [
    r.id,
    binding,
    JSON.stringify(labels),
    store.now,
  ]);
}

async function open(store: Store, user: Actor, id: string, receipt: string) {
  freshActor(store, user);
  const item = ready(store, user.id, id);
  check(item.receipt === receipt, 409);
  if (opened(store, item)) return;
  check(Object.values(gates(store, item)).every(Boolean), 409);
  check(await store.config.prove?.(item.domain, item.host, item.proof), 409);
  store.db.transaction(() => {
    freshActor(store, user);
    const current = ready(store, user.id, id);
    check(current.receipt === receipt && current.host === item.host && current.proof === item.proof, 409);
    if (opened(store, current)) return;
    check(Object.values(gates(store, current)).every(Boolean), 409);
    bind(store, current, user);
  });
}

export function openingRoutes(management: Hono, store: Store) {
  management.post('/opening/renew', async (c) => {
    const current = account(c, store, 'management');
    store.limit('reprove', current.id, 20);
    const f = await body(c, 573440);
    const actor = account(c, store, 'management', f);
    check(actor.id === current.id, 403);
    const id = field(f, 'id');
    function authorizedOwner() {
      freshActor(store, actor);
      const { r, contract, role, settings } = getPage(store, id, actor, field(f, 'version'));
      check(role === 'owner' && contract && contract.until > store.now && !store.onHold(), 403);
      check(!r.verified && store.config.hosts?.includes(r.host) && staffed(store, r.domain), 409);
      return { r, settings };
    }
    const { r: before } = authorizedOwner();
    check(await store.config.prove?.(before.domain, before.host, before.proof), 409);
    store.db.transaction(() => {
      const { r: current, settings } = authorizedOwner();
      check(current.proof === before.proof && before.host === current.host, 409);
      confirmLabels(store, current, settings, f);
      store.db.run('UPDATE pages SET verified=?,checked=?,dirty=1,retry=0,version=version+1 WHERE id=?', [
        store.now,
        store.now,
        id,
      ]);
      store.event(actor.id, 'renew_ownership', id, 'operations', { page: id });
    });
    return c.redirect(url(c, '/page?id=' + id), 303);
  });
  management.get('/opening', (c) => {
    const user = account(c, store, 'management');
    const item = ready(store, user.id, c.req.query('id') ?? '');
    const tr = t(c);
    const { staff, host, term } = gates(store, item);
    const isOpen = opened(store, item);
    const proof =
      !isOpen && item.until > store.now
        ? `<p>TXT · ${esc(recordName(item.domain))} · <code>${esc(item.proof)}</code></p>`
        : '';
    const action = isOpen
      ? link(c, '/page?id=' + item.id, tr('Manage page', 'Sayfayı yönet'), true) +
        link(c, '/sources?id=' + item.id, tr('Monitoring connections', 'İzleme bağlantıları'))
      : staff && host && term
        ? form(
            c,
            '/opening',
            hidden('id', item.id) +
              hidden('receipt', item.receipt) +
              '<p>' +
              tr(
                'The title and service names will be public. This does not start monitoring or send mail. Verify your account within the last five minutes.',
                'Başlık ve hizmet adları herkese açılacak. İzleme başlamaz, e-posta gönderilmez. Son beş dakika içinde hesabınızı doğrulamış olmanız gerekir.'
              ) +
              '</p>' +
              button(tr('Open public page', 'Sayfayı herkese aç'), 'open'),
            user
          )
        : '<ul>' +
          (!staff
            ? '<li>' +
              tr(
                'Assign two administrators, two custodians and distinct primary and backup publishers.',
                'İki yönetici, iki sorumlu ve birbirinden farklı asıl ve yedek yayıncı atayın.'
              ) +
              '</li>'
            : '') +
          (!host
            ? '<li>' +
              tr(
                'Awaiting host approval and ownership verification.',
                'Adres onayı ve sahiplik doğrulaması bekleniyor.'
              ) +
              '</li>'
            : '') +
          (!term
            ? '<li>' +
              tr(
                'Check availability, plan dates and page capacity.',
                'Erişimi, paket tarihlerini ve sayfa sınırını kontrol edin.'
              ) +
              '</li>'
            : '') +
          '</ul>';
    return c.html(
      page(
        c,
        'management',
        tr('Public opening', 'Herkese açık yayın'),
        '<section><h2>' +
          esc(item.host) +
          '</h2>' +
          proof +
          action +
          '</section><div class="row">' +
          link(c, '/applications/workspace?id=' + item.id, tr('Review private preview', 'Özel önizlemeyi incele')) +
          link(c, '/team?domain=' + item.domain + '&view=duties', tr('Team duties', 'Ekip görevleri')) +
          link(c, '/account', tr('Verify account', 'Hesabı doğrula')) +
          '</div>',
        user
      )
    );
  });
  management.post('/opening', async (c) => {
    account(c, store, 'management');
    const f = await body(c);
    const user = account(c, store, 'management', f);
    store.limit('opening', user.id, 20);
    check(field(f, 'action') === 'open', 400);
    const id = field(f, 'id');
    await open(store, user, id, field(f, 'receipt'));
    return c.redirect(url(c, '/page?id=' + id), 303);
  });
}
