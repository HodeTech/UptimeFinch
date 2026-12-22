import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomToken } from '../src/lib/crypto.ts';
import { day, minute, Store, type Actor } from '../src/release/core.ts';
import { held, interval, overlaps, runCalendar } from '../src/release/editorial/calendar.ts';
import { execute, getReport, validateEditorial } from '../src/release/editorial/engine.ts';
import { validateCalendar } from '../src/release/editorial/templates.ts';
import type { Candidate, Action } from '../src/release/editorial/types.ts';
import { seedMonitor } from './support/monitors.ts';
import { release } from './support/release.ts';

const windowAt = (start: string, end: string) =>
  interval('UTC', '2026-12-21T' + start, '2026-12-21T' + end, '+00:00', '+00:00');

async function setup(t: TestContext, plan: 'team' | 'launch' = 'team') {
  const { store, advance, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test', plan);
  const peer = await signIn('management', 'customer@one.test', plan);
  const { page, binding, keys } = seedMonitor(store, owner.principal, { plan });
  const grant = () => store.db.run("INSERT INTO members VALUES ('p',?,'editor')", [peer.principal]);
  grant();
  const actor = (id: string): Actor => ({
    id,
    email: 'operator@one.test',
    portal: 'management',
    plan,
    roles: [],
    issued: store.now,
    expires: store.now + day,
    csrf: 'synthetic',
  });
  const get = (id: string) => getReport(store, page, binding, id);
  function act(report: string, action: Action, candidate?: Candidate) {
    const independent = plan === 'team' && (action === 'approve' || action === 'publish');
    return execute(store, actor(independent ? peer.principal : owner.principal), {
      page,
      report,
      action,
      version: get(report).version,
      operation: randomToken(18),
      confirm: true,
      candidate,
    });
  }
  function publish(report: string, candidate: Candidate) {
    act(report, 'save', candidate);
    act(report, 'submit');
    if (plan === 'team') act(report, 'approve');
    act(report, 'publish');
    validateCalendar(store.db.raw);
    validateEditorial(store.db.raw);
    return get(report).live!;
  }
  function schedule(start = '10:00', end = '11:00'): Candidate {
    return {
      stage: 'scheduled',
      reason: 'maintenance',
      change: 'update',
      keys,
      next: null,
      notify: true,
      text: { en: 'Keep the dashboard open.', tr: 'Paneli açık tutun.' },
      interval: windowAt(start, end),
    };
  }
  const stages = () =>
    store.db
      .all<{ stage: string; notify: number }>(
        'SELECT stage,notify FROM editorial_event JOIN publication_event USING(page,seq) ORDER BY seq'
      )
      .map((r) => [r.stage, r.notify]);
  return { page, binding, keys, store, peer, owner, advance, grant, get, publish, act, schedule, stages, signIn };
}

test('reschedule survives a paused worker and late resumption without obsolete start or automatic completion', async (t) => {
  const { store, advance, get, publish, act, schedule, stages, page, binding } = await setup(t);
  const report = 'work-one';
  publish(report, schedule());
  assert.deepEqual(overlaps(store, page, binding, 'another', schedule()), [report]);
  assert.deepEqual(overlaps(store, page, binding, report, schedule()), []);
  assert.deepEqual(overlaps(store, page, binding, 'another', schedule('11:00', '12:00')), []);
  assert.deepEqual(overlaps(store, page, binding, 'another', { ...schedule(), keys: ['unaffected'] }), []);
  publish(report, schedule('12:00', '13:00'));
  advance(10 * 60 * minute);
  assert.equal(runCalendar(store), false);
  store.onHold = () => true;
  advance(2 * 60 * minute);
  assert.equal(runCalendar(store), false);
  store.onHold = () => false;
  advance(65 * minute);
  assert.equal(runCalendar(store), true);
  assert.equal(runCalendar(store), false);
  assert.deepEqual(stages(), [
    ['scheduled', 1],
    ['scheduled', 1],
    ['awaiting-verification', 0],
  ]);
  const finish: Candidate = { ...get(report).live!.candidate, stage: 'completed', next: null, notify: true };
  act(report, 'save', finish);
  assert.throws(() => act(report, 'submit'));
  act(report, 'save', { ...finish, verified: true });
  act(report, 'submit');
  assert.throws(() => act(report, 'publish'));
  act(report, 'approve');
  act(report, 'publish');
  assert.deepEqual(stages().at(-1), ['completed', 1]);
  validateCalendar(store.db.raw);
  validateEditorial(store.db.raw);
});

test('duplicate ticks and rollback retain the original start vote, extension and overlapping incident', async (t) => {
  const { store, advance, get, publish, schedule, stages } = await setup(t, 'launch');
  const report = 'work-two';
  publish(report, { ...schedule('00:01', '00:02'), impact: 'degraded', until: store.now + 2 * minute });
  publish('incident', {
    stage: 'investigating',
    reason: 'confirmed-impact',
    keys: schedule().keys,
    change: 'update',
    text: { en: 'Slow service', tr: 'Hizmet yavaş' },
    notify: true,
    next: store.now + 10 * minute,
  });
  advance(minute);
  store.db.exec(
    "CREATE TEMP TRIGGER crash BEFORE INSERT ON editorial_event BEGIN SELECT RAISE(ABORT,'interrupt'); END"
  );
  assert.throws(() => runCalendar(store), /interrupt/u);
  store.db.exec('DROP TRIGGER crash');
  assert.equal(get(report).live?.candidate.stage, 'scheduled');
  assert.equal(runCalendar(store), true);
  assert.equal(runCalendar(store), false);
  const active = get(report).live!.candidate;
  assert.equal(active.stage, 'active');
  assert.equal(active.until, store.now + minute);
  publish(report, { ...active, interval: windowAt('00:01', '00:03'), next: store.now + 2 * minute, notify: false });
  advance(minute);
  assert.equal(runCalendar(store), false);
  advance(minute);
  assert.equal(runCalendar(store), true);
  assert.equal(runCalendar(store), false);
  assert.equal(get(report).live!.candidate.impact, undefined);
  assert.equal(get('incident').live!.candidate.stage, 'investigating');
  assert.deepEqual(stages(), [
    ['scheduled', 1],
    ['investigating', 1],
    ['active', 1],
    ['active', 0],
    ['awaiting-verification', 0],
  ]);
  assert.equal(store.db.get('SELECT 1 FROM delivery_intent'), undefined);
  validateCalendar(store.db.raw);
  validateEditorial(store.db.raw);
});

test('cancellation, urgent restriction and revoked approval stop pending starts', async (t) => {
  const { store, advance, publish, schedule, stages, grant, peer, get } = await setup(t);
  const work = schedule('00:02', '00:03');
  publish('cancel-me', work);
  publish('cancel-me', {
    ...work,
    stage: 'cancelled',
    text: { en: 'Work cancelled by request', tr: 'İstek üzerine iptal edildi' },
  });
  publish('mask-me', work);
  store.db.run('UPDATE archive_report SET removed=? WHERE notice=?', [store.now, get('mask-me').notice]);
  publish('hold-me', work);
  assert.equal(store.db.all('SELECT * FROM maintenance_job').length, 1);
  store.db.run('DELETE FROM members WHERE principal=?', [peer.principal]);
  grant();
  advance(2 * minute);
  assert.equal(runCalendar(store), true);
  assert.equal(runCalendar(store), false);
  assert.equal(held(store, 'p', get('hold-me').binding, 'hold-me'), true);
  assert.deepEqual(stages(), [
    ['scheduled', 1],
    ['cancelled', 1],
    ['scheduled', 1],
    ['scheduled', 1],
  ]);
  validateCalendar(store.db.raw);
  store.db.run('UPDATE maintenance_job SET ends=ends+60000');
  assert.throws(() => validateCalendar(store.db.raw));
});

test('a checkpoint resumes once at each boundary and respects a pending projection', async (t) => {
  const { store, advance, publish, schedule, page, binding } = await setup(t);
  publish('restart', { ...schedule('00:01', '00:02'), notify: false });
  const dir = mkdtempSync(join(tmpdir(), 'calendar-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const file = join(dir, 'checkpoint.db');
  store.db.run('VACUUM INTO ?', [file]);
  function reopen(at: string) {
    const worker = new Store(file, store.config, store.clock);
    try {
      validateCalendar(worker.db.raw);
      if (at === 'active') {
        worker.db.run('INSERT INTO publication_fence VALUES(?,?,1,?)', [page, binding, store.now]);
        assert.equal(runCalendar(worker), false);
        worker.db.run('DELETE FROM publication_fence');
      }
      assert.equal(runCalendar(worker), true);
      assert.equal(runCalendar(worker), false);
      const live = getReport(worker, page, binding, 'restart').live!;
      assert.equal(live.candidate.stage, at);
      assert.equal(live.candidate.notify, false);
      validateCalendar(worker.db.raw);
      validateEditorial(worker.db.raw);
    } finally {
      worker.db.close();
    }
  }
  advance(minute);
  reopen('active');
  advance(minute);
  reopen('awaiting-verification');
});

test('management rejects DST gaps and requires a fold choice before copying a template into the schedule', async (t) => {
  const { store, owner, binding, page, keys, get, act } = await setup(t);
  const form = await (await owner.get('/templates?id=p')).text();
  const read = (name: string) => form.match(new RegExp('name="' + name + '" value="([^"]+)"', 'u'))![1]!;
  const template = read('template');
  const fields = {
    id: page,
    claim: read('claim'),
    action: 'save',
    template,
    operation: read('operation'),
    revision: '0',
    name: 'Data maintenance',
    category: 'maintenance',
    review: 'on',
    text_en: '{service} starts at {start}.',
    text_tr: '{service} başlangıç {start}.',
  };
  assert.equal((await owner.post('/templates', fields)).status, 303);
  const report = 'work-from-template';
  const base = {
    id: page,
    report,
    operation: randomToken(18),
    version: '0',
    binding: String(binding),
    action: 'apply',
    stage: 'scheduled',
    change: 'update',
    notify: 'policy',
    reason: 'maintenance',
    keys: keys[0]!,
    template: template + '.1',
    zone: 'Europe/Berlin',
    start: '2027-10-31T02:30',
    end: '2027-10-31T03:10',
    startOffset: '',
    endOffset: '+01:00',
  };
  const fold = await owner.post('/updates', base);
  assert.equal(fold.status, 422);
  assert.match(await fold.text(), /repeated hour/u);
  const gap = await owner.post('/updates?lang=tr', { ...base, start: '2027-03-28T02:30', startOffset: '+01:00' });
  assert.equal(gap.status, 422);
  assert.match(await gap.text(), /UTC fark/u);
  assert.equal(get(report).version, 0);
  const accepted = await owner.post('/updates', { ...base, startOffset: '+02:00' });
  assert.equal(accepted.status, 303);
  const candidate = get(report).draft!.candidate;
  assert.equal(candidate.text.en, 'Web starts at 2027-10-31T00:30:00Z.');
  assert.equal(candidate.notify, true);
  act(report, 'submit');
  act(report, 'approve');
  assert.equal(
    (
      await owner.post('/templates', {
        ...fields,
        text_en: 'Changed template',
        revision: '1',
        operation: randomToken(18),
      })
    ).status,
    303
  );
  act(report, 'publish');
  assert.deepEqual(get(report).live!.candidate, candidate);
  assert.equal(store.db.all('SELECT * FROM maintenance_job').length, 1);
  validateCalendar(store.db.raw);
});

test('one page pending readback never blocks another tenant with the same report name', async (t) => {
  const { store, publish, schedule, page, binding, advance, get, signIn } = await setup(t, 'launch');
  const owner = await signIn('management', 'other@one.test', 'launch');
  const other = seedMonitor(store, owner.principal, { page: 'q', domain: 'second.example.org', plan: 'launch' });
  const work = schedule('00:01', '00:02');
  const report = 'same-report';
  publish(report, work);
  const publisher: Actor = {
    id: owner.principal,
    email: 'other@one.test',
    portal: 'management',
    plan: 'launch',
    roles: [],
    issued: store.now,
    expires: store.now + day,
    csrf: 'synthetic',
  };
  const read = () => getReport(store, other.page, other.binding, report);
  for (const action of ['save', 'submit', 'publish'] as const) {
    execute(store, publisher, {
      page: other.page,
      report,
      version: read().version,
      operation: randomToken(18),
      action,
      confirm: true,
      candidate: action === 'save' ? { ...work, keys: other.keys } : undefined,
    });
  }
  store.db.run('INSERT INTO publication_fence VALUES(?,?,1,?)', [page, binding, store.now]);
  advance(minute);
  assert.equal(runCalendar(store), true);
  assert.equal(read().live?.candidate.stage, 'active');
  assert.equal(get(report).live?.candidate.stage, 'scheduled');
  assert.equal(runCalendar(store), false);
  store.db.run('DELETE FROM publication_fence');
  assert.equal(runCalendar(store), true);
  assert.equal(get(report).live?.candidate.stage, 'active');
  store.db.run("UPDATE pages SET proof='rebound' WHERE id='q'");
  advance(minute);
  assert.equal(runCalendar(store), true);
  assert.equal(runCalendar(store), false);
  assert.equal(get(report).live?.candidate.stage, 'awaiting-verification');
  assert.equal(read().live, undefined);
  assert.ok(store.db.get("SELECT 1 FROM editorial_retirement WHERE page='q' AND jobs=1"));
  assert.ok(store.db.get("SELECT 1 FROM events WHERE action='editorial_retired' AND entity='q'"));
  assert.equal(store.db.get("SELECT 1 FROM editorial_event WHERE page='q' AND head=1"), undefined);
  validateCalendar(store.db.raw);
  validateEditorial(store.db.raw);
  store.db.run("UPDATE editorial_report SET live=2 WHERE page='q'");
  assert.throws(() => validateEditorial(store.db.raw), { status: 503 });
});
test('The clock returns a pending edit for comparison and invalidates its independent approval', async (t) => {
  const { store, advance, get, publish, act, schedule } = await setup(t);
  publish('work', schedule());
  const revised = schedule('12:00', '13:00');
  revised.text.en = 'Private changes';
  act('work', 'save', revised);
  act('work', 'submit');
  act('work', 'approve');
  advance(600 * minute);
  assert.ok(runCalendar(store));
  const result = get('work');
  assert.equal(result.live!.candidate.stage, 'active');
  assert.equal(result.draft!.state, 'returned');
  assert.equal(result.draft!.candidate.text.en, 'Private changes');
  assert.throws(() => act('work', 'publish'), { status: 409 });
  validateEditorial(store.db.raw);
});

test('overlapping work remains independently approved and one cancellation leaves the other job ready', async (t) => {
  const { publish, schedule, store, page, binding, get, advance } = await setup(t);
  const earlier = schedule('00:01', '00:03');
  const other = schedule('00:02', '00:04');
  publish('first', earlier);
  assert.deepEqual(overlaps(store, page, binding, 'other', other), ['first']);
  publish('other', other);
  publish('first', { ...earlier, stage: 'cancelled' });
  advance(2 * minute);
  assert.ok(runCalendar(store));
  assert.equal(get('first').live!.candidate.stage, 'cancelled');
  assert.equal(get('other').live!.candidate.stage, 'active');
  assert.equal(runCalendar(store), false);
  validateCalendar(store.db.raw);
});

test('a clock step after selection leaves a future job ready, and pre-start holds allow reviewed replacement', async (t) => {
  const { publish, schedule, store, get, advance } = await setup(t);
  const work = schedule('00:01', '00:02');
  publish('first', work);
  const now = store.now;
  let first = true;
  const clock = () => {
    if (first) {
      first = false;
      return now + minute;
    }
    return now;
  };
  Object.defineProperty(store, 'now', { get: clock, configurable: true });
  assert.equal(runCalendar(store), false);
  Reflect.deleteProperty(store, 'now');
  assert.equal(get('first').held, false);
  store.db.run("UPDATE maintenance_job SET state='held'");
  publish('first', schedule('00:02', '00:04'));
  assert.equal(get('first').held, false);
  publish('other', work);
  store.db.run("UPDATE maintenance_job SET state='held' WHERE report='other'");
  publish('other', { ...work, stage: 'cancelled' });
  assert.equal(get('other').held, false);
  advance(2 * minute);
  assert.ok(runCalendar(store));
  assert.equal(get('first').live!.candidate.stage, 'active');
  validateCalendar(store.db.raw);
});

test('maintenance accepts named zones and exact half-hour fold offsets but rejects missing and fractional minutes', () => {
  for (const zone of ['UTC', 'GMT', 'CET', 'EST']) {
    const offset = ({ CET: '+01:00', EST: '-05:00' } as Record<string, string>)[zone] ?? '+00:00';
    assert.equal(interval(zone, '2027-01-01T01:00', '2027-01-01T02:00', offset, offset).zone, zone);
  }
  const fold = interval('Australia/Lord_Howe', '2027-04-04T01:45', '2027-04-04T01:45', '+11:00', '+10:30');
  assert.equal(fold.ends - fold.begins, 30 * minute);
  assert.throws(() => interval('Australia/Lord_Howe', '2027-10-03T02:15', '2027-10-03T03:00', '+10:30', '+11:00'));
  assert.throws(() => interval('Europe/Paris', '1890-01-01T01:00', '1890-01-01T02:00', '+00:09', '+00:09'));
  assert.throws(() => interval('+03:00', '2027-01-01T01:00', '2027-01-01T02:00', '+03:00', '+03:00'));
});
