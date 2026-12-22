import { dirname, join } from 'node:path';
import { Database } from '../../db/database.ts';
import { check, checkSchema, type Store } from '../core.ts';

const privateSchema = [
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
function storage(store: Store) {
  check(store.config.operations === true && !store.onHold(), 503);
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
  storage(store).run('INSERT INTO asset VALUES(?,?)', [id, store.seal('restricted/' + id, value)]);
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
export function withdraw(store: Store, kind: Kind, id: string) {
  const db = storage(store);
  db.transaction(() => {
    db.run('INSERT OR IGNORE INTO withdrawn VALUES(?,?)', [kind, id]);
    if (kind === 'binding') db.run('DELETE FROM asset WHERE binding=?', [id]);
  });
}
