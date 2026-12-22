import { AppError } from '../lib/errors.ts';
import type { Database, Migration } from '../db/database.ts';
import type { Store } from './core.ts';
import type { Kind, Setup } from './public.ts';

// Run inside the same migration transaction. Report counts, never customer labels.
export function auditLegacy(db: Database) {
  let pages = 0,
    mapped = 0,
    ambiguous = 0,
    unmatched = 0;
  for (const row of db.raw.prepare("SELECT id,settings FROM pages WHERE state='active'").iterate()) {
    pages++;
    const labels = (JSON.parse(String(row.settings)) as Setup).services;
    if (!Array.isArray(labels) || !labels.length || labels.some((x) => typeof x !== 'string' || !x.trim()))
      throw new Error('Invalid service list');
    const names = new Set(labels.map((name) => name.normalize('NFC').toLowerCase()));
    ambiguous += labels.length - names.size;
    mapped += labels.length;
    for (const item of db.all<{ service: string }>('SELECT DISTINCT service FROM notices WHERE page=?', [
      String(row.id),
    ]))
      if (!labels.includes(item.service)) unmatched++;
  }
  if (db.get("SELECT 1 FROM notices n LEFT JOIN pages p ON p.id=n.page WHERE p.state IS NOT 'active' LIMIT 1"))
    unmatched++;
  return { pages, mapped, ambiguous, unmatched };
}

const allocate = `
INSERT INTO host_claim(page,host) VALUES(NEW.id,NEW.host);
INSERT INTO page_identity(page,binding) VALUES(NEW.id,last_insert_rowid())
ON CONFLICT(page) DO UPDATE SET binding=excluded.binding,alias='p'||lower(hex(randomblob(16)));
INSERT INTO service(page,label) SELECT NEW.id,value FROM json_each(NEW.settings,'$.services')
WHERE NOT EXISTS(SELECT 1 FROM service WHERE page=NEW.id AND label=value AND retiredAt IS NULL);`;

