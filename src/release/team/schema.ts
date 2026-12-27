import type { DatabaseSync } from 'node:sqlite';

export const roles = [
  'admin',
  'publisher',
  'backup',
  'custodian',
  'responder',
  'viewer',
  'support',
  'billing',
  'privacy',
] as const;
export type Role = (typeof roles)[number];
export const pageRoles: readonly Role[] = ['publisher', 'backup', 'responder', 'viewer', 'support'];

// Empty page denotes a platform duty. A page duty is pinned to the approved claim.
// The request itself holds the reservation. Expired rows never count, even before cleanup.
export const teamSchema = `
CREATE TABLE team_scope(domain TEXT PRIMARY KEY REFERENCES platforms,version INTEGER NOT NULL);
CREATE TABLE team_request(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,page TEXT NOT NULL,binding INTEGER NOT NULL,
 issuer TEXT NOT NULL REFERENCES principals,session TEXT NOT NULL,target TEXT NOT NULL REFERENCES principals,
 subject TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN('invite','transfer','custody','remove')),
 roles TEXT NOT NULL,replaces TEXT REFERENCES principals,generation INTEGER NOT NULL CHECK(generation>0),
 version INTEGER NOT NULL CHECK(version>0),expires INTEGER NOT NULL,witness INTEGER NOT NULL CHECK(witness IN(0,1)),
 state TEXT NOT NULL CHECK(state IN('review','pending','accepted','cancelled','expired','declined')),
 issued INTEGER NOT NULL,CHECK(issuer<>target),CHECK(expires>issued),
 CHECK((page='' AND binding=0) OR (page<>'' AND binding>0)));
CREATE INDEX team_pending ON team_request(domain,state,expires,target);
CREATE INDEX team_inbox ON team_request(target,state,expires,id);
CREATE INDEX team_review ON team_request(state,witness,expires,id);
CREATE INDEX team_issuer ON team_request(issuer,state);
CREATE INDEX team_custody ON team_request(replaces,state);
CREATE UNIQUE INDEX team_reservation ON team_request(domain,page,target,purpose)
 WHERE state IN ('review','pending');
CREATE TABLE team_vote(
 request TEXT NOT NULL REFERENCES team_request,generation INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 session TEXT NOT NULL,identity TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(request,generation,actor),UNIQUE(request,generation,identity));
CREATE TABLE team_grant(
 domain TEXT NOT NULL REFERENCES platforms,page TEXT NOT NULL,principal TEXT NOT NULL REFERENCES principals,
 role TEXT NOT NULL CHECK(role IN ('admin','publisher','backup','custodian','responder','viewer','support','billing','privacy')),
 version INTEGER NOT NULL,request TEXT NOT NULL REFERENCES team_request,
 PRIMARY KEY(domain,page,principal,role));
CREATE INDEX team_memberships ON team_grant(principal,role,domain);
CREATE INDEX team_approvers ON team_vote(actor,request,generation);
CREATE TABLE team_transfer(
 seq INTEGER PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,previousOwner TEXT NOT NULL REFERENCES principals,
 nextOwner TEXT NOT NULL REFERENCES principals,request TEXT UNIQUE NOT NULL REFERENCES team_request,at INTEGER NOT NULL,
 CHECK(previousOwner<>nextOwner));
CREATE INDEX team_ownership ON team_transfer(domain,seq);
CREATE TABLE team_receipt(
 actor TEXT NOT NULL REFERENCES principals,operation TEXT NOT NULL,digest TEXT NOT NULL,request TEXT NOT NULL REFERENCES team_request,
 action TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(actor,operation));
CREATE TRIGGER team_transfer_update BEFORE UPDATE ON team_transfer BEGIN SELECT RAISE(ABORT,'immutable transfer'); END;
CREATE TRIGGER team_transfer_delete BEFORE DELETE ON team_transfer BEGIN SELECT RAISE(ABORT,'immutable transfer'); END;
-- A reinstated account cannot inherit a pre-suspension decision or queued vote.
CREATE TRIGGER team_account_change AFTER UPDATE OF status,generation ON account_state
WHEN NEW.status<>OLD.status OR NEW.generation<>OLD.generation BEGIN
 UPDATE team_request SET state='cancelled',version=version+1
  WHERE state IN ('review','pending') AND (target=OLD.principal OR issuer=OLD.principal OR replaces=OLD.principal
   OR id IN (SELECT v.request FROM team_vote v JOIN team_request r ON r.id=v.request AND r.generation=v.generation
    WHERE v.actor=OLD.principal));
 INSERT INTO editorial_grant
  SELECT id,OLD.principal,1 FROM pages WHERE owner=OLD.principal OR id IN
   (SELECT page FROM members WHERE principal=OLD.principal)
  ON CONFLICT(page,principal) DO UPDATE SET generation=generation+1;
END;
CREATE TRIGGER team_rebind AFTER UPDATE OF binding ON page_identity WHEN NEW.binding<>OLD.binding BEGIN
 UPDATE team_request SET state='cancelled' WHERE page=OLD.page AND state IN ('review','pending');
 DELETE FROM members WHERE page=OLD.page AND principal IN
  (SELECT principal FROM team_grant WHERE page=OLD.page);
 DELETE FROM team_grant WHERE page=OLD.page;
END;
`;

