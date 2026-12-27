import type { DatabaseSync } from 'node:sqlite';
import type { Database } from '../db/database.ts';
import { hmacSha256Hex } from '../lib/crypto.ts';
import { retireEditorial } from './editorial/retirement-schema.ts';

const scopes = [
  'system', 'account', 'application', 'branding', 'commerce', 'contact', 'editorial', 'migration',
  'monitoring', 'operations', 'publication', 'restricted', 'setup', 'subscriber', 'support', 'team',
] as const;
export type AuditScope = typeof scopes[number];

// Keep existing sequence numbers and never reuse a sequence after full expiry.
export const auditSchema = `
DROP TRIGGER retire_editorial;
CREATE TABLE scoped_events(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL CHECK(action<>''),
 entity TEXT NOT NULL,at INTEGER NOT NULL,scope TEXT NOT NULL DEFAULT 'system'
 CHECK(scope IN ('legacy','${scopes.join("','")}')),
 tenant TEXT CHECK(tenant IS NULL OR length(tenant)=64),page TEXT,binding INTEGER,
 outcome TEXT NOT NULL DEFAULT 'recorded' CHECK(outcome IN ('recorded','failed','held','rejected','legacy')),
 CHECK(binding IS NULL OR (page IS NOT NULL AND binding>0))) STRICT;
INSERT INTO scoped_events SELECT seq,actor,action,entity,at,'legacy',NULL,NULL,NULL,'legacy' FROM events ORDER BY seq;
DROP TABLE events;
ALTER TABLE scoped_events RENAME TO events;
CREATE INDEX event_history ON events(entity,seq);
CREATE INDEX restore_history ON events(action,seq) WHERE action='restore-approved';
${retireEditorial(true)}
CREATE TABLE event_state(
 id INTEGER PRIMARY KEY CHECK(id=1),floor INTEGER NOT NULL,prior TEXT NOT NULL,
 head INTEGER NOT NULL,stamp TEXT NOT NULL,proof TEXT NOT NULL) STRICT;
`;

type Boundary = { floor: number; prior: string; head: number; stamp: string; proof: string };

function mac(secret: string, fields: unknown[]) {
  return hmacSha256Hex(secret, 'uf-audit-v1\0' + JSON.stringify(fields));
}

function boundary(db: DatabaseSync, secret: string) {
  const row = db.prepare('SELECT * FROM event_state WHERE id=1').get() as Boundary | undefined;
  if (!row) throw new Error('Invalid audit boundary');
  if (row.proof !== mac(secret, ['range', row.floor, row.prior, row.head, row.stamp]))
    throw new Error('Invalid audit boundary');
  return row;
}

function replay(db: DatabaseSync, secret: string, floor: number, prior: string, cutoff?: number) {
  const sql = 'SELECT seq,scope,actor,action,entity,at,tenant,page,binding,outcome FROM events ORDER BY seq' + (cutoff === undefined ? '' : ' LIMIT 2000');
  for (const row of db.prepare(sql).iterate()) {
    if (cutoff !== undefined && Number(row.at) >= cutoff) break;
    if (row.seq !== floor + 1) throw new Error('Invalid audit sequence');
    floor++;
    prior = mac(secret, ['entry', prior, floor, row.scope, row.actor, row.action, row.entity, row.at, row.tenant, row.page, row.binding, row.outcome]);
  }
  return { seq: floor, stamp: prior };
}

// Only inside the original migration transaction. Never reseal an existing v26 store.
export function beginAudit(db: DatabaseSync, secret: string) {
  const first = db.prepare('SELECT min(seq) AS first FROM events').get()?.first;
  const floor = first == null ? 0 : Number(first) - 1;
  const prior = mac(secret, ['baseline', floor]);
  const { seq, stamp } = replay(db, secret, floor, prior);
  db.prepare('INSERT INTO event_state VALUES(1,?,?,?,?,?)')
    .run(floor, prior, seq, stamp, mac(secret, ['range', floor, prior, seq, stamp]));
}

