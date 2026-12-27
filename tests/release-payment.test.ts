import { totpCode } from '../src/lib/crypto.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { deliver } from '../src/release/mail.ts';
import { pendingOwner, termsRevision } from '../src/release/admissions/entry.ts';
import { fixture, hidden, nonce, reviewers } from './support/admissions.ts';
import { day, minute } from '../src/release/core.ts';
import { monthEnd, order } from '../src/release/admissions/payment.ts';
import { validateAdmissions } from '../src/release/admissions/validate.ts';
import { validateCommerce } from '../src/release/commerce/schema.ts';
import { validateTerms } from '../src/release/operations/terms.ts';
import { Continuity } from '../src/release/operations/continuity.ts';

const path = '/applications';
async function prepare(t: TestContext, plan: 'team' | 'scale' | 'launch' = 'team') {
  const env = release(t, true);
  const { store } = env;
  const ledger = new Continuity(store, ':memory:', true);
  t.after(() => ledger.db.close());
  const draft = async (email: string, domain: string) => {
    const app = await fixture(env, email, plan, domain);
    await app.save(await (await app.raw({ ...app.data(), ...app.wizard, action: 'preview' })).text());
    return app;
  };
  const app = await draft('applicant@example.test', 'first.example.org');
  const campaign = (percent: number, recipient: string | null = null) => {
    const code = 'UF-' + nonce();
    store.db.run("INSERT INTO promotions VALUES(?,?,?,'Discount','percent',?,?,?,?,?,1,1,1,NULL,NULL)", [
      nonce(),
      nonce(),
      store.hash('code', code),
      percent,
      plan,
      recipient,
      store.now,
      store.now + day,
    ]);
    return code;
  };
  const submit = async () => {
    const fields = await app.payment();
    for (const _ of [1, 2]) assert.equal((await app.user.post(path, fields)).status, 303);
    const o = order(store, app.id)!;
    return {
      ...app.data(),
      action: 'confirmTransfer',
      reference: o.reference,
      amount: (o.total / 100).toFixed(2),
      movement: 'TX-1000',
      verified: 'yes',
    };
  };
  const coupon = (code: string) => app.user.post(path, { ...app.data(), action: 'coupon', code });
  const validate = () => {
    validateAdmissions(store.db.raw, store.config.secret);
    validateCommerce(store.db.raw);
    validateTerms(store.db.raw);
  };
  return { env, app, submit, coupon, campaign, validate, draft, store };
}