export function validateMembers(db: DatabaseSync) {
  if (
    db
      .prepare(
        `SELECT 1 FROM members m JOIN pages p ON p.id=m.page JOIN principals u ON u.id=m.principal
         WHERE m.role NOT IN ('editor','viewer','responder') OR u.portal<>'management' OR m.principal=p.owner LIMIT 1`
      )
      .get()
  )
    throw new Error('Invalid page membership');
}

export function validateTeam(db: DatabaseSync) {
  validateMembers(db);
  for (const query of [
    `SELECT 1 FROM team_request r JOIN principals p ON p.id=r.target JOIN principals i ON i.id=r.issuer
     WHERE p.portal<>'management' OR i.portal<>'management' OR json_type(r.roles)<>'array'
     OR EXISTS (SELECT value FROM json_each(r.roles) WHERE value NOT IN ('admin','publisher','backup','custodian','responder','viewer','support','billing','privacy'))
     OR (r.page<>'' AND NOT EXISTS (SELECT 1 FROM host_claim h JOIN pages a ON a.id=h.page
      WHERE h.page=r.page AND h.binding=r.binding AND a.domain=r.domain))`,
    `SELECT 1 FROM team_grant g JOIN team_request r ON r.id=g.request
     WHERE g.domain<>r.domain OR g.page<>r.page OR g.principal<>r.target OR r.state<>'accepted' OR g.version<>r.generation
     OR NOT EXISTS (SELECT 1 FROM json_each(r.roles) WHERE value=g.role)
     OR (g.page<>'' AND NOT EXISTS (SELECT 1 FROM page_identity WHERE page=g.page AND binding=r.binding))`,
    `SELECT 1 FROM team_request r WHERE
     (r.purpose='transfer')<>(json_array_length(r.roles)=0) OR
     (r.purpose='custody')<>(r.replaces IS NOT NULL) OR
     (r.purpose='custody' AND (r.roles<>'["custodian"]' OR r.replaces=r.target)) OR
     (r.purpose IN('custody','transfer') AND (r.witness<>1 OR r.page<>'')) OR
     (r.page<>'' AND EXISTS(SELECT 1 FROM json_each(r.roles) WHERE value IN('admin','billing','custodian','privacy')))
      OR (r.state='accepted' AND NOT EXISTS(SELECT 1 FROM team_receipt x WHERE x.request=r.id AND
       ((r.purpose='remove' AND x.action='approve') OR (x.action='accept' AND x.actor=r.target))))`,
    `SELECT 1 FROM team_request r WHERE r.state IN('accepted','pending') AND
     (SELECT count(*) FROM team_vote a JOIN principals p ON p.id=a.actor WHERE a.request=r.id
      AND a.generation=r.generation AND a.actor<>r.issuer AND a.actor<>r.target AND a.at>=r.issued AND a.at<r.expires
      AND p.portal=CASE WHEN r.witness THEN 'admin' ELSE 'management' END)<>1+r.witness`,
    `SELECT 1 FROM team_transfer a JOIN team_request r ON r.id=a.request JOIN platform_term t ON t.domain=a.domain
     WHERE a.domain<>r.domain OR a.nextOwner<>r.target OR a.previousOwner<>r.issuer OR r.purpose<>'transfer'
     OR r.witness<>1 OR r.state<>'accepted' OR a.previousOwner<>coalesce(
      (SELECT b.nextOwner FROM team_transfer b WHERE b.domain=a.domain AND b.seq<a.seq ORDER BY b.seq DESC LIMIT 1),t.originalOwner)`,
    `SELECT 1 FROM platforms p JOIN platform_term t USING(domain)
      WHERE p.owner<>coalesce((SELECT nextOwner FROM team_transfer WHERE domain=p.domain ORDER BY seq DESC LIMIT 1),t.originalOwner)`,
  ])
    if (db.prepare(query).get()) throw new Error('Invalid team evidence');
}
