import { edition } from '../src/release/hodeconnect/content.ts';
import { operationsMail } from './support/hodeconnect.ts';
import { eligible as mailEligible } from '../src/release/hodeconnect/intent.ts';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Hono } from 'hono';
import { randomToken, generateTotpSecret, sha256Hex } from '../src/lib/crypto.ts';
import { Continuity } from '../src/release/operations/continuity.ts';
import { Store, day, minute, origins, type Staff } from '../src/release/core.ts';
import { portals } from '../src/release/app.ts';
import { invalidate, issue } from '../src/release/accounts/sessions.ts';
import { applyPageRoles, staffed, teamRole } from '../src/release/team/routes.ts';
import { template, settings } from '../src/release/admissions/proposal.ts';
import { seats, platform } from '../src/release/team/authority.ts';
import { validateTeam, type Role } from '../src/release/team/schema.ts';
import type { Request } from '../src/release/team/commands.ts';
import { registerPool, validateTerms } from '../src/release/operations/terms.ts';
import { publicLabels, validateLocales } from '../src/release/branding/locale-data.ts';
import { identity, services } from '../src/release/identity.ts';
import { authorized, getPage } from '../src/release/publication.ts';
import { hidden } from './support/admissions.ts';

const domain = 'example.org',
  other = 'example.net';
type Fields = Record<string, string | string[]>;
function fixture(t: TestContext) {
  let now = Date.UTC(2027, 0, 10, 9);
  const staff: Staff[] = ['one', 'two'].map((name) => ({
    name,
    identity: name,
    email: name + '@staff.test',
    roles: ['review', 'sales', 'support', 'integrations'],
    factor: generateTotpSecret(),
  }));
  const store = new Store(
    ':memory:',
    { staff, secret: randomToken(), from: 'from@staff.test', operations: true },
    () => now
  );
  const { db } = store;
  t.after(() => db.close());
  const { management, admin } = portals(store);
  for (const id of ['owner', 'deputy', 'spare', 'extra', 'neighbor', 'one', 'two']) {
    const person = staff.find((s) => s.name === id);
    db.run('INSERT INTO principals VALUES(?,?,?,?,0)', [
      id,
      person ? 'admin' : 'management',
      person?.email ?? id + '@member.test',
      person ? store.credential(person) : store.seal('factor/' + id, generateTotpSecret()),
    ]);
  }
  function create(name: string, id: string) {
    db.run('INSERT INTO trial_history VALUES(?,?,?)', ['trial-' + name, name, now]);
    db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [name, id, 'launch', now + 15 * day, now + 15 * day]);
  }
  create(domain, 'owner');
  create(other, 'neighbor');
  function page(id: string, name = domain) {
    const host = 'status.' + name;
    db.run(
      `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified)
      VALUES(?,?,?,?,?,'active','proof',?,?)`,
      [
        id,
        platform(store, name).owner,
        name,
        host,
        JSON.stringify({ services: ['API'], host, plan: 'launch', languages: ['en'], title: 'Example' }),
        now,
        now,
      ]
    );
    applyPageRoles(store, name, id);
  }
  const sessions = new Map<string, string>();
  async function login(id: string) {
    const mock = new Hono();
    mock.get('/', (c) => {
      issue(c, store, id, null);
      return c.text('ok');
    });
    const res = await mock.request('https://management.uptimefinch.com/');
    sessions.set(id, res.headers.get('set-cookie')!.split(';')[0]!);
  }
  async function http(id: string, path: string, fields?: Fields) {
    const staff = id === 'one' || id === 'two';
    const app = staff ? admin : management;
    const origin = staff ? origins.admin : origins.management;
    if (!sessions.has(id)) await login(id);
    const cookie = sessions.get(id)!;
    const digest = sha256Hex(cookie.split('=')[1]!);
    const csrf = db.get<{ csrf: string }>('SELECT csrf FROM sessions WHERE digest=?', [digest])?.csrf ?? '';
    const data = new URLSearchParams({ csrf });
    if (fields)
      for (const [key, values] of Object.entries(fields)) for (const value of [values].flat()) data.append(key, value);
    const response = await app.request(origin + path, {
      headers: { cookie, origin, 'x-real-ip': '192.0.2.1' },
      ...(fields ? { method: 'POST', body: data } : {}),
    });
    const updated = response.headers.get('set-cookie');
    if (updated) sessions.set(id, updated.split(';')[0]!);
    return response;
  }
  function proposal(target: string, role: Role[] = [], action = 'invite', page = ''): Fields {
    return {
      action,
      role,
      target,
      page,
      domain,
      version: String(platform(store, domain).version),
      operation: randomToken(18),
    };
  }
  function request(id: string) {
    return db.get<Request>('SELECT * FROM team_request WHERE id=?', [id])!;
  }
  function change(id: string, action: string): Fields {
    return { action, request: id, domain, version: String(request(id).version), operation: randomToken(18) };
  }
  const post = (who: string, fields: Fields) => http(who, '/team', fields);
  async function accepted(who: string, fields: Fields) {
    const res = await post(who, fields);
    assert.equal(res.status, 303, who + ' ' + fields.action);
    return new URL(res.headers.get('location')!, origins.management).searchParams.get('receipt')!;
  }
  async function approve(id: string, reviewer?: string) {
    if (reviewer) await accepted(reviewer, change(id, 'approve'));
    else {
      await accepted('one', change(id, 'approve'));
      await accepted('two', change(id, 'approve'));
    }
  }
  async function authorize(by: string, target: string, roles: Role[], reviewer?: string, page = '') {
    const id = await accepted(by, proposal(target, roles, 'invite', page));
    await approve(id, reviewer);
    await accepted(target, change(id, 'accept'));
    return id;
  }
  return {
    advance: (ms: number) => {
      now += ms;
    },
    store,
    db,
    create,
    page,
    http,
    login,
    post,
    proposal,
    request,
    change,
    accepted,
    approve,
    authorize,
  };
}