test('No coupon freezes Team at USD 59. Only a scoped, fresh transfer decision releases setup review', async (t) => {
  const { env, app, store, submit, validate } = await prepare(t);
  const detail = path + '?id=' + app.id;
  const html = await (await app.user.get(detail + '&lang=tr')).text();
  assert.match(html, /Kupon kodu/);
  assert.match(html, /Havale \/ SWIFT/);
  assert.match(html, /59,00/);
  const fields = await app.payment();
  assert.equal((await app.user.post(path, { ...fields, consent: '' })).status, 409);
  assert.equal((await app.user.post(path, { ...fields, total: '0' })).status, 400);
  assert.equal(order(store, app.id), undefined);
  const receipt = await submit();
  assert.equal(order(store, app.id)?.total, 5900);
  assert.match(await (await app.user.get(detail)).text(), /Do not send money/);
  assert.match(await (await app.user.get(path)).text(), /Awaiting transfer approval/);
  store.config.transfer = {
    beneficiary: 'A & B',
    bank: 'Bank',
    iban: 'TR000000000000000000000000',
    swift: 'AAAAAABB',
  };
  assert.match(await (await app.user.get(detail)).text(), /A &amp; B/);
  const { first: reviewer, second, act } = await reviewers(env, app);
  const route = path + '?transfer=' + app.id;
  assert.equal((await reviewer.get(route)).status, 403);
  assert.equal((await act(reviewer, 'claim')).status, 403);
  store.db.run("UPDATE admission_task SET state='held' WHERE application=?", [app.id]);
  validate();
  assert.equal((await act(reviewer, 'claim')).status, 403);
  assert.ok(!(await (await reviewer.get(path)).text()).includes(app.id));
  assert.equal((await second.post(path, receipt)).status, 403);
  assert.equal((await app.user.post(path, receipt)).status, 403);
  assert.equal(store.db.get('SELECT 1 FROM trial_history'), undefined);
  validate();
  const finance = env.staff[0]!;
  finance.roles.push('finance');
  finance.financeDomains = ['other.example.org'];
  assert.equal((await reviewer.post(path, receipt)).status, 401);
  env.advance(minute);
  const excluded = await env.signIn('admin', finance.email);
  assert.equal((await excluded.post(path, receipt)).status, 403);
  assert.ok(!(await (await excluded.get(path)).text()).includes(receipt.reference));
  finance.financeDomains = [app.fields.domain];
  env.advance(minute);
  const { first, second: approver, verify } = await reviewers(env, app);
  assert.ok((await (await first.get(path)).text()).includes(receipt.reference));
  for (const key of ['pendingAfter', 'after']) {
    const error = await first.get(path + '?lang=tr&' + key + '=invalid');
    assert.equal(error.status, 422);
    assert.match(await error.text(), /sıfırla/u);
  }
  for (const invalid of [{ amount: '58.99' }, { amount: '59.001' }, { verified: '' }, { movement: receipt.reference }])
    assert.equal((await first.post(path, { ...receipt, ...invalid })).status, 422);
  assert.equal((await first.post(path, { ...receipt, reference: nonce() })).status, 409);
  assert.equal(order(store, app.id)?.confirmed, null);
  const responses = await Promise.all([first.post(path, receipt), first.post(path, receipt)]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [303, 303]
  );
  assert.equal((await first.post(path, { ...receipt, operation: nonce() })).status, 409);
  assert.equal(store.db.all('SELECT * FROM admission_settlement').length, 1);
  assert.ok(!(await (await first.get(path)).text()).includes(receipt.reference));
  assert.ok((await (await first.get(path + '?transfers=confirmed')).text()).includes(receipt.reference));
  assert.match(await (await app.user.get(detail)).text(), /Transfer confirmed/);
  assert.equal((await approver.post(path, await verify())).status, 303);
  assert.equal(store.db.get<{ until: number }>('SELECT until FROM platforms')?.until, monthEnd(store.now + 15 * day));
  assert.match(await (await app.user.get('/billing?domain=' + app.fields.domain)).text(), /Transfer confirmed/);
  validate();
  store.db.exec("DROP TRIGGER freeze_admission_settlement;UPDATE admission_settlement SET movement='changed'");
  assert.throws(validate);
});

test('Scoped coupons are reserved, rechecked, removable and cannot silently fall back to list price', async (t) => {
  const { app, env, store, submit, coupon, campaign, draft, validate } = await prepare(t, 'scale');
  const code = campaign(100);
  store.db.run('UPDATE promotions SET plan=NULL WHERE digest=?', [store.hash('code', code)]);
  const before = await app.payment();
  assert.equal((await coupon(campaign(100, 'wrong@example.test'))).status, 422);
  assert.equal((await app.user.post(path, { ...before, code: 'INVALID' })).status, 422);
  assert.equal((await app.user.post(path, { ...before, code })).status, 303);
  assert.equal(order(store, app.id), undefined);
  assert.equal((await app.user.post(path, before)).status, 409);
  const other = await draft('other@example.test', 'second.example.org');
  const use = () => other.user.post(path, { ...other.data(), action: 'coupon', code });
  assert.equal((await use()).status, 422);
  const preview = await app.payment();
  env.advance(5 * minute);
  store.cleanup();
  assert.equal(store.db.get('SELECT 1 FROM admission_discount WHERE application=?', [app.id]), undefined);
  assert.equal((await app.user.post(path, preview)).status, 409);
  assert.equal(order(store, app.id), undefined);
  assert.equal((await use()).status, 303);
  assert.equal((await other.user.post(path, { ...other.data(), action: 'removeCoupon' })).status, 303);
  assert.equal((await coupon(code)).status, 303);
  const revoked = await app.payment();
  store.db.run('UPDATE promotions SET revoked=? WHERE digest=?', [store.now, store.hash('code', code)]);
  assert.equal((await app.user.post(path, revoked)).status, 409);
  assert.equal((await coupon(campaign(100))).status, 303);
  const receipt = await submit();
  const o = order(store, app.id)!;
  assert.deepEqual([o.base, o.total, o.method], [19900, 0, 'waived']);
  env.staff[0]!.roles.push('admin');
  const { first, second, verify } = await reviewers(env, app);
  assert.equal((await first.post(path, receipt)).status, 409);
  assert.equal((await second.post(path, await verify())).status, 303);
  assert.equal(store.db.get('SELECT 1 FROM admission_settlement'), undefined);
  assert.equal(store.db.all('SELECT * FROM campaign_uses').length, 1);
  validate();
});

