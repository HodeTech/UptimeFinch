import type { Hono } from 'hono';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import type { OnboardingManifest } from '../../integrations/manifest.ts';
import { freshActor } from '../accounts/sessions.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  link,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { applyPageRoles, checkCapacity, staffed } from '../team/authority.ts';
import { identity, services } from '../identity.ts';
import { getPage, validate } from '../publication.ts';
import { labelBlockers } from '../branding/locale-data.ts';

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
    `SELECT count(*) n FROM pages p JOIN platform_term t USING(domain)
    WHERE t.pool=? AND t.retired IS NULL AND p.state='active'`,
    [item.pool]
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
  checkCapacity(store, domain);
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
  applyPageRoles(store, domain, id);
  store.event(user.id, 'public_opening', id);
}

function opened(store: Store, item: Ready) {
  return !!store.db.get("SELECT 1 FROM pages WHERE id=? AND domain=? AND host=? AND state='active'", [
    item.id,
    item.domain,
    item.host,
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
    const f = await body(c);
    const actor = account(c, store, 'management', f);
    store.limit('reprove', actor.id, 20);
    const id = field(f, 'id');
    function authorizedOwner() {
      freshActor(store, actor);
      const { r, contract, role } = getPage(store, id, actor, field(f, 'version'));
      check(role === 'owner' && contract && contract.until > store.now && !store.onHold(), 403);
      check(!r.verified && store.config.hosts?.includes(r.host) && staffed(store, r.domain), 409);
      return r;
    }
    const before = authorizedOwner();
    check(await store.config.prove?.(before.domain, before.host, before.proof), 409);
    store.db.transaction(() => {
      const current = authorizedOwner();
      check(current.proof === before.proof && before.host === current.host, 409);
      store.db.run('UPDATE pages SET verified=?,checked=?,dirty=1,retry=0,version=version+1 WHERE id=?', [
        store.now,
        store.now,
        id,
      ]);
      store.event(actor.id, 'renew_ownership', id);
    });
    return c.redirect(url(c, '/page?id=' + id), 303);
  });
  management.get('/opening', (c) => {
    const user = account(c, store, 'management');
    const item = ready(store, user.id, c.req.query('id') ?? '');
    const tr = t(c);
    const { staff, host, term } = gates(store, item);
    const action = opened(store, item)
      ? link(c, '/page?id=' + item.id, tr('Manage page', 'Sayfayı yönet'), true)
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
          action +
          '</section><div class="row">' +
          link(c, '/applications/workspace?id=' + item.id, tr('Review private preview', 'Özel önizlemeyi incele')) +
          link(c, '/team?domain=' + item.domain, tr('Team duties', 'Ekip görevleri')) +
          link(c, '/account', tr('Verify account', 'Hesabı doğrula')) +
          '</div>',
        user
      )
    );
  });
  management.post('/opening', async (c) => {
    const f = await body(c);
    const user = account(c, store, 'management', f);
    store.limit('opening', user.id, 20);
    check(field(f, 'action') === 'open', 400);
    const id = field(f, 'id');
    await open(store, user, id, field(f, 'receipt'));
    return c.redirect(url(c, '/page?id=' + id), 303);
  });
}