test('the invitation explains portal acceptance and the configured email channel in both languages', async (t) => {
  const { store, http } = fixture(t);
  const invite = async (lang: string) =>
    (await http('owner', '/team?domain=' + domain + '&view=invite&lang=' + lang)).text();
  assert.match(await invite('en'), /No invitation email is scheduled/u);
  assert.match(await invite('tr'), /Davet e-postası planlanmaz/u);
  operationsMail(store);
  assert.match(await invite('en'), /may receive an invitation email after approval/u);
  assert.match(await invite('tr'), /Onaydan sonra alıcıya davet e-postası gönderilebilir/u);
  store.config.hodeConnect!.operations!.mode = 'drain';
  assert.match(await invite('en'), /No invitation email is scheduled/u);
  assert.match(await invite('tr'), /Davet e-postası planlanmaz/u);
});

test('HodeConnect sends one invitation only after both approvals and stops on acceptance', async (t) => {
  const { store, accepted, change, proposal } = fixture(t);
  const mail = operationsMail(store);
  const id = await accepted('owner', proposal('deputy', ['admin', 'custodian']));
  await accepted('one', change(id, 'approve'));
  assert.equal(mail().length, 0);
  const approval = change(id, 'approve');
  await accepted('two', approval);
  await accepted('two', approval);
  assert.deepEqual(mail().map((j) => j.edition), [edition('team-invite')]);
  assert.ok(mailEligible(store, mail()[0]!));
  await accepted('deputy', change(id, 'accept'));
  assert.equal(mailEligible(store, mail()[0]!), false);
});