test('Reapplying an active admission coupon keeps its original absolute expiry', async (t) => {
  const { env, app, store, coupon, campaign, validate } = await prepare(t);
  const code = campaign(100);
  assert.equal((await coupon(code)).status, 303);
  const first = store.db.get<{ expires: number }>('SELECT expires FROM admission_discount WHERE application=?', [
    app.id,
  ])!;
  env.advance(4 * minute);
  assert.equal((await coupon(code)).status, 303);
  assert.equal(
    store.db.get<{ expires: number }>('SELECT expires FROM admission_discount WHERE application=?', [app.id])?.expires,
    first.expires
  );
  validate();
});

test('Partial discount still needs transfer. Staff admin may confirm once, after fresh verification', async (t) => {
  const { env, app, store, submit, coupon, campaign, draft, validate } = await prepare(t, 'launch');
  assert.equal((await coupon(campaign(25))).status, 303);
  const receipt = await submit();
  assert.equal(receipt.amount, '14.25');
  env.staff[0]!.roles = ['admin'];
  const admin = await env.signIn('admin', env.staff[0]!.email);
  assert.equal((await admin.get(path + '?id=' + app.id)).status, 403);
  env.advance(5 * minute);
  assert.match(await (await admin.get(path + '?transfer=' + app.id)).text(), /Verify your identity again/);
  assert.equal((await admin.post(path, receipt)).status, 401);
  const verify = await admin.get('/account?transfer=' + app.id);
  assert.ok((await verify.text()).includes('name="transfer" value="' + app.id + '"'));
  const fresh = await admin.post('/account', {
    action: 'verify',
    transfer: app.id,
    code: totpCode(admin.key, store.now),
  });
  assert.equal(fresh.status, 303);
  assert.equal(new URL(fresh.headers.get('location')!, 'https://example.test').searchParams.get('transfer'), app.id);
  env.advance(31000);
  const current = await env.signIn('admin', env.staff[0]!.email);
  assert.equal((await current.post(path, { ...receipt, amount: '14,25' })).status, 303);
  assert.equal((await app.user.post(path, { ...app.data(), action: 'edit' })).status, 303);
  await app.apply();
  assert.equal(store.db.all('SELECT 1 FROM admission_order').length, 1);
  assert.equal(store.db.all('SELECT 1 FROM admission_settlement').length, 1);
  const second = await draft('second@example.test', 'second.example.org');
  assert.equal((await second.user.post(path, await second.payment())).status, 303);
  assert.equal(
    (
      await current.post(path, {
        ...receipt,
        ...second.data(),
        amount: '19',
        reference: order(store, second.id)!.reference,
      })
    ).status,
    409
  );
  validate();
  assert.equal(monthEnd(Date.UTC(2028, 0, 31, 12)), Date.UTC(2028, 1, 29, 12));
});

