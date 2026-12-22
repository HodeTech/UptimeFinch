// The permanent public anchor is archive_report.report. A notice represents one
// report, while a subscriber sequence represents one approved publication.
export const bridgeSchema = `
-- Legacy notices keep the first-visibility rule. Reviewed commands also
-- have an earlier consent cutoff at the approval that allocates the event.
CREATE TABLE editorial_preference(generation TEXT NOT NULL,version INTEGER NOT NULL,allocated INTEGER NOT NULL,
 PRIMARY KEY(generation,version), FOREIGN KEY(generation,version) REFERENCES preference(generation,version) ON DELETE CASCADE);
INSERT INTO editorial_preference SELECT generation,version,boundary FROM preference;
CREATE TRIGGER record_editorial_cutoff AFTER INSERT ON preference BEGIN
 INSERT INTO editorial_preference SELECT NEW.generation,NEW.version,max(NEW.boundary,i.allocated)
 FROM enrollment m JOIN page_identity i USING(page) WHERE m.generation=NEW.generation;
END;
CREATE TABLE editorial_event(
 page TEXT NOT NULL, binding INTEGER NOT NULL, notice INTEGER NOT NULL, revision INTEGER NOT NULL,
 seq INTEGER NOT NULL, candidate TEXT, at INTEGER NOT NULL, stage TEXT NOT NULL, head INTEGER NOT NULL,
 active INTEGER NOT NULL, boundary INTEGER NOT NULL,
 PRIMARY KEY(page,binding,notice,revision), UNIQUE(page,seq),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,notice) REFERENCES notices(page,id), FOREIGN KEY(page,seq) REFERENCES publication_event(page,seq),
 CHECK(head IN (0,1) AND active IN (0,1) AND boundary>0 AND boundary<=seq));
-- Multiple approved versions can become readable together. They all need
-- a readback boundary, even when only the latest can create a delivery.
CREATE TABLE editorial_readback(page TEXT NOT NULL,seq INTEGER NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(page,seq),FOREIGN KEY(page,seq) REFERENCES editorial_event(page,seq));
CREATE UNIQUE INDEX one_editorial_head ON editorial_event(page,binding,notice) WHERE head=1;
CREATE INDEX editorial_current ON editorial_event(page,binding,active,seq DESC) WHERE head=1;
CREATE INDEX event_notice_seq ON editorial_event(page,notice,seq);
CREATE INDEX delivery_report_state ON delivery_intent(page,report,state);
CREATE TRIGGER redact_public_timeline AFTER UPDATE OF removed,compacted ON archive_report
 WHEN NEW.removed IS NOT NULL OR NEW.compacted IS NOT NULL BEGIN
 UPDATE editorial_event SET candidate=NULL,head=0 WHERE page=NEW.page AND binding=NEW.binding AND notice=NEW.notice;
END;
`;