test('Launch reservations serialize by pool, expire, decline and accept once under independent review', async (t) => {
  const { db, store, create, http, post, proposal, accepted, change, request, approve, advance, login } = fixture(t);
  create('shared.example', 'owner');
  db.run('UPDATE platform_term SET pool=? WHERE domain=?', ['domain/' + domain, 'shared.example']);
  const custody = { ...proposal('spare', ['custodian'], 'custody'), replaces: 'deputy' };
  const first = proposal('deputy', ['admin', 'publisher', 'custodian']);
  const id = await accepted('owner', first);
  assert.equal(await accepted('owner', first), id);
  const conflict = await post('owner', custody);
  assert.equal(conflict.status, 409);
  assert.match(await conflict.text(), /name="replaces" value="deputy"/u);
  assert.equal((await post('owner', { ...first, target: 'spare' })).status, 409);
  assert.equal((await post('owner', change(id, 'approve'))).status, 403);
  assert.equal((await post('deputy', change(id, 'approve'))).status, 403);
  const stale = change(id, 'approve');
  await accepted('one', stale);
  await accepted('owner', change(id, 'resend'));
  assert.equal(request(id).generation, 2);
  assert.equal((await post('two', stale)).status, 409);
  await approve(id);
  assert.match(await (await http('deputy', '/team?lang=tr')).text(), /Kabul et/u);
  assert.doesNotMatch(await (await http('extra', '/team')).text(), new RegExp(id, 'u'));
  const accept = change(id, 'accept');
  assert.equal((await post('extra', accept)).status, 403);
  await accepted('deputy', accept);
  await accepted('deputy', accept);
  assert.equal((await post('deputy', change(id, 'accept'))).status, 409);
  assert.deepEqual(seats(store, domain), { used: 2, reserved: 0, limit: 3 });
  const a = proposal('spare', ['viewer']);
  const b = { ...proposal('extra', ['responder']), domain: 'shared.example', version: '1' };
  const results = await Promise.all([post('owner', a), post('owner', b)]);
  assert.deepEqual(
    results.map((x) => x.status).sort((a, b) => a - b),
    [303, 409]
  );
  assert.deepEqual(seats(store, domain), { used: 2, reserved: 1, limit: 3 });
  const pending = db.get<{ id: string; domain: string }>("SELECT id,domain FROM team_request WHERE state='review'")!;
  await accepted('owner', { ...change(pending.id, 'cancel'), domain: pending.domain });
  const next = await accepted('owner', proposal('spare', ['viewer']));
  await approve(next, 'deputy');
  await accepted('spare', change(next, 'decline'));
  const expiring = await accepted('owner', proposal('extra', ['viewer']));
  advance(day);
  assert.equal(seats(store, domain).reserved, 0);
  await login('owner');
  await accepted('owner', change(expiring, 'expire'));
  assert.equal(request(expiring).state, 'expired');
  advance(91 * day);
  store.expireCustomerData();
  assert.equal(request(expiring), undefined);
  assert.equal(request(next), undefined);
  assert.equal(request(pending.id), undefined);
  assert.equal(request(id).state, 'accepted');
  assert.equal(db.get('SELECT 1 FROM team_vote WHERE request=?', [next]), undefined);
  assert.ok(db.get('SELECT 1 FROM team_vote WHERE request=?', [id]));
  assert.equal(db.get('SELECT 1 FROM letters'), undefined);
  validateTeam(db.raw);
});

test('Launch bootstrap assigns overlapping duties with no implied publisher, and protects the last custodian', async (t) => {
  const { store, db, authorize, accepted, proposal, approve, post, change, http } = fixture(t);
  assert.equal(staffed(store, domain), false);
  assert.equal(teamRole(store, domain, 'owner', 'publisher'), false);
  await authorize('owner', 'deputy', ['admin', 'custodian', 'publisher']);
  await authorize('deputy', 'owner', ['backup', 'custodian']);
  assert.equal(staffed(store, domain), true);
  assert.equal(seats(store, domain).used, 2);
  assert.equal(teamRole(store, other, 'owner', 'backup'), false);
  assert.equal((await http('neighbor', '/team?domain=' + domain)).status, 403);
  const removal = await accepted('owner', proposal('deputy', ['custodian'], 'remove'));
  assert.equal((await post('deputy', change(removal, 'cancel'))).status, 403);
  await accepted('one', change(removal, 'approve'));
  assert.equal((await post('two', change(removal, 'approve'))).status, 409);
  assert.ok(teamRole(store, domain, 'deputy', 'custodian'));
  const replacement = await accepted('owner', { ...proposal('spare', ['custodian'], 'custody'), replaces: 'deputy' });
  assert.equal((await post('deputy', change(replacement, 'cancel'))).status, 403);
  await approve(replacement);
  await accepted('spare', change(replacement, 'accept'));
  assert.ok(teamRole(store, domain, 'spare', 'custodian'));
  assert.equal(teamRole(store, domain, 'deputy', 'custodian'), false);
  assert.equal(staffed(store, domain), true);
  validateTeam(db.raw);
});

for (const purpose of ['transfer', 'custody'])
  test('Full Launch pool permits a net zero ' + purpose, async (t) => {
    const { store, db, authorize, accepted, proposal, approve, change } = fixture(t);
    await authorize('owner', 'deputy', ['admin', 'publisher', 'custodian']);
    await authorize('deputy', 'spare', ['custodian'], 'owner');
    assert.equal(seats(store, domain).used, 3);
    const fields =
      purpose === 'custody'
        ? { ...proposal('extra', ['custodian'], purpose), replaces: 'spare' }
        : proposal('extra', [], purpose);
    const id = await accepted('owner', fields);
    assert.equal(seats(store, domain).reserved, 0);
    await approve(id);
    await accepted('extra', change(id, 'accept'));
    assert.equal(seats(store, domain).used, purpose === 'transfer' ? 1 : 3);
    if (purpose === 'custody') assert.ok(teamRole(store, domain, 'extra', 'custodian'));
    else assert.equal(platform(store, domain).owner, 'extra');
    validateTeam(db.raw);
  });

