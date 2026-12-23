import type { DatabaseSync } from 'node:sqlite';
export function protect(table: string) {
  return `
 CREATE TRIGGER freeze_${table} BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'Immutable commercial record'); END;
 CREATE TRIGGER retain_${table} BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Retained commercial record'); END;
 CREATE TRIGGER witness_${table} AFTER INSERT ON ${table} BEGIN UPDATE continuity_anchor SET revision=revision+1; END;
 `;
}
export function historical(db: DatabaseSync) {
  const prior = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='commercial_baseline'").get();
  const find = prior ? db.prepare('SELECT 1 FROM commercial_baseline WHERE kind=? AND ref=?') : null;
  return (kind: string, ref: string | number) => !find || !!find.get(kind, String(ref));
}

// SQLite rowid tables with a TEXT PRIMARY KEY can otherwise accept NULL.
// Keep the original migration text and check historical copies on read as well.
const identifiers = [
  ['commercial_quote', 'id', 15],
  ['quote_acceptance', 'quote', 15],
  ['quote_void', 'quote', 15],
  ['sponsor_offer', 'id', 15],
  ['sponsorship', 'offer', 15],
  ['sponsor_stop', 'offer', 15],
  ['promotion_hold', 'domain', 15],
  ['promotion_receipt', 'domain', 15],
  ['finance_event', 'id', 16],
  ['finance_exception', 'digest', 16],
  ['term_request', 'id', 16],
  ['cost_record', 'id', 16],
  ['finance_alias', 'id', 17],
  ['finance_disposition', 'digest', 17],
  ['request_basis', 'request', 17],
] as const;
export function validateIdentifiers(db: DatabaseSync, version: number) {
  for (const [table, key, since] of identifiers) {
    if (version >= since && db.prepare(`SELECT 1 FROM ${table} WHERE ${key} IS NULL LIMIT 1`).get())
      throw new Error('Missing commercial reference');
  }
}
const immutable = [
  'id',
  'operation',
  'digest',
  'domain',
  'lineage',
  'owner',
  'ownership',
  'issuer',
  'funding',
  'terms',
  'issued',
  'expires',
  'review',
  'previous',
  'deadline',
  'version',
];
export const integritySchema = `
${identifiers
  .map(([table, key]) =>
    ['INSERT', 'UPDATE']
      .map(
        (op) => `
CREATE TRIGGER required_${table}_${op} BEFORE ${op} ON ${table}
WHEN NEW.${key} IS NULL BEGIN SELECT RAISE(ABORT,'Missing commercial reference'); END;`
      )
      .join('')
  )
  .join('')}
CREATE TRIGGER sponsor_fields BEFORE UPDATE ON sponsor_offer
 WHEN ${immutable.map((k) => 'NEW.' + k + ' IS NOT OLD.' + k).join(' OR ')}
 BEGIN SELECT RAISE(ABORT,'Immutable sponsor terms'); END;
CREATE TRIGGER no_stacked_grant BEFORE INSERT ON grants
 WHEN EXISTS(SELECT 1 FROM sponsorship WHERE domain=NEW.domain)
 BEGIN SELECT RAISE(ABORT,'Sponsored'); END;
CREATE TRIGGER no_stacked_sponsor BEFORE INSERT ON sponsorship
 WHEN EXISTS(SELECT 1 FROM grants WHERE domain=NEW.domain)
 BEGIN SELECT RAISE(ABORT,'Existing grant'); END;
CREATE TRIGGER freeze_quote_void BEFORE UPDATE ON quote_void BEGIN SELECT RAISE(ABORT,'Immutable cancellation'); END;
CREATE TRIGGER retain_quote_void BEFORE DELETE ON quote_void BEGIN SELECT RAISE(ABORT,'Retained cancellation'); END;
CREATE TABLE commercial_baseline(kind TEXT NOT NULL,ref TEXT NOT NULL,PRIMARY KEY(kind,ref));
INSERT INTO commercial_baseline SELECT 'quote',id FROM commercial_quote UNION ALL SELECT 'offer',id FROM sponsor_offer
 UNION ALL SELECT 'request',id FROM term_request UNION ALL SELECT 'assignment',seq FROM finance_assignment
 UNION ALL SELECT 'event',id FROM finance_event JOIN finance_entry USING(quote,version);
${protect('commercial_baseline')}
CREATE TRIGGER seal_baseline BEFORE INSERT ON commercial_baseline BEGIN SELECT RAISE(ABORT,'Closed baseline'); END;
CREATE TABLE commercial_restore(digest TEXT NOT NULL PRIMARY KEY,throughAssignment INTEGER NOT NULL,at INTEGER NOT NULL);
${protect('commercial_restore')}
CREATE TABLE finance_authority(assignment INTEGER PRIMARY KEY REFERENCES finance_assignment,generation INTEGER NOT NULL);
CREATE TRIGGER finance_authorize AFTER INSERT ON finance_assignment BEGIN
 INSERT INTO finance_authority VALUES(NEW.seq,(SELECT generation FROM account_state WHERE principal=NEW.actor)); END;
CREATE TRIGGER freeze_finance_authority BEFORE UPDATE ON finance_authority BEGIN SELECT RAISE(ABORT,'Immutable assignment'); END;
CREATE TRIGGER retain_finance_authority BEFORE DELETE ON finance_authority BEGIN SELECT RAISE(ABORT,'Retained assignment'); END;
CREATE TRIGGER finance_totals BEFORE INSERT ON finance_entry WHEN NOT json_valid(NEW.totals)
 OR NEW.state NOT IN('pending','disputed','mismatch','ending','held','unpaid','refunded','credited','balanced','unconfirmed')
 OR json_extract(NEW.totals,'$.state') IS NOT NEW.state OR json_extract(NEW.totals,'$.version') IS NOT NEW.version
 BEGIN SELECT RAISE(ABORT,'Invalid statement'); END;
CREATE INDEX expired_holds ON promotion_hold(expires);
CREATE INDEX restore_history ON events(action,seq) WHERE action='restore-approved';
`;
