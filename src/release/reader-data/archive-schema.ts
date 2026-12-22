// Public feed sequences are independent of subscriber eligibility and receipts.
// Retain only the latest revision for each notice. A gap means it was superseded.
export const archiveSchema = `
CREATE TABLE archive_head(
 page TEXT NOT NULL,binding INTEGER NOT NULL,through INTEGER NOT NULL DEFAULT 0,
 epoch TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),policy TEXT,edge TEXT,
 PRIMARY KEY(page,binding),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE TABLE archive_report(
 page TEXT NOT NULL,binding INTEGER NOT NULL,notice INTEGER NOT NULL,
 report TEXT NOT NULL DEFAULT ('r'||lower(hex(randomblob(16)))),
 event TEXT NOT NULL DEFAULT ('e'||lower(hex(randomblob(16)))),
 published INTEGER NOT NULL,revision INTEGER NOT NULL,sequence INTEGER NOT NULL,removed INTEGER,compacted INTEGER,
 reviewAt INTEGER NOT NULL,
 PRIMARY KEY(page,notice),UNIQUE(page,binding,report),UNIQUE(page,binding,sequence),
 FOREIGN KEY(page,binding) REFERENCES archive_head(page,binding),
 FOREIGN KEY(page,notice) REFERENCES notices(page,id));
CREATE INDEX archive_timeline ON archive_report(page,binding,published DESC,report DESC) WHERE removed IS NULL AND compacted IS NULL;
CREATE INDEX archive_recent ON archive_report(page,binding,notice DESC) WHERE removed IS NULL AND compacted IS NULL;
CREATE INDEX archive_retention ON archive_report(reviewAt) WHERE removed IS NULL AND compacted IS NULL;
CREATE VIEW current_archive AS
 SELECT a.* FROM archive_report a JOIN page_identity i USING(page,binding) WHERE a.removed IS NULL AND a.compacted IS NULL;
CREATE TABLE archive_sync(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER NOT NULL,token TEXT);
INSERT INTO archive_sync VALUES(1,0,NULL);
INSERT INTO archive_head(page,binding) SELECT page,binding FROM host_claim;
-- Preserve the same durable references on independent upgrades of an older
-- checkpoint. New reports still receive independent random identifiers.
CREATE TABLE archive_state(
 page TEXT NOT NULL,binding INTEGER NOT NULL,publicKey TEXT NOT NULL,notice INTEGER NOT NULL,
 PRIMARY KEY(page,binding,publicKey),
 FOREIGN KEY(page,notice,publicKey) REFERENCES notice_scope(page,notice,publicKey),
 FOREIGN KEY(page,binding) REFERENCES archive_head(page,binding));
-- A withdrawn or compacted resolution is still a barrier to older incidents.
CREATE TRIGGER latest_state AFTER INSERT ON archive_report BEGIN
 INSERT INTO archive_state(page,binding,publicKey,notice)
 SELECT NEW.page,NEW.binding,s.publicKey,NEW.notice FROM notice_scope s
 WHERE s.page=NEW.page AND s.notice=NEW.notice AND s.isState=1
 ON CONFLICT(page,binding,publicKey) DO UPDATE SET notice=max(notice,excluded.notice);
END;
INSERT INTO archive_report(page,binding,notice,report,event,published,revision,sequence,reviewAt)
 SELECT e.page,e.binding,e.eventId,
 'r'||substr(uptimefinch_sha256(json_array('legacy-report',(SELECT stamp FROM authority),e.page,e.binding,e.eventId,n.at)),1,32),
 'e'||substr(uptimefinch_sha256(json_array('legacy-event',(SELECT stamp FROM authority),e.page,e.binding,e.eventId,n.at,n.edited,max(e.seq))),1,32),
 n.at,max(max(e.revision),1+(n.at<>n.edited)),
 row_number() OVER (PARTITION BY e.page,e.binding ORDER BY max(e.seq)),(n.at/86400000+400)*86400000
 FROM publication_event e JOIN notices n ON e.page=n.page AND n.id=e.eventId
 JOIN publication_event original ON original.page=e.page AND original.eventId=e.eventId AND original.revision=1 AND original.binding=e.binding
 GROUP BY e.page,e.binding,e.eventId;
UPDATE archive_head SET through=(SELECT count(*) FROM archive_report a WHERE a.page=archive_head.page AND a.binding=archive_head.binding);
-- A switch may already have been visible before the crash. Keep a body-free
-- admission barrier even if its text must be erased before republication.
CREATE TABLE publication_fence(page TEXT PRIMARY KEY,binding INTEGER NOT NULL,sequences TEXT NOT NULL,started INTEGER NOT NULL,
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE TRIGGER preserve_boundary BEFORE DELETE ON projection_switch WHEN OLD.started>=0 AND OLD.sequences<>'[]' BEGIN
 INSERT OR IGNORE INTO publication_fence VALUES(OLD.page,OLD.binding,OLD.sequences,OLD.started);
END;
CREATE VIEW awaiting_publication AS SELECT page FROM projection_switch UNION ALL SELECT page FROM publication_fence;
DELETE FROM projection_switch;
UPDATE pages SET dirty=1,retry=0 WHERE state='active';
CREATE TRIGGER archive_binding AFTER INSERT ON host_claim BEGIN
 INSERT INTO archive_head(page,binding) VALUES(NEW.page,NEW.binding);
END;
CREATE TRIGGER archive_entitlement AFTER UPDATE OF plan ON platforms WHEN NEW.plan<>OLD.plan BEGIN
 UPDATE archive_head SET epoch=lower(hex(randomblob(16))) WHERE page IN(SELECT id FROM pages WHERE domain=NEW.domain);
 DELETE FROM projection_switch WHERE page IN(SELECT id FROM pages WHERE domain=NEW.domain);
 UPDATE pages SET dirty=1,retry=0 WHERE domain=NEW.domain AND state='active';
END;
CREATE TRIGGER archive_publication AFTER INSERT ON publication_event BEGIN
 SELECT CASE WHEN NEW.binding IS NOT (SELECT binding FROM page_identity WHERE page=NEW.page)
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM current_archive WHERE page=NEW.page AND notice=NEW.eventId))
 THEN RAISE(ABORT,'invalid archive scope') END;
 UPDATE archive_head SET through=through+1 WHERE page=NEW.page AND binding=NEW.binding;
 INSERT INTO archive_report(page,binding,notice,published,revision,sequence,reviewAt)
 SELECT h.page,h.binding,n.id,n.at,1,h.through,(n.at/86400000+400)*86400000 FROM archive_head h JOIN notices n USING(page)
 WHERE h.page=NEW.page AND h.binding=NEW.binding AND n.id=NEW.eventId
 ON CONFLICT(page,notice) DO UPDATE SET revision=archive_report.revision+1,sequence=excluded.sequence,event=excluded.event;
END;
CREATE TRIGGER retain_withdrawal BEFORE UPDATE ON archive_report WHEN OLD.removed IS NOT NULL
BEGIN SELECT RAISE(ABORT,'withdrawn publication'); END;
CREATE TRIGGER retain_redaction BEFORE UPDATE OF translations,stale ON notices
WHEN (NEW.translations<>'{}' OR NEW.stale<>'[]') AND EXISTS(
 SELECT 1 FROM archive_report WHERE page=NEW.page AND notice=NEW.id AND (removed IS NOT NULL OR compacted IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'redacted publication'); END;
`;
