import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex } from '../src/lib/crypto.ts';
import { day, minute, origins } from '../src/release/core.ts';
import { approvePublication, identity, services } from '../src/release/identity.ts';
import { publishOne } from '../src/release/publication.ts';
import { validateArchive } from '../src/release/reader-data/archive.ts';
import { materialize } from '../src/release/reader-data/blocks-writer.ts';
import type { Published } from '../src/release/reader-data/types.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { platform } from '../src/release/team/authority.ts';
import { exportLimit } from '../src/release/migration/export.ts';
import { validateMigration } from '../src/release/migration/schema.ts';
import { release } from './support/release.ts';
import { fixture, reviewers, nonce, hidden, type User } from './support/admissions.ts';

const path = '/migration';
type Fields = Record<string, string>;
async function setup(t: TestContext) {
  const env = release(t, true);
  const { store, signIn } = env;
  const { db } = store;
  const app = await fixture(env);
  await app.apply();
  const { verify, first, second } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  const { id, user: owner } = app;
  const { host, domain } = app.fields;
  let author = await signIn('management', 'author@example.test');
  let reviewer = await signIn('management', 'reviewer@example.test');
  const other = await signIn('management', 'other@example.test');
  store.config.hosts = [host];
  const journal = new Journal(':memory:', store.clock, true);
  const dir = mkdtempSync(join(tmpdir(), 'uf-migration-'));
  t.after(() => {
    journal.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok(reconcile(store, journal));
  async function invite(target: User, roles: string[]) {
    const form = new URLSearchParams({
      csrf: owner.csrf,
      domain,
      version: String(platform(store, domain).version),
      action: 'invite',
      operation: nonce(),
      target: target.principal,
    });
    for (const role of roles) form.append('role', role);
    const response = await env.apps.management.request(origins.management + '/team', {
      method: 'POST',
      headers: { origin: origins.management, cookie: owner.token },
      body: form,
    });
    assert.equal(response.status, 303);
    const request = new URL(response.headers.get('location')!, origins.management).searchParams.get('receipt')!;
    const act = (actor: User, action: string) =>
      actor.post('/team', {
        domain,
        request,
        action,
        version: String(db.get<{ version: number }>('SELECT version FROM team_request WHERE id=?', [request])!.version),
        operation: nonce(),
      });
    for (const actor of [first, second]) assert.equal((await act(actor, 'approve')).status, 303);
    const accepted = await act(target, 'accept');
    assert.equal(accepted.status, 303);
    const token = accepted.headers.get('set-cookie')!.split(';')[0]!;
    const csrf = db.get<{ csrf: string }>('SELECT csrf FROM sessions WHERE principal=?', [target.principal])!.csrf;
    return {
      ...target,
      csrf,
      token,
      get: (url: string) => env.request('management', url, undefined, token),
      post: (url: string, values: Fields) => env.request('management', url, { csrf, ...values }, token),
    };
  }
  reviewer = await invite(reviewer, ['backup', 'custodian', 'privacy']);
  author = await invite(author, ['publisher', 'admin', 'custodian']);
  const receipt = hidden(await (await owner.get('/opening?id=' + id)).text(), 'receipt');
  store.config.prove = async () => true;
  assert.equal((await owner.post('/opening', { id, action: 'open', receipt })).status, 303);
  const { alias: claim } = identity(store, id);
  const service = services(store, id)[0]!.publicKey;
  const location = path + '?id=' + id;
  const publish = () => {
    assert.equal(publishOne(store, dir), true);
  };
  publish();
  const file = join(dir, host + '.json');
  const snapshot = () => materialize(dir, JSON.parse(readFileSync(file, 'utf8'))) as Published;
  const post = (actor: User, action: string, fields: Fields = {}) => actor.post(path, { id, claim, action, ...fields });
  const context = async (actor: User) => {
    const res = await actor.get(location);
    const text = await res.text();
    assert.equal(res.status, 200, text.slice(-700));
    return hidden(text, 'context');
  };
  const row = (serial: number) => ({
    id: 'legacy-' + serial,
    service,
    published: store.now - serial * day,
    text: { en: 'Recovered ' + serial, tr: 'Düzeldi ' + serial },
  });
  const stage = async (rows: unknown[] = [row(1), row(2)]) => {
    const input = {
      source: 'archive',
      evidence: 'ticket-1',
      context: await context(author),
      history: JSON.stringify({ version: 1, rows }),
    };
    const response = await post(author, 'stage', input);
    assert.equal(response.status, 303);
    const url = response.headers.get('location')!;
    const batch = new URL(url, origins.management).searchParams.get('batch')!;
    const digest = db.get<{ digest: string }>('SELECT digest FROM migration_batch WHERE id=?', [batch])!.digest;
    return { input, url, command: { batch, digest } };
  };
  async function request(afterReport = '') {
    const input = { purpose: 'Leave service', operation: nonce(), context: await context(owner), afterReport };
    assert.equal((await post(owner, 'request', input)).status, 303);
    const grant = input.operation;
    const digest = db.get<{ digest: string }>('SELECT digest FROM migration_export WHERE id=?', [grant])!.digest;
    return { input, command: { grant, digest } };
  }
  return {
    ...env,
    domain,
    host,
    location,
    first,
    owner,
    author,
    reviewer,
    other,
    journal,
    id,
    db,
    claim,
    service,
    file,
    snapshot,
    publish,
    post,
    context,
    row,
    stage,
    request,
  };
}

test('History preview, independent publication and selective reversal use the live archive without observations or fanout', async (t) => {
  const { store, id, author, reviewer, owner, other, first, post, stage, claim, db, snapshot, publish, journal, file } =
    await setup(t);
  const initial = snapshot();
  const { input, url, command } = await stage();
  assert.doesNotMatch(JSON.stringify(snapshot()), /Recovered/u);
  assert.match(await (await reviewer.get(url)).text(), /Recovered 2/u);
  assert.equal((await other.get(url)).status, 403);
  assert.equal((await first.get(url)).status, 404);
  assert.equal((await post(owner, 'apply', command)).status, 403);
  assert.equal((await post(author, 'apply', command)).status, 403);
  assert.equal((await post(reviewer, 'apply', { ...command, digest: '0'.repeat(64) })).status, 404);
  const unavailable = t.mock.method(journal, 'current', () => {
    throw new Error('journal unavailable');
  });
  assert.equal((await post(reviewer, 'apply', command)).status, 503);
  assert.equal(db.get('SELECT 1 FROM publication_event'), undefined);
  unavailable.mock.restore();
  assert.equal((await post(reviewer, 'apply', command)).status, 303);
  assert.equal((await post(author, 'stage', input)).headers.get('location'), url);
  const reordered = JSON.stringify(JSON.parse(input.history), [
    'version',
    'rows',
    'service',
    'id',
    'text',
    'tr',
    'en',
    'published',
  ]);
  assert.equal((await post(author, 'stage', { ...input, history: reordered })).headers.get('location'), url);
  assert.equal((await post(reviewer, 'apply', command)).status, 303);
  assert.equal(db.all('SELECT * FROM publication_event').length, 2);
  assert.equal(db.get('SELECT 1 FROM migration_batch WHERE body IS NOT NULL'), undefined);
  publish();
  const imported = snapshot();
  assert.equal(imported.data.reports.length, 2);
  assert.equal(imported.data.reports[0]?.translations.en, 'Recovered 1');
  assert.deepEqual(imported.data.days, initial.data.days);
  assert.equal(imported.data.measurement, initial.data.measurement);
  assert.equal(imported.data.reports[0]?.published, store.now - day);
  assert.equal(db.get('SELECT 1 FROM notice_scope WHERE isState<>0'), undefined);
  const notice = String(db.get<{ notice: number }>('SELECT notice FROM migration_item WHERE position=1')!.notice);
  const version = String(db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [id])!.version);
  assert.equal(
    (
      await author.post('/manage', {
        id,
        claim,
        version,
        action: 'correct',
        notice,
        operation: nonce(),
        text_en: 'Corrected',
        text_tr: 'Düzeltildi',
        text_de: 'Disabled language',
      })
    ).status,
    303
  );
  publish();
  assert.equal((await post(author, 'reverse', command)).status, 303);
  assert.equal(existsSync(file), false);
  assert.equal((await post(author, 'reverse', command)).status, 303);
  publish();
  const reversed = snapshot();
  assert.deepEqual(
    reversed.data.reports.map((r) => r.translations.en),
    ['Corrected']
  );
  assert.deepEqual(reversed.data.days, initial.data.days);
  assert.equal(journal.db.all('SELECT * FROM editorial_withdrawal').length, 1);
  assert.match(await (await reviewer.get(url)).text(), /Review manually/u);
  assert.equal(db.get('SELECT 1 FROM publication_event WHERE notify=1'), undefined);
  assert.equal(db.get('SELECT 1 FROM fanout'), undefined);
  assert.equal(db.get('SELECT 1 FROM delivery_intent'), undefined);
  assert.equal(db.get('SELECT 1 FROM m1_dirty'), undefined);
  validateArchive(db.raw);
  validateMigration(db.raw);
});

test('Reversal preserves a later private translation even when the public revision is unchanged', async (t) => {
  const { author, reviewer, post, stage, db, publish, snapshot, id, claim, row } = await setup(t);
  const { command } = await stage();
  assert.equal((await post(reviewer, 'apply', command)).status, 303);
  publish();
  const notice = db.get<{ notice: number }>('SELECT notice FROM migration_item WHERE position=1')!.notice;
  const version = db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [id])!.version;
  const draft = 'Translation awaiting review';
  assert.equal(
    (
      await author.post('/manage', {
        id,
        claim,
        version: String(version),
        action: 'correct',
        notice: String(notice),
        operation: nonce(),
        text_en: row(1).text.en,
        text_tr: row(1).text.tr,
        text_de: draft,
      })
    ).status,
    303
  );
  publish();
  assert.ok(db.get('SELECT 1 FROM current_archive WHERE notice=? AND revision=1', [notice]));
  assert.equal((await post(author, 'reverse', command)).status, 303);
  assert.ok(
    db.get(
      `SELECT 1 FROM migration_item i JOIN notices n ON n.page=i.page AND n.id=i.notice
       WHERE i.notice=? AND i.held=1 AND json_extract(n.translations,'$.de')=?`,
      [notice, draft]
    )
  );
  publish();
  const result = snapshot();
  assert.equal(result.data.reports.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /Translation awaiting review/u);
  validateMigration(db.raw);
  validateArchive(db.raw);
});