export const publicationSchema: Migration = {
  version: 4,
  name: 'publication-identity',
  sql: `
CREATE TABLE host_claim(binding INTEGER PRIMARY KEY AUTOINCREMENT,page TEXT NOT NULL REFERENCES pages,host TEXT NOT NULL,UNIQUE(page,binding));
CREATE TABLE page_identity(page TEXT PRIMARY KEY REFERENCES pages,alias TEXT UNIQUE NOT NULL DEFAULT ('p'||lower(hex(randomblob(16)))),binding INTEGER NOT NULL,allocated INTEGER NOT NULL DEFAULT 0,visible INTEGER NOT NULL DEFAULT 0,FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE TABLE service(serviceId INTEGER PRIMARY KEY,page TEXT NOT NULL REFERENCES pages,publicKey TEXT NOT NULL DEFAULT ('s'||lower(hex(randomblob(16)))),label TEXT NOT NULL,retiredAt INTEGER,UNIQUE(page,publicKey));
CREATE UNIQUE INDEX active_service ON service(page,label) WHERE retiredAt IS NULL;
CREATE TABLE legacy_service(page TEXT,label TEXT,publicKey TEXT NOT NULL,PRIMARY KEY(page,label),FOREIGN KEY(page,publicKey) REFERENCES service(page,publicKey));
CREATE UNIQUE INDEX notice_owner ON notices(page,id);
CREATE TABLE notice_scope(page TEXT NOT NULL,notice INTEGER NOT NULL,publicKey TEXT NOT NULL,isState INTEGER NOT NULL,FOREIGN KEY(page,notice) REFERENCES notices(page,id),PRIMARY KEY(page,notice,publicKey),FOREIGN KEY(page,publicKey) REFERENCES service(page,publicKey));
CREATE INDEX scope_latest ON notice_scope(page,publicKey,notice DESC) WHERE isState=1;
CREATE TABLE publication_event(page TEXT NOT NULL,eventId INTEGER NOT NULL,revision INTEGER NOT NULL,binding INTEGER NOT NULL,seq INTEGER NOT NULL,approvedAt INTEGER NOT NULL,actor TEXT NOT NULL,scope TEXT NOT NULL,kind TEXT NOT NULL,report INTEGER NOT NULL,category TEXT NOT NULL,notify INTEGER NOT NULL CHECK(notify IN (0,1)),schemaVersion INTEGER NOT NULL DEFAULT 1,FOREIGN KEY(page,eventId) REFERENCES notices(page,id),FOREIGN KEY(page,report) REFERENCES notices(page,id),PRIMARY KEY(page,eventId,revision),UNIQUE(page,seq),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX event_reports ON publication_event(page,binding,report,seq);
CREATE TRIGGER immutable_event BEFORE UPDATE ON publication_event BEGIN SELECT RAISE(ABORT,'immutable publication'); END;
CREATE TABLE publication_receipt(page TEXT,seq INTEGER,at INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(page,seq),FOREIGN KEY(page,seq) REFERENCES publication_event(page,seq));
CREATE TRIGGER retain_event BEFORE DELETE ON publication_event BEGIN SELECT RAISE(ABORT,'immutable publication'); END;
CREATE TRIGGER retain_receipt BEFORE DELETE ON publication_receipt BEGIN SELECT RAISE(ABORT,'immutable receipt'); END;
CREATE TRIGGER immutable_receipt BEFORE UPDATE ON publication_receipt BEGIN SELECT RAISE(ABORT,'immutable receipt'); END;
CREATE TABLE projection_switch(page TEXT PRIMARY KEY REFERENCES pages,binding INTEGER NOT NULL,version INTEGER NOT NULL,payload TEXT NOT NULL,sequences TEXT NOT NULL,started INTEGER NOT NULL);
CREATE TABLE publication_command(page TEXT,actor TEXT,operation TEXT,digest TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(page,actor,operation));
INSERT INTO host_claim(page,host) SELECT id,host FROM pages WHERE state='active' ORDER BY id;
INSERT INTO page_identity(page,binding,allocated) SELECT page,binding,(SELECT count(*) FROM notices WHERE page=c.page) FROM host_claim c;
INSERT INTO service(page,label) SELECT p.id,s.value FROM pages p,json_each(p.settings,'$.services') s WHERE p.state='active';
INSERT INTO legacy_service SELECT page,label,publicKey FROM service;
INSERT INTO notice_scope SELECT n.page,n.id,s.publicKey,n.kind<>'notice' FROM notices n LEFT JOIN legacy_service s ON n.page=s.page AND n.service=s.label;
INSERT INTO publication_event(page,eventId,revision,binding,seq,approvedAt,actor,scope,kind,report,category,notify)
SELECT n.page,n.id,1,i.binding,row_number() OVER(PARTITION BY n.page ORDER BY n.id),n.edited,'migration',json_array(s.publicKey),n.kind,n.id,CASE n.kind WHEN 'maintenance' THEN 'maintenance' ELSE 'incident' END,0
FROM notices n JOIN page_identity i ON i.page=n.page JOIN notice_scope s ON s.page=n.page AND s.notice=n.id;
CREATE TRIGGER claim_insert AFTER INSERT ON pages WHEN NEW.state='active' BEGIN ${allocate} END;
CREATE TRIGGER claim_approved AFTER UPDATE OF state ON pages WHEN OLD.state<>'active' AND NEW.state='active' BEGIN ${allocate} END;
CREATE TRIGGER reclaim AFTER UPDATE OF verified,host,owner,proof,domain ON pages
WHEN NEW.state='active' AND OLD.state='active' AND ((OLD.verified>0 AND (NEW.verified=0 OR NEW.verified>=OLD.verified+86400000)) OR NEW.host<>OLD.host OR NEW.owner<>OLD.owner OR NEW.proof<>OLD.proof OR NEW.domain<>OLD.domain)
BEGIN
INSERT INTO host_claim(page,host) VALUES(NEW.id,NEW.host);
UPDATE page_identity SET binding=last_insert_rowid(),alias='p'||lower(hex(randomblob(16))) WHERE page=NEW.id;
UPDATE pages SET dirty=1,version=version+1 WHERE id=NEW.id;
END;
`,
};