test('a paused plan blocks stale checkout and stale sign-up without blocking an existing account or another plan', async (t) => {
  const { store, env, app, campaign, coupon } = await prepare(t);
  const fields = await app.payment();
  const full = campaign(100);
  store.rehearsalHolds = ['team'];
  for (const language of ['en', 'tr']) {
    const paused = await env.request('management', '/signup?plan=team&lang=' + language);
    assert.equal(paused.status, 409);
    assert.doesNotMatch(await paused.text(), /signup\?plan=team/);
    assert.equal((await env.request('management', '/signup?plan=launch&lang=' + language)).status, 200);
    const payment = await (await app.user.get(path + '?id=' + app.id + '&lang=' + language)).text();
    assert.match(payment, language === 'en' ? /No payment is due/ : /Ödeme yapmanız gerekmiyor/);
    assert.doesNotMatch(payment, /name="checkout"/);
    const edit = await (await app.user.get(path + '?id=' + app.id + '&edit=1&lang=' + language)).text();
    assert.match(edit, /id="app-plan"[^>]+required/);
    assert.doesNotMatch(edit, /<option value="team"/);
  }
  assert.equal((await env.request('management', '/access', { plan: 'team', email: 'new@example.test' })).status, 409);
  assert.equal((await coupon(full)).status, 409);
  assert.equal((await app.user.post(path, fields)).status, 409);
  assert.equal(order(store, app.id), undefined);
  assert.equal(store.db.get('SELECT 1 FROM admission_discount'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM admission_submission'), undefined);
  store.rehearsalHolds = ['launch', 'team', 'scale'];
  const frozen = await (await app.user.get(path + '?id=' + app.id + '&edit=1&lang=en')).text();
  assert.match(frozen, /No payment is due/);
  assert.doesNotMatch(frozen, /id="app-plan"|name="checkout"/);
  store.rehearsalHolds = [];
  assert.equal((await coupon(full)).status, 303);
  assert.equal((await app.user.post(path, await app.payment())).status, 303);
  assert.equal(order(store, app.id)?.total, 0);
});

test('an intake hold preserves submitted amounts and scoped transfer review', async (t) => {
  const { store, env, app, submit, validate } = await prepare(t);
  const fields = await submit();
  const before = order(store, app.id)!;
  store.rehearsalHolds = ['launch', 'team', 'scale'];
  const finance = env.staff[0]!;
  finance.roles.push('finance');
  finance.financeDomains = [app.fields.domain];
  const staff = await env.signIn('admin', finance.email);
  assert.equal((await staff.post(path, fields)).status, 303);
  assert.equal(order(store, app.id)?.total, before.total);
  assert.ok(order(store, app.id)?.confirmed);
  validate();
});

test('pausing a plan during verification does not create a new account', async (t) => {
  const { store, request } = release(t, true);
  const email = 'waiting@example.test';
  const enter = await request('management', '/access', { email, plan: 'team' });
  let code = '';
  await deliver(store, async (_, body) => {
    code = JSON.parse(body).text.slice(0, 8);
    return 'accepted';
  });
  const bound = enter.headers.get('set-cookie')!.split(';')[0]!;
  const challenge = await request('management', '/verify', { code }, bound);
  const factor = (await challenge.text()).match(/<code>([A-Z2-7]+)<\/code>/u)![1]!;
  const verified = challenge.headers.get('set-cookie')?.split(';')[0] || bound;
  store.rehearsalHolds = ['team'];
  const response = await request('management', '/verify', { code: totpCode(factor, store.now) }, verified);
  assert.equal(response.status, 409);
  assert.equal(store.db.get('SELECT 1 FROM principals WHERE email=?', [email]), undefined);
  assert.equal(store.db.get('SELECT 1 FROM admission_application'), undefined);
});

test('only an invitation for a paused plan can be replaced while pending', async (t) => {
  const env = release(t, true);
  const staff = await env.signIn('admin', 'alice@one.test');
  const email = 'switch@example.test';
  const invite = (plan: string) =>
    staff.post(path, { action: 'invite', locale: 'en', email, plan, operation: nonce() });
  assert.equal((await invite('team')).status, 303);
  assert.equal((await invite('launch')).status, 409);
  env.store.rehearsalHolds = ['team'];
  assert.equal(pendingOwner(env.store, email), false);
  const paused = await invite('team');
  assert.equal(paused.status, 409);
  assert.match(await paused.text(), /This plan is paused. No invitation was sent/);
  assert.equal((await invite('launch')).status, 303);
  assert.equal(pendingOwner(env.store, email), true);
  const app = await fixture(env, email, 'launch');
  assert.equal(app.get().plan, 'launch');
  assert.equal(pendingOwner(env.store, email), false);
});

test('a paused application preserves unsaved preview edits without claiming a successful save', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const title = 'Unsaved service title';
  const html = await (await app.raw({ ...app.data(), ...app.wizard, title, action: 'preview' })).text();
  const fields = { candidate: hidden(html, 'candidate'), digest: hidden(html, 'digest'), terms: termsRevision };
  env.store.rehearsalHolds = ['team'];
  const changed = await app.raw({
    ...app.data(),
    ...app.fields,
    rows: '1',
    panel: 'services',
    kind0: 'manual',
    en0: 'API',
    action: 'translate',
  });
  assert.equal(changed.status, 200);
  assert.match(await changed.text(), /name="panel" value="page"/);
  for (const all of [false, true]) {
    env.store.rehearsalHolds = all ? ['team', 'launch', 'scale'] : ['team'];
    for (const action of ['save', 'revise', 'translateReview']) {
      const response = await app.raw({ ...app.data(), ...fields, action });
      assert.equal(response.status, 422);
      const body = await response.text();
      assert.ok(body.includes(all ? title : 'value="' + title + '"'));
      assert.doesNotMatch(body, /Your draft is saved/);
      if (all) {
        assert.match(body, /changes were not saved/);
        assert.match(body, /<textarea id="unsaved-copy" readonly/);
      }
      assert.ok(!app.get().candidate.includes(title));
    }
  }
});

test('legacy signup honors the same holds before and during enrollment', async (t) => {
  const { request, store } = release(t);
  const email = 'customer@one.test';
  const enter = await request('management', '/access', { email, plan: 'team' });
  const bound = enter.headers.get('set-cookie')!.split(';')[0]!;
  store.rehearsalHolds = ['team'];
  const chooser = await (await request('management', '/signup')).text();
  assert.doesNotMatch(chooser, /signup\?plan=team/);
  assert.match(chooser, /signup\?plan=launch/);
  assert.equal((await request('management', '/signup?plan=team')).status, 409);
  assert.equal((await request('management', '/access', { email, plan: 'team' })).status, 409);
  assert.equal((await request('management', '/verify', { code: '00000000' }, bound)).status, 409);
  assert.equal(store.db.get('SELECT 1 FROM principals WHERE email=?', [email]), undefined);
});

test('sign-in strips paused plan intent without preventing access to an existing account', async (t) => {
  const env = release(t, true);
  const email = 'person@example.test';
  const user = await env.signIn('management', email);
  env.advance(minute);
  env.store.rehearsalHolds = ['team'];
  const login = await env.signIn('management', email, '', user.key, 'team');
  assert.equal(login.principal, user.principal);
  assert.equal(env.store.db.get<{ plan: string | null }>('SELECT plan FROM sessions WHERE csrf=?', [login.csrf])!.plan, null);
});

test('a paused or missing plan targets the plan control and preserves imported services for correction', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const before = app.get().candidate;
  const { manifest } = JSON.parse(before);
  manifest.components[0].labels.en = 'Imported label';
  manifest.components[0].key = 'imported';
  manifest.page.productName = 'Imported product';
  env.store.rehearsalHolds = ['team'];
  for (const plan of ['team', '']) {
    for (const action of ['preview', 'import']) {
      const response = await app.raw({
        ...app.data(), ...app.fields, plan, action, rows: '1', en0: 'Previous label', kind0: 'manual',
        ...(action === 'import' ? {manifest: new File([JSON.stringify(manifest)], 'manifest.json')} : {}),
      });
      assert.equal(response.status, 422);
      const html = await response.text();
      assert.match(html, /href="#app-plan">Choose an available plan/);
      assert.match(html, /id="app-plan"[^>]*aria-describedby="plan-hint application-error" aria-invalid="true"/);
      assert.doesNotMatch(html, /href="#app-manifest"/);
      if (action === 'import') {
        assert.match(html, /value="Imported label"/);
        assert.doesNotMatch(html, /Previous label/);
        const corrected = await app.raw({
          ...app.data(), ...app.fields, action: 'preview', plan: 'launch', rows: '1', en0: 'Imported label', kind0: 'manual',
          basis: hidden(html, 'basis'), proofOfBasis: hidden(html, 'proofOfBasis'),
        });
        assert.equal(corrected.status, 200);
        assert.equal(JSON.parse(hidden(await corrected.text(), 'candidate')).manifest.components[0].key, 'imported');
      }
      assert.equal(app.get().candidate, before);
    }
  }
  const invalid = await app.upload('{"version":"unknown"}');
  assert.match(await invalid.text(), /href="#app-manifest"/);
  env.store.rehearsalHolds = ['launch', 'team', 'scale'];
  const full = await app.upload(JSON.stringify(manifest));
  const paused = await full.text();
  assert.match(paused, /id="unsaved-copy"[^>]*>[^<]*Imported label/);
  const file = paused.match(/id="unsaved-manifest"[^>]*>([^<]*)<\/textarea>/u)![1]!;
  assert.match(file, /Imported product/);
  assert.match(file, /imported/);
  assert.match(file, /dependsOn/);
  assert.match(file, /titles/);
  assert.doesNotMatch(file, /proofOfBasis|csrf|payment|digest/);
});