test('Revocation fences scheduled work, old votes and direct page rights without affecting the neighbor', async (t) => {
  const { store, db, authorize, accepted, proposal, post, change, approve, page, http, request, login } = fixture(t);
  await authorize('owner', 'deputy', ['admin', 'custodian', 'publisher']);
  page('a');
  page('b', other);
  assert.equal(teamRole(store, domain, 'deputy', 'publisher', 'b'), false);
  assert.equal((await post('owner', proposal('spare', ['publisher'], 'invite', 'b'))).status, 403);
  await authorize('owner', 'spare', ['publisher'], 'deputy', 'a');
  assert.ok(teamRole(store, domain, 'spare', 'publisher', 'a'));
  assert.equal(teamRole(store, domain, 'spare', 'publisher'), false);
  const remove = await accepted('owner', proposal('spare', ['publisher'], 'remove', 'a'));
  await approve(remove, 'deputy');
  assert.equal((await http('spare', '/team')).status, 401);
  assert.equal(db.get("SELECT 1 FROM members WHERE principal='spare'"), undefined);
  assert.equal(
    db.get<{ generation: number }>("SELECT generation FROM editorial_grant WHERE page='a' AND principal='spare'")
      ?.generation,
    1
  );
  const pending = await accepted('owner', proposal('spare', ['support']));
  await approve(pending, 'deputy');
  await login('spare');
  invalidate(store, 'deputy', 'suspended');
  assert.equal(teamRole(store, domain, 'deputy', 'publisher', 'a'), false);
  assert.equal(request(pending).state, 'cancelled');
  assert.equal((await post('spare', change(pending, 'accept'))).status, 409);
  assert.equal(teamRole(store, domain, 'spare', 'support'), false);
  assert.equal(platform(store, other).owner, 'neighbor');
  validateTeam(db.raw);
});

test('A failed independent transfer checkpoint requeues only the withdrawn public claim', async (t) => {
  const { store, db, accepted, proposal, approve, page, post, change, login } = fixture(t);
  page('a');
  page('b', other);
  const ledger = new Continuity(store, ':memory:', true);
  t.after(() => ledger.db.close());
  const id = await accepted('owner', proposal('extra', [], 'transfer'));
  await approve(id);
  await login('extra');
  const withdrawn = new Set<string>();
  store.invalidateProjection = (host) => {
    withdrawn.add(host);
  };
  db.run('UPDATE pages SET dirty=0,retry=123');
  ledger.db.exec('PRAGMA query_only=ON');
  const rejected = await post('extra', change(id, 'accept'));
  assert.equal(rejected.status, 503);
  assert.equal(rejected.headers.has('set-cookie'), false);
  assert.deepEqual([...withdrawn], ['status.' + domain]);
  assert.ok(db.get("SELECT 1 FROM pages WHERE id='a' AND owner='owner' AND dirty=1 AND retry=0"));
  assert.ok(db.get("SELECT 1 FROM pages WHERE id='b' AND owner='neighbor' AND dirty=0 AND retry=123"));
  assert.equal(db.get('SELECT 1 FROM team_transfer'), undefined);
  ledger.db.exec('PRAGMA query_only=OFF');
  await accepted('extra', change(id, 'accept'));
  assert.equal(platform(store, domain).owner, 'extra');
});

