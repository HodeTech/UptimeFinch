import type { DatabaseSync } from 'node:sqlite';
import type { CustomFetch, ServerMetadata } from 'openid-client';

export type Realm = 'admin' | 'management';
export interface AccountIssuer {
  clientId: string;
  secret: string;
  server: ServerMetadata;
  assurance: string;
  /** Injected offline transport for the disposable qualification only. */
  transport: CustomFetch;
}
export type AccountSettings = Partial<Record<Realm, AccountIssuer>>;

// Historical principal and session layouts stay readable by the pilot. The
// session companion is mandatory for the new realm and forbidden in the pilot.
export const accountSchema = `
CREATE TABLE account_state(
 principal TEXT PRIMARY KEY REFERENCES principals ON DELETE CASCADE,
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>0),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','recovery')),
 isolated INTEGER NOT NULL DEFAULT 0 CHECK(isolated IN (0,1)));
INSERT INTO account_state(principal) SELECT id FROM principals;
CREATE TRIGGER account_created AFTER INSERT ON principals BEGIN
 INSERT INTO account_state(principal) VALUES(NEW.id);
END;
CREATE TABLE account_decision(
 id TEXT PRIMARY KEY, target TEXT NOT NULL REFERENCES principals, generation INTEGER NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('recover','reinstate','migrate')),
 digest TEXT NOT NULL, evidence TEXT NOT NULL, requestedBy TEXT NOT NULL REFERENCES principals,
 session TEXT NOT NULL, requestedAt INTEGER NOT NULL, confirmedBy TEXT REFERENCES principals, confirmedAt INTEGER,
 CHECK(requestedBy<>target AND confirmedBy<>target AND requestedBy<>confirmedBy),
 CHECK((confirmedBy IS NULL)=(confirmedAt IS NULL)));
CREATE INDEX account_pending ON account_decision(target,generation,digest,requestedAt);
CREATE INDEX account_vote_expiry ON account_decision(requestedAt) WHERE confirmedBy IS NULL;
CREATE TABLE account_link(
 principal TEXT NOT NULL REFERENCES principals, realm TEXT NOT NULL, issuer TEXT NOT NULL, subject TEXT NOT NULL,
 revision INTEGER NOT NULL, expires INTEGER NOT NULL, decision TEXT NOT NULL UNIQUE REFERENCES account_decision,
 PRIMARY KEY(principal,revision), UNIQUE(realm,issuer,subject,revision));
CREATE INDEX account_subject ON account_link(realm,issuer,subject);
CREATE TRIGGER account_unique_subject BEFORE INSERT ON account_link WHEN EXISTS(
 SELECT 1 FROM account_link WHERE realm=NEW.realm AND issuer=NEW.issuer AND subject=NEW.subject
 AND principal<>NEW.principal) BEGIN SELECT RAISE(ABORT,'Ambiguous subject'); END;
CREATE TABLE account_session(
 digest TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, generation INTEGER NOT NULL,
 lastSeen INTEGER NOT NULL, started INTEGER NOT NULL, stamp TEXT NOT NULL, revision INTEGER NOT NULL);
CREATE INDEX account_sessions_by_principal ON sessions(principal);
CREATE INDEX account_challenge_address ON challenges(portal,email);
CREATE TABLE account_passkey(
 id TEXT PRIMARY KEY, principal TEXT NOT NULL REFERENCES principals,
 publicKey TEXT NOT NULL, counter INTEGER NOT NULL CHECK(counter>=0), created INTEGER NOT NULL);
CREATE INDEX account_authenticators ON account_passkey(principal);
CREATE TABLE account_challenge(
 digest TEXT PRIMARY KEY, purpose TEXT NOT NULL, session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
 expires INTEGER NOT NULL, UNIQUE(session,purpose));
CREATE TABLE account_recovery(
 principal TEXT PRIMARY KEY REFERENCES principals, generation INTEGER NOT NULL,
 expires INTEGER NOT NULL, proof TEXT NOT NULL, previous TEXT NOT NULL);
`;

export function validateAccounts(db: DatabaseSync) {
  for (const sql of [
    'SELECT 1 FROM principals p LEFT JOIN account_state a ON a.principal=p.id WHERE a.principal IS NULL',
    `SELECT 1 FROM account_link l JOIN principals p ON p.id=l.principal JOIN account_decision d ON d.id=l.decision
     JOIN account_state a ON p.id=a.principal WHERE p.portal<>l.realm OR d.target<>p.id OR d.action<>'migrate'
     OR d.confirmedBy IS NULL OR l.revision<>d.generation+1 OR l.revision>a.generation
     OR l.issuer NOT LIKE 'https://%' OR length(l.subject)<>64 OR l.expires<=d.confirmedAt`,
    'SELECT 1 FROM account_link GROUP BY realm,issuer,subject HAVING count(DISTINCT principal)>1',
    `SELECT 1 FROM account_session a JOIN sessions s USING(digest) JOIN account_state p USING(principal)
     WHERE a.generation<>p.generation OR p.status<>'active' OR a.lastSeen<a.started
     OR s.expires>a.started+28800000 OR a.lastSeen>=s.expires OR length(a.stamp)<>64`,
    `SELECT 1 FROM account_decision d JOIN principals p ON d.requestedBy=p.id LEFT JOIN principals c ON d.confirmedBy=c.id
     WHERE p.portal<>'admin' OR c.portal<>'admin' OR length(d.digest)<>64 OR length(d.evidence)<>64
     OR d.confirmedAt<d.requestedAt OR d.confirmedAt>=d.requestedAt+300000`,
    `SELECT 1 FROM account_recovery r JOIN account_state p USING(principal) WHERE r.generation<>p.generation
     OR (p.status='active' AND length(r.proof)<>64) OR p.status='suspended'`,
    'SELECT 1 FROM account_passkey WHERE length(publicKey)<16 OR length(id)<1 OR length(id)>1400',
  ]) {
    if (db.prepare(sql + ' LIMIT 1').get()) throw new Error('Invalid account state');
  }
}