test('a full hold recovers only editable values from an invalid reviewed candidate', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const before = app.get().candidate;
  const body = await (await app.raw({ ...app.data(), ...app.wizard, action: 'preview' })).text();
  const data = JSON.parse(hidden(body, 'candidate'));
  data.company = 'New & unsaved';
  data.host = 'incorrect';
  data.manifest.components[0].labels.en = 'Changed service';
  data.manifest.components[0].labels.tr = '</textarea>';
  data.manifest.owners.product = 'private-owner';
  data.requests = [{ key: 'main', preference: { kind: 'probe', url: 'https://example.test/new', marker: 'ok' } }];
  env.store.rehearsalHolds = ['team', 'launch', 'scale'];
  const malformed = await app.raw({
    ...app.data(), action: 'save', candidate: '{', title: 'Submitted title', operation: nonce(), code: 'omit-this',
  });
  assert.equal(malformed.status, 400);
  const rejected = await malformed.text();
  assert.match(rejected, /Page title · Submitted title/);
  assert.doesNotMatch(rejected, /omit-this/);
  for (const action of ['save', 'revise', 'translateReview']) {
    const response = await app.user.post('/applications?lang=tr', {
      ...app.data(), action, terms: termsRevision, digest: 'private-digest', candidate: JSON.stringify(data),
    });
    assert.equal(response.status, 422);
    const html = await response.text();
    assert.match(html, /role="alert" tabindex="-1" autofocus/);
    const copy = html.match(/<textarea id="unsaved-copy"[^>]*>([^<]*)<\/textarea>/u)![1]!;
    for (const value of ['New &amp; unsaved','incorrect','Changed service','&lt;/textarea&gt;', 'https://example.test/new', 'Orman yeşili', 'Paket · Team'])
      assert.ok(copy.includes(value), value);
    assert.doesNotMatch(html, /unsaved-manifest|private-owner|private-digest/);
    assert.doesNotMatch(copy, /private-owner|private-digest| · forest| · en\n/);
    assert.equal(app.get().candidate, before);
  }
});

