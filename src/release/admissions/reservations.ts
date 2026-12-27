import type { Store } from '../core.ts';

// An edit keeps the last saved address until replaced. A never-submitted draft
// has no claim, including when the owner has already previewed a coupon.
export const reservedApplication = `(a.state IN ('submitted','changes','preparing','ready')
  OR (a.state='draft' AND EXISTS (SELECT 1 FROM admission_submission s WHERE s.application=a.id)))`;

// Keep the v20 view and immutable orders available for historical reporting.
// Only a closed, unconfirmed transfer returns its campaign allocation.
export const allocatedUses = `(SELECT promotion,principal FROM grants
 UNION ALL SELECT o.promotion,o.owner FROM admission_order o JOIN admission_application a ON a.id=o.application
 WHERE o.promotion IS NOT NULL AND (a.state<>'declined' OR o.total=0 OR EXISTS
 (SELECT 1 FROM admission_settlement s WHERE s.application=o.application)))`;

export const transferWindow = 7 * 86_400_000;

// Run inside the writer transaction. A closed transfer can never release a
// review task. Retain the order and reference for late bank reconciliation.
export function closeTransfer(store: Store, id: string, actor: string, reason: 'expired' | 'withdrawn' | 'unreceived') {
  const { db } = store;
  const changed = db.run(
    `UPDATE admission_application SET state='declined',reason=?,updated=? WHERE id=?
     AND state IN ('draft','submitted') AND EXISTS(SELECT 1 FROM admission_unpaid WHERE application=?)`,
    [reason, store.now, id, id]
  );
  if (!changed.changes) return false;
  db.run("UPDATE admission_task SET state='replaced' WHERE application=? AND state IN ('queued','held')", [id]);
  store.event(actor, 'transfer_' + reason, id, 'application', 'application');
  return true;
}

export function expireTransfers(store: Store) {
  if (store.onHold() || store.continuity?.paused) return;
  store.db.transaction(() => {
    const due = store.db.all<{ application: string }>(
      `SELECT o.application FROM admission_unpaid o JOIN admission_application a ON a.id=o.application
       WHERE a.state IN ('draft','submitted') AND o.created<=? ORDER BY o.created,o.application LIMIT 100`,
      [store.now - transferWindow]
    );
    for (const row of due) closeTransfer(store, row.application, 'system', 'expired');
  });
}
