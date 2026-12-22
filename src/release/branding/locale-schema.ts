// A page can have one private draft per host claim. A replacement claim never
// inherits label approvals, receipts or subscribers from the previous host.
export const localeSchema = `
CREATE TABLE page_locale(
  page TEXT NOT NULL,binding INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),
  liveRevision INTEGER NOT NULL CHECK(liveRevision BETWEEN 0 AND revision),
  draft TEXT CHECK(length(draft) BETWEEN 2 AND 160000),
  labels TEXT NOT NULL CHECK(length(labels) BETWEEN 2 AND 160000),
  updated INTEGER NOT NULL,boundary INTEGER NOT NULL DEFAULT 0 CHECK(boundary>=0),
  PRIMARY KEY(page,binding),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding)
);
CREATE TABLE locale_receipt(
  page TEXT NOT NULL,binding INTEGER NOT NULL,actor TEXT NOT NULL,
  operation TEXT NOT NULL,digest TEXT NOT NULL,revision INTEGER NOT NULL,at INTEGER NOT NULL,
  PRIMARY KEY(page,binding,actor,operation),
  FOREIGN KEY(page,binding) REFERENCES page_locale(page,binding)
);
CREATE INDEX locale_receipt_expiry ON locale_receipt(at);
CREATE TRIGGER detach_locales AFTER UPDATE OF binding ON page_identity WHEN OLD.binding<>NEW.binding BEGIN
 DELETE FROM locale_receipt WHERE page=OLD.page AND binding=OLD.binding;
 DELETE FROM page_locale WHERE page=OLD.page AND binding=OLD.binding;
END;
CREATE TABLE locale_hold(
  generation TEXT PRIMARY KEY REFERENCES enrollment(generation) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version>=0),boundary INTEGER NOT NULL CHECK(boundary>=0)
);
INSERT INTO locale_hold
SELECT m.generation,v.version,i.allocated FROM enrollment m
JOIN page_identity i USING(page,binding) JOIN pages p ON p.id=m.page JOIN preference v USING(generation)
WHERE m.withdrawn IS NULL AND v.version=(SELECT max(version) FROM preference WHERE generation=m.generation)
AND NOT EXISTS(SELECT 1 FROM json_each(p.settings,'$.languages') WHERE value=json_extract(v.choices,'$.locale'));
DELETE FROM challenge AS c WHERE EXISTS(SELECT 1 FROM locale_hold WHERE generation=c.previous)
  OR NOT EXISTS(SELECT 1 FROM pages p JOIN page_identity i ON i.page=p.id
      JOIN json_each(p.settings,'$.languages') l WHERE i.page=c.page AND i.binding=c.binding
      AND l.value=json_extract(c.choices,'$.locale'));
UPDATE delivery_intent SET state='withheld',reason='preferences'
WHERE state IN ('pending','held','leased') AND (generation IN (SELECT generation FROM locale_hold)
  OR (challenge IS NOT NULL AND NOT EXISTS(SELECT 1 FROM challenge c WHERE c.id=delivery_intent.challenge)));
`;

// One private rollback candidate. Removing the claim deletes it with page_locale.
export const localeRollbackSchema = `
ALTER TABLE page_locale ADD COLUMN prior TEXT CHECK(length(prior) BETWEEN 2 AND 160000);
`;