export function verifyAudit(db: DatabaseSync, secret: string) {
  const saved = boundary(db, secret);
  const end = replay(db, secret, saved.floor, saved.prior);
  const allocated = db.prepare("SELECT seq FROM sqlite_sequence WHERE name='events'").get()?.seq ?? 0;
  if (end.seq !== saved.head || end.stamp !== saved.stamp || allocated !== saved.head)
    throw new Error('Invalid audit history');
}

export function installAudit(db: DatabaseSync, secret: string) {
  db.function('audit_mac', { varargs: true }, (...fields) => mac(secret, fields));
  db.exec(`
    CREATE TEMP TRIGGER audit_append AFTER INSERT ON main.events BEGIN
      SELECT CASE WHEN NEW.scope='legacy' OR NEW.outcome='legacy' OR NOT EXISTS(SELECT 1 FROM event_state WHERE head=NEW.seq-1
        AND proof=audit_mac('range',floor,prior,head,stamp))
        THEN RAISE(ABORT,'Invalid audit sequence') END;
      UPDATE event_state SET head=NEW.seq,
        stamp=audit_mac('entry',stamp,NEW.seq,NEW.scope,NEW.actor,NEW.action,NEW.entity,NEW.at,NEW.tenant,NEW.page,NEW.binding,NEW.outcome);
      UPDATE event_state SET proof=audit_mac('range',floor,prior,head,stamp);
    END;
  `);
}

export function pruneAudit(db: Database, secret: string, cutoff: number) {
  db.transaction(() => {
    const saved = boundary(db.raw, secret);
    // Expire a bounded contiguous prefix. A clock correction must not cut a hole.
    const { seq, stamp } = replay(db.raw, secret, saved.floor, saved.prior, cutoff);
    if (seq === saved.floor) return;
    db.run('UPDATE event_state SET floor=?,prior=?,proof=?', [
      seq, stamp, mac(secret, ['range', seq, stamp, saved.head, saved.stamp]),
    ]);
    db.run('DELETE FROM events WHERE seq<=?', [seq]);
  });
}

// Resolve only the resource type selected by the command. A matching id in
// another table cannot supply tenant authority. Keep the context after expiry.
const resources = {
  application: 'SELECT domain FROM admission_application WHERE id=?',
  team: 'SELECT domain,page,binding FROM team_request WHERE id=?',
  support: 'SELECT domain,page,binding FROM support_case WHERE id=?',
  investigation: 'SELECT page,binding FROM investigation WHERE id=?',
  source: 'SELECT page,binding FROM source_draft WHERE id=?',
  history: 'SELECT page,binding FROM migration_batch WHERE id=?',
  export: 'SELECT page,binding FROM migration_export WHERE id=?',
  quote: 'SELECT domain FROM commercial_quote WHERE id=?',
  sponsor: 'SELECT domain FROM sponsor_offer WHERE id=?',
  restricted: 'SELECT domain FROM restricted_binding WHERE id=?',
  grant: 'SELECT b.domain FROM restricted_grant g JOIN restricted_binding b ON b.id=g.binding WHERE g.id=?',
  download: `SELECT b.domain FROM restricted_export e JOIN restricted_grant g ON g.id=e.member
    JOIN restricted_binding b ON b.id=g.binding WHERE e.id=?`,
};
type Location = { domain?: string | null; page?: string | null; binding?: number | null };
export type AuditTarget = Location | keyof typeof resources;
export type AuditOutcome = 'recorded' | 'failed' | 'held' | 'rejected';

export function auditLocation(db: Database, secret: string, entity: string, target: AuditTarget) {
  const location = typeof target === 'string' ? db.get<Location>(resources[target], [entity]) : target;
  const page = location?.page || null;
  const current = page && !location?.domain
    ? db.get<Location>(`SELECT p.domain,i.binding FROM pages p LEFT JOIN page_identity i ON i.page=p.id
        WHERE p.id=?`, [page])
    : undefined;
  const domain = location?.domain ?? current?.domain;
  return [
    domain ? hmacSha256Hex(secret, 'audit-tenant\0' + domain) : null,
    page,
    page ? location?.binding ?? current?.binding ?? null : null,
  ] as const;
}
