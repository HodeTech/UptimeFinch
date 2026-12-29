import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { release } from './release.ts';
import { randomToken, sha256Hex } from '../../src/lib/crypto.ts';
import { minute, day } from '../../src/release/core.ts';
import { restrictedReader } from '../../src/release/restricted/routes.ts';
import { acs, origin, entity } from '../../src/release/restricted/federation.ts';
import type { Binding, Download, Member } from '../../src/release/restricted/policy.ts';
import { closeRestricted } from '../../src/release/restricted/storage.ts';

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
  return { ...j, db, reader, owner, other, reviewer, request, proposal, propose, approve, grant, begin, login, allow };
}

export { setup as restrictedFixture, one, two, operation, post, ref, signed, type Options };