test('A history batch accepts all 25 rows and a full-length translation', async (t) => {
  const { stage, row, db } = await setup(t);
  const rows = Array.from({ length: 25 }, (_, i) => row(i + 1));
  rows[0]!.text.en = 'a'.repeat(1500);
  const { command } = await stage(rows);
  assert.ok(db.get("SELECT 1 FROM migration_batch WHERE id=? AND rows=25 AND state='staged'", [command.batch]));
});

test('Incompatible history is a scoped dry run. Duplicate keys, excessive bytes and obsolete mappings cannot publish', async (t) => {
  const { author, reviewer, other, db, post, stage, row, context, id, store } = await setup(t);
  const bad = [
    { ...row(1), text: { en: 'Missing one language' } },
    { ...row(2), service: 's' + 'a'.repeat(32) },
    { ...row(3), notify: true },
    { ...row(4), published: store.now },
    row(91),
    row(1),
  ];
  const { command, url, input } = await stage(bad);
  assert.deepEqual(
    db.all<{ error: string }>('SELECT error FROM migration_item ORDER BY position').map((r) => r.error),
    ['text', 'service', 'fields', 'date', 'date', 'duplicate']
  );
  const body = await (await reviewer.get(url)).text();
  assert.match(body, /Correct errors/u);
  assert.doesNotMatch(body, /Missing one language/u);
  assert.equal((await post(reviewer, 'apply', command)).status, 409);
  assert.equal((await post(other, 'stage', input)).status, 403);
  assert.equal((await post(author, 'stage', { ...input, history: '{"version":1,"version":1,"rows":[]}' })).status, 400);
  assert.equal((await post(author, 'stage', { ...input, history: 'x'.repeat(49153) })).status, 413);
  assert.equal(
    (await post(author, 'stage', { ...input, history: JSON.stringify({ version: 1, rows: Array(26).fill(row(1)) }) }))
      .status,
    422
  );
  assert.equal((await post(author, 'stage', { ...input, claim: 'p' + 'a'.repeat(32) })).status, 409);
  const valid = await stage();
  db.run('UPDATE pages SET version=version+1 WHERE id=?', [id]);
  assert.equal((await post(reviewer, 'apply', valid.command)).status, 409);
  const newer = await stage();
  assert.notEqual(newer.command.batch, valid.command.batch);
  db.run('DELETE FROM team_grant WHERE principal=? AND role=?', [author.principal, 'publisher']);
  assert.equal((await post(reviewer, 'apply', newer.command)).status, 403);
  assert.ok(await context(reviewer));
  assert.equal(db.get('SELECT 1 FROM publication_event'), undefined);
  validateMigration(db.raw);
});