test('A transfer retires the old binding and preserves the original trial and promotion beneficiary', async (t) => {
  const { store, db, accepted, proposal, change, approve, page, advance, authorize } = fixture(t);
  page('a');
  page('b', other);
  await authorize('owner', 'deputy', ['admin', 'publisher']);
  db.run(
    `INSERT INTO enrollment(page,binding,generation,lookup,verified,manage)
    SELECT page,binding,'old','lookup',?,'manage' FROM page_identity WHERE page='a'`,
    [store.now]
  );
  db.run("INSERT INTO destination VALUES('old','private')");
  db.run(
    `INSERT INTO delivery_intent(id,domain,page,binding,challenge,due,created,expires)
    SELECT 'queued',?,page,binding,'token',?,?,? FROM page_identity WHERE page='a'`,
    [domain, store.now, store.now, store.now + day]
  );
  const end = store.now + 15 * day;
  db.run(`INSERT INTO promotions VALUES('promo','use','hash','trial','days',1,NULL,NULL,?,?,1,1,1,NULL,NULL)`, [
    store.now,
    store.now + day,
  ]);
  db.run("INSERT INTO grants VALUES(?,'promo','owner',?,NULL,?)", [domain, store.now, end + day]);
  db.run('UPDATE platforms SET until=? WHERE domain=?', [end + day, domain]);
  advance(minute);
  const id = await accepted('owner', proposal('deputy', [], 'transfer'));
  await approve(id);
  await accepted('deputy', change(id, 'accept'));
  assert.equal(platform(store, domain).owner, 'deputy');
  assert.equal(platform(store, other).owner, 'neighbor');
  assert.equal(db.get<{ n: number }>("SELECT count(*) n FROM host_claim WHERE page='a'")!.n, 2);
  assert.equal(db.get<{ verified: number }>("SELECT verified FROM pages WHERE id='a'")!.verified, 0);
  assert.equal(db.get<{ hardEnd: number }>('SELECT hardEnd FROM platform_term WHERE domain=?', [domain])!.hardEnd, end);
  assert.equal(
    db.get<{ beneficiary: string }>('SELECT beneficiary FROM grant_attribution WHERE domain=?', [domain])!.beneficiary,
    'owner'
  );
  assert.equal(db.get('SELECT 1 FROM destination'), undefined);
  assert.equal(db.get('SELECT 1 FROM enrollment WHERE withdrawn IS NULL'), undefined);
  assert.equal(db.get<{ state: string }>('SELECT state FROM delivery_intent')!.state, 'withheld');
  assert.equal(teamRole(store, domain, 'deputy', 'publisher', 'a'), false);
  validateTeam(db.raw);
  validateTerms(db.raw);
});

function privateLaunch(t: TestContext) {
  const env = fixture(t);
  const { db, store } = env;
  const draft = template('trial', 'launch', 'en');
  draft.host = 'status.' + domain;
  draft.domain = domain;
  draft.title = 'Subscription service';
  const manifest = JSON.stringify(draft.manifest);
  registerPool(store, domain, 'org');
  store.config.hosts = [draft.host];
  store.config.prove = async (_domain, host, proof) => host === draft.host && proof === 'proof';
  db.run(
    `INSERT INTO admission_application(id,owner,origin,locale,plan,offer,state,version,candidate,updated,proof,digest)
    VALUES('trial','owner','self','en','launch','pilot','ready',1,?,?,'proof','digest')`,
    [JSON.stringify(draft), store.now]
  );
  db.run(`INSERT INTO admission_workspace VALUES('trial','trial','owner',?,'org',?,?,?,?,?,'receipt',?,'proof')`, [
    domain,
    'trial-' + domain,
    draft.host,
    manifest,
    settings(draft),
    'digest',
    store.now,
  ]);
  return env;
}

async function openLaunch(t: TestContext) {
  const env = privateLaunch(t);
  const { db, http, authorize } = env;
  const open = () => http('owner', '/opening', { id: 'trial', action: 'open', receipt: 'receipt' });
  assert.equal((await open()).status, 409);
  assert.equal(db.get('SELECT 1 FROM pages'), undefined);
  await authorize('owner', 'deputy', ['admin', 'publisher', 'custodian']);
  assert.equal((await open()).status, 409);
  await authorize('deputy', 'owner', ['custodian', 'backup']);
  assert.equal((await open()).status, 303);
  assert.equal((await open()).status, 303);
  assert.equal(db.all('SELECT * FROM pages').length, 1);
  assert.equal(
    db.get<{ role: string }>("SELECT role FROM members WHERE page='trial' AND principal='deputy'")?.role,
    'editor'
  );
  return env;
}

test('The new owner can prove a transfer before first opening with the rotated TXT value', async (t) => {
  const { store, http, login, accepted, proposal, approve, change, authorize } = privateLaunch(t);
  const request = await accepted('owner', proposal('deputy', [], 'transfer'));
  await approve(request);
  await accepted('deputy', change(request, 'accept'));
  await login('owner');
  const path = '/opening?id=trial';
  assert.equal((await http('owner', path)).status, 403);
  const html = await (await http('deputy', path + '&lang=tr')).text();
  assert.match(html, /_uptimefinch\.example\.org/u);
  const proof = /<code>(uf-[\w-]+)<\/code>/u.exec(html)?.[1];
  assert.ok(proof);
  await authorize('deputy', 'spare', ['admin', 'publisher', 'custodian']);
  await authorize('spare', 'deputy', ['custodian', 'backup']);
  const open = () => http('deputy', '/opening', { id: 'trial', action: 'open', receipt: 'receipt' });
  assert.equal((await open()).status, 409);
  store.config.prove = async (name, host, value) => name === domain && host === 'status.' + domain && value === proof;
  assert.equal((await open()).status, 303);
  assert.ok(!(await (await http('deputy', path)).text()).includes(proof));
});

