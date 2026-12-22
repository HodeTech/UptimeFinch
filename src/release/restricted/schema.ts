import type { DatabaseSync } from 'node:sqlite';

export const restrictedSchema = `
CREATE TABLE restricted_binding(
 id TEXT PRIMARY KEY, domain TEXT NOT NULL REFERENCES platforms, pool TEXT NOT NULL,
 owner TEXT NOT NULL REFERENCES principals, ownerSession TEXT NOT NULL, previous TEXT REFERENCES restricted_binding,
 issuer TEXT NOT NULL, entry TEXT NOT NULL, certificate TEXT NOT NULL,
 evidence TEXT NOT NULL, asset TEXT NOT NULL, proof TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
 proposed INTEGER NOT NULL, expires INTEGER NOT NULL, reviewer TEXT REFERENCES principals, approved INTEGER,
 roster INTEGER NOT NULL DEFAULT 1 CHECK(roster>0), state TEXT NOT NULL CHECK(state IN ('pending','active','held')),
 CHECK(state<>'active' OR (reviewer IS NOT NULL AND approved IS NOT NULL AND approved<expires)));
CREATE UNIQUE INDEX restricted_pool ON restricted_binding(pool) WHERE state='active';
CREATE UNIQUE INDEX restricted_proposal ON restricted_binding(pool) WHERE state='pending';
CREATE INDEX restricted_dashboard ON restricted_binding(owner,state);
CREATE INDEX restricted_paging ON restricted_binding(state,proposed,id);
CREATE INDEX restricted_queue ON restricted_binding(state,expires);
CREATE TABLE restricted_grant(
 id TEXT PRIMARY KEY, binding TEXT NOT NULL REFERENCES restricted_binding, subject TEXT NOT NULL,reference TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('viewer','custodian')), linked TEXT REFERENCES principals,
 expires INTEGER NOT NULL, generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>0), revoked INTEGER,
 CHECK((role='viewer')=(linked IS NULL)));
CREATE UNIQUE INDEX restricted_subject ON restricted_grant(binding,subject) WHERE revoked IS NULL;
CREATE TABLE restricted_session(
 digest TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES restricted_grant,
 generation INTEGER NOT NULL, started INTEGER NOT NULL, lastSeen INTEGER NOT NULL, expires INTEGER NOT NULL,
 csrf TEXT NOT NULL);
CREATE INDEX restricted_idle ON restricted_session(expires);
CREATE INDEX restricted_member ON restricted_session(member);
CREATE TABLE restricted_request(
 relay TEXT PRIMARY KEY, binding TEXT NOT NULL REFERENCES restricted_binding, challenge TEXT NOT NULL,
 browser TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX restricted_pending ON restricted_request(expires);
CREATE TABLE restricted_export(
 id TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES restricted_grant,
 generation INTEGER NOT NULL, requestedBy TEXT NOT NULL REFERENCES principals, requesterSession TEXT NOT NULL,
 purpose TEXT NOT NULL,digest TEXT NOT NULL, expires INTEGER NOT NULL,reviewer TEXT REFERENCES principals,
 reviewerSession TEXT, used INTEGER);
CREATE INDEX restricted_download ON restricted_export(member,expires);
CREATE INDEX restricted_export_review ON restricted_export(reviewer,expires);
CREATE TABLE restricted_receipt(
 actor TEXT NOT NULL,operation TEXT NOT NULL,digest TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(actor,operation));
CREATE TRIGGER restricted_metadata BEFORE UPDATE OF id,domain,pool,owner,ownerSession,previous,issuer,entry,certificate,evidence,asset,proof,digest,proposed,expires ON restricted_binding
 BEGIN SELECT RAISE(ABORT,'Review a new binding'); END;
CREATE TRIGGER restricted_audience AFTER INSERT ON restricted_grant BEGIN
 UPDATE restricted_binding SET roster=roster+1 WHERE id=NEW.binding;
END;
CREATE TRIGGER restricted_withdrawal AFTER UPDATE OF revoked ON restricted_grant WHEN OLD.revoked IS NULL BEGIN
 UPDATE restricted_binding SET roster=roster+1 WHERE id=OLD.binding;
END;
CREATE TRIGGER restricted_grant_scope BEFORE UPDATE OF id,binding,subject,reference,role,linked,expires ON restricted_grant
 BEGIN SELECT RAISE(ABORT,'Issue a new grant'); END;
CREATE TRIGGER restricted_export_scope BEFORE UPDATE OF id,member,generation,requestedBy,requesterSession,purpose,digest,expires ON restricted_export
 BEGIN SELECT RAISE(ABORT,'Review a new export'); END;
CREATE TRIGGER restricted_transfer AFTER UPDATE OF owner,plan ON platforms
 WHEN OLD.owner<>NEW.owner OR NEW.plan<>'scale' BEGIN
 UPDATE restricted_binding SET state='held' WHERE domain=OLD.domain AND state<>'held';
END;
CREATE TRIGGER restricted_retirement AFTER UPDATE OF retired,pool ON platform_term
 WHEN NEW.retired IS NOT NULL OR OLD.pool<>NEW.pool BEGIN
 UPDATE restricted_binding SET state='held' WHERE domain=OLD.domain AND state<>'held';
END;
-- Ending a Management session invalidates proposals from that session. Only
-- suspension or recovery also withdraws the independently approved audience.
CREATE TRIGGER restricted_recovery AFTER UPDATE OF generation,status ON account_state
 WHEN OLD.generation<>NEW.generation OR NEW.status<>'active' BEGIN
 UPDATE restricted_binding SET state='held' WHERE owner=OLD.principal
  AND (state='pending' OR (state='active' AND NEW.status<>'active'));
END;
CREATE TRIGGER restricted_terminal BEFORE UPDATE OF state ON restricted_binding
 WHEN OLD.state='held' AND NEW.state<>'held' BEGIN SELECT RAISE(ABORT,'Review a new binding'); END;
CREATE TRIGGER restricted_reset AFTER UPDATE OF state ON restricted_binding WHEN NEW.state='held' BEGIN
 DELETE FROM restricted_request WHERE binding=NEW.id;
 DELETE FROM restricted_session WHERE member IN (SELECT id FROM restricted_grant WHERE binding=NEW.id);
 DELETE FROM restricted_export WHERE member IN (SELECT id FROM restricted_grant WHERE binding=NEW.id);
 UPDATE restricted_grant SET revoked=unixepoch()*1000,generation=generation+1 WHERE binding=NEW.id AND revoked IS NULL;
END;
`;
export function validateRestricted(db: DatabaseSync) {
  if (
    db
      .prepare(
        `SELECT 1 FROM restricted_binding b JOIN platforms p USING(domain) JOIN platform_term t USING(domain)
 WHERE b.state<>'held' AND (p.owner<>b.owner OR p.plan<>'scale' OR t.pool<>b.pool OR t.retired IS NOT NULL)
 UNION ALL SELECT 1 FROM restricted_grant g JOIN restricted_binding b ON b.id=g.binding
 WHERE g.revoked IS NULL AND (b.state<>'active' OR (g.linked IS NOT NULL AND g.linked<>b.owner))
 UNION ALL SELECT 1 FROM restricted_session s JOIN restricted_grant g ON s.member=g.id
 WHERE s.generation<>g.generation OR g.revoked IS NOT NULL OR s.started>s.lastSeen OR s.expires>g.expires
 UNION ALL SELECT 1 FROM restricted_export e JOIN restricted_grant g ON g.id=e.member JOIN restricted_binding b ON b.id=g.binding
 WHERE e.requestedBy<>b.owner OR e.generation<>g.generation OR g.role<>'viewer' OR e.expires>g.expires LIMIT 1`
      )
      .get()
  )
    throw new Error('Invalid restricted access records');
}
