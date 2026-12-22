// Append-only version 9. Preserve original draft versions even after payload
// retention, and pin both ends of a coordination link to their case editions.
export const monitoringReviewSchema = `
ALTER TABLE source_draft ADD COLUMN holdReason TEXT;
CREATE TABLE source_version(
 page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(page,binding,key),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,key) REFERENCES service(page,publicKey));
INSERT INTO source_version SELECT page,binding,key,max(version) FROM source_draft GROUP BY page,binding,key;
CREATE TRIGGER advance_draft AFTER INSERT ON source_draft BEGIN
 INSERT INTO source_version VALUES(NEW.page,NEW.binding,NEW.key,NEW.version)
 ON CONFLICT(page,binding,key) DO UPDATE SET version=max(version,excluded.version);
END;
CREATE INDEX source_cleanup ON source_draft(submitted);
CREATE INDEX command_cleanup ON source_command(at);
CREATE INDEX command_draft ON source_command(draft);
CREATE INDEX observation_registration ON observation(registration);
CREATE INDEX run_registration ON observer_run(registration);
CREATE TABLE monitoring_attempt(
 actor TEXT NOT NULL REFERENCES principals,route TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX monitoring_rate ON monitoring_attempt(actor,route,at);
CREATE INDEX monitoring_cleanup ON monitoring_attempt(at);
ALTER TABLE investigation ADD COLUMN disposition TEXT;
ALTER TABLE case_archive ADD COLUMN disposition TEXT;
ALTER TABLE staff_signal ADD COLUMN slot INTEGER;
CREATE UNIQUE INDEX missing_runner ON staff_signal(page,binding,key,reason,slot) WHERE investigation IS NULL;
CREATE TABLE case_link(
 child INTEGER NOT NULL REFERENCES investigation ON DELETE CASCADE, generation INTEGER NOT NULL,
 coordinator INTEGER NOT NULL REFERENCES investigation ON DELETE CASCADE, edition INTEGER NOT NULL,
 actor TEXT NOT NULL REFERENCES principals,linked INTEGER NOT NULL,
 PRIMARY KEY(child,generation),CHECK(child<>coordinator AND generation>0 AND edition>0));
CREATE INDEX case_children ON case_link(coordinator,edition);
CREATE INDEX clean_case_link ON case_link(linked);
`;