test('Billing and custody changes preserve queued publication grants', async (t) => {
  const { db, accepted, proposal, approve, change, authorize, advance, store } = await openLaunch(t);
  const grants = () => db.all("SELECT principal,generation FROM editorial_grant WHERE page='trial' ORDER BY principal");
  const original = grants();
  await authorize('owner', 'deputy', ['billing']);
  assert.deepEqual(grants(), original);
  const removal = await accepted('owner', proposal('deputy', ['billing'], 'remove'));
  await approve(removal);
  const custody = await accepted('owner', { ...proposal('spare', ['custodian'], 'custody'), replaces: 'deputy' });
  await approve(custody);
  await accepted('spare', change(custody, 'accept'));
  assert.deepEqual(grants(), original);
  advance(91 * day);
  store.cleanup();
  assert.ok(db.get("SELECT 1 FROM team_receipt WHERE request=? AND action='approve'", [removal]));
  validateTeam(db.raw);
});

test('Private Launch can bind only after consent to all duties. Losing authority stops a pending review', async (t) => {
  const { db, post, accepted, proposal, change, advance, login } = await openLaunch(t);
  const request = await accepted('owner', proposal('spare', ['viewer']));
  await login('owner');
  assert.equal((await post('deputy', change(request, 'approve'))).status, 403);
  await accepted('owner', change(request, 'resend'));
  advance(5 * minute);
  assert.equal((await post('deputy', change(request, 'approve'))).status, 401);
  validateTeam(db.raw);
});

test('A promotion extends a transferred term without reopening. The new owner confirms fresh service names', async (t) => {
  const { db, store, http, accepted, proposal, approve, change, authorize } = await openLaunch(t);
  const initial = platform(store, domain);
  const request = await accepted('owner', proposal('deputy', [], 'transfer'));
  await approve(request);
  await accepted('deputy', change(request, 'accept'));
  const current = () => getPage(store, 'trial').r;
  const version = () => ({ id: 'trial', version: String(current().version) });
  const { binding } = identity(store, 'trial');
  const key = services(store, 'trial')[0]!.publicKey;
  assert.equal(publicLabels(store, 'trial', binding), undefined);
  store.config.prove = async () => true;
  db.run("INSERT INTO promotions VALUES('promo','use',?,'trial','days',1,NULL,NULL,?,?,1,1,1,NULL,NULL)", [
    store.hash('code', 'local'),
    store.now,
    store.now + day,
  ]);
  const preview = await http('deputy', '/redeem', { ...version(), action: 'preview', code: 'local' });
  assert.equal(preview.status, 200);
  const html = await preview.text();
  const applied = await http('deputy', '/redeem', {
    ...version(),
    action: 'apply',
    promotion: hidden(html, 'promotion'),
    stamp: hidden(html, 'stamp'),
    at: hidden(html, 'at'),
  });
  assert.equal(applied.status, 303);
  assert.equal(platform(store, domain).until, initial.until + day);
  assert.equal(authorized(store, current()), false);
  const renew = (fields: Fields) => http('deputy', '/opening/renew', { ...version(), ...fields });
  assert.equal((await renew({})).status, 409);
  await authorize('deputy', 'spare', ['admin', 'publisher', 'custodian']);
  await authorize('spare', 'deputy', ['custodian', 'backup']);
  const form = await (await http('deputy', '/page?id=trial&lang=tr')).text();
  assert.match(form, /Herkese açık hizmet adlarını inceleyin/u);
  assert.equal(hidden(form, key + '_en'), 'API');
  assert.equal((await renew({})).status, 409);
  const names = { reviewLabels: 'on', [key + '_en']: 'API' };
  assert.equal((await renew(names)).status, 422);
  assert.equal((await renew({ ...names, [key + '_tr']: ['Hizmet', 'Başka'] })).status, 400);
  assert.equal(publicLabels(store, 'trial', binding), undefined);
  assert.equal(authorized(store, current()), false);
  assert.equal((await renew({ ...names, [key + '_tr']: 'Hizmet' })).status, 303);
  assert.deepEqual(publicLabels(store, 'trial', binding)?.[key], { en: 'API', tr: 'Hizmet' });
  assert.equal(authorized(store, current()), true);
  assert.equal(db.all('SELECT 1 FROM opening_service WHERE publicKey=?', [key]).length, 2);
  db.run("UPDATE pages SET verified=0 WHERE id='trial'");
  assert.equal((await renew({})).status, 303);
  assert.deepEqual(publicLabels(store, 'trial', binding)?.[key], { en: 'API', tr: 'Hizmet' });
  validateLocales(db.raw);
  validateTerms(db.raw);
  validateTeam(db.raw);
});

