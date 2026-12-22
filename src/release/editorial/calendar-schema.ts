// One job per live window. Successful transitions replace it in the same
// transaction as the immutable revision, including the opt-in for a start.
export const calendarSchema = `
CREATE TABLE maintenance_job(
 page TEXT NOT NULL,binding INTEGER NOT NULL,report TEXT NOT NULL,notice INTEGER NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 action TEXT NOT NULL CHECK(action IN ('active','awaiting-verification')),
 state TEXT NOT NULL CHECK(state IN ('ready','held')),due INTEGER NOT NULL,
 begins INTEGER NOT NULL CHECK(begins % 60000=0),
 ends INTEGER NOT NULL CHECK(ends % 60000=0 AND begins<ends),
 CHECK(due=CASE action WHEN 'active' THEN begins ELSE ends END),
 PRIMARY KEY(page,binding,report), UNIQUE(page,binding,notice),
 FOREIGN KEY(page,notice) REFERENCES archive_report(page,notice),
 FOREIGN KEY(page,binding,report,revision) REFERENCES editorial_revision(page,binding,report,revision)
);
CREATE INDEX maintenance_due ON maintenance_job(state,due,page,binding,report);
CREATE TRIGGER stop_maintenance AFTER UPDATE OF removed,compacted ON archive_report
WHEN NEW.removed IS NOT NULL OR NEW.compacted IS NOT NULL BEGIN
 DELETE FROM maintenance_job WHERE page=NEW.page AND binding=NEW.binding AND notice=NEW.notice;
END;
CREATE TABLE editorial_template(
 page TEXT NOT NULL,binding INTEGER NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),
 name TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('incident','maintenance')),
 translations TEXT NOT NULL,actor TEXT NOT NULL REFERENCES principals(id),
 plan TEXT NOT NULL CHECK(plan IN ('team','scale')),at INTEGER NOT NULL,
 PRIMARY KEY(page,binding,id,revision),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding)
);
CREATE TRIGGER immutable_template BEFORE UPDATE ON editorial_template BEGIN
 SELECT RAISE(ABORT,'immutable template');
END;
CREATE TABLE template_receipt(
 page TEXT NOT NULL,binding INTEGER NOT NULL,actor TEXT NOT NULL,
 operation TEXT NOT NULL,digest TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(page,binding,actor,operation),
 FOREIGN KEY(page,binding,id,revision) REFERENCES editorial_template(page,binding,id,revision)
);
CREATE INDEX template_receipt_expiry ON template_receipt(at);
CREATE TRIGGER detach_calendar AFTER UPDATE OF binding ON page_identity WHEN OLD.binding<>NEW.binding BEGIN
 DELETE FROM maintenance_job WHERE page=OLD.page AND binding=OLD.binding;
 DELETE FROM template_receipt WHERE page=OLD.page AND binding=OLD.binding;
 DELETE FROM editorial_template WHERE page=OLD.page AND binding=OLD.binding;
END;
`;
