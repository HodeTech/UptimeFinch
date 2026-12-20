/** A missing file can only be initialized once, before any environment exists. */
export const suppressionRegistrySql = `
CREATE TABLE suppression_anchor (
  id INTEGER PRIMARY KEY CHECK (id=1),
  state TEXT NOT NULL CHECK (state IN ('new','existing','ready','restore')),
  identity TEXT,
  sender_id TEXT,
  reconciled_env TEXT
);
INSERT INTO suppression_anchor SELECT 1, CASE WHEN EXISTS(SELECT 1 FROM environments)
  THEN 'existing' ELSE 'new' END, NULL, NULL, NULL;

CREATE TABLE mail_reservations (
  message_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  period TEXT NOT NULL
);
CREATE INDEX mail_usage ON mail_reservations(org_id,period);
`;

export const deliverySql = `
ALTER TABLE verification_challenges ADD COLUMN last_attempt INTEGER NOT NULL DEFAULT 0;
CREATE INDEX verification_queue ON verification_challenges(last_attempt,submitted_at,id) WHERE outbox_cipher IS NOT NULL;
CREATE TABLE notice_cleanup (id TEXT PRIMARY KEY, remove INTEGER NOT NULL CHECK (remove IN (0,1)));
`;