test('an order keeps its address through changes and edits, but a saved initial draft reserves nothing', async (t) => {
  const { env, app, draft, validate } = await prepare(t);
  const other = await draft('second@example.test', app.fields.domain);
  const submit = await other.payment();
  await app.submit();
  const { first, act } = await reviewers(env, app);
  assert.equal((await act(first, 'claim')).status, 303);
  assert.equal((await act(first, 'changes', { reason: 'Check service' })).status, 303);
  assert.equal((await other.user.post(path, submit)).status, 409);
  assert.equal((await app.user.post(path, { ...app.data(), action: 'edit' })).status, 303);
  assert.equal((await other.user.post(path, submit)).status, 409);
  await app.apply();
  assert.equal(app.get().state, 'submitted');
  validate();
});

test('unpaid orders close without a settlement and return capacity, even during an edit', async (t) => {
  const { env, app, submit, campaign, coupon, validate, store, draft } = await prepare(t);
  const code = campaign(25);
  assert.equal((await coupon(code)).status, 303);
  const receipt = await submit();
  const withdrawal = { ...app.data(), action: 'withdraw', unpaid: 'yes' };
  assert.match(await (await app.user.get(path + '?id=' + app.id)).text(), /Withdraw application/);
  assert.equal((await app.user.post(path, { ...withdrawal, unpaid: '' })).status, 409);
  assert.equal((await app.user.post(path, { ...app.data(), action: 'edit' })).status, 303);
  assert.equal((await app.user.post(path, withdrawal)).status, 409);
  env.advance(7 * day - 1);
  store.cleanup();
  assert.equal(app.get().state, 'draft');
  env.advance(1);
  store.cleanup();
  assert.equal(app.get().reason, 'expired');
  assert.equal(order(store, app.id)?.reference, receipt.reference);
  validate();
  const next = await draft('replacement@example.test', app.fields.domain);
  assert.equal((await next.user.post(path, await next.payment())).status, 303);
  const close = { ...next.data(), action: 'withdraw', unpaid: 'yes' };
  for (let i = 0; i < 2; i++) assert.equal((await next.user.post(path, close)).status, 303);
  assert.equal(next.get().reason, 'withdrawn');
  validate();
});

