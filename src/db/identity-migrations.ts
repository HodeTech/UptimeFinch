// Application-level append-only records, except for the scheduled retention pass.
export const auditGuardSql = `
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit records are immutable'); END;
CREATE TRIGGER audit_no_replace BEFORE INSERT ON audit_events
WHEN EXISTS(SELECT 1 FROM audit_events WHERE id=NEW.id OR rowid=NEW.rowid)
BEGIN SELECT RAISE(ABORT, 'audit records are immutable'); END;
CREATE TRIGGER audit_retention BEFORE DELETE ON audit_events
WHEN unixepoch(OLD.at) IS NULL OR unixepoch(OLD.at) >= uptimefinch_now() - 400 * 86400
BEGIN SELECT RAISE(ABORT, 'audit record still retained'); END;
`;

export const identitySql = `
${auditGuardSql}
CREATE TABLE staff_invitations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  token_digest TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES staff_users(id),
  grant_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE custody_handoffs (
  user_id TEXT NOT NULL REFERENCES staff_users(id),
  custodian_user_id TEXT NOT NULL REFERENCES staff_users(id),
  PRIMARY KEY (user_id,custodian_user_id),
  CHECK(user_id <> custodian_user_id)
);
UPDATE role_grants SET active=0, revoked_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')
WHERE active=1 AND NOT EXISTS(SELECT 1 FROM staff_users WHERE id=user_id AND home_org_id=org_id);
CREATE TABLE appearance_reviews (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  grant_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('org_admin','product_operator')),
  version INTEGER NOT NULL,
  changes_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE(env_id,page_id,requested_by)
);
`;
