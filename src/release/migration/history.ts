import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { currentSession } from '../accounts/sessions.ts';
import { check, clean, field, minute, type Actor, type Store } from '../core.ts';
import { approvePublication } from '../identity.ts';
import { mayPublish, touch } from '../publication.ts';
import { archiveLimit } from '../reader-data/archive.ts';
import { continuity } from '../subscribers/journal.ts';
import { withdrawReport } from '../reader-data/archive-restrictions.ts';
import { reference, type Access } from './access.ts';

export interface Batch {
  id: string;
  source: string;
  evidence: string;
  author: string;
  session: string;
  created: number;
  expires: number;
  digest: string;
  context: string;
  state: 'staged' | 'invalid' | 'applied' | 'reversed' | 'expired';
  body: string | null;
  rows: number;
  occupied: number;
}
export interface Item {
  position: number;
  external: string | null;
  service: string | null;
  published: number | null;
  error: string | null;
  report: string | null;
  notice: number | null;
  held: number;
  edited: number;
}
interface Row {
  id: string;
  service: string;
  published: number;
  text: Record<string, string>;
}
function object(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}
function reversal(page: string, binding: number, source: string, external: string) {
  return sha256Hex(JSON.stringify(['reverse history', page, binding, source, external]));
}
function mapped(store: Store, a: Access, source: string, rows: unknown[]): { item: Item; row?: Row }[] {
  const seen = new Set<string>();
  return rows.map((value, index) => {
    const item: Item = {
      position: index + 1,
      external: null,
      service: null,
      published: null,
      error: null,
      notice: null,
      report: null,
      held: 0,
      edited: 0,
    };
    function invalid(error: string) {
      item.error = error;
      return { item };
    }
    if (!object(value, ['id', 'service', 'published', 'text'])) return invalid('fields');
    const { id, service, published, text } = value;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/u.test(id)) return invalid('id');
    item.external = id;
    if (seen.has(id)) return invalid('duplicate');
    seen.add(id);
    if (!a.catalog.some((r) => r.publicKey === service) || typeof service !== 'string') return invalid('service');
    item.service = service;
    if (
      typeof published !== 'number' ||
      !Number.isSafeInteger(published) ||
      published < a.from ||
      published >= store.now
    )
      return invalid('date');
    item.published = published;
    const keys = a.settings.languages;
    if (!object(text, keys)) return invalid('text');
    const copy: Record<string, string> = {};
    try {
      for (const key of keys) {
        const content = text[key];
        if (typeof content !== 'string') return invalid('text');
        copy[key] = clean(content.replaceAll('\r\n', '\n'), 1500);
      }
    } catch {
      return invalid('text');
    }
    if (
      store.db.get(
        'SELECT 1 FROM migration_item WHERE page=? AND binding=? AND source=? AND external=? AND notice IS NOT NULL',
        [a.page, a.binding, source, id]
      ) ||
      store.registry?.db.get('SELECT 1 FROM editorial_withdrawal WHERE page=? AND binding=? AND digest=?', [
        a.page,
        a.binding,
        reversal(a.page, a.binding, source, id),
      ])
    )
      item.error = 'imported';
    else if (index + a.occupied >= archiveLimit) item.error = 'capacity';
    return { item, row: { id, service, published, text: copy } };
  });
}
export function stage(store: Store, a: Access, actor: Actor, f: URLSearchParams) {
  check(a.publisher && a.active, 403);
  const source = reference(field(f, 'source')),
    evidence = reference(field(f, 'evidence'));
  const input = parseStrictJson(field(f, 'history'), 49152, 6);
  check(
    object(input, ['version', 'rows']) &&
      input.version === 1 &&
      Array.isArray(input.rows) &&
      input.rows.length >= 1 &&
      input.rows.length <= 25
  );
  const { db, now } = store;
  const entries = mapped(store, a, source, input.rows);
  const invalid = entries.some((entry) => entry.item.error);
  const body = JSON.stringify({ source, evidence, rows: entries.map((e) => e.row) });
  // A completed batch still hashes to the original normalized bytes when
  // replayed with different object key ordering or whitespace.
  const digest = sha256Hex(
    entries.every((entry) => entry.row) ? body : JSON.stringify({ source, evidence, rows: input.rows })
  );
  const prior = db.get<Batch>(
    `SELECT * FROM migration_batch WHERE page=? AND binding=? AND source=? AND digest=?
 AND (state IN('applied','reversed') OR (state='staged' AND expires>? AND context=? AND author=? AND session=?))`,
    [a.page, a.binding, source, digest, now, a.context, actor.id, actor.sessionId!]
  );
  if (prior) return prior.id;
  check(field(f, 'context') === a.context, 409);
  const id = randomToken(18);
  db.run(
    `INSERT INTO migration_batch(id,page,binding,source,evidence,digest,context,author,session,created,expires,state,rows,occupied,body)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      a.page,
      a.binding,
      source,
      evidence,
      digest,
      a.context,
      actor.id,
      actor.sessionId!,
      now,
      now + 15 * minute,
      invalid ? 'invalid' : 'staged',
      entries.length,
      a.occupied,
      invalid ? null : body,
    ]
  );
  for (const { item } of entries)
    db.run(
      `INSERT INTO migration_item(batch,page,binding,source,position,external,service,published,error) VALUES(?,?,?,?,?,?,?,?,?)`,
      [id, a.page, a.binding, source, item.position, item.external, item.service, item.published, item.error]
    );
  store.event(actor.id, invalid ? 'history_invalid' : 'history_stage', id, 'migration', 'history');
  return id;
}
export function batchItems(store: Store, id: string) {
  return store.db.all<Item>('SELECT * FROM migration_item WHERE batch=? ORDER BY position', [id]);
}
function apply(store: Store, a: Access, actor: Actor, b: Batch) {
  const { db, now } = store;
  check(a.active && actor.id !== b.author && mayPublish(store, a.r, b.author), 403);
  if (b.state === 'applied' || b.state === 'reversed') return;
  check(
    b.state === 'staged' &&
      b.created <= now &&
      now < b.expires &&
      b.body &&
      a.context === b.context &&
      sha256Hex(b.body) === b.digest,
    409
  );
  check(currentSession(store, b.author, b.session), 403);
  // A historical insertion must always have an independent reversal path.
  check(store.registry, 503);
  continuity(store, store.registry);
  check(!db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [a.page]), 409);
  const data = JSON.parse(b.body);
  check(data.source === b.source && data.evidence === b.evidence && data.rows.length === b.rows, 409);
  const entries = mapped(store, a, b.source, data.rows);
  for (const { item, row } of entries) {
    check(row && !item.error, 409);
    const service = a.catalog.find((s) => s.publicKey === row.service)!;
    const notice = Number(
      db.run(`INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,?,'notice',?,?,?)`, [
        a.page,
        service.label,
        JSON.stringify(row.text),
        row.published,
        row.published,
      ]).lastInsertRowid
    );
    approvePublication(store, a.page, notice, actor.id, false, [row.service], { approvedAt: now });
    const archive = db.get<{ report: string }>(
      'SELECT report FROM current_archive WHERE page=? AND binding=? AND notice=?',
      [a.page, a.binding, notice]
    )!;
    check(
      db.run(
        `UPDATE migration_item SET report=?,notice=? WHERE batch=? AND position=? AND external=? AND service=? AND published=? AND error IS NULL`,
        [archive.report, notice, b.id, item.position, row.id, row.service, row.published]
      ).changes,
      409
    );
  }
  db.run("UPDATE migration_batch SET reviewer=?,approved=?,state='applied' WHERE id=?", [actor.id, now, b.id]);
  touch(store, a.page, actor, 'history_publish');
  store.event(actor.id, 'history_apply', b.id, 'migration', 'history');
}
function reverse(store: Store, a: Access, actor: Actor, b: Batch) {
  if (b.state === 'reversed') return;
  check(b.state === 'applied', 409);
  const { db } = store;
  for (const item of batchItems(store, b.id)) {
    const state = db.get<{ removed: number | null; changed: number }>(
      `SELECT removed,(compacted IS NOT NULL OR revision>membershipChanges+1) changed FROM archive_report
 WHERE page=? AND binding=? AND notice=? AND report=?`,
      [a.page, a.binding, item.notice!, item.report!]
    );
    check(state, 409);
    if (state.removed !== null) continue;
    if (item.edited || state.changed) {
      db.run('UPDATE migration_item SET held=1 WHERE batch=? AND position=?', [b.id, item.position]);
      continue;
    }
    const operation = randomToken(18);
    db.run('INSERT INTO publication_command VALUES(?,?,?,?,?)', [
      a.page,
      actor.id,
      operation,
      reversal(a.page, a.binding, b.source, item.external!),
      store.now,
    ]);
    withdrawReport(store, a.page, a.r.host, actor.id, operation, item.notice!);
  }
  db.run("UPDATE migration_batch SET state='reversed',reversed=? WHERE id=?", [store.now, b.id]);
  store.event(actor.id, 'history_reverse', b.id, 'migration', 'history');
}
export function history(store: Store, a: Access, actor: Actor, f: URLSearchParams) {
  check(a.publisher, 403);
  const action = field(f, 'action');
  if (action === 'stage') return stage(store, a, actor, f);
  const b = store.db.get<Batch>('SELECT * FROM migration_batch WHERE page=? AND binding=? AND id=? AND digest=?', [
    a.page,
    a.binding,
    field(f, 'batch'),
    field(f, 'digest'),
  ]);
  check(b, 404);
  if (action === 'apply') apply(store, a, actor, b);
  else if (action === 'reverse') reverse(store, a, actor, b);
  else check(false, 400);
  return b.id;
}
export function preview(b: Batch): Row[] {
  return b.body ? JSON.parse(b.body).rows : [];
}
