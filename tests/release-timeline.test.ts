import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { day, minute, type Actor } from '../src/release/core.ts';
import { execute, getReport } from '../src/release/editorial/engine.ts';
import { validateBridge, deliveryState } from '../src/release/editorial/bridge.ts';
import { interval, runCalendar } from '../src/release/editorial/calendar.ts';
import type { Candidate, Command, Action } from '../src/release/editorial/types.ts';
import { applyTheme, brandScope, savePreview } from '../src/release/branding/model.ts';
import { verifyThreads } from '../src/release/editorial/project.ts';
import { gauges } from '../src/release/diagnostics.ts';
import { identity } from '../src/release/identity.ts';
import { publishOne } from '../src/release/publication.ts';
import { blockPath, digest } from '../src/release/reader-data/blocks.ts';
import { decodeThread } from '../src/release/editorial/timeline.ts';
import type { Published } from '../src/release/reader-data/types.ts';
import { validateArchive } from '../src/release/reader-data/archive.ts';
import { reader } from './support/reader.ts';
import { locales, type Snapshot } from '../src/release/public.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { fanout, runDelivery, type Envelope } from '../src/release/subscribers/worker.ts';
import { origin, subscribe } from '../src/release/subscribers/routes.ts';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';

async function setup(t: TestContext) {
  const env = release(t);
  const { store, signIn } = env;
  const { db } = store;
  const session = await signIn('management', 'owner@one.test');
  const editor = await signIn('management', 'customer@one.test');
  const user = (id: string, email: string): Actor => ({
    portal: 'management',
    id,
    email,
    roles: [],
    issued: store.now,
    expires: store.now + day,
    plan: 'team',
    csrf: '',
  });
  const owner = user(session.principal, 'owner@one.test'),
    reviewer = user(editor.principal, 'customer@one.test');
  const { page, binding, keys } = seedMonitor(store, owner.id);
  seedMonitor(store, owner.id, { page: 'b', domain: 'example.org' });
  db.run("INSERT INTO members VALUES('p',?,'editor')", [reviewer.id]);
  db.run("UPDATE pages SET settings=json_set(settings,'$.languages',json(?)) WHERE id='p'", [JSON.stringify(locales)]);
  const dir = mkdtempSync(tmpdir() + '/timeline-');
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => {
    journal.db.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const address = 'visitor@example.invalid';
  store.config.subscribers = {
    mode: 'qualification',
    from: 'updates@alerts.uptimefinch.com',
    account: 'sandbox',
    region: 'eu',
    key: randomToken(),
    callback: randomToken(),
    daily: 100,
    rate: 10,
    recipients: [sha256Hex(address)],
  };
  assert.ok(reconcile(store, journal));
  const flush = () => {
    for (let i = 0; i < 4 && publishOne(store, dir); i++);
    validateArchive(db.raw);
    validateBridge(db.raw);
  };
  flush();
  const brand = (title: string) => {
    const scope = brandScope(store, page, owner);
    const form = new URLSearchParams({
      base: scope.base,
      mode: 'shared',
      action: 'preview',
      title,
      color: 'forest',
    });
    keys.forEach((key, i) => form.set('order_' + key, String(i + 1)));
    const token = savePreview(store, scope, form);
    store.db.transaction(() => applyTheme(store, scope, owner, token, scope.base));
  };
  brand('Rain status');
  flush();
  const app = subscribe(store, journal);
  const sent: Envelope[] = [];
  const pump = () =>
    runDelivery(store, journal, async (mail) => {
      sent.push(mail);
      return { result: 'accepted', message: randomToken(), at: store.now };
    });
  async function enroll(beforeConfirm?: () => void) {
    const post = (path: string, f: Record<string, string>, cookie = '') =>
      app.request(origin + path, {
        headers: { origin, cookie, 'x-real-ip': '192.0.2.22' },
        method: 'POST',
        body: new URLSearchParams(f),
      });
    const path = '/p/' + identity(store, page).alias + '/requests';
    assert.equal(
      (
        await post(path, {
          locale: 'tr',
          mode: 'selected',
          key: keys[0]!,
          incident: 'on',
          maintenance: 'on',
          policy: '1',
          binding: String(binding),
          email: address,
        })
      ).status,
      303
    );
    assert.equal(await pump(), 'submitted');
    const confirmation = await app.request(
      sent[0]!.text.match(/https:\/\/subscribe\.uptimefinch\.com\/confirm\?\S+/u)![0]
    );
    const cookie = confirmation.headers.get('set-cookie')!.split(';')[0]!;
    const token = await app.request(origin + confirmation.headers.get('location'), { headers: { cookie } });
    const csrf = (await token.text()).match(/name="csrf" value="([^"]+)"/u)![1]!;
    beforeConfirm?.();
    assert.equal((await post('/confirm', { csrf }, cookie)).status, 303);
  }
  const site = reader(dir, store.clock, store.config.hosts);
  const read = (path: string, host = 'status.example.com') => site.request('https://' + host + path);
  const snapshot = () => JSON.parse(readFileSync(dir + '/status.example.com.json', 'utf8')) as Snapshot;
  const state = (id: string) => getReport(store, page, binding, id);
  const act = (id: string, action: Action, cmd: Partial<Command> = {}) =>
    execute(store, action === 'approve' || action === 'publish' ? reviewer : owner, {
      page,
      report: id,
      operation: randomToken(18),
      version: state(id).version,
      action,
      ...cmd,
    });
  const publish = (id: string, body: string, patch: Partial<Candidate> = {}) => {
    const candidate: Candidate = {
      stage: 'investigating',
      change: 'update',
      reason: 'confirmed-impact',
      keys,
      text: Object.fromEntries(locales.map((l) => [l, body + ' ' + l])),
      next: store.now + 20 * minute,
      notify: false,
      ...patch,
    };
    act(id, 'save', { candidate });
    act(id, 'submit', { confirm: true });
    act(id, 'approve');
    act(id, 'publish');
    return state(id);
  };
  return { ...env, session, editor, brand, keys, read, flush, sent, enroll, pump, dir, snapshot, state, publish, act };
}
test('Reviewed five-language timeline keeps its original link and scopes after correction, reopening and urgent withdrawal', async (t) => {
  const { store, read, flush, advance, publish, act, snapshot, dir, keys, session } = await setup(t);
  const first = publish('one', 'First', { impact: 'degraded', until: store.now + minute });
  const report = '/history?report=' + first.anchor;
  assert.equal((await read(report)).status, 404);
  flush();
  assert.equal((await read(report, 'status-b.example.org')).status, 404);
  for (const code of locales) {
    const html = await (await read(report + '&lang=' + code)).text();
    assert.ok(html.includes('Rain status'));
    assert.ok(html.includes('First ' + code));
    assert.ok(html.includes('id="timeline"'));
    assert.ok(!(await (await read('/v1/updates?lang=' + code)).text()).includes('candidate'));
  }
  assert.match(await (await read('/?lang=en')).text(), /Reported impact until/u);
  advance(2 * minute);
  assert.doesNotMatch(await (await read('/?lang=en')).text(), /Reported impact until/u);
  const updated = publish('one', 'Corrected', {
    change: 'correction',
    sourceRevision: first.live!.revision,
    reason: 'correction',
    notify: true,
    verified: true,
    keys: keys.slice(1),
  });
  assert.equal(first.anchor, updated.anchor);
  flush();
  const detail = await (await read(report)).text();
  assert.match(detail, /First en/u);
  assert.match(detail, /Corrected en/u);
  const result = await read('/v1/status');
  assert.equal(result.status, 200);
  const data = (await result.json()) as { notices: { keys: string[] }[] };
  assert.deepEqual(data.notices[0]!.keys, keys.slice(1));
  assert.equal(
    (
      await session.post('/manage', {
        id: 'p',
        version: String(snapshot().version),
        action: 'correct',
        notice: String(first.notice),
        text_en: 'Wrong',
      })
    ).status,
    409
  );
  publish('one', 'Watching', { stage: 'monitoring', reason: 'progress' });
  publish('one', 'Fixed', { stage: 'resolved', reason: 'recovery', next: null, verified: true });
  flush();
  assert.match(await (await read(report)).text(), /Resolved/u);
  assert.equal(store.db.get('SELECT 1 FROM archive_state'), undefined);
  assert.match(await (await read('/?lang=en')).text(), /aria-label="[^"]+ · Resolved"/u);
  assert.match(await (await read('/history?view=incident')).text(), /Fixed en/u);
  assert.doesNotMatch(await (await read('/history?view=maintenance')).text(), /Fixed en/u);
  publish('one', 'Back');
  flush();
  assert.equal(snapshot().items[0]!.report, first.anchor);
  act('one', 'withdraw', { reason: 'privacy', confirm: true });
  assert.notEqual((await read(report)).status, 200);
  flush();
  assert.equal((await read(report)).status, 404);
  for (const name of readdirSync(dir))
    assert.doesNotMatch(readFileSync(dir + '/' + name, 'utf8'), /First en|Corrected en|Watching en/u);
  assert.equal(store.db.get('SELECT 1 FROM editorial_event WHERE candidate IS NOT NULL'), undefined);
});
test('One late projection cannot send the earlier body and publication readback controls mail with a canonical URL', async (t) => {
  const { store, publish, enroll, flush, pump, sent } = await setup(t);
  await enroll();
  const first = publish('one', 'Superseded', { notify: true });
  assert.equal(fanout(store), 0);
  publish('one', 'Latest', { notify: true, reason: 'progress' });
  flush();
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.equal(sent.length, 2);
  assert.match(sent[1]!.text, /Latest tr/u);
  assert.match(sent[1]!.subject, /Rain status/u);
  assert.ok(sent[1]!.text.includes('&report=' + first.anchor));
  assert.doesNotMatch(sent[1]!.text, /Superseded/u);
  assert.equal(deliveryState(store, 'p', first.notice!).state, 'finished');
});
test('A maintenance clock and concurrent open incidents preserve separate audiences and independent M1 values', async (t) => {
  const { store, publish, flush, read, advance, enroll, pump, sent, keys } = await setup(t);
  await enroll();
  const window = interval('Europe/Istanbul', '2026-12-21T03:10', '2026-12-21T04:10', '+03:00', '+03:00');
  publish('care', 'Scheduled work', {
    stage: 'scheduled',
    reason: 'maintenance',
    interval: window,
    next: null,
    notify: true,
  });
  publish('another', 'Separate issue', { keys: keys.slice(0, 1) });
  publish('one', 'Still open');
  flush();
  const status = async () =>
    (await (await read('/v1/status')).json()) as { notices: { stage: string }[]; state: string };
  const current = await status();
  assert.equal(current.notices.length, 3);
  assert.equal(current.state, 'unknown');
  const home = await (await read('/')).text();
  assert.match(home, /Upcoming maintenance/u);
  assert.match(home, /Separate issue en/u);
  assert.match(home, /Still open en/u);
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  advance(10 * minute);
  assert.ok(runCalendar(store));
  flush();
  assert.ok((await status()).notices.some((n) => n.stage === 'active'));
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.match(sent[2]!.subject, /Devam ediyor/u);
  assert.equal(runCalendar(store), false);
  advance(60 * minute);
  assert.ok(runCalendar(store));
  flush();
  assert.ok((await status()).notices.some((n) => n.stage === 'awaiting-verification'));
  assert.equal(fanout(store), 0);
});
test('Older timeline pages are claim bound and retain every revision across the count window', async (t) => {
  const { publish, flush, read, advance, snapshot, dir } = await setup(t);
  let link = '';
  for (let i = 0; i < 15; i++) {
    link = '/history?report=' + publish('issue', 'Message ' + i).anchor;
    advance(minute);
  }
  flush();
  const page = await (await read(link)).text();
  assert.match(page, /Message 14 en/u);
  assert.doesNotMatch(page, /Message 0 en/u);
  const older = await (await read(link + '&part=1')).text();
  assert.match(older, /Message 0 en/u);
  assert.match(older, /aria-label="Timeline"/u);
  assert.equal((await read(link + '&part=1', 'status-b.example.org')).status, 400);
  const s = snapshot() as Published;
  const id = s.items[0]!.report!;
  const hashes = s.data.threads![id]!;
  const path = blockPath(dir, s.host, hashes[1]!);
  const saved = readFileSync(path, 'utf8');
  verifyThreads(dir, s);
  assert.throws(() => verifyThreads(dir, { ...s, binding: s.binding + 1 }));
  writeFileSync(path, saved.replace('Message', 'Changed'));
  assert.throws(() => verifyThreads(dir, s), /Bad timeline block/u);
  rmSync(path);
  for (const part of ['2', '01', '1e0', '1.0', '1&part=1'])
    assert.equal((await read(link + '&part=' + part)).status, 400);
  assert.equal((await read(link + '&part=1')).status, 503);
  assert.equal((await read(link)).status, 200);
  writeFileSync(path, saved);
  assert.equal((await read(link + '&part=1')).status, 200);
  assert.throws(() => decodeThread('null', digest('null'), id, s), /Invalid timeline block/u);
  assert.throws(() => decodeThread(saved, hashes[1]!, id, { ...s, binding: s.binding + 1 }), /Bad timeline content/u);
  hashes.reverse();
  writeFileSync(dir + '/' + s.host + '.json', JSON.stringify(s));
  assert.equal((await read(link)).status, 503);
  assert.equal((await read(link + '&part=1')).status, 503);
  hashes[1] = hashes[0]!;
  writeFileSync(dir + '/' + s.host + '.json', JSON.stringify(s));
  assert.equal((await read(link)).status, 503);
});
test('Limits are independent for the current API, retained history and the active HTML set', async (t) => {
  const { publish, read, advance, flush, snapshot } = await setup(t);
  for (let i = 1; i <= 80; i++) {
    if (i % 8 === 0) advance(minute);
    publish('incident' + i, 'Alert ' + i);
    if (i === 20 || i === 21) {
      flush();
      assert.equal((await read('/v1/status')).status, i === 20 ? 200 : 503);
    }
  }
  flush();
  assert.equal(snapshot().items.length, 80);
  assert.match(await (await read('/')).text(), /Alert 1 en/u);
  assert.throws(() => publish('overflow', 'Too many'), { status: 409 });
  flush();
  assert.equal(snapshot().items.length, 80);
  assert.equal((await read('/')).status, 200);
});
test('Full-length HTML remains visible when the status representation exceeds the text limit', async (t) => {
  const { publish, read, flush } = await setup(t);
  for (const width of [1000, 1001, 1500]) {
    publish('incident', 'a'.repeat(width - 3));
    flush();
    assert.equal((await read('/v1/status')).status, width === 1000 ? 200 : 503);
    assert.ok((await (await read('/')).text()).includes('a'.repeat(width - 3) + ' en'));
  }
  assert.throws(() => publish('invalid', 'a'.repeat(1498)), { status: 422 });
});
test('New consent after maintenance approval cannot broaden the approved start audience', async (t) => {
  const { store, publish, read, advance, flush, enroll, pump, sent } = await setup(t);
  publish('care', 'Tomorrow', {
    stage: 'scheduled',
    reason: 'maintenance',
    interval: interval('Europe/Istanbul', '2026-12-21T03:10', '2026-12-21T04:10', '+03:00', '+03:00'),
    next: null,
    notify: true,
  });
  flush();
  const page = await (await read('/')).text();
  assert.match(page, /href="[^"]*#planned"/u);
  assert.doesNotMatch(page, /href="[^"]*#updates"/u);
  assert.equal(fanout(store), 0);
  await enroll();
  advance(10 * minute);
  assert.ok(runCalendar(store));
  flush();
  assert.equal(fanout(store), 0);
  assert.equal(await pump(), 'idle');
  assert.equal(sent.length, 1);
});
test('Expired accounts can still restrict a reviewed report via the emergency manual publisher', async (t) => {
  const { store, publish, session, flush, snapshot, state } = await setup(t);
  const r = publish('issue', 'Restricted text');
  flush();
  const input = {
    id: 'p',
    action: 'withdraw',
    operation: randomToken(18),
    notice: String(r.notice),
    version: String(snapshot().version),
    claim: identity(store, 'p').alias,
  };
  assert.equal((await session.post('/manage', input)).status, 409);
  store.db.run("UPDATE platforms SET until=? WHERE domain='example.com'", [store.now]);
  assert.equal((await session.post('/manage', input)).status, 303);
  assert.equal(state('issue').withdrawn, true);
  assert.equal(store.db.get('SELECT 1 FROM editorial_revision WHERE entry IS NOT NULL'), undefined);
});
test('Reported impact and overdue messages change at the exact instant even in a cached home view', async (t) => {
  const { store, publish, advance, flush, read } = await setup(t);
  const boundary = store.now + 5000;
  publish('transient', 'Check', { impact: 'down', until: boundary, next: boundary });
  flush();
  const page = async () => (await read('/')).text();
  assert.match(await page(), /Reported impact until/u);
  const response = await read('/v1/status');
  const status = (await response.json()) as { expires: string; notices: { until?: string }[] };
  assert.ok(Date.parse(status.expires) <= boundary);
  assert.ok(status.notices[0]!.until);
  advance(5000);
  assert.doesNotMatch(await page(), /Reported impact until|Overdue/u);
  advance(1);
  assert.match(await page(), /Overdue/u);
  publish('transient', 'Watching', { stage: 'monitoring', reason: 'progress', next: boundary + minute });
  flush();
  assert.doesNotMatch(
    await (
      await read(
        '/history?report=' +
          store.db.get<{ anchor: string }>("SELECT anchor FROM editorial_report WHERE page='p'")!.anchor
      )
    ).text(),
    /Overdue/u
  );
});
test('A missing timeline after rename blocks every receipt and retries without duplicate planning', async (t) => {
  const { store, dir, advance, publish, flush, enroll, pump, sent } = await setup(t);
  await enroll();
  publish('missing', 'Published', { notify: true });
  assert.throws(() =>
    publishOne(store, dir, () => {
      const file = readdirSync(dir).find((f) => f.startsWith('.history-'))!;
      assert.ok(file);
      rmSync(dir + '/' + file);
    })
  );
  assert.equal(store.db.get('SELECT 1 FROM publication_receipt'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM editorial_readback'), undefined);
  assert.equal(fanout(store), 0);
  advance(minute);
  flush();
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.equal(sent.length, 2);
  assert.equal(fanout(store), 0);
});
test('Revocation before first readback holds the switch. Renewed authority can review a replacement without exposing the held text', async (t) => {
  const { store, flush, read, publish, editor, dir } = await setup(t);
  const first = publish('reviewed', 'Visible');
  const link = '/history?report=' + first.anchor;
  flush();
  publish('reviewed', 'Held text');
  store.db.run("DELETE FROM members WHERE page='p'");
  assert.throws(() => publishOne(store, dir), { status: 409 });
  assert.match(await (await read(link)).text(), /Visible en/u);
  store.db.run("INSERT INTO members VALUES('p',?,'editor')", [editor.principal]);
  publish('reviewed', 'Replacement');
  flush();
  const html = await (await read(link)).text();
  assert.match(html, /Visible en/u);
  assert.match(html, /Replacement en/u);
  assert.doesNotMatch(html, /Held text/u);
});
test('A responder can use the draft workflow without receiving legacy publisher controls or delivery access', async (t) => {
  const { session, editor, snapshot, store } = await setup(t);
  assert.equal(
    (
      await session.post('/manage', {
        id: 'p',
        version: String(snapshot().version),
        email: 'customer@one.test',
        role: 'responder',
        action: 'member',
      })
    ).status,
    303
  );
  const page = await (await editor.get('/page?id=p')).text();
  assert.match(page, /Incidents and maintenance/u);
  assert.doesNotMatch(page, /value="publish"|href="\/templates|tab=delivery/u);
  assert.equal((await editor.get('/page?id=p&tab=delivery')).status, 403);
  assert.equal(
    (await editor.post('/manage', { id: 'p', action: 'publish', version: String(snapshot().version + 1) })).status,
    403
  );
  assert.equal((await editor.get('/updates?id=p&new=incident')).status, 200);
  assert.ok(store.db.get("SELECT 1 FROM members WHERE role='responder'"));
});
test('Confirmation between approval and readback cannot add a visitor to the reviewed audience', async (t) => {
  const { enroll, publish, flush, store, sent, pump } = await setup(t);
  await enroll(() => {
    assert.equal(publish('late', 'Original', { notify: true }).live!.audience.count, 0);
  });
  flush();
  assert.equal(fanout(store), 0);
  assert.equal(await pump(), 'idle');
  assert.equal(sent.length, 1);
  publish('new', 'Later', { notify: true });
  flush();
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.match(sent.at(-1)!.text, /Later tr/u);
});
test('Brand review invalidates old approvals and withholds deliveries even after audience planning', async (t) => {
  const { store, publish, brand, act, pump, enroll, flush, sent, keys } = await setup(t);
  await enroll();
  publish('first', 'Brand one', { notify: true });
  flush();
  assert.equal(fanout(store), 1);
  act('second', 'save', {
    candidate: {
      stage: 'investigating',
      keys,
      text: Object.fromEntries(locales.map((l) => [l, 'Incident ' + l])),
      reason: 'confirmed-impact',
      change: 'update',
      next: store.now + minute,
      notify: true,
    },
  });
  act('second', 'submit', { confirm: true });
  act('second', 'approve');
  brand('After title change');
  flush();
  assert.throws(() => act('second', 'publish'), { status: 409 });
  assert.equal(await pump(), 'superseded');
  assert.equal(sent.length, 1);
});
for (const damaged of [true, false])
  test(
    'An interrupted switch can recover after reviewer removal with ' + (damaged ? 'damaged' : 'intact') + ' readback',
    async (t) => {
      const { store, dir, publish, flush, advance, read, editor } = await setup(t);
      const first = publish('service', 'Approved');
      flush();
      publish('service', 'Intermediate');
      publish('service', 'Interrupted', { notify: true });
      assert.throws(() =>
        publishOne(store, dir, () => {
          if (damaged) for (const name of readdirSync(dir)) if (name.startsWith('.history-')) rmSync(dir + '/' + name);
          throw Error('controlled interruption');
        })
      );
      store.db.run("DELETE FROM members WHERE page='p'");
      store.db.run("INSERT INTO members VALUES('p',?,'editor')", [editor.principal]);
      advance(minute);
      if (damaged) assert.throws(() => publishOne(store, dir), { status: 409 });
      else flush();
      assert.equal(fanout(store), 0);
      publish('service', 'Freshly approved');
      flush();
      assert.equal(store.db.get("SELECT 1 FROM awaiting_publication WHERE page='p'"), undefined);
      const page = await (await read('/history?report=' + first.anchor)).text();
      assert.ok(page.includes('Freshly approved en'));
      assert.ok(page.includes('Approved en'));
      assert.equal(page.includes('Intermediate en'), !damaged);
      assert.equal(page.includes('Interrupted en'), !damaged);
    }
  );

test('a held maintenance window leaves upcoming at its start and stays visible for intervention', async (t) => {
  const { store, advance, flush, publish, read } = await setup(t);
  publish('care', 'Scheduled work', {
    stage: 'scheduled',
    reason: 'maintenance',
    interval: interval('UTC', '2026-12-21T00:01', '2026-12-21T00:03', '+00:00', '+00:00'),
    next: null,
  });
  flush();
  const home = async () => (await read('/?lang=en')).text();
  assert.match(await home(), /href="#planned"/u);
  store.db.run("DELETE FROM members WHERE page='p'");
  advance(minute);
  assert.ok(runCalendar(store));
  assert.equal(gauges(store).maintenance_held, 1);
  for (const delta of [0, 3 * minute]) {
    advance(delta);
    const html = await home();
    assert.doesNotMatch(html, /Upcoming maintenance|href="#planned"/u);
    assert.match(html, /Start unconfirmed/u);
    assert.doesNotMatch(html, /No updates published/u);
    assert.match(html, /href="#updates"/u);
    assert.match(html, /id="updates"/u);
  }
});

test('resolution preserves the other live report for the same service', async (t) => {
  const { publish, flush, read } = await setup(t);
  publish('still-open', 'Unrelated failure');
  publish('closed', 'Under investigation');
  publish('closed', 'Monitoring', { stage: 'monitoring', reason: 'progress' });
  publish('closed', 'Recovered', { stage: 'resolved', reason: 'recovery', verified: true, next: null });
  flush();
  const home = await (await read('/?lang=en')).text();
  assert.match(home, /Unrelated failure en/u);
  assert.doesNotMatch(home, /aria-label="[^"]+ · Resolved"/u);
});

test('the latest resolution time wins even when its report opened first', async (t) => {
  const { publish, flush, read, advance, store } = await setup(t);
  const first = publish('first', 'First incident');
  publish('second', 'Second incident');
  for (const id of ['second', 'first']) {
    advance(minute);
    publish(id, 'Monitoring', { stage: 'monitoring', reason: 'progress' });
    publish(id, 'Recovered', { stage: 'resolved', reason: 'recovery', next: null, verified: true });
  }
  flush();
  const home = await (await read('/?lang=en')).text();
  assert.ok(home.includes('href="#n-' + first.notice + '" aria-label='));
  assert.ok(home.includes('</strong><time datetime="' + new Date(store.now).toISOString() + '"'));
});

test('an elapsed active window cannot claim work is still in progress indefinitely', async (t) => {
  const { store, advance, flush, publish, read } = await setup(t);
  publish('care', 'Window', {
    stage: 'scheduled',
    interval: interval('UTC', '2026-12-21T00:01', '2026-12-21T00:03', '+00:00', '+00:00'),
    reason: 'maintenance',
    next: null,
  });
  flush();
  advance(minute);
  assert.ok(runCalendar(store));
  flush();
  assert.match(await (await read('/?lang=en')).text(), /In progress/u);
  store.db.run("DELETE FROM members WHERE page='p'");
  advance(2 * minute);
  assert.ok(runCalendar(store));
  const home = await (await read('/?lang=en')).text();
  assert.match(home, /End unconfirmed/u);
  assert.doesNotMatch(home, /In progress/u);
});