test('Recipient and grant evidence cannot be changed by replaying a receipt or a stale review', async (t) => {
  const { db, store, accepted, approve, change, proposal, post, http } = fixture(t);
  const first = proposal('spare', ['admin', 'viewer']);
  assert.equal((await post('owner', { ...first, unrecognized: 'value' })).status, 400);
  assert.equal((await post('owner', { ...first, role: ['admin', 'admin'] })).status, 422);
  const old = await accepted('owner', first);
  await approve(old);
  const second = await accepted('owner', proposal('deputy', ['admin']));
  await approve(second);
  await accepted('deputy', change(second, 'accept'));
  assert.equal((await post('spare', change(old, 'accept'))).status, 403);
  assert.ok(!teamRole(store, domain, 'spare', 'viewer'));
  await accepted('owner', change(old, 'resend'));
  await approve(old, 'deputy');
  await accepted('spare', change(old, 'accept'));
  assert.ok(teamRole(store, domain, 'spare', 'viewer'));
  assert.equal((await http('spare', '/team?domain=' + other)).status, 403);
  db.run("UPDATE team_grant SET role='privacy' WHERE principal='spare' AND role='viewer'");
  assert.throws(() => validateTeam(db.raw), /Invalid team evidence/u);
});

test('team directory groups accepted people, separates inherited roles and confines contacts to managers', async (t) => {
  const { page, authorize, http, accepted, proposal, change } = fixture(t);
  page('a');
  const invitation = await accepted('owner', proposal('extra', ['viewer']));
  assert.doesNotMatch(await (await http('owner', '/team?domain=' + domain + '&view=requests')).text(), /extra@/u);
  await accepted('owner', change(invitation, 'cancel'));
  await authorize('owner', 'deputy', ['admin', 'publisher', 'custodian']);
  await authorize('owner', 'spare', ['backup', 'custodian'], 'deputy');
  await authorize('owner', 'spare', ['support'], 'deputy', 'a');
  const path = '/team?lang=tr&domain=' + domain;
  const list = await (await http('owner', path)).text();
  assert.equal(list.match(/class="team-person"/gu)?.length, 3);
  assert.equal(list.match(/spare@member.test/gu)?.length, 1);
  assert.doesNotMatch(list, /neighbor@|extra@|example\.net/u);
  const person = list.split('spare@member.test')[1]!.match(/person=([\w-]+)/u)![1]!;
  const home = await (await http('owner', '/?lang=tr')).text();
  assert.match(home, /team\?domain=example\.org&amp;scope=a/u);
  const invite = await (await http('owner', path + '&view=invite&scope=a&person=' + person)).text();
  assert.match(invite, /name="target" value="spare"/u);
  assert.match(invite, /value="support" disabled/u);
  assert.match(invite, /Platformda da atanmış/u);
  const detail = path + '&view=member&person=' + person;
  const scoped = await (await http('owner', detail + '&scope=a')).text();
  assert.match(scoped, /Platformdan geliyor/u);
  assert.match(scoped, /Tüm rolleri gör/u);
  assert.doesNotMatch(scoped, /Kurtarma sorumlusu/u);
  const member = await (await http('owner', detail)).text();
  assert.match(member, /Önce başka birine/u);
  assert.match(member, /name="role" value="support"/u);
  assert.doesNotMatch(member, /name="role" value="(?:backup|custodian)"/u);
  const filtered = await (await http('owner', path + '&scope=a&role=support')).text();
  assert.equal(filtered.match(/class="team-person"/gu)?.length, 1);
  assert.match(filtered, /Bu sayfa[\s\S]*Destek[\s\S]*Platformdan[\s\S]*Yedek yayıncı/u);
  assert.doesNotMatch(filtered, /owner@|deputy@/u);
  const own = await (await http('spare', '/team?lang=tr')).text();
  assert.match(own, /status\.example\.org/u);
  assert.match(own, /Kurtarma sorumlusu/u);
  assert.doesNotMatch(own, /@member\.test|view=member/u);
  for (const actor of ['spare', 'neighbor', 'deputy']) assert.equal((await http(actor, detail)).status, 403);
  assert.equal((await http('owner', path + '&scope=foreign')).status, 403);
});