export interface Identity {
  page: string;
  alias: string;
  binding: number;
  allocated: number;
  visible: number;
}
export interface Service {
  publicKey: string;
  label: string;
}
export interface PublicationEvent {
  schemaVersion: 1;
  page: string;
  eventId: number;
  revision: number;
  binding: number;
  seq: number;
  approvedAt: number;
  actor: string;
  scope: string;
  kind: Kind;
  report: number;
  category: 'incident' | 'maintenance';
  notify: number;
}
export function identity(store: Store, page: string) {
  const row = store.db.get<Identity>('SELECT * FROM page_identity WHERE page=?', [page]);
  if (!row) throw new Error('Missing page identity');
  return row;
}
export function services(store: Store, page: string) {
  return store.db.all<Service>(
    'SELECT publicKey,label FROM service WHERE page=? AND retiredAt IS NULL ORDER BY serviceId',
    [page]
  );
}
export function synchronize(store: Store, page: string, labels: string[]) {
  const current = services(store, page);
  for (const item of current)
    if (!labels.includes(item.label))
      store.db.run('UPDATE service SET retiredAt=? WHERE page=? AND publicKey=?', [store.now, page, item.publicKey]);
  for (const label of labels)
    if (!current.some((x) => x.label === label))
      store.db.run('INSERT INTO service(page,label) VALUES(?,?)', [page, label]);
}

function resolutionSource(
  store: Store,
  scope: string,
  page: string,
  binding: number,
  eventId: number,
  keyCount: number,
  notify: boolean
) {
  const { db } = store;
  // A correction changes copy. The original notice order determines which report is active.
  const reports = db.all<PublicationEvent>(
    `SELECT e.* FROM json_each(?) k CROSS JOIN publication_event e
      JOIN current_archive a ON a.page=e.page AND a.binding=e.binding AND a.notice=e.eventId
      WHERE e.page=? AND e.binding=? AND e.revision=1 AND e.eventId=(
        SELECT s.notice FROM notice_scope s WHERE s.page=? AND s.publicKey=k.value AND s.isState=1 AND s.notice<? ORDER BY s.notice DESC LIMIT 1)`,
    [scope, page, binding, page, eventId]
  );
  const source = reports[0];
  if (reports.length !== keyCount || reports.some((x) => x.report !== source?.report || x.kind === 'resolved')) {
    if (notify || keyCount > 1)
      throw new AppError(422, 'invalid', 'Ambiguous resolution', { detail: { key: 'report' } });
    return undefined;
  }
  return source;
}

// Call in the editorial transaction. Copy and translation changes share the same notice.
export function approvePublication(
  store: Store,
  page: string,
  eventId: number,
  actor: string,
  notify: boolean,
  keys?: string[],
  { timeline, approvedAt = store.now }: { timeline?: 'incident' | 'maintenance'; approvedAt?: number } = {}
) {
  const { db } = store;
  const { binding, allocated } = identity(store, page);
  const prior = db.get<PublicationEvent>(
    'SELECT * FROM publication_event WHERE page=? AND eventId=? ORDER BY revision DESC LIMIT 1',
    [page, eventId]
  );
  const { kind } = db.get<{ kind: Kind }>('SELECT kind FROM notices WHERE page=? AND id=?', [page, eventId])!;
  const scope = timeline ? JSON.stringify(keys) : (prior?.scope ?? JSON.stringify(keys));
  if (timeline) {
    for (const key of keys!) db.run('INSERT OR IGNORE INTO notice_scope VALUES(?,?,?,0)', [page, eventId, key]);
  } else if (!prior)
    for (const key of keys!)
      db.run('INSERT INTO notice_scope VALUES(?,?,?,?)', [page, eventId, key, Number(kind !== 'notice')]);
  let source = prior;
  if (!timeline && kind === 'resolved' && !prior) {
    source = resolutionSource(store, scope, page, binding, eventId, keys!.length, notify);
  }
  if (
    notify &&
    prior &&
    (prior.binding !== binding ||
      (!timeline && kind === 'resolved' && prior.report === eventId) ||
      db.get('SELECT 1 FROM publication_event WHERE page=? AND eventId IN (?,?) AND revision=1 AND binding<>?', [
        page,
        eventId,
        prior.report,
        binding,
      ]))
  )
    throw new AppError(422, 'invalid', 'No current report', { detail: { key: 'report' } });
  const report = source?.report ?? eventId;
  const category = timeline ?? source?.category ?? (kind === 'maintenance' ? 'maintenance' : 'incident');
  db.run('UPDATE page_identity SET allocated=allocated+1 WHERE page=?', [page]);
  db.run(
    `INSERT INTO publication_event(page,eventId,revision,binding,seq,approvedAt,actor,scope,kind,report,category,notify)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      page,
      eventId,
      (prior?.revision ?? 0) + 1,
      binding,
      allocated + 1,
      approvedAt,
      actor,
      scope,
      kind,
      report,
      category,
      Number(notify),
    ]
  );
}
