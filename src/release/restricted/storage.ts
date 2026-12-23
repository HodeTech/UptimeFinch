import { dirname, join } from 'node:path';
import { Database } from '../../db/database.ts';
import { check, checkSchema, type Store } from '../core.ts';

export const privateSchema = [
  {
    version: 1,
    name: 'restricted-assets',
    sql: `
CREATE TABLE guard(stamp TEXT PRIMARY KEY);
CREATE TABLE asset(binding TEXT PRIMARY KEY,content TEXT NOT NULL);
CREATE TABLE withdrawn(kind TEXT NOT NULL,ref TEXT NOT NULL,PRIMARY KEY(kind,ref));
`,
  },
];
const openStores = new WeakMap<Store, Database>();
function storage(store: Store, withdrawing = false) {
  check(store.config.operations === true && (withdrawing || !store.onHold()), 503);
  const open = openStores.get(store);
  if (open) return open;
  const path = store.db.path === ':memory:' ? ':memory:' : join(dirname(store.db.path), 'restricted.sqlite');
  const stamp = store.hash('restricted-store', 'v1');
  const db = new Database(
    path,
    privateSchema,
    store.clock,
    (db) => {
      checkSchema(db, privateSchema);
      check(db.get('SELECT 1 FROM guard WHERE stamp=?', [stamp]), 503);
    },
    (db) => {
      db.run('INSERT INTO guard VALUES(?)', [stamp]);
    },
    !!store.db.get("SELECT 1 FROM restricted_binding WHERE state<>'held' LIMIT 1")
  );
  db.exec('PRAGMA synchronous=FULL; PRAGMA secure_delete=ON');
  try {
    const floor = store.continuity?.db.get<{ seq: number; stamp: string }>('SELECT * FROM private_floor');
    if (floor) {
      const item = db.get<{ kind: string; ref: string }>('SELECT * FROM withdrawn WHERE rowid=?', [floor.seq]);
      check(item && floor.stamp === withdrawalStamp(store, floor.seq, item.kind, item.ref), 503);
    }
  } catch (error) {
    db.close();
    throw error;
  }
  openStores.set(store, db);
  return db;
}
export function closeRestricted(store: Store) {
  openStores.get(store)?.close();
  openStores.delete(store);
}
export interface Content {
  title: string;
  report: string;
  attachment: string;
}
export function saveContent(store: Store, id: string, content: Content) {
  const value = JSON.stringify(content);
  const db = storage(store);
  db.run('INSERT INTO asset VALUES(?,?)', [id, store.seal('restricted/' + id, value)]);
  store.db.afterRollback(() => db.run('DELETE FROM asset WHERE binding=?', [id]));
  return store.hash('restricted-asset/' + id, value);
}
export function readContent(store: Store, b: { id: string; asset: string }): Content {
  const row = storage(store).get<{ content: string }>('SELECT content FROM asset WHERE binding=?', [b.id]);
  check(row, 403);
  const value = store.open('restricted/' + b.id, row.content);
  check(store.hash('restricted-asset/' + b.id, value) === b.asset, 403);
  return JSON.parse(value);
}
type Kind = 'binding' | 'member' | 'session' | 'export';
export function available(store: Store, kind: Kind, id: string) {
  check(!storage(store).get('SELECT 1 FROM withdrawn WHERE kind=? AND ref=?', [kind, id]), 403);
}
// A rollback or stale writer copy cannot undo a withdrawal or repeat a download.
export function withdrawalStamp(store: Store, seq: number, kind: string, ref: string) {
  return store.hash('private-floor', JSON.stringify([seq, kind, ref]));
}
export function withdraw(store: Store, kind: Kind, id: string) {
  const db = storage(store, true);
  db.transaction(() => {
    db.run('INSERT OR IGNORE INTO withdrawn VALUES(?,?)', [kind, id]);
    if (kind === 'binding') db.run('DELETE FROM asset WHERE binding=?', [id]);
  });
  if (store.continuity) {
    const row = db.get<{ seq: number; kind: string; ref: string }>(
      'SELECT rowid seq,kind,ref FROM withdrawn ORDER BY rowid DESC LIMIT 1'
    )!;
    store.continuity.db.run(
      'INSERT INTO private_floor VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET seq=excluded.seq,stamp=excluded.stamp WHERE excluded.seq>private_floor.seq',
      [row.seq, withdrawalStamp(store, row.seq, row.kind, row.ref)]
    );
  }
}
// A quarantined platform copy never reactivates independent grants. Complete its missing tombstones at startup.
export function reconcileRestricted(store: Store) {
  const db = storage(store, true);
  for (const row of store.db.raw.prepare("SELECT id FROM restricted_binding WHERE state='held'").iterate()) {
    if (!db.get("SELECT 1 FROM withdrawn WHERE kind='binding' AND ref=?", [row.id!]))
      withdraw(store, 'binding', String(row.id));
  }
}