test('changing invitation scope and language is a preview, conflicts preserve input without expanding access', async (t) => {
  const { page, db, post, proposal, http } = fixture(t);
  page('a');
  const preview = proposal('spare', ['viewer', 'admin'], 'scope', 'a');
  const res = await http('owner', '/team?lang=tr', preview);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /name="target" value="spare"/u);
  assert.match(body, /value="a"[^>]* selected/u);
  assert.match(body, /value="viewer" checked/u);
  assert.match(body, /data-platform-only hidden/u);
  assert.match(body, /value="admin" disabled/u);
  const refreshed = await post('owner', { ...preview, action: 'invite', shownScope: '', role: 'viewer' });
  assert.equal(refreshed.status, 200);
  assert.match(await refreshed.text(), /data-platform-only hidden/u);
  assert.equal((await post('neighbor', preview)).status, 403);
  assert.equal((await post('owner', { ...preview, action: 'invite' })).status, 422);
  const stale = await post('owner', { ...preview, action: 'invite', version: '99', role: 'viewer' });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /value="viewer" checked/u);
  const gone = await post('owner', { ...preview, page: 'gone' });
  assert.doesNotMatch(await gone.text(), /id="team-invite"/u);
  assert.equal(db.get('SELECT 1 FROM team_request'), undefined);
});

test('dashboard points invitees to acceptance and hides expired approvals until review restarts', async (t) => {
  const { http, advance, accepted, proposal, approve, change, login } = fixture(t);
  const id = await accepted('owner', proposal('extra', ['billing']));
  await approve(id);
  const home = await (await http('extra', '/?lang=tr')).text();
  assert.match(home, /Davetleri incele/u);
  const inbox = async () => (await http('extra', '/team?view=mine&lang=tr')).text();
  assert.match(await inbox(), /value="accept"/u);
  advance(15 * minute);
  await login('extra');
  const expired = await inbox();
  assert.match(expired, /Yeniden inceleme gerekli/u);
  assert.doesNotMatch(expired, /value="accept"/u);
  assert.equal((await http('extra', '/team', change(id, 'accept'))).status, 403);
});

test('billing-only members find their work on the dashboard without a page or roster', async (t) => {
  const { authorize, http } = fixture(t);
  await authorize('owner', 'extra', ['billing']);
  const home = await (await http('extra', '/?lang=tr')).text();
  assert.match(home, /Ekip yetkileriniz/u);
  assert.match(home, /href="\/billing\?/u);
  assert.doesNotMatch(home, /owner@member.test/u);
});

test('a manager switching platforms cannot reuse a member link or mix the two rosters', async (t) => {
  const { create, authorize, http } = fixture(t);
  create('second.example.com', 'owner');
  await authorize('owner', 'spare', ['viewer']);
  const picker = await (await http('owner', '/team?lang=tr')).text();
  assert.match(picker, /second\.example\.com/u);
  assert.match(picker, /example\.org/u);
  assert.doesNotMatch(picker, /spare@|example\.net/u);
  const first = await (await http('owner', '/team?domain=' + domain)).text();
  const key = first.split('spare@member.test')[1]!.match(/person=([\w-]+)/u)![1]!;
  const otherPlatform = '/team?domain=second.example.com';
  assert.doesNotMatch(await (await http('owner', otherPlatform)).text(), /spare@/u);
  assert.equal((await http('owner', otherPlatform + '&view=invite&person=' + key)).status, 403);
  assert.equal((await http('spare', otherPlatform)).status, 403);
});

test('Page settings reflect effective editorial access and exclude neighboring platforms', async (t) => {
  const { store, page, authorize, http } = fixture(t);
  await authorize('owner', 'deputy', ['admin', 'publisher', 'custodian']);
  page('a');
  page('b', other);
  store.config.hosts = ['status.' + domain, 'status.' + other];
  const own = await (await http('owner', '/settings?id=a')).text();
  assert.match(own, /\/brand\?id=a/u);
  assert.doesNotMatch(own, /\/updates\?id=a|tab=delivery/u);
  const publisher = await (await http('deputy', '/settings?id=a')).text();
  assert.match(publisher, /\/updates\?id=a/u);
  assert.match(publisher, /tab=delivery/u);
  assert.match(publisher, /Primary publisher/u);
  assert.doesNotMatch(publisher, /\/brand\?id=a|tab=design|status.example.net/u);
  assert.equal((await http('deputy', '/settings?id=b')).status, 404);
  await authorize('owner', 'spare', ['viewer'], 'deputy', 'a');
  const read = await (await http('spare', '/settings?id=a')).text();
  assert.match(read, /Viewer/u);
  assert.doesNotMatch(read, /\/updates\?id=a|tab=delivery|\/brand\?id=a|\/billing\?domain=/u);
});
