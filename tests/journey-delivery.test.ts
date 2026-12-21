import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { DAY_MS, formatUtc } from '../src/domain/time.ts';
import { encodePublicTransfer, parsePublicTransfer } from '../src/services/public-transfer.ts';
import { setup } from './support/workspaces.ts';

async function workspace(t: TestContext) {
  const j = await setup(t);
  const { pages, runtime, one: { id } } = j;
  const { owner, admin, responder } = await j.team();
  pages.approve(id, admin, pages.propose(id, owner, 'bind', 0, ''));
  const { binding, db, scope } = pages.target(id);
  assert.ok(binding);
  const verify = (address: string) => {
    pages.consent.enroll(binding, address, {
      pageWide: true, keys: [], incidents: true, maintenance: false, lang: 'en',
    }, 'local');
    const pending = db.get<{ id: string }>('SELECT id FROM verification_challenges WHERE outbox_cipher IS NULL');
    assert.ok(pending);
    const mail = JSON.parse(readFileSync(join(runtime.stores.config.mailDir, pending.id + '.json'), 'utf8'));
    const result = pages.consent.confirm(new URL(mail.verificationUrl).searchParams.get('proof')!);
    assert.ok(result);
    return result.management;
  };
  const interrupt = (request: string) => {
    pages.db.exec("CREATE TEMP TRIGGER interrupt BEFORE UPDATE OF applied ON page_proposals BEGIN SELECT RAISE(ABORT,'interrupted'); END");
    assert.throws(() => pages.approve(id, admin, request), /interrupted/u);
    pages.db.exec('DROP TRIGGER interrupt');
    assert.ok(pages.db.get('SELECT 1 FROM page_proposals WHERE request=? AND applied IS NULL', [request]));
    assert.equal(pages.db.get("SELECT 1 FROM journey_audit WHERE target=? AND action<>'page.requested'", [request]), undefined);
    assert.equal(pages.db.get('SELECT 1 FROM control_approvals WHERE id=?', [request]), undefined);
  };
  return { ...j, db, scope, binding, id, verify, owner, admin, responder, interrupt };
}

test('sender and abandonment approvals roll back interrupted receipts and recover a failed registry commit', async (t) => {
  const { pages, id, verify, owner, admin, responder, scope, db, interrupt, runtime } = await workspace(t);
  const sender = pages.propose(id, owner, 'sender', 0, '');
  assert.throws(() => pages.propose(id, admin, 'sender', 0, ''));
  interrupt(sender);
  assert.equal(pages.stats(id).sender, 0);
  // Roll back the outer registry writer after the separate environment commit.
  assert.throws(() => pages.db.transaction(() => {
    pages.approve(id, admin, sender);
    throw new Error('commit failed');
  }), /commit failed/u);
  assert.equal(pages.stats(id).sender, 1);
  pages.reconcileEffects(id);
  pages.reconcileEffects(id);
  assert.ok(pages.db.get("SELECT 1 FROM control_approvals WHERE id=? AND status='used'", [sender]));
  assert.equal(pages.db.all("SELECT 1 FROM journey_audit WHERE action='page.sender' AND target=?", [sender]).length, 1);
  assert.throws(() => pages.approve(id, admin, sender));
  verify('recipient@example.test');
  pages.approve(id, admin, pages.propose(id, responder, 'article', 0, JSON.stringify({
    report: 'incident', stage: 'investigating', en: 'Investigating.', tr: 'İnceleniyor.',
    next: pages.suggestedNext(), keys: ['main'], notify: true,
  })));
  runtime.projector.publish(scope);
  pages.sender.plan(scope.envId);
  pages.sender.dispatch(scope.envId, () => ({ state: 'uncertain' }));
  const [uncertain] = pages.stats(id).uncertain;
  assert.ok(uncertain);
  const abandon = pages.propose(id, owner, 'abandon', 2, uncertain.id);
  interrupt(abandon);
  assert.ok(db.get("SELECT 1 FROM delivery_intents WHERE id=? AND state='uncertain'", [uncertain.id]));
  pages.approve(id, admin, abandon);
  assert.ok(db.get("SELECT 1 FROM delivery_intents WHERE id=? AND reason='abandoned-no-resend'", [uncertain.id]));
});

