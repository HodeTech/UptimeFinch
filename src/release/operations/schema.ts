// Keep the positional pilot tables intact. The ceiling is never recalculated
// from the current contract, which can include separately awarded time.
export const termSchema = `
CREATE TABLE platform_term(
 domain TEXT PRIMARY KEY REFERENCES platforms,
 pool TEXT NOT NULL,originalOwner TEXT NOT NULL REFERENCES principals,
 originT INTEGER NOT NULL,hardEnd INTEGER NOT NULL,effectiveEnd INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),retired INTEGER,
 CHECK(hardEnd=originT+1296000000 AND effectiveEnd>originT AND effectiveEnd<=hardEnd));
CREATE INDEX term_pool ON platform_term(pool,domain);
CREATE INDEX term_queue ON platform_term(retired,effectiveEnd,domain);
INSERT INTO platform_term(domain,pool,originalOwner,originT,hardEnd,effectiveEnd)
 SELECT domain,'domain/'||domain,owner,trialEnd-1296000000,trialEnd,trialEnd FROM platforms;
CREATE TRIGGER platform_created AFTER INSERT ON platforms BEGIN
 INSERT INTO platform_term(domain,pool,originalOwner,originT,hardEnd,effectiveEnd)
 VALUES(NEW.domain,'domain/'||NEW.domain,NEW.owner,NEW.trialEnd-1296000000,NEW.trialEnd,NEW.trialEnd);
END;
CREATE TRIGGER term_origin BEFORE UPDATE OF originalOwner,originT,hardEnd,domain ON platform_term
 BEGIN SELECT RAISE(ABORT,'Immutable trial'); END;
CREATE TABLE grant_attribution(
 domain TEXT PRIMARY KEY REFERENCES grants,beneficiary TEXT NOT NULL REFERENCES principals,basis INTEGER NOT NULL,ownership INTEGER NOT NULL);
INSERT INTO grant_attribution SELECT g.domain,g.principal,p.trialEnd,0 FROM grants g JOIN platforms p USING(domain);
CREATE TRIGGER grant_recorded AFTER INSERT ON grants BEGIN
 INSERT INTO grant_attribution SELECT NEW.domain,NEW.principal,effectiveEnd,coalesce((SELECT max(seq) FROM team_transfer WHERE domain=NEW.domain),0) FROM platform_term WHERE domain=NEW.domain;
END;
CREATE TRIGGER grant_attribution_lock BEFORE UPDATE ON grant_attribution
 BEGIN SELECT RAISE(ABORT,'Immutable benefit'); END;
CREATE TABLE opening_service(page TEXT NOT NULL,binding INTEGER NOT NULL,component TEXT NOT NULL,publicKey TEXT NOT NULL,
 PRIMARY KEY(page,binding,component),UNIQUE(page,binding,publicKey),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),FOREIGN KEY(page,publicKey) REFERENCES service(page,publicKey));
`;
