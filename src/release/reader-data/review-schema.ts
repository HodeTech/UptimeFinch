// Keep all previously shipped checksums stable. The old fence contained one
// partially visible switch per page. Split it before accepting another one.
export const readerReviewSchema = `
DROP VIEW awaiting_publication;
DROP TRIGGER preserve_boundary;
ALTER TABLE publication_fence RENAME TO old_publication_fence;
CREATE TABLE publication_fence(
 page TEXT NOT NULL,binding INTEGER NOT NULL,seq INTEGER NOT NULL,started INTEGER NOT NULL CHECK(started>=0),
 PRIMARY KEY(page,binding,seq), FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,seq) REFERENCES publication_event(page,seq));
INSERT INTO publication_fence SELECT page,binding,value,started FROM old_publication_fence,json_each(sequences);
DROP TABLE old_publication_fence;
CREATE TRIGGER preserve_boundary BEFORE DELETE ON projection_switch WHEN OLD.started>=0 BEGIN
 INSERT INTO publication_fence
 SELECT OLD.page,OLD.binding,value,OLD.started FROM json_each(OLD.sequences) WHERE true
 ON CONFLICT(page,binding,seq) DO UPDATE SET started=min(started,excluded.started);
END;
CREATE VIEW awaiting_publication AS SELECT page FROM projection_switch UNION ALL SELECT page FROM publication_fence;
ALTER TABLE archive_head ADD COLUMN projectedThrough INTEGER NOT NULL DEFAULT 0 CHECK(projectedThrough>=0);
ALTER TABLE archive_report ADD COLUMN membershipChanges INTEGER NOT NULL DEFAULT 0 CHECK(membershipChanges>=0);
ALTER TABLE archive_report ADD COLUMN inWindow INTEGER CHECK(inWindow IN(0,1));
CREATE INDEX archive_window ON archive_report(page,binding,notice) WHERE inWindow=1 AND removed IS NULL;
UPDATE archive_head SET epoch=lower(hex(randomblob(16))),policy=NULL;
UPDATE pages SET dirty=1,retry=0 WHERE state='active';
`;
