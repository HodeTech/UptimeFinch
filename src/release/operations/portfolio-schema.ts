// The release platform key is the canonical domain. A claim cannot be recycled.
// Proposals and accepted decisions are separate immutable records.
export const portfolioSchema = `
CREATE TABLE term_proposal(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platform_term,version INTEGER NOT NULL,
 owner TEXT NOT NULL REFERENCES principals,actor TEXT NOT NULL REFERENCES principals,session TEXT NOT NULL,
 previous INTEGER NOT NULL,deadline INTEGER NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
 CHECK(previous<>deadline AND deadline>at AND previous>at));
CREATE INDEX term_pending ON term_proposal(domain,version,at);
CREATE TABLE term_decision(
 proposal TEXT PRIMARY KEY REFERENCES term_proposal,domain TEXT NOT NULL REFERENCES platform_term,
 version INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,at INTEGER NOT NULL,UNIQUE(domain,version));
CREATE TRIGGER no_rewrite_proposal BEFORE UPDATE ON term_proposal BEGIN SELECT RAISE(ABORT,'Immutable proposal'); END;
CREATE TRIGGER no_rewrite_decision BEFORE UPDATE ON term_decision BEGIN SELECT RAISE(ABORT,'Immutable decision'); END;
CREATE TRIGGER retain_decision BEFORE DELETE ON term_decision BEGIN SELECT RAISE(ABORT,'Immutable decision'); END;
CREATE TABLE term_reminder(
 domain TEXT NOT NULL REFERENCES platform_term,version INTEGER NOT NULL,milestone INTEGER NOT NULL CHECK(milestone IN(1,3,7)),
 due INTEGER NOT NULL,PRIMARY KEY(domain,version,milestone));
CREATE INDEX term_next ON term_reminder(due,domain);
CREATE TABLE term_notice(
 domain TEXT NOT NULL REFERENCES platform_term,reference TEXT NOT NULL,owner TEXT NOT NULL REFERENCES principals,
 version INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(domain,reference));
CREATE INDEX portfolio_deadline ON platforms(until,domain);
CREATE INDEX portfolio_owner ON platforms(owner,until,domain);
CREATE TABLE exit_request(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platform_term,owner TEXT NOT NULL REFERENCES principals,session TEXT NOT NULL,
 version INTEGER NOT NULL,scope TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX exit_open ON exit_request(at,domain);
CREATE TABLE exit_receipt(
 domain TEXT PRIMARY KEY REFERENCES platform_term,reference TEXT UNIQUE NOT NULL,at INTEGER NOT NULL,reviewAt INTEGER NOT NULL,
 digest TEXT NOT NULL);
CREATE TABLE continuity_anchor(id INTEGER PRIMARY KEY CHECK(id=1),stamp TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER custody_watermark AFTER UPDATE OF generation ON account_state WHEN NEW.generation<>OLD.generation BEGIN
 UPDATE continuity_anchor SET revision=revision+1;
END;
CREATE TRIGGER team_watermark AFTER DELETE ON team_grant WHEN EXISTS(
 SELECT 1 FROM platform_term WHERE domain=OLD.domain AND retired IS NULL) BEGIN
 UPDATE continuity_anchor SET revision=revision+1;
END;
CREATE TRIGGER transfer_watermark AFTER INSERT ON team_transfer BEGIN UPDATE continuity_anchor SET revision=revision+1; END;
CREATE TRIGGER decision_watermark AFTER INSERT ON term_decision BEGIN UPDATE continuity_anchor SET revision=revision+1; END;
CREATE TRIGGER no_revive BEFORE UPDATE OF retired ON platform_term WHEN OLD.retired IS NOT NULL
 BEGIN SELECT RAISE(ABORT,'Retired'); END;
CREATE TRIGGER no_reproof BEFORE UPDATE OF verified ON pages WHEN NEW.verified>0 AND
 EXISTS (SELECT 1 FROM platform_term WHERE domain=NEW.domain AND retired IS NOT NULL)
 BEGIN SELECT RAISE(ABORT,'Retired'); END;
CREATE TRIGGER no_new_claim BEFORE INSERT ON pages WHEN
 EXISTS(SELECT 1 FROM platform_term WHERE domain=NEW.domain AND retired IS NOT NULL)
 BEGIN SELECT RAISE(ABORT,'Retired'); END;
`;
