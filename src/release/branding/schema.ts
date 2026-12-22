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