test('bounded public transfers preserve history counts and imports and reversals commit with their receipts', async (t) => {
  const { pages, id, owner, admin, binding, interrupt, runtime, clock } = await workspace(t);
  const view = runtime.snapshots.read(binding, 'en');
  view.history.updates = Array.from({ length: 301 }, (_, i) => ({
    key: 'incident', revision: 301 - i, correctionOf: i === 0 ? 1 : null, stage: 'investigating', superseded: i === 300,
    text: 'Under review.', keys: ['main'], lang: 'en', published: formatUtc(clock()),
  }));
  const transfer = encodePublicTransfer(binding.hostname, view);
  const parsed = parsePublicTransfer(transfer);
  assert.equal(parsed.availableRevisions, 301);
  assert.equal(parsed.updates.length, 99);
  assert.ok(parsed.updates.every((item) => item.correctionOf === null));
  const request = pages.propose(id, owner, 'import', 0, transfer);
  assert.throws(() => pages.propose(id, admin, 'import', 0, transfer));
  interrupt(request);
  assert.equal(pages.db.get('SELECT 1 FROM local_imports'), undefined);
  pages.approve(id, admin, request);
  const { digest } = pages.db.get<{ digest: string }>('SELECT digest FROM local_imports WHERE id=?', [id])!;
  pages.db.run('UPDATE page_proposals SET expires=? WHERE request=?',[clock()-31*DAY_MS,request]);
  pages.tick();
  assert.ok(pages.db.get("SELECT 1 FROM page_proposals WHERE request=? AND payload<>''",[request]));
  const reverse = pages.propose(id, owner, 'reverse', 0, digest);
  interrupt(reverse);
  assert.ok(pages.db.get('SELECT 1 FROM local_imports WHERE id=? AND reversed IS NULL', [id]));
  pages.approve(id, admin, reverse);
  assert.ok(pages.db.get('SELECT 1 FROM local_imports WHERE id=? AND reversed IS NOT NULL', [id]));
});

test('expired workspaces allow existing consent verification only and retire old trial and paid reservations', async (t) => {
  const { pages, ops, clock, runtime, verify, id, scope, db, advance, binding } = await workspace(t);
  verify('Subscriber@example.test');
  assert.equal(ops.mailUsed(id), 1);
  runtime.audit.retain();
  assert.equal(ops.mailUsed(id), 1);
  advance(16 * DAY_MS);
  pages.db.run("INSERT INTO mail_reservations VALUES('historic',?,?),('grace',?,?)", [
    scope.orgId, 'period-' + (clock() - 34 * DAY_MS), scope.orgId, 'period-' + (clock() - 32 * DAY_MS),
  ]);
  runtime.archives.capture(scope.envId);
  runtime.archives.retain(scope.envId);
  assert.equal(pages.db.get("SELECT 1 FROM mail_reservations WHERE period='trial' OR message_id='historic'"), undefined);
  assert.ok(pages.db.get("SELECT 1 FROM mail_reservations WHERE message_id='grace'"));
  assert.equal(ops.reserveMail(scope.orgId, 'ordinary-notice'), false);
  pages.consent.enroll(binding, 'new@example.test', {
    pageWide: true, keys: [], incidents: true, maintenance: false, lang: 'en',
  }, 'local');
  assert.equal(db.get('SELECT 1 FROM verification_challenges'), undefined);
  const renewed = verify('subscriber@example.test');
  assert.ok(pages.consent.status(renewed));
  assert.equal(ops.mailUsed(id), 1);
  assert.equal(db.all('SELECT id FROM subscriptions WHERE active=1').length, 1);
  assert.ok(db.get('SELECT id FROM subscriptions WHERE generation=2'));
});

test('reviewed erasure unlinks contact proofs without touching a later enrollment', async (t) => {
  const { pages, ops, id, db, verify, responder, advance, runtime, scope } = await workspace(t);
  ops.db.run("INSERT INTO memberships VALUES(?,?,'privacy')", [id, responder.subject]);
  const old = verify('subscriber@example.test');
  assert.ok(pages.consent.requestDeletion(old));
  const first = pages.privacyQueue(id, responder)[0]!;
  const later = verify('subscriber@example.test');
  pages.reviewPrivacy(id, responder, first.id, 'erasure');
  assert.ok(pages.consent.status(later));
  assert.ok(pages.consent.requestDeletion(later));
  const second = pages.privacyQueue(id, responder)[0]!;
  pages.reviewPrivacy(id, responder, second.id, 'erasure');
  assert.ok(db.get(`SELECT 1 FROM subscriptions WHERE address_digest='retired:'||id AND management_digest IS NULL
    AND withdrawal_digest IS NULL AND purge_at IS NULL AND contact_cipher IS NULL`));
  assert.equal(pages.consent.withdraw(later), false);
  assert.ok(ops.db.get('SELECT 1 FROM consent_removals WHERE env_id=?', [scope.envId]));
  advance(91 * DAY_MS);
  runtime.archives.capture(scope.envId);
  runtime.archives.retain(scope.envId);
  assert.equal(ops.db.get('SELECT 1 FROM consent_removals WHERE env_id=?', [scope.envId]), undefined);
  assert.equal(db.get('SELECT 1 FROM subscriptions'), undefined);
  assert.equal(db.get('SELECT 1 FROM privacy_requests'), undefined);
  assert.equal(db.get('SELECT 1 FROM consent_generations'), undefined);
});
