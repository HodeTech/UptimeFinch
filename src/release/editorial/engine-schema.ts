// Private candidates never enter the reader. Only a publication links the
// report to an archive anchor. Versions count actions, revisions count copies.
export const engineSchema = `
CREATE TABLE editorial_report(
 id INTEGER PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,report TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0,notice INTEGER,anchor TEXT,draft INTEGER,live INTEGER,
 withdrawn INTEGER NOT NULL DEFAULT 0 CHECK(withdrawn IN(0,1)),
 UNIQUE(page,binding,report),UNIQUE(page,notice),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,notice) REFERENCES archive_report(page,notice));
CREATE INDEX editorial_pages ON editorial_report(page,binding,id DESC);
CREATE TABLE editorial_revision(
 page TEXT NOT NULL,binding INTEGER NOT NULL,report TEXT NOT NULL,revision INTEGER NOT NULL,
 entry TEXT,state TEXT NOT NULL,
 context TEXT NOT NULL,plan TEXT NOT NULL,authorGrant INTEGER NOT NULL,deadline INTEGER,
 reviewer TEXT,reviewGrant INTEGER,approved INTEGER,publisher TEXT,publishGrant INTEGER,
 PRIMARY KEY(page,binding,report,revision),
 FOREIGN KEY(page,binding,report) REFERENCES editorial_report(page,binding,report));
CREATE TABLE editorial_decision(
 page TEXT NOT NULL,binding INTEGER NOT NULL,report TEXT NOT NULL,version INTEGER NOT NULL,
 revision INTEGER NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,reason TEXT NOT NULL,
 PRIMARY KEY(page,binding,report,version),
 FOREIGN KEY(page,binding,report,revision) REFERENCES editorial_revision(page,binding,report,revision));
CREATE TABLE editorial_receipt(
 page TEXT NOT NULL,binding INTEGER NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,
 digest TEXT NOT NULL,receipt TEXT NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(page,operation),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX editorial_expiry ON editorial_receipt(at);
CREATE TABLE editorial_attempt(page TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX editorial_limit ON editorial_attempt(page,actor,at);
CREATE INDEX editorial_window ON editorial_attempt(at);
-- Preserve revocation across a remove/regrant, even for the same role.
CREATE TABLE editorial_grant(
 page TEXT NOT NULL REFERENCES pages,principal TEXT NOT NULL REFERENCES principals,generation INTEGER NOT NULL,
 PRIMARY KEY(page,principal));
CREATE TRIGGER editorial_revoke AFTER DELETE ON members BEGIN
 INSERT INTO editorial_grant VALUES(OLD.page,OLD.principal,1)
 ON CONFLICT(page,principal) DO UPDATE SET generation=generation+1;
END;
CREATE TRIGGER editorial_change AFTER UPDATE ON members
WHEN NEW.role<>OLD.role OR NEW.page<>OLD.page OR NEW.principal<>OLD.principal BEGIN
 INSERT INTO editorial_grant VALUES(OLD.page,OLD.principal,1)
 ON CONFLICT(page,principal) DO UPDATE SET generation=generation+1;
END;
CREATE TRIGGER editorial_entitlement AFTER UPDATE OF plan ON platforms WHEN NEW.plan<>OLD.plan BEGIN
 INSERT INTO editorial_grant SELECT id,owner,1 FROM pages WHERE domain=OLD.domain
 ON CONFLICT(page,principal) DO UPDATE SET generation=generation+1;
END;
CREATE TRIGGER editorial_lock BEFORE UPDATE OF entry ON editorial_revision
WHEN NEW.entry IS NOT NULL OR NOT EXISTS(SELECT 1 FROM editorial_report WHERE page=OLD.page
 AND binding=OLD.binding AND report=OLD.report AND withdrawn=1) BEGIN SELECT RAISE(ABORT,'immutable editorial copy'); END;
CREATE TRIGGER editorial_audit BEFORE UPDATE ON editorial_decision
WHEN NEW.reason<>'' OR NOT EXISTS(SELECT 1 FROM editorial_report WHERE page=OLD.page
 AND binding=OLD.binding AND report=OLD.report AND withdrawn=1) OR NEW.page<>OLD.page OR NEW.binding<>OLD.binding OR NEW.report<>OLD.report
 OR NEW.version<>OLD.version OR NEW.revision<>OLD.revision OR NEW.actor<>OLD.actor OR NEW.action<>OLD.action OR NEW.at<>OLD.at
 BEGIN SELECT RAISE(ABORT,'immutable editorial decision'); END;
CREATE TRIGGER editorial_retain BEFORE DELETE ON editorial_decision
 BEGIN SELECT RAISE(ABORT,'immutable editorial decision'); END;
-- The restriction journal, a manual urgent withdrawal and normal retention
-- all use this same erasure path, even when a draft is awaiting approval.
CREATE TRIGGER editorial_remove AFTER UPDATE OF removed,compacted ON archive_report
WHEN NEW.removed IS NOT NULL OR NEW.compacted IS NOT NULL BEGIN
 UPDATE editorial_report SET withdrawn=1,draft=NULL,live=NULL WHERE page=NEW.page AND binding=NEW.binding AND notice=NEW.notice;
 UPDATE editorial_revision SET entry=NULL WHERE page=NEW.page AND binding=NEW.binding
 AND report=(SELECT report FROM editorial_report WHERE page=NEW.page AND notice=NEW.notice);
 UPDATE editorial_decision SET reason='' WHERE page=NEW.page AND binding=NEW.binding
 AND report=(SELECT report FROM editorial_report WHERE page=NEW.page AND notice=NEW.notice);
END;
`;