test('A journaled withdrawal survives an interrupted reversal and replay never duplicates imported references', async (t) => {
  const { store, author, reviewer, post, stage, row, db, journal, snapshot, publish } = await setup(t);
  const { command } = await stage();
  assert.equal((await post(reviewer, 'apply', command)).status, 303);
  publish();
  const original = store.invalidateProjection!;
  let count = 0;
  store.invalidateProjection = (host) => {
    if (++count === 2) throw Error('simulate interrupted withdrawal');
    original(host);
  };
  assert.equal((await post(author, 'reverse', command)).status, 503);
  assert.equal(journal.db.all('SELECT 1 FROM editorial_withdrawal').length, 1);
  assert.equal(db.all('SELECT 1 FROM current_archive').length, 2);
  store.invalidateProjection = original;
  assert.ok(reconcile(store, journal));
  assert.equal(db.all('SELECT 1 FROM current_archive').length, 1);
  assert.equal((await post(author, 'reverse', command)).status, 303);
  assert.equal(journal.db.all('SELECT 1 FROM editorial_withdrawal').length, 2);
  publish();
  assert.equal(snapshot().data.reports.length, 0);
  const duplicate = await stage([{ ...row(1), text: { en: 'Replacement', tr: 'Yeni' } }]);
  assert.equal((await post(reviewer, 'apply', duplicate.command)).status, 409);
  assert.equal(db.all('SELECT 1 FROM archive_report').length, 2);
  validateMigration(db.raw);
  validateArchive(db.raw);
});

