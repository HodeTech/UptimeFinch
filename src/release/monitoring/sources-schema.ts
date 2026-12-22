export const sourceSchema = `
CREATE TABLE source_registration(
 page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,revision TEXT NOT NULL UNIQUE,
 starts INTEGER NOT NULL CHECK(starts%60000=0),ends INTEGER CHECK(ends%60000=0 AND ends>starts),
 source TEXT NOT NULL,series TEXT NOT NULL,map TEXT NOT NULL,release TEXT NOT NULL,
 dependsOn TEXT NOT NULL,marker TEXT NOT NULL,owner TEXT NOT NULL,suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1)),
 PRIMARY KEY(page,binding,key,starts),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,key) REFERENCES service(page,publicKey));
CREATE UNIQUE INDEX current_source ON source_registration(page,binding,key) WHERE ends IS NULL;
CREATE UNIQUE INDEX current_series ON source_registration(page,binding,series) WHERE ends IS NULL;
CREATE INDEX source_slot ON source_registration(page,binding,ends,starts);
CREATE INDEX source_series ON source_registration(page,binding,series,starts);
CREATE TABLE source_draft(
 id TEXT PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,version INTEGER NOT NULL,
 candidate TEXT NOT NULL,target TEXT,stamp TEXT NOT NULL,marker TEXT NOT NULL,owner TEXT NOT NULL,
 submittedBy TEXT NOT NULL REFERENCES principals,submitted INTEGER NOT NULL,effective INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','passed','failed','approved','active','held','superseded')),
 tested INTEGER,expires INTEGER,result TEXT,reviewer TEXT REFERENCES principals,credential TEXT,reviewed INTEGER,
 UNIQUE(page,binding,key,version),FOREIGN KEY(page,key) REFERENCES service(page,publicKey),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX source_proof ON source_draft(page,binding,key,target,version DESC);
CREATE UNIQUE INDEX pending_source ON source_draft(page,binding,key) WHERE state IN ('queued','passed','approved');
CREATE INDEX pending_diagnostic ON source_draft(submitted,id) WHERE state='queued';
CREATE INDEX approved_source ON source_draft(effective,id) WHERE state='approved';
CREATE TABLE source_command(page TEXT NOT NULL,binding INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 operation TEXT NOT NULL,digest TEXT NOT NULL,draft TEXT NOT NULL REFERENCES source_draft,at INTEGER NOT NULL,
 PRIMARY KEY(page,binding,actor,operation),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE TRIGGER immutable_source_command BEFORE UPDATE ON source_command BEGIN SELECT RAISE(ABORT,'immutable command'); END;
CREATE TRIGGER suspend_retired_source AFTER UPDATE OF retiredAt ON service WHEN NEW.retiredAt IS NOT NULL BEGIN
 UPDATE source_registration SET suspended=1 WHERE page=NEW.page AND key=NEW.publicKey;
 UPDATE source_draft SET state='held' WHERE page=NEW.page AND key=NEW.publicKey AND state IN ('queued','passed','approved');
END;
`;
