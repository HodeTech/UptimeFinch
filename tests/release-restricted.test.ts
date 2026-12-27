import { portals } from '../src/release/app.ts';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { release } from './support/release.ts';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { minute, day, Store, origins } from '../src/release/core.ts';
import { registerPool } from '../src/release/operations/terms.ts';
import { restrictedReader } from '../src/release/restricted/routes.ts';
import { acs, origin, entity } from '../src/release/restricted/federation.ts';
import type { Binding, Download, Member } from '../src/release/restricted/policy.ts';
import {
  available,
  readContent,
  closeRestricted,
  reconcileRestricted,
  saveContent,
  withdraw,
} from '../src/release/restricted/storage.ts';
import { validateRestricted } from '../src/release/restricted/schema.ts';

function keys() {
  const dir = mkdtempSync(join(tmpdir(), 'uf-saml-'));
  try {
    execFileSync(
      '/usr/bin/openssl',
      [
        'req',
        '-new',
        '-x509',
        '-nodes',
        '-sha256',
        '-newkey',
        'rsa:2048',
        '-keyout',
        'key.pem',
        '-out',
        'idp.pem',
        '-days',
        '90',
        '-subj',
        '/CN=synthetic.test',
      ],
      { cwd: dir, stdio: 'ignore' }
    );
    return {
      key: readFileSync(join(dir, 'key.pem'), 'utf8'),
      certificate: readFileSync(join(dir, 'idp.pem'), 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const one = keys(),
  two = keys();
function sign(xml: string, name: 'Response' | 'Assertion', privateKey: string) {
  const canonical = 'http://www.w3.org/2001/10/xml-exc-c14n#';
  const signer = new SignedXml({
    privateKey,
    canonicalizationAlgorithm: canonical,
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  });
  const xpath = "//*[local-name(.)='" + name + "']";
  signer.addReference({
    xpath,
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', canonical],
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
  });
  signer.computeSignature(xml, { location: { reference: xpath + "/*[local-name(.)='Issuer']", action: 'after' } });
  return signer.getSignedXml();
}
interface Options {
  issuer?: string;
  destination?: string;
  recipient?: string;
  audience?: string;
  request?: string;
  subject?: string;
  role?: string;
  key?: string;
  expired?: boolean;
  authenticated?: number;
  sessionEnd?: number;
  context?: string;
  status?: string;
}
function signed(b: Pick<Binding, 'issuer' | 'id'>, request: string, options: Options) {
  const {
    issuer = b.issuer,
    destination = acs,
    recipient = acs,
    audience = entity(b.id),
    subject = 'opaque-person',
    role = 'viewer',
    key = one.key,
  } = options;
  const correlation = options.request ?? request;
  const at = new Date(Date.now() - (options.expired ? 10 * minute : 1000)).toISOString();
  const expires = new Date(Date.now() + (options.expired ? -1 : 2) * minute).toISOString();
  const session = options.sessionEnd ? ' SessionNotOnOrAfter="' + new Date(options.sessionEnd).toISOString() + '"' : '';
  const xml = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_${randomToken()}" Version="2.0" IssueInstant="${at}">
 <saml:Issuer>${issuer}</saml:Issuer>
 <saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:persistent">${subject}</saml:NameID>
 <saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${correlation}" Recipient="${recipient}" NotOnOrAfter="${expires}"/></saml:SubjectConfirmation></saml:Subject>
 <saml:Conditions NotBefore="${at}" NotOnOrAfter="${expires}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>
 <saml:AuthnStatement AuthnInstant="${options.authenticated ? new Date(options.authenticated).toISOString() : at}"${session}><saml:AuthnContext><saml:AuthnContextClassRef>${options.context ?? 'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport'}</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>
 <saml:AttributeStatement><saml:Attribute Name="ufRole"><saml:AttributeValue>${role}</saml:AttributeValue></saml:Attribute><saml:Attribute Name="email"><saml:AttributeValue>same@synthetic.test</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>`;
  const response = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_${randomToken()}" Version="2.0" IssueInstant="${at}" InResponseTo="${correlation}" Destination="${destination}">
 <saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${issuer}</saml:Issuer>
 ${options.status === '' ? '' : `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:${options.status ?? 'Success'}"/></samlp:Status>`}
 ${sign(xml, 'Assertion', key)}</samlp:Response>`;
  return Buffer.from(sign(response, 'Response', key)).toString('base64');
}
type User = Awaited<ReturnType<ReturnType<typeof release>['signIn']>>;
const operation = () => randomToken(18);
function post(user: User, action: string, values: Record<string, string> = {}) {
  return user.post('/restricted', { operation: operation(), action, ...values });
}
function ref(b: { id: string; digest: string }) {
  return { id: b.id, digest: b.digest };
}
async function setup(t: TestContext) {
  const j = release(t, true),
    { store } = j,
    { db } = store;
  t.after(() => closeRestricted(store));
  j.advance(Date.now() - store.now);
  const reader = restrictedReader(store);
  const owner = await j.signIn('management', 'owner@one.test', 'scale');
  const other = await j.signIn('management', 'other@one.test', 'scale');
  for (const staff of store.config.staff) staff.reviewDomains = ['example.com', 'example.org'];
  const reviewer = await j.signIn('admin', 'alice@one.test');
  for (const [domain, id] of [
    ['example.com', owner.principal],
    ['example.org', other.principal],
  ] as const) {
    db.run("INSERT INTO platforms VALUES(?,?,'scale',?,?)", [domain, id, store.now + 15 * day, store.now + 15 * day]);
  }
  store.config.prove = async (domain, host, proof) =>
    host === 'status.' + domain &&
    !!db.get("SELECT 1 FROM restricted_binding WHERE domain=? AND proof=? AND state='pending'", [domain, proof]);
  function request(path: string, cookie = '', fields?: Record<string, string>, source = origin) {
    return Promise.resolve(
      reader.request(origin + path, {
        headers: { origin: source, cookie, 'x-real-ip': '192.0.2.4' },
        ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}),
      })
    );
  }
  function proposal(domain = 'example.com', cert = one) {
    const idp = domain === 'example.com' ? 'one' : 'two';
    return {
      domain,
      issuer: 'https://' + idp + '.invalid/idp',
      entry: 'https://' + idp + '.invalid/signin',
      certificate: cert.certificate,
      evidence: sha256Hex('synthetic review'),
      title: 'Unlisted ' + domain,
      report: 'Private report ' + domain,
      attachment: 'Attachment ' + domain,
    };
  }
  async function propose(user = owner, domain = 'example.com', cert = one) {
    const fields = { ...proposal(domain, cert), operation: operation() };
    assert.equal((await post(user, 'propose', fields)).status, 303);
    assert.equal((await post(user, 'propose', fields)).status, 303);
    return db.get<Binding>("SELECT * FROM restricted_binding WHERE domain=? AND state='pending'", [domain])!;
  }
  async function approve(b: Binding) {
    assert.equal((await post(reviewer, 'approve', ref(b))).status, 303);
    return b;
  }
  async function grant(b: Binding, user = owner, subject = 'opaque-person', role = 'viewer') {
    assert.equal((await post(user, 'grant', { ...ref(b), subject, days: '1', role })).status, 303);
    return db.get<Member>(
      'SELECT * FROM restricted_grant WHERE binding=? AND role=? AND revoked IS NULL ORDER BY rowid DESC',
      [b.id, role]
    )!;
  }
  async function begin(b: Binding, opts: Options = {}) {
    const res = await request('/signin/' + b.id);
    assert.equal(res.status, 303);
    const loc = new URL(res.headers.get('location')!);
    assert.equal(loc.origin, new URL(b.entry).origin);
    const xml = inflateRawSync(Buffer.from(loc.searchParams.get('SAMLRequest')!, 'base64')).toString();
    assert.ok(xml.includes(entity(b.id)));
    const id = xml.match(/\bID="([^"]+)"/u)![1]!;
    const browser = res.headers.get('set-cookie')!.split(';')[0]!;
    const fields = { RelayState: loc.searchParams.get('RelayState')!, SAMLResponse: signed(b, id, opts) };
    return (cookie = browser) => request('/saml/acs', cookie, fields, loc.origin);
  }
  async function login(b: Binding, opts: Options = {}) {
    const answer = await begin(b, opts);
    const res = await answer();
    assert.equal(res.status, 200);
    const cookie = res.headers
      .getSetCookie()
      .find((s) => s.startsWith('__Host-uf-private='))!
      .split(';')[0]!;
    const page = await request('/page/' + b.id, cookie);
    assert.equal(page.status, 200);
    const html = await page.text();
    const csrf = html.match(/name="csrf" value="([^"]+)"/u)![1]!;
    return { cookie, csrf, html, answer };
  }
  async function allow(b: Binding, g: Member) {
    assert.equal((await post(owner, 'request', { ...ref(b), member: g.id, purpose: 'Internal review' })).status, 303);
    const e = db.get<Download>('SELECT * FROM restricted_export WHERE member=? AND reviewer IS NULL', [g.id])!;
    assert.equal((await post(reviewer, 'allow', ref(e))).status, 303);
    return '/export/' + b.id + '/' + e.id;
  }
  return { ...j, db, owner, other, reviewer, request, proposal, propose, approve, grant, begin, login, allow };
}
test('two signed organizations share a synthetic email but no page, portal authority, attachment or export', async (t) => {
  const j = await setup(t);
  const a = await j.approve(await j.propose());
  const b = await j.approve(await j.propose(j.other, 'example.org', two));
  const g = await j.grant(a);
  await j.grant(b, j.other);
  const alice = await j.login(a);
  const bob = await j.login(b, { key: two.key });
  assert.match(alice.html, /Private report example.com/u);
  assert.match(bob.html, /Private report example.org/u);
  assert.equal((await alice.answer()).status, 403);
  assert.equal((await j.request('/page/' + a.id, bob.cookie)).status, 403);
  assert.equal((await j.request('/page/' + a.id, j.owner.token)).status, 403);
  assert.equal((await j.request('/page/' + a.id, j.reviewer.token)).status, 403);
  assert.equal((await j.request('/attachment/' + a.id, alice.cookie)).status, 200);
  assert.equal((await j.request('/attachment/' + a.id, bob.cookie)).status, 403);
  const first = await j.allow(a, g);
  assert.equal((await j.request(first, bob.cookie, { csrf: bob.csrf })).status, 403);
  assert.equal((await j.request(first, alice.cookie, { csrf: alice.csrf })).status, 200);
  assert.equal((await j.request(first, alice.cookie, { csrf: alice.csrf })).status, 403);
  const second = await j.allow(a, g);
  assert.equal((await post(j.other, 'revoke', { ...ref(a), member: g.id })).status, 403);
  assert.equal((await post(j.owner, 'revoke', { ...ref(a), member: g.id })).status, 303);
  for (const res of [
    await j.request('/page/' + a.id, alice.cookie),
    await j.request('/attachment/' + a.id, alice.cookie),
    await j.request(second, alice.cookie, { csrf: alice.csrf }),
  ]) {
    assert.equal(res.status, 403);
    assert.match(res.headers.get('cache-control')!, /no-store/u);
    assert.equal(res.headers.get('location'), null);
    assert.doesNotMatch(await res.text(), /Unlisted|example|Attachment|Private report/u);
  }
  assert.equal((await j.request('/page/' + b.id, bob.cookie)).status, 200);
  assert.equal((await (await j.begin(a))()).status, 403);
  validateRestricted(j.db.raw);
});
test('signed response scope, destination, role and correlation stay tenant specific', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  await j.grant(b);
  for (const mismatch of [
    { status: 'Responder' }, { status: '' },
    { issuer: 'https://two.invalid/idp' },
    { destination: origin + '/other' },
    { recipient: origin + '/other' },
    { audience: entity('elsewhere') },
    { request: '_different' },
    { subject: 'different-person' },
    { role: 'custodian' },
    { key: two.key },
    { expired: true },
  ]) {
    const result = await (await j.begin(b, mismatch))();
    assert.equal(result.status, 403, Object.keys(mismatch)[0]);
    assert.equal(result.headers.get('location'), null);
  }
  const answer = await j.begin(b);
  assert.equal((await answer('')).status, 403);
  assert.equal((await answer()).status, 200);
  assert.equal((await answer()).status, 403);
  assert.equal((await j.request('/page/' + b.id)).status, 403);
  const interrupted = await j.begin(b);
  j.advance(5 * minute);
  assert.equal((await interrupted()).status, 403);
});
test('verified metadata replacement retires prior issuer, audiences and in-flight requests', async (t) => {
  const j = await setup(t);
  const first = await j.approve(await j.propose());
  await j.grant(first);
  const viewer = await j.login(first),
    pending = await j.begin(first);
  const next = await j.propose(j.owner, 'example.com', two);
  const prove = j.store.config.prove;
  j.store.config.prove = async () => false;
  assert.equal((await post(j.reviewer, 'approve', ref(next))).status, 409);
  assert.equal((await j.request('/page/' + next.id, viewer.cookie)).status, 403);
  assert.equal((await j.request('/page/' + first.id, viewer.cookie)).status, 200);
  j.store.config.prove = prove;
  await j.approve(next);
  assert.equal((await pending()).status, 403);
  assert.equal((await j.request('/attachment/' + first.id, viewer.cookie)).status, 403);
  assert.equal((await j.request('/signin/' + first.id)).status, 403);
  assert.equal((await (await j.begin(next, { key: two.key }))()).status, 403);
  await j.grant(next);
  assert.equal((await (await j.begin(next))()).status, 403);
  const newer = await j.login(next, { key: two.key });
  const logout = await j.request('/logout/' + next.id + '?lang=tr', newer.cookie, { csrf: newer.csrf });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/u);
  assert.equal(logout.headers.get('location'), '/signed-out?lang=tr');
  const landing = await j.request(logout.headers.get('location')!);
  assert.equal(landing.status, 200);
  assert.match(landing.headers.get('cache-control')!, /no-store/u);
  const confirmation = await landing.text();
  assert.match(confirmation, /Oturum kapatıldı/u);
  assert.doesNotMatch(confirmation, /Unlisted|example|Attachment|Private report|<form/u);
  assert.equal((await j.request('/page/' + next.id, newer.cookie)).status, 403);
  validateRestricted(j.db.raw);
});
test('custodian is limited to holding the binding, viewer and operator remain separate', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  await j.grant(b);
  await j.grant(b, j.owner, 'staff-subject', 'custodian');
  const custodian = await j.login(b, { role: 'custodian', subject: 'staff-subject' });
  const viewer = await j.login(b);
  assert.doesNotMatch(custodian.html, /Unlisted|Private report/u);
  assert.equal((await j.request('/attachment/' + b.id, custodian.cookie)).status, 403);
  assert.equal((await j.request('/hold/' + b.id, viewer.cookie, { csrf: viewer.csrf })).status, 403);
  const hold = await j.request('/hold/' + b.id, custodian.cookie, { csrf: custodian.csrf });
  assert.equal(hold.status, 303);
  assert.throws(() => readContent(j.store, b));
  assert.match(hold.headers.get('set-cookie')!, /Max-Age=0/u);
  assert.equal(hold.headers.get('location'), '/withdrawn?lang=en');
  const landing = await j.request(hold.headers.get('location')!);
  assert.equal(landing.status, 200);
  assert.match(landing.headers.get('cache-control')!, /no-store/u);
  const confirmation = await landing.text();
  assert.match(confirmation, /Page withdrawn/u);
  assert.doesNotMatch(confirmation, /Unlisted|example|Attachment|Private report|<form/u);
  assert.equal((await j.request('/page/' + b.id, custodian.cookie)).status, 403);
  assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 403);
  assert.equal((await j.request('/signin/' + b.id)).status, 403);
  assert.equal((await j.owner.get('/restricted')).status, 200);
  validateRestricted(j.db.raw);
});
test('script-free proposal reviews keep reports private and honor ownership, hold and review authority', async (t) => {
  const j = await setup(t);
  const setupForm = await (await j.owner.get('/restricted?lang=tr')).text();
  assert.match(setupForm, /<select name="domain" required>/u);
  assert.match(setupForm, /value="example\.com"/u);
  assert.doesNotMatch(setupForm, /example\.org/u);
  const b = await j.propose();
  const own = await j.owner.get('/restricted?lang=tr');
  assert.equal(own.status, 200);
  const html = await own.text();
  assert.match(html, /Kısıtlı erişim/u);
  assert.ok(html.includes(b.proof));
  assert.doesNotMatch(html, /name="certificate"/u);
  const queue = await (await j.reviewer.get('/restricted')).text();
  assert.match(queue, /Verify and approve/u);
  assert.ok(queue.includes(acs) && queue.includes(entity(b.id)));
  assert.doesNotMatch(html + queue, /Unlisted|Private report|Attachment example/u);
  assert.ok(!(await (await j.other.get('/restricted')).text()).includes(b.proof));
  assert.equal((await j.request('/signin/' + b.id)).status, 403);
  const approve = await j.approve(b);
  const grant = await j.grant(approve);
  const viewer = await j.login(approve);
  const download = await j.allow(approve, grant);
  assert.equal((await j.owner.get('/restricted')).status, 200);
  assert.match(await (await j.request('/page/' + b.id, viewer.cookie)).text(), /Download once/u);
  j.store.onHold = () => true;
  assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 403);
  j.store.onHold = () => false;
  j.db.run('DELETE FROM sessions WHERE principal=?', [j.reviewer.principal]);
  assert.equal((await j.request(download, viewer.cookie, { csrf: viewer.csrf })).status, 403);
  assert.equal(j.db.get('SELECT 1 FROM pages LIMIT 1'), undefined);
  assert.equal(j.db.get('SELECT 1 FROM notices LIMIT 1'), undefined);
  assert.equal((await j.apps.site.request('https://uptimefinch.com/page/' + b.id)).status, 404);
});
test('Private metadata and approval remain separate from staff trust and other review domains', async (t) => {
  const j = await setup(t);
  const pending = await j.propose();
  const cfg = {
    domain: 'example.org',
    entry: 'https://staff.invalid/start',
    issuer: 'https://staff.invalid/issuer',
    certificate: one.certificate,
    revision: 1,
    evidence: 'a'.repeat(64),
  };
  j.store.config.enterprise = [cfg];
  assert.equal((await post(j.reviewer, 'approve', ref(pending))).status, 403);
  j.store.config.enterprise = [{ ...cfg, certificate: two.certificate, issuer: pending.issuer }];
  assert.equal((await post(j.reviewer, 'approve', ref(pending))).status, 403);
  j.store.config.enterprise = undefined;
  j.store.config.staff[1]!.reviewDomains = ['example.org'];
  const peer = await j.signIn('admin', 'bo@two.test');
  assert.doesNotMatch(await (await peer.get('/restricted')).text(), new RegExp(pending.id, 'u'));
  assert.equal((await post(peer, 'approve', ref(pending))).status, 403);
  assert.equal((await post(j.reviewer, 'approve', ref(pending))).status, 303);
});

test('ownership checks revalidate the prior session after asynchronous proof and enforce a ten-page pool', async (t) => {
  const j = await setup(t);
  j.db.run("UPDATE platform_term SET pool='shared'");
  const b = await j.propose();
  assert.equal((await post(j.other, 'propose', j.proposal('example.org', two))).status, 409);
  for (let i = 0; i < 10; i++)
    j.db.run(
      `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES(?,?,'example.org',?,'{}','active','proof',?)`,
      ['p' + i, j.other.principal, 'p' + i + '.example.org', j.store.now]
    );
  assert.equal((await post(j.reviewer, 'approve', ref(b))).status, 409);
  j.db.run("UPDATE pages SET state='submitted' WHERE id='p9'");
  j.store.config.prove = async () => {
    j.db.run('DELETE FROM sessions WHERE principal=?', [j.owner.principal]);
    return true;
  };
  assert.equal((await post(j.reviewer, 'approve', ref(b))).status, 409);
  assert.equal((await j.request('/signin/' + b.id)).status, 403);
});
test('Scale reserves each preparing or ready product once, even before its public opening', async (t) => {
  const j = await setup(t);
  const { db, store, owner } = j;
  const now = store.now;
  db.run("DELETE FROM admission_application WHERE owner=? AND state='draft'", [owner.principal]);
  function product(i: number, state: 'preparing' | 'ready') {
    const id = 'product' + i,
      domain = i === 0 ? 'example.com' : id + '.example.com',
      host = 'status.' + domain;
    db.run(
      `INSERT INTO admission_application(id,owner,origin,locale,plan,offer,state,version,candidate,domain,host,updated,proof)
       VALUES(?,?,'self','en','scale','pilot',?,1,'{}',?,?,?,'proof')`,
      [id, owner.principal, state, domain, host, now]
    );
    db.run("INSERT INTO admission_submission VALUES(?,1,'{}','digest',?,'terms',?)", [id, now, now]);
    db.run(
      `INSERT INTO admission_task(application,version,state,submitted,organization,reservation)
       VALUES(?,1,?,?,'company',?)`,
      [id, state, now, id]
    );
    if (state === 'preparing') return;
    if (i)
      db.run("INSERT INTO platforms VALUES(?,?,'scale',?,?)", [
        domain,
        owner.principal,
        now + 15 * day,
        now + 15 * day,
      ]);
    db.run('INSERT INTO trial_history VALUES(?,?,?)', [id, domain, now]);
    registerPool(store, domain, 'company');
    db.run(`INSERT INTO admission_workspace VALUES(?,?,?,?,'company',?,?,'{}','{}','digest','receipt',?,'proof')`, [
      id,
      id,
      owner.principal,
      domain,
      id,
      host,
      now,
    ]);
    if (i < 9)
      db.run(
        `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES(?,?,?,?,'{}','active','proof',?)`,
        [id, owner.principal, domain, host, now]
      );
  }
  for (let i = 0; i < 10; i++) product(i, 'ready');
  assert.equal((await post(owner, 'propose', j.proposal())).status, 409);
  assert.equal(db.get('SELECT 1 FROM restricted_binding'), undefined);
  db.run("UPDATE platform_term SET retired=? WHERE domain='product9.example.com'", [now]);
  const b = await j.propose();
  const prove = store.config.prove!;
  store.config.prove = async (...args) => {
    product(10, 'preparing');
    return prove(...args);
  };
  assert.equal((await post(j.reviewer, 'approve', ref(b))).status, 409);
  assert.equal(db.get("SELECT 1 FROM restricted_binding WHERE state='active'"), undefined);
  store.config.prove = prove;
  db.run("UPDATE admission_task SET state='held' WHERE application='product10'");
  await j.approve(b);
  await j.approve(await j.propose());
  assert.equal(db.all("SELECT id FROM restricted_binding WHERE state='active'").length, 1);
});
test('ending owner sessions cancels pending reviews and preserves the active private audience', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const g = await j.grant(b);
  const viewer = await j.login(b);
  const download = await j.allow(b, g);
  const replacement = await j.propose();
  assert.equal((await j.owner.post('/account', { action: 'terminate' })).status, 303);
  assert.equal((await j.owner.get('/account')).status, 401);
  assert.ok(j.db.get("SELECT 1 FROM restricted_binding WHERE id=? AND state='held'", [replacement.id]));
  assert.equal((await post(j.reviewer, 'approve', ref(replacement))).status, 403);
  assert.equal((await j.request(download, viewer.cookie, { csrf: viewer.csrf })).status, 403);
  assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 200);
  assert.equal((await j.request('/attachment/' + b.id, viewer.cookie)).status, 200);
  await j.login(b);
  validateRestricted(j.db.raw);
});
test('term, grant and session expiry, retirement, owner transfer and recovery close direct access', async (t) => {
  for (const reason of [
    'expiry',
    'grant',
    'idle',
    'retirement',
    'transfer',
    'recovery',
    'suspension',
    'plan',
    'store',
  ]) {
    const j = await setup(t);
    const b = await j.approve(await j.propose());
    await j.grant(b);
    const viewer = await j.login(b);
    if (reason === 'expiry') j.db.run("UPDATE platforms SET until=? WHERE domain='example.com'", [j.store.now]);
    if (reason === 'grant') j.advance(day);
    if (reason === 'idle') j.advance(15 * minute);
    if (reason === 'retirement')
      j.db.run("UPDATE platform_term SET retired=? WHERE domain='example.com'", [j.store.now]);
    if (reason === 'transfer') j.db.run("UPDATE platforms SET owner=? WHERE domain='example.com'", [j.other.principal]);
    if (reason === 'recovery' || reason === 'suspension')
      j.db.run('UPDATE account_state SET status=? WHERE principal=?', [
        reason === 'recovery' ? 'recovery' : 'suspended',
        j.owner.principal,
      ]);
    if (reason === 'plan') j.db.run("UPDATE platforms SET plan='team' WHERE domain='example.com'");
    if (reason === 'store') closeRestricted(j.store);
    assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 403, reason);
    assert.equal((await j.request('/attachment/' + b.id, viewer.cookie)).status, 403, reason);
    if (reason !== 'idle' && reason !== 'grant') assert.equal((await j.request('/signin/' + b.id)).status, 403, reason);
    if (reason === 'grant') assert.equal((await (await j.begin(b))()).status, 403);
    validateRestricted(j.db.raw);
  }
});
test('A failed ownership hold quarantines the binding and preserves its private content', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const content = readContent(j.store, b);
  await j.grant(b);
  const viewer = await j.login(b);
  assert.throws(
    () =>
      j.db.transaction(() => {
        j.db.run("UPDATE account_state SET status='suspended' WHERE principal=?", [j.owner.principal]);
        throw new Error('rollback');
      }),
    /rollback/u
  );
  assert.ok(j.db.get("SELECT 1 FROM restricted_binding WHERE id=? AND state='held'", [b.id]));
  validateRestricted(j.db.raw);
  assert.deepEqual(readContent(j.store, b), content);
  assert.throws(() => available(j.store, 'binding', b.id));
  assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 403);
  reconcileRestricted(j.store);
  assert.ok(j.db.get("SELECT 1 FROM restricted_binding WHERE id=? AND state='held'", [b.id]));
  assert.deepEqual(readContent(j.store, b), content);
  validateRestricted(j.db.raw);
});

test('Startup quarantines withdrawn bindings, keeps their tombstones and leaves other content available', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const g = await j.grant(b);
  await j.login(b);
  await j.allow(b, g);
  const pending = await j.propose();
  // A stale platform copy can still refer to a binding whose content is already gone.
  const dir = mkdtempSync(join(tmpdir(), 'uf-quarantine-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seed = new Store(join(dir, 'seed.sqlite'), j.store.config, j.store.clock);
  withdraw(seed, 'binding', b.id);
  saveContent(seed, pending.id, readContent(j.store, pending));
  closeRestricted(seed);
  seed.db.close();
  const file = join(dir, 'platform.sqlite');
  j.db.run('VACUUM INTO ?', [file]);
  const restored = new Store(file, j.store.config, j.store.clock);
  const { db } = restored;
  t.after(() => {
    closeRestricted(restored);
    db.close();
  });
  assert.ok(db.get("SELECT 1 FROM restricted_binding WHERE id=? AND state='active'", [b.id]));
  for (let i = 0; i < 2; i++) {
    reconcileRestricted(restored);
    assert.ok(db.get("SELECT 1 FROM restricted_binding WHERE id=? AND state='held'", [b.id]));
    assert.throws(() => available(restored, 'binding', b.id));
    assert.throws(() => readContent(restored, b));
    assert.ok(db.get('SELECT 1 FROM restricted_grant WHERE id=? AND revoked IS NOT NULL AND generation=2', [g.id]));
    assert.equal(db.get('SELECT 1 FROM restricted_session WHERE member=?', [g.id]), undefined);
    assert.equal(db.get('SELECT 1 FROM restricted_export WHERE member=?', [g.id]), undefined);
    assert.ok(readContent(restored, pending));
    validateRestricted(db.raw);
  }
});

test('a stale writer snapshot cannot resurrect a redeemed export or revoked audience', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const g = await j.grant(b);
  const viewer = await j.login(b);
  const download = await j.allow(b, g);
  const dir = mkdtempSync(join(tmpdir(), 'uf-restricted-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seed = new Store(join(dir, 'seed.sqlite'), j.store.config, j.store.clock);
  const { title, report, attachment } = j.proposal();
  assert.equal(saveContent(seed, b.id, { title, report, attachment }), b.asset);
  closeRestricted(seed);
  seed.db.close();
  const registry = join(dir, 'registry.sqlite');
  j.db.run('VACUUM INTO ?', [registry]);
  for (const file of [registry, join(dir, 'restricted.sqlite')]) {
    assert.ok(!readFileSync(file).includes(Buffer.from(report)));
  }
  function copy() {
    const db = new Store(registry, j.store.config, j.store.clock);
    const reader = restrictedReader(db);
    const get = () => reader.request(origin + '/page/' + b.id, { headers: { cookie: viewer.cookie } });
    const redeem = () =>
      reader.request(origin + download, {
        headers: { cookie: viewer.cookie, origin },
        method: 'POST',
        body: new URLSearchParams({ csrf: viewer.csrf }),
      });
    const close = () => {
      closeRestricted(db);
      db.db.close();
    };
    return { db, get, redeem, close };
  }
  const before = copy();
  assert.equal((await before.get()).status, 200);
  assert.equal((await before.redeem()).status, 200);
  before.close();
  rmSync(registry);
  j.db.run('VACUUM INTO ?', [registry]);
  const middle = copy();
  assert.equal((await middle.redeem()).status, 403);
  const revoked = await portals(middle.db).management.request(origins.management + '/restricted', {
    method: 'POST',
    headers: { cookie: j.owner.token, origin: origins.management, 'x-real-ip': '192.0.2.1' },
    body: new URLSearchParams({
      csrf: j.owner.csrf,
      operation: operation(),
      action: 'revoke',
      ...ref(b),
      member: g.id,
    }),
  });
  assert.equal(revoked.status, 303);
  middle.close();
  rmSync(registry);
  j.db.run('VACUUM INTO ?', [registry]);
  const after = copy();
  assert.equal((await after.get()).status, 403);
  after.close();
  rmSync(join(dir, 'restricted.sqlite'));
  const missing = copy();
  assert.equal((await missing.get()).status, 403);
  missing.close();
});
test('replacement grants require a new sign-in and a fresh export vote even for the same subject', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const g = await j.grant(b);
  const first = await j.login(b);
  const download = await j.allow(b, g);
  const prior = await j.begin(b);
  assert.equal((await post(j.owner, 'revoke', { ...ref(b), member: g.id })).status, 303);
  await j.grant(b);
  assert.equal((await prior()).status, 403);
  const now = await j.login(b);
  assert.equal((await j.request('/page/' + b.id, first.cookie)).status, 403);
  assert.equal((await j.request(download, now.cookie, { csrf: now.csrf })).status, 403);
  const tr = await j.request('/page/' + b.id + '?lang=tr', now.cookie);
  const html = await tr.text();
  assert.match(html, /Eki indir/u);
  assert.doesNotMatch(html, /<style\b|\sstyle=/iu);
  assert.match(html, /href="\/restricted\.css"/u);
  assert.match(tr.headers.get('content-security-policy')!, /style-src 'self'/u);
  const css = await j.request('/restricted.css');
  assert.match(css.headers.get('content-type')!, /text\/css/u);
  assert.match(await css.text(), /:focus-visible/u);
  assert.equal((await post(j.reviewer, 'hold', ref(b))).status, 303);
  assert.equal((await j.request('/page/' + b.id, now.cookie)).status, 403);
});
test('qualification opt-in, explicit Scale entitlement, isolated metadata and fresh review are all required', async (t) => {
  const pilot = release(t);
  assert.equal((await pilot.request('management', '/restricted')).status, 404);
  assert.equal((await restrictedReader(pilot.store).request(origin + '/signin/unavailable')).status, 403);
  assert.equal((await restrictedReader(pilot.store).request(origin + '/restricted.css')).status, 403);
  const j = await setup(t);
  const fields = j.proposal();
  assert.equal((await post(j.owner, 'propose', { ...fields, entry: 'https://one.example.com/signin' })).status, 422);
  const correction = await post(j.owner, 'propose', { ...fields, certificate: 'missing' });
  assert.equal(correction.status, 422);
  assert.ok((await correction.text()).includes(fields.title));
  assert.equal((await post(j.owner, 'propose', { ...fields, evidence: '' })).status, 422);
  assert.equal((await post(j.other, 'propose', fields)).status, 403);
  j.db.run("UPDATE platforms SET plan='team' WHERE domain='example.com'");
  assert.equal((await post(j.owner, 'propose', fields)).status, 403);
  j.db.run("UPDATE platforms SET plan='scale' WHERE domain='example.com'");
  const b = await j.propose();
  assert.equal((await post(j.reviewer, 'approve', { ...ref(b), digest: sha256Hex('another proposal') })).status, 409);
  j.advance(5 * minute);
  assert.equal((await post(j.reviewer, 'approve', ref(b))).status, 401);
  assert.equal((await j.request('/signin/' + b.id)).status, 403);
  assert.equal(j.db.get("SELECT 1 FROM restricted_binding WHERE state='active'"), undefined);
});

test('private exports measure fresh assurance from the signed instant, not arrival', async (t) => {
  const j = await setup(t);
  const b = await j.approve(await j.propose());
  const member = await j.grant(b);
  const viewer = await j.login(b, { authenticated: j.store.now - 4 * minute });
  const download = await j.allow(b, member);
  j.advance(minute);
  assert.equal((await j.request(download, viewer.cookie, { csrf: viewer.csrf })).status, 403);
  assert.equal((await j.request('/page/' + b.id, viewer.cookie)).status, 200);
});

test('Scale staff SAML requires independent migration, MFA and a current customer role without any private page', async (t) => {
  const { signIn, store, staff, advance } = release(t, true);
  advance(Date.now() - store.now);
  const { db } = store;
  const domain = 'example.com';
  const cfg = {
    domain,
    issuer: 'https://one.invalid/staff',
    entry: 'https://one.invalid/signin',
    certificate: one.certificate,
    evidence: sha256Hex('approval'),
    revision: 1,
  };
  store.config.enterprise = [cfg];
  for (const s of staff) s.roles.push('custody');
  const owner = await signIn('management', 'owner@one.test', 'scale');
  const member = await signIn('management', 'other@one.test', 'scale');
  const alice = await signIn('admin', 'alice@one.test');
  const bo = await signIn('admin', 'bo@two.test');
  const host = 'status.example.com';
  store.config.hosts = [host];
  db.run("INSERT INTO platforms VALUES(?,?,'scale',?,?)", [
    domain,
    owner.principal,
    store.now + 15 * day,
    store.now + 15 * day,
  ]);
  db.run(
    "INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,dirty) VALUES('staff',?,?,?,?,'active','proof',?,?,1)",
    [
      owner.principal,
      domain,
      host,
      JSON.stringify({
        version: 1,
        host,
        title: 'Status',
        plan: 'scale',
        color: 'forest',
        languages: ['en'],
        primary: 'en',
        services: ['API'],
      }),
      store.now,
      store.now,
    ]
  );
  const migration = {
    action: 'migrate',
    target: member.principal,
    evidence: sha256Hex('witnessed'),
    subject: 'opaque-person',
    organization: domain,
  };
  assert.equal((await alice.post('/account/custody', migration)).status, 403);
  db.run("INSERT INTO members VALUES('staff',?,'viewer')", [member.principal]);
  assert.equal((await alice.post('/account/custody', migration)).status, 303);
  assert.equal(db.get('SELECT 1 FROM account_link'), undefined);
  assert.equal((await bo.post('/account/custody', migration)).status, 303);
  assert.equal((await member.get('/account')).status, 401);
  const { management, admin } = portals(store);
  const base = origins.management;
  const entry = await management.request(base + '/sso/start?lang=tr');
  assert.match(await entry.text(), /name="confirm" value="1"/u);
  assert.match(entry.headers.get('content-security-policy')!, /form-action 'self'/u);
  const confirmation = await management.request(base + '/sso/start?domain=' + domain + '&confirm=1&lang=tr', {
    headers: { 'x-real-ip': '192.0.2.3' },
  });
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.headers.get('location'), null);
  assert.match(
    await confirmation.text(),
    /href="\/sso\/start\?domain=example\.com&amp;lang=tr">Devam et · one\.invalid/u
  );
  async function start(options: Options = {}) {
    const res = await management.request(base + '/sso/start?domain=' + domain, {
      headers: { 'x-real-ip': '192.0.2.3' },
    });
    assert.equal(res.status, 303);
    const target = new URL(res.headers.get('location')!);
    const xml = inflateRawSync(Buffer.from(target.searchParams.get('SAMLRequest')!, 'base64')).toString();
    const request = xml.match(/\bID="([^"]+)"/u)![1]!;
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    const response = signed({ ...cfg, id: domain }, request, {
      role: 'staff',
      context: 'https://refeds.org/profile/mfa',
      destination: base + '/sso/acs',
      recipient: base + '/sso/acs',
      audience: base + '/sso/sp/' + domain,
      ...options,
    });
    return () =>
      management.request(base + '/sso/acs', {
        method: 'POST',
        headers: { cookie, origin: target.origin, 'x-real-ip': '192.0.2.3' },
        body: new URLSearchParams({ RelayState: target.searchParams.get('RelayState')!, SAMLResponse: response }),
      });
  }
  for (const opts of [{ status: 'Responder' }, { status: '' }, { role: 'viewer' }, { context: 'password' }, { subject: 'other' }, { recipient: acs }]) {
    const post = await start(opts);
    assert.equal((await post()).status, 403);
  }
  const sessionEnd = store.now + 10 * minute;
  const post = await start({ sessionEnd });
  const answer = await post();
  assert.equal(answer.status, 200);
  const sessionCookie = (response: Response) =>
    response.headers
      .getSetCookie()
      .find((x) => x.startsWith('__Host-uf-session='))!
      .split(';')[0]!;
  let token = sessionCookie(answer);
  const account = () => management.request(base + '/account', { headers: { cookie: token } });
  assert.equal((await post()).status, 403);
  const active = await account();
  assert.equal(active.status, 200);
  const csrf = (await active.text()).match(/name="csrf" value="([^"]+)"/u)![1]!;
  assert.equal((await admin.request(origins.admin + '/account', { headers: { cookie: token } })).status, 401);
  assert.equal(db.get('SELECT 1 FROM restricted_grant'), undefined);
  const request = { domain, target: member.principal, version: '1', operation: operation() };
  assert.equal((await owner.post('/team', { ...request, action: 'transfer' })).status, 403);
  db.run("INSERT INTO platforms VALUES('example.org',?,'scale',?,?)", [
    owner.principal,
    store.now + 15 * day,
    store.now + 15 * day,
  ]);
  const invite = { ...request, operation: operation(), action: 'invite', role: 'viewer', domain: 'example.org' };
  assert.equal((await owner.post('/team', invite)).status, 403);
  assert.equal(db.get('SELECT 1 FROM team_request WHERE target=?', [member.principal]), undefined);
  const draft = db.get<{ id: string }>("SELECT id FROM admission_application WHERE owner=? AND state='draft'", [
    member.principal,
  ])!;
  const template = await management.request(base + '/applications/template?id=' + draft.id, {
    headers: { cookie: token },
  });
  assert.equal(template.status, 403);
  db.run("DELETE FROM admission_application WHERE id=? AND state='draft'", [draft.id]);
  const create = await management.request(base + '/applications', {
    method: 'POST',
    headers: { cookie: token, origin: base, 'x-real-ip': '192.0.2.3' },
    body: new URLSearchParams({ csrf, action: 'create', plan: 'scale', operation: operation() }),
  });
  assert.equal(create.status, 403);
  assert.equal(db.get('SELECT 1 FROM admission_application WHERE owner=?', [member.principal]), undefined);
  assert.equal((await account()).status, 200);
  const sameDomain = { ...invite, domain, role: 'support', operation: operation() };
  assert.equal((await owner.post('/team', sameDomain)).status, 303);
  const { id } = db.get<{ id: string }>('SELECT id FROM team_request WHERE target=?', [member.principal])!;
  const review = { action: 'approve', request: id, domain, operation: operation(), version: '1' };
  assert.equal((await alice.post('/team', review)).status, 303);
  assert.equal((await bo.post('/team', { ...review, operation: operation(), version: '2' })).status, 303);
  const accept = await management.request(base + '/team', {
    method: 'POST',
    headers: { cookie: token, origin: base, 'x-real-ip': '192.0.2.3' },
    body: new URLSearchParams({ ...review, csrf, operation: operation(), action: 'accept', version: '3' }),
  });
  assert.equal(accept.status, 303);
  const renewed = sessionCookie(accept);
  assert.notEqual(renewed, token);
  token = renewed;
  assert.equal((await account()).status, 200);
  const session = db.get<{ expires: number }>('SELECT expires FROM sessions WHERE principal=?', [member.principal]);
  assert.equal(session?.expires, sessionEnd);
  const stale = await start();
  cfg.revision++;
  assert.equal((await stale()).status, 403);
  assert.equal((await account()).status, 401);
  cfg.revision--;
  db.run('DELETE FROM members');
  db.run('DELETE FROM team_grant WHERE principal=?', [member.principal]);
  assert.equal((await account()).status, 401);
});

test('A complete multilingual report and attachment fit the encoded management request', async (t) => {
  const { owner, proposal, db, approve, grant, login, request } = await setup(t);
  const content = { ...proposal(), report: '語'.repeat(16000), attachment: 'ş'.repeat(16000) };
  assert.ok(new URLSearchParams(content).toString().length > 128 * 1024);
  assert.equal((await post(owner, 'propose', content)).status, 303);
  const binding = await approve(db.get<Binding>("SELECT * FROM restricted_binding WHERE state='pending'")!);
  await grant(binding);
  const viewer = await login(binding);
  assert.ok(viewer.html.includes(content.report));
  assert.equal(await (await request('/attachment/' + binding.id, viewer.cookie)).text(), content.attachment);
});