test('Request and independent approval bind one download to current public text, service keys and the owner', async (t) => {
  const { author, reviewer, other, owner, db, id, claim, service, stage, post, publish, request, location } =
    await setup(t);
  const batch = await stage();
  assert.equal((await post(reviewer, 'apply', batch.command)).status, 303);
  publish();
  const version = String(db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [id])!.version);
  const notice = String(db.get<{ notice: number }>('SELECT notice FROM migration_item WHERE position=1')!.notice);
  assert.equal(
    (
      await author.post('/manage', {
        action: 'correct',
        notice,
        id,
        claim,
        version,
        operation: nonce(),
        text_en: 'New public copy',
        text_tr: 'Yeni',
        text_de: 'Unapproved language',
      })
    ).status,
    303
  );
  publish();
  const { input, command } = await request();
  assert.equal((await post(owner, 'request', input)).status, 303);
  assert.equal((await post(owner, 'request', { ...input, purpose: 'Different purpose' })).status, 409);
  assert.equal(db.all('SELECT 1 FROM migration_export').length, 1);
  assert.equal((await post(author, 'approve', command)).status, 403);
  assert.equal((await post(owner, 'approve', command)).status, 403);
  assert.equal((await post(other, 'request', input)).status, 403);
  assert.equal((await post(owner, 'download', command)).status, 403);
  const body = await (await reviewer.get(location)).text();
  assert.match(body, /Leave service/u);
  assert.equal(hidden(body, 'grant'), command.grant);
  assert.equal((await post(reviewer, 'approve', command)).status, 303);
  assert.equal((await post(reviewer, 'download', command)).status, 403);
  assert.equal((await post(owner, 'download', { ...command, digest: '0'.repeat(64) })).status, 409);
  const results = await Promise.all([post(owner, 'download', command), post(owner, 'download', command)]);
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 409]
  );
  const response = results.find((r) => r.status === 200)!;
  assert.match(response.headers.get('content-disposition')!, /attachment/u);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const file = await response.text();
  assert.equal(sha256Hex(file), command.digest);
  assert.doesNotMatch(file, /Unapproved language|ticket-1|proof|session|principal|Leave service/u);
  const data = JSON.parse(file);
  assert.equal(data.history.length, 2);
  assert.equal(data.history[1].text.en, 'New public copy');
  assert.equal(data.services[0].key, service);
  assert.equal(db.all("SELECT 1 FROM events WHERE action='migration_download'").length, 1);
  validateMigration(db.raw);
});

