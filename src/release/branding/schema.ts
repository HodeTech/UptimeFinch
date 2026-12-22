// Scope 0 is the shared palette and artwork. Positive bindings are page-local.
export const brandSchema = `
CREATE TABLE brand_asset(
 domain TEXT NOT NULL REFERENCES platforms, owner TEXT NOT NULL REFERENCES principals,
 asset TEXT NOT NULL, small BLOB NOT NULL CHECK(length(small) BETWEEN 1 AND 163840),
 large BLOB NOT NULL CHECK(length(large) BETWEEN 1 AND 163840),
 PRIMARY KEY(domain,owner,asset));
CREATE TRIGGER immutable_brand_asset BEFORE UPDATE ON brand_asset BEGIN SELECT RAISE(ABORT,'immutable asset'); END;
CREATE TABLE brand_revision(
 domain TEXT NOT NULL, owner TEXT NOT NULL, binding INTEGER NOT NULL CHECK(binding>=0),
 revision INTEGER NOT NULL CHECK(revision>0), settings TEXT NOT NULL, asset TEXT, at INTEGER NOT NULL,
 PRIMARY KEY(domain,owner,binding,revision),
 FOREIGN KEY(domain,owner,asset) REFERENCES brand_asset(domain,owner,asset));
CREATE TABLE brand_preview(
 page TEXT PRIMARY KEY, binding INTEGER NOT NULL, owner TEXT NOT NULL, domain TEXT NOT NULL,
 token TEXT UNIQUE NOT NULL, base TEXT NOT NULL, settings TEXT NOT NULL, asset TEXT, expires INTEGER NOT NULL,
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(domain,owner,asset) REFERENCES brand_asset(domain,owner,asset));
CREATE TABLE brand_visible(
 page TEXT PRIMARY KEY, binding INTEGER NOT NULL, pending INTEGER NOT NULL DEFAULT 0,
 appearance TEXT NOT NULL, FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
-- Established claims already have a reader. Keep the last approved identity until readback.
INSERT INTO brand_visible(page,binding,appearance)
 SELECT i.page,i.binding,json_object(
 'brand',json_object('title',json_extract(p.settings,'$.title'),'color',json_extract(p.settings,'$.color'),'hideBadge',json('false')),
 'primary',json_extract(p.settings,'$.primary'),'languages',json_extract(p.settings,'$.languages'),
 'catalog',json((SELECT json_group_array(json_object('publicKey',publicKey,'label',label)) FROM service s WHERE s.page=i.page AND s.retiredAt IS NULL)))
 FROM page_identity i JOIN pages p ON p.id=i.page WHERE p.state='active';
CREATE TRIGGER brand_plan AFTER UPDATE OF plan ON platforms WHEN NEW.plan<>OLD.plan BEGIN
 UPDATE pages SET settings=json_set(settings,'$.plan',NEW.plan), version=version+1 WHERE domain=NEW.domain AND owner=NEW.owner AND state='active';
 DELETE FROM brand_preview WHERE domain=NEW.domain;
END;
CREATE TABLE brand_receipt(
 page TEXT NOT NULL, binding INTEGER NOT NULL, owner TEXT NOT NULL REFERENCES principals,
 token TEXT NOT NULL, base TEXT NOT NULL, at INTEGER NOT NULL,
 PRIMARY KEY(page,binding,owner,token), FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX brand_receipt_ttl ON brand_receipt(at);
CREATE INDEX brand_expiry ON brand_preview(expires);
CREATE INDEX brand_asset_revision ON brand_revision(domain,owner,asset);
CREATE INDEX brand_asset_preview ON brand_preview(domain,owner,asset);
CREATE TRIGGER detach_brand AFTER UPDATE OF binding ON page_identity WHEN OLD.binding<>NEW.binding BEGIN
 DELETE FROM brand_preview WHERE page=OLD.page;
 DELETE FROM brand_visible WHERE page=OLD.page;
 DELETE FROM brand_revision WHERE binding=OLD.binding;
END;
`;
