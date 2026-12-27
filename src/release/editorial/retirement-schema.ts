export const retireEditorial = (scoped: boolean) => `CREATE TRIGGER retire_editorial AFTER INSERT ON editorial_retirement BEGIN
 ${scoped
   ? "INSERT INTO events(actor,action,entity,at,scope,page,binding) VALUES('identity','editorial_retired',NEW.page,NEW.at,'editorial',NEW.page,NEW.binding);"
   : "INSERT INTO events(actor,action,entity,at) VALUES('identity','editorial_retired',NEW.page,NEW.at);"}
 UPDATE editorial_revision SET state='cancelled' WHERE page=NEW.page AND binding=NEW.binding
   AND state IN ('draft','submitted','approved','returned');
 UPDATE editorial_report SET draft=NULL,live=NULL WHERE page=NEW.page AND binding=NEW.binding;
 UPDATE editorial_event SET head=0 WHERE page=NEW.page AND binding=NEW.binding AND head=1;
 UPDATE fanout SET finished=NEW.at WHERE page=NEW.page AND finished IS NULL
   AND seq IN (SELECT seq FROM editorial_event WHERE page=NEW.page AND binding=NEW.binding);
 UPDATE delivery_intent SET state='withheld',canceled=NEW.at,reason='superseded'
   WHERE page=NEW.page AND binding=NEW.binding AND state IN ('pending','leased','held')
   AND seq IN (SELECT seq FROM editorial_event WHERE page=NEW.page AND binding=NEW.binding);
END;`;

// Keep the old claim's history isolated. Retiring an identity is not a
// correction or privacy withdrawal, so it cannot authorize new messages.
export const retirementSchema = `
CREATE TABLE editorial_retirement(
 page TEXT NOT NULL,binding INTEGER NOT NULL,at INTEGER NOT NULL,jobs INTEGER,templates INTEGER,
 PRIMARY KEY(page,binding),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
${retireEditorial(false)}
-- Capture the counts before detach_calendar removes jobs and templates.
CREATE TRIGGER retire_claim BEFORE UPDATE OF binding ON page_identity WHEN OLD.binding<>NEW.binding BEGIN
 INSERT INTO editorial_retirement
 -- This trigger also runs during offline recovery with trusted_schema off.
 SELECT OLD.page,OLD.binding,unixepoch()*1000,
   (SELECT count(*) FROM maintenance_job WHERE page=OLD.page AND binding=OLD.binding),
   (SELECT count(*) FROM editorial_template WHERE page=OLD.page AND binding=OLD.binding)
 WHERE EXISTS(SELECT 1 FROM editorial_report WHERE page=OLD.page AND binding=OLD.binding)
    OR EXISTS(SELECT 1 FROM editorial_template WHERE page=OLD.page AND binding=OLD.binding);
END;
-- Version 11 already discarded old jobs and templates. Their counts are unknown.
INSERT INTO editorial_retirement
 SELECT r.page,r.binding,uptimefinch_now()*1000,NULL,NULL
 FROM editorial_report r JOIN page_identity i USING(page) WHERE r.binding<>i.binding GROUP BY r.page,r.binding;

-- Private copy expires 90 days after its last decision. Preserve revision
-- and decision metadata. Published copy still requires archive restriction.
CREATE TABLE editorial_private(
 page TEXT NOT NULL,binding INTEGER NOT NULL,report TEXT NOT NULL,revision INTEGER NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(page,binding,report,revision),
 FOREIGN KEY(page,binding,report,revision) REFERENCES editorial_revision(page,binding,report,revision));
CREATE INDEX editorial_private_due ON editorial_private(at);
CREATE INDEX editorial_revision_decisions ON editorial_decision(page,binding,report,revision,at);
INSERT INTO editorial_private SELECT page,binding,report,revision,max(at)
 FROM editorial_revision JOIN editorial_decision USING(page,binding,report,revision)
 WHERE state<>'published' AND entry IS NOT NULL GROUP BY page,binding,report,revision;
CREATE TRIGGER track_private AFTER INSERT ON editorial_decision BEGIN
 INSERT INTO editorial_private SELECT page,binding,report,revision,NEW.at FROM editorial_revision
 WHERE page=NEW.page AND binding=NEW.binding AND report=NEW.report AND revision=NEW.revision
   AND state<>'published' AND entry IS NOT NULL
 ON CONFLICT(page,binding,report,revision) DO UPDATE SET at=max(at,excluded.at);
END;
CREATE TRIGGER release_private AFTER UPDATE OF state,entry ON editorial_revision
 WHEN NEW.entry IS NULL OR NEW.state='published' BEGIN
 DELETE FROM editorial_private WHERE page=NEW.page AND binding=NEW.binding AND report=NEW.report AND revision=NEW.revision;
END;
DROP TRIGGER editorial_lock;
CREATE TRIGGER editorial_lock BEFORE UPDATE OF entry ON editorial_revision
WHEN NEW.entry IS NOT NULL OR (
 NOT EXISTS(SELECT 1 FROM editorial_report WHERE page=OLD.page AND binding=OLD.binding AND report=OLD.report AND withdrawn=1)
 AND (OLD.state='published' OR NOT EXISTS(SELECT 1 FROM editorial_private WHERE page=OLD.page AND binding=OLD.binding
 AND report=OLD.report AND revision=OLD.revision AND at<uptimefinch_now()*1000-7776000000)))
 BEGIN SELECT RAISE(ABORT,'immutable editorial copy'); END;
DROP TRIGGER editorial_audit;
CREATE TRIGGER editorial_audit BEFORE UPDATE ON editorial_decision
WHEN NEW.reason<>'' OR NOT EXISTS(SELECT 1 FROM editorial_revision WHERE page=OLD.page
 AND binding=OLD.binding AND report=OLD.report AND revision=OLD.revision AND entry IS NULL)
 OR NEW.page<>OLD.page OR NEW.binding<>OLD.binding OR NEW.report<>OLD.report
 OR NEW.version<>OLD.version OR NEW.revision<>OLD.revision OR NEW.actor<>OLD.actor OR NEW.action<>OLD.action OR NEW.at<>OLD.at
 BEGIN SELECT RAISE(ABORT,'immutable editorial decision'); END;
`;