test('Each export approval covers one bounded range, including ties and the final partial file', async (t) => {
  const { db, store, id, claim, service, owner, author, reviewer, location, request, post } = await setup(t);
  const label = services(store, id)[0]!.label;
  const at = store.now - day;
  db.transaction(() => {
    for (let i = 0; i < exportLimit * 2 + 1; i++) {
      const notice = Number(
        db.run("INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,?,'notice',?,?,?)", [
          id,
          label,
          JSON.stringify({ en: 'Update ' + i, tr: 'Duyuru ' + i }),
          at,
          at,
        ]).lastInsertRowid
      );
      approvePublication(store, id, notice, author.principal, false, [service]);
    }
  });
  const expected = db.all<{ report: string; notice: number }>(
    'SELECT report,notice FROM current_archive WHERE page=? ORDER BY published,report',
    [id]
  );
  const received: string[] = [];
  let after = '';
  for (const count of [exportLimit, exportLimit, 1]) {
    const url = location + (after ? '&exportAfter=' + after : '');
    const html = await (await owner.get(url)).text();
    const next = html.match(/exportAfter=(r[0-9a-f]{32})&amp;lang=en">Next file/u)?.[1] ?? '';
    assert.ok(html.includes('name="afterReport" value="' + after + '"'));
    const { input, command } = await request(after);
    assert.equal((await post(owner, 'request', { ...input, afterReport: after ? '' : next })).status, 409);
    assert.equal((await post(owner, 'download', command)).status, 403);
    assert.equal((await post(reviewer, 'approve', command)).status, 303);
    assert.throws(() => db.run('UPDATE migration_export SET afterReport=NULL WHERE id=?', [command.grant]));
    const file = await (await post(owner, 'download', command)).text();
    assert.equal(sha256Hex(file), command.digest);
    const data = JSON.parse(file);
    assert.equal(data.history.length, count);
    assert.deepEqual(data.range, { after: after || null, next: next || null });
    received.push(...data.history.map((r: { report: string }) => r.report));
    if (next) assert.equal(received.at(-1), next);
    after = next;
  }
  assert.equal(after, '');
  assert.deepEqual(
    received,
    expected.map((r) => r.report)
  );
  const anchor = expected[exportLimit - 1]!;
  const stale = await request(anchor.report);
  const version = String(db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [id])!.version);
  assert.equal(
    (
      await author.post('/manage', {
        id,
        claim,
        version,
        action: 'withdraw',
        notice: String(anchor.notice),
        operation: nonce(),
      })
    ).status,
    303
  );
  const unavailable = await owner.get(location + '&exportAfter=' + anchor.report + '&lang=tr');
  assert.equal(unavailable.status, 409);
  assert.match(await unavailable.text(), /İlk dosya/u);
  assert.equal((await post(reviewer, 'approve', stale.command)).status, 409);
  validateMigration(db.raw);
});

