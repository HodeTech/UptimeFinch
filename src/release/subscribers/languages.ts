import type { Store } from '../core.ts';
import type { Identity } from '../identity.ts';
import type { Language } from '../public.ts';

// Retain the user's original preference. Re-enabling the language must never
// reinstate delivery without an explicit choice. Version zero marks a released
// hold, retaining its sequence boundary for slow fanout and delivery retries.
export function holdRemovedLocales(store: Store, scope: Identity, enabled: Language[]) {
  const { db, now } = store;
  const { page, binding, allocated } = scope;
  const allowed = JSON.stringify(enabled);
  db.run(
    `INSERT INTO locale_hold(generation,version,boundary)
      SELECT m.generation,v.version,? FROM enrollment m JOIN preference v USING(generation)
      WHERE m.page=? AND m.binding=? AND m.withdrawn IS NULL
      AND v.version=(SELECT max(version) FROM preference WHERE generation=m.generation)
      AND json_extract(v.choices,'$.locale') NOT IN (SELECT value FROM json_each(?))
      ON CONFLICT(generation) DO UPDATE SET version=excluded.version,boundary=excluded.boundary`,
    [allocated, page, binding, allowed]
  );
  const pending = `SELECT id FROM challenge c WHERE page=? AND binding=? AND (
    json_extract(choices,'$.locale') NOT IN (SELECT value FROM json_each(?))
    OR EXISTS(SELECT 1 FROM locale_hold WHERE generation=c.previous AND version>0))`;
  db.run(
    `UPDATE delivery_intent SET state='withheld',canceled=?,reason='preferences'
      WHERE page=? AND binding=? AND state IN ('pending','leased','held')
      AND (EXISTS(SELECT 1 FROM locale_hold WHERE generation=delivery_intent.generation AND version>0)
        OR challenge IN (${pending}))`,
    [now, page, binding, page, binding, allowed]
  );
  db.run('DELETE FROM challenge WHERE id IN (' + pending + ')', [page, binding, allowed]);
}

export function replacement(store: Store, generation: string) {
  const hold = store.db.get<{ version: number; boundary: number }>(
    'SELECT version,boundary FROM locale_hold WHERE generation=? AND version>0',
    [generation]
  );
  if (hold) return store.hash('locale-replacement', JSON.stringify([generation, hold.version, hold.boundary]));
}

export function releaseHold(store: Store, generation: string, scope: Identity) {
  store.db.run('UPDATE locale_hold SET version=0,boundary=? WHERE generation=? AND version>0', [
    scope.allocated,
    generation,
  ]);
}

// Allocation precedes first visibility and may be ahead of receipt or fanout.
// Keep the original decision for audit, and fence all work approved before this edit.
export function invalidateApprovals(store: Store, { page, binding, allocated }: Identity) {
  store.db.run('UPDATE page_locale SET boundary=? WHERE page=? AND binding=?', [allocated, page, binding]);
  store.db.run(
    `UPDATE delivery_intent SET state='withheld',canceled=?,reason='superseded'
      WHERE page=? AND binding=? AND seq<=? AND state IN ('pending','leased','held')`,
    [store.now, page, binding, allocated]
  );
}

export function superseded(store: Store, page: string, binding: number, seq: number) {
  return !!store.db.get('SELECT 1 FROM page_locale WHERE page=? AND binding=? AND boundary>=?', [
    page,
    binding,
    seq,
  ]);
}