test('only scoped transfer staff can close an unpaid order and a stale confirmation cannot reopen it', async (t) => {
  const { env, app, submit, validate, store, campaign, coupon, draft } = await prepare(t);
  const code = campaign(50);
  assert.equal((await coupon(code)).status, 303);
  const receipt = await submit();
  const close = { ...app.data(), action: 'closeTransfer', reference: receipt.reference, unpaid: 'yes' };
  assert.equal((await app.user.post(path, close)).status, 403);
  const finance = env.staff[0]!;
  finance.roles.push('finance');
  finance.financeDomains = ['other.example.org'];
  const wrong = await env.signIn('admin', finance.email);
  assert.equal((await wrong.post(path, close)).status, 403);
  finance.financeDomains = [app.fields.domain];
  env.advance(minute);
  const staff = await env.signIn('admin', finance.email);
  assert.equal((await staff.post(path, close)).status, 303);
  assert.equal((await staff.post(path, receipt)).status, 409);
  assert.equal(order(store, app.id)?.confirmed, null);
  const closed = path + '?transfers=closed&transferSearch=' + receipt.reference;
  assert.ok((await (await staff.get(closed)).text()).includes(receipt.reference));
  const details = await (await staff.get(path + '?transfer=' + app.id)).text();
  assert.match(details, /Order closed/);
  assert.doesNotMatch(details, /value="confirmTransfer"/);
  const other = await draft('next@example.test', app.fields.domain);
  assert.equal((await other.user.post(path, { ...other.data(), action: 'coupon', code })).status, 303);
  assert.equal((await other.user.post(path, await other.payment())).status, 303);
  validate();
});

test('settled and fully discounted orders stay in review beyond the unpaid deadline', async (t) => {
  const { env, store, app, submit, validate, draft, campaign } = await prepare(t);
  const receipt = await submit();
  const admin = env.staff[0]!;
  admin.roles.push('admin');
  const staff = await env.signIn('admin', admin.email);
  assert.equal((await staff.post(path, receipt)).status, 303);
  const free = await draft('free@example.test', 'free.example.org');
  const code = campaign(100);
  assert.equal((await free.user.post(path, { ...free.data(), action: 'coupon', code })).status, 303);
  assert.equal((await free.user.post(path, await free.payment())).status, 303);
  assert.equal(order(store, free.id)?.total, 0);
  for (const item of [app, free])
    assert.equal((await item.user.post(path, { ...item.data(), action: 'withdraw', unpaid: 'yes' })).status, 409);
  env.advance(7 * day);
  store.cleanup();
  for (const item of [app, free]) assert.equal(item.get().state, 'submitted');
  validate();
});