test('Changed content, stale assurance, privacy revocation and retirement withhold grants', async (t) => {
  const { author, reviewer, owner, domain, db, store, post, stage, request, advance, id } = await setup(t);
  const approved = async () => {
    const { command } = await request();
    assert.equal((await post(reviewer, 'approve', command)).status, 303);
    return command;
  };
  const earlier = await approved();
  const { command } = await stage();
  assert.equal((await post(reviewer, 'apply', command)).status, 303);
  assert.equal((await post(owner, 'download', earlier)).status, 409);
  const edited = await approved();
  db.run("UPDATE notices SET translations=json_set(translations,'$.en','Altered') WHERE page=?", [id]);
  assert.equal((await post(owner, 'download', edited)).status, 409);
  const canceled = await approved();
  assert.equal((await post(reviewer, 'revoke', canceled)).status, 303);
  assert.equal((await post(owner, 'download', canceled)).status, 409);
  const pending = await approved();
  const current = await stage([
    {
      id: 'next',
      published: store.now - day,
      service: services(store, id)[0]!.publicKey,
      text: { en: 'Private preview', tr: 'Önizleme' },
    },
  ]);
  db.run("DELETE FROM team_grant WHERE principal=? AND role='privacy'", [reviewer.principal]);
  assert.equal((await post(owner, 'download', pending)).status, 403);
  advance(5 * minute);
  assert.equal((await post(author, 'reverse', command)).status, 401);
  db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, domain]);
  assert.equal((await owner.get(path + '?id=' + id)).status, 403);
  assert.ok(
    db.get("SELECT 1 FROM migration_batch WHERE id=? AND body IS NULL AND state='expired'", [current.command.batch])
  );
  assert.equal(db.get('SELECT 1 FROM migration_export WHERE revoked=0'), undefined);
  validateMigration(db.raw);
});

test('Export review and redemption end at the owner’s original verification deadline', async (t) => {
  const { owner, reviewer, db, store, request, post, advance, signIn, location } = await setup(t);
  const deadline = store.now + 5 * minute;
  advance(4 * minute);
  const fresh = await signIn('management', 'reviewer@example.test', 'team', reviewer.key);
  const approved = await request();
  const pending = await request();
  const expires = db.get<{ expires: number }>('SELECT expires FROM migration_export WHERE id=?', [
    pending.command.grant,
  ])!.expires;
  assert.equal(expires, deadline);
  const review = await (await fresh.get(location)).text();
  assert.ok(review.includes(new Date(deadline).toISOString()));
  advance(minute - 1);
  assert.equal((await post(fresh, 'approve', approved.command)).status, 303);
  assert.equal((await post(owner, 'download', approved.command)).status, 200);
  advance(1);
  assert.equal((await post(fresh, 'approve', pending.command)).status, 409);
  assert.ok(!(await (await fresh.get(location)).text()).includes(pending.command.grant));
  assert.equal(db.get('SELECT 1 FROM migration_export WHERE approved IS NOT NULL AND redeemed IS NULL'), undefined);
  validateMigration(db.raw);
});

test('Commercial expiry preserves authorized exports but ends import approval. Grants and previews expire independently', async (t) => {
  const { owner, reviewer, author, domain, store, db, request, post, advance, stage, signIn } = await setup(t);
  const batch = await stage();
  db.run('UPDATE platforms SET until=? WHERE domain=?', [store.now, domain]);
  assert.equal((await post(reviewer, 'apply', batch.command)).status, 403);
  assert.equal((await post(author, 'stage', batch.input)).status, 403);
  const { command } = await request();
  assert.equal((await post(reviewer, 'approve', command)).status, 303);
  assert.equal((await post(owner, 'download', command)).status, 200);
  const next = await request();
  assert.throws(() => db.run('UPDATE migration_export SET expires=expires+1 WHERE id=?', [next.command.grant]));
  advance(11 * minute);
  const fresh = await signIn('management', 'reviewer@example.test', 'team', reviewer.key);
  advance(4 * minute);
  assert.equal((await post(fresh, 'approve', next.command)).status, 409);
  store.cleanup();
  assert.equal(db.get('SELECT 1 FROM migration_batch WHERE body IS NOT NULL'), undefined);
  validateMigration(db.raw);
});

test('Separate consent review accepts references only, with no contact, consent, challenge or delivery side effect', async (t) => {
  const { owner, reviewer, post, db, location } = await setup(t);
  const fields = { source: 'legacy', evidence: 'permit-1' };
  assert.equal((await post(owner, 'assess', fields)).status, 403);
  assert.equal((await post(reviewer, 'assess', { ...fields, address: 'person@example.test' })).status, 400);
  assert.equal((await post(reviewer, 'assess', { source: 'legacy' })).status, 303);
  assert.equal((await post(reviewer, 'assess', fields)).status, 303);
  const overview = await (await reviewer.get(location)).text();
  assert.match(overview, /New opt-in required/u);
  assert.match(overview, /Missing evidence/u);
  for (const table of ['enrollment', 'destination', 'preference', 'challenge', 'delivery_intent'])
    assert.equal(db.get('SELECT 1 FROM ' + table), undefined);
  validateMigration(db.raw);
});

test('Actor logout, a new binding and a second organization cannot inherit a staged review or file', async (t) => {
  const { store, owner, author, reviewer, other, post, stage, request, db, id, host, location } = await setup(t);
  const batch = await stage();
  const grant = await request();
  assert.equal((await post(reviewer, 'approve', grant.command)).status, 303);
  const domain = 'neighbor.example.org',
    neighbor = 'status.' + domain;
  db.run('INSERT INTO trial_history VALUES(?,?,?)', ['trial-2', domain, store.now]);
  db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [
    domain,
    other.principal,
    'team',
    store.now + 15 * day,
    store.now + 15 * day,
  ]);
  db.run(
    `INSERT INTO pages(id,domain,owner,host,settings,state,proof,updated,verified)
 VALUES('different',?,?,?,(SELECT json_set(settings,'$.host',?) FROM pages WHERE id=?),'active','distinct',?,?)`,
    [domain, other.principal, neighbor, neighbor, id, store.now, store.now]
  );
  assert.doesNotMatch(await (await other.get(path)).text(), new RegExp(host, 'u'));
  assert.equal((await other.get(location)).status, 403);
  assert.doesNotMatch(await (await owner.get(path)).text(), new RegExp(neighbor, 'u'));
  const neighborClaim = identity(store, 'different').alias;
  assert.equal(
    (await post(other, 'download', { ...grant.command, id: 'different', claim: neighborClaim })).status,
    409
  );
  assert.equal((await post(other, 'apply', { ...batch.command, id: 'different', claim: neighborClaim })).status, 403);
  assert.equal((await reviewer.post('/logout', {})).status, 303);
  assert.equal((await post(owner, 'download', grant.command)).status, 409);
  const next = await request();
  db.run("UPDATE pages SET proof='rotated' WHERE id=?", [id]);
  assert.ok(
    db.get("SELECT 1 FROM migration_batch WHERE id=? AND state='expired' AND body IS NULL", [batch.command.batch])
  );
  assert.ok(db.get('SELECT 1 FROM migration_export WHERE id=? AND revoked=1', [next.command.grant]));
  assert.equal((await post(author, 'reverse', batch.command)).status, 409);
  assert.equal((await post(owner, 'download', next.command)).status, 409);
  validateMigration(db.raw);
});

test('Capacity is checked again at approval. An overfull batch cannot displace recent publications', async (t) => {
  const { store, reviewer, author, id, service, db, post, stage, row } = await setup(t);
  const before = await stage();
  const label = services(store, id)[0]!.label;
  db.transaction(() => {
    for (let i = 0; i < 511; i++) {
      const notice = Number(
        db.run("INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,?,'notice',?,?,?)", [
          id,
          label,
          JSON.stringify({ en: 'Update', tr: 'Güncelleme' }),
          store.now,
          store.now,
        ]).lastInsertRowid
      );
      approvePublication(store, id, notice, author.principal, false, [service]);
    }
  });
  assert.equal((await post(reviewer, 'apply', before.command)).status, 409);
  assert.equal(db.all('SELECT 1 FROM current_archive').length, 511);
  const invalid = await stage([row(3), row(4)]);
  assert.match(await (await reviewer.get(invalid.url)).text(), /archive would exceed/u);
  const fit = await stage([row(5)]);
  assert.equal((await post(reviewer, 'apply', fit.command)).status, 303);
  assert.equal(db.all('SELECT 1 FROM current_archive').length, 512);
  assert.equal(
    db.get('SELECT 1 FROM migration_item WHERE batch=? AND notice IS NOT NULL', [before.command.batch]),
    undefined
  );
  validateMigration(db.raw);
  validateArchive(db.raw);
});

test('Legacy release mode has no migration routes', async (t) => {
  const { signIn } = release(t);
  const user = await signIn('management', 'owner@one.test');
  assert.equal((await user.get(path)).status, 404);
  assert.equal((await user.post(path, { action: 'request' })).status, 404);
});

test('Review lists use a page-bound cursor for older batches and suppress expired preview text', async (t) => {
  const { author, reviewer, advance, stage, row, location, post, store } = await setup(t);
  const first = await stage();
  for (let i = 0; i < 25; i++)
    assert.equal(
      (
        await post(author, 'stage', {
          ...first.input,
          history: JSON.stringify({ version: 1, rows: [{ ...row(1), id: 'later-' + i }] }),
        })
      ).status,
      303
    );
  const page = await (await reviewer.get(location)).text();
  assert.doesNotMatch(page, new RegExp(first.command.batch, 'u'));
  const before = page.match(/before=([\w-]{24})/u)![1]!;
  assert.match(await (await reviewer.get(location + '&before=' + before)).text(), new RegExp(first.command.batch, 'u'));
  assert.equal((await reviewer.get(location + '&before=' + nonce())).status, 404);
  advance(11 * minute);
  assert.equal((await reviewer.get(first.url)).status, 200);
  advance(4 * minute);
  const expired = await (await reviewer.get(first.url)).text();
  assert.match(expired, /Expired/u);
  assert.doesNotMatch(expired, /Recovered 1/u);
  store.onHold = () => true;
  store.expireCustomerData();
  assert.equal(store.db.get('SELECT 1 FROM migration_batch WHERE body IS NOT NULL'), undefined);
});

test('data transfer distinguishes the owner, publisher and privacy reviewer and helps correct invalid imports', async (t) => {
  const { owner, author, reviewer, id, post, context, db } = await setup(t);
  const url = path + '?id=' + id + '&lang=tr';
  const publisher = await (await author.get(url)).text();
  assert.match(publisher, /data-file-picker/u);
  assert.match(publisher, /name="history"/u);
  assert.doesNotMatch(publisher, /name="purpose"/u);
  const customer = await (await owner.get(url)).text();
  assert.match(customer, /Dışa aktarma nedeni/u);
  assert.doesNotMatch(customer, /data-file-picker|name="history"/u);
  const privacy = await (await reviewer.get(url)).text();
  assert.match(privacy, /Dışa aktarma taleplerini incele/u);
  assert.match(privacy, /href="#transfer-consent"/u);
  assert.doesNotMatch(privacy, /name="purpose"/u);
  const invalid = await post(author, 'stage', {
    source: 'archive',
    evidence: 'approval',
    context: await context(author),
    history: '{"private":"never-render-this",',
  });
  assert.equal(invalid.status, 400);
  const retry = await invalid.text();
  assert.match(retry, /Check the JSON syntax/u);
  assert.doesNotMatch(retry, /never-render-this/u);
  assert.equal(db.get('SELECT 1 FROM migration_batch'), undefined);
});
