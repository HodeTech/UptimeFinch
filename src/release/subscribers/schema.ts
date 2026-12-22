import type { Migration } from '../../db/database.ts';
export interface Sender {
  mode: 'qualification';
  account: string;
  region: string;
  key: string;
  callback: string;
  from: string;
  rate: number;
  daily: number;
  recipients: string[];
  paused?: boolean;
}
export const subscriptions: Migration = {
  version: 5,
  name: 'subscriber-consent',
  sql: `
CREATE TABLE sender_control(id INTEGER PRIMARY KEY CHECK(id=1),anchor TEXT NOT NULL,cursor INTEGER DEFAULT 0,paused TEXT,witness TEXT,sender TEXT,handoff TEXT,accounting INTEGER NOT NULL DEFAULT 0);
CREATE TABLE subscriber_limit(bucket TEXT,at INTEGER);
CREATE INDEX limit_window ON subscriber_limit(bucket,at);
CREATE INDEX limit_cleanup ON subscriber_limit(at);
CREATE TABLE challenge(id TEXT PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,lookup TEXT NOT NULL,destination TEXT NOT NULL,
 digest TEXT UNIQUE NOT NULL,choices TEXT NOT NULL,submitted INTEGER NOT NULL,expires INTEGER NOT NULL,previous TEXT,
 UNIQUE(page,lookup),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX pending_cleanup ON challenge(expires);
CREATE TABLE enrollment(id INTEGER PRIMARY KEY,generation TEXT UNIQUE NOT NULL,page TEXT NOT NULL,binding INTEGER NOT NULL,lookup TEXT,
 verified INTEGER NOT NULL,withdrawn INTEGER,manage TEXT UNIQUE,UNIQUE(page,generation),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE UNIQUE INDEX one_active ON enrollment(page,lookup) WHERE withdrawn IS NULL;
CREATE INDEX membership_batch ON enrollment(page,binding,id);
CREATE INDEX member_cleanup ON enrollment(withdrawn);
CREATE TABLE destination(generation TEXT PRIMARY KEY REFERENCES enrollment(generation),sealed TEXT NOT NULL);
CREATE TABLE preference(generation TEXT NOT NULL REFERENCES enrollment(generation),version INTEGER NOT NULL,boundary INTEGER NOT NULL,
 choices TEXT NOT NULL,submitted INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(generation,version));
CREATE INDEX consent_boundary ON preference(generation,boundary DESC,version DESC);
CREATE TABLE removal(receipt TEXT PRIMARY KEY,generation TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,applied INTEGER NOT NULL,reviewed INTEGER,reviewer TEXT);
CREATE INDEX removal_review ON removal(action,reviewed,at);
CREATE TABLE fanout(page TEXT,seq INTEGER,cursor INTEGER NOT NULL DEFAULT 0,finished INTEGER,turn INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(page,seq),FOREIGN KEY(page,seq) REFERENCES publication_receipt(page,seq));
CREATE INDEX fanout_due ON fanout(turn,page,seq) WHERE finished IS NULL;
CREATE TRIGGER queue_audience AFTER INSERT ON publication_receipt WHEN EXISTS(SELECT 1 FROM publication_event WHERE page=NEW.page AND seq=NEW.seq AND notify=1)
BEGIN INSERT INTO fanout(page,seq) VALUES(NEW.page,NEW.seq); END;
CREATE TABLE delivery_intent(id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,page TEXT NOT NULL REFERENCES pages,binding INTEGER NOT NULL,
 generation TEXT,challenge TEXT,eligibleKeys TEXT,seq INTEGER,report INTEGER,channel TEXT NOT NULL DEFAULT 'email',state TEXT NOT NULL DEFAULT 'pending',
 reason TEXT,due INTEGER NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,token TEXT,started INTEGER,lease INTEGER,
 sender TEXT,target TEXT,providerId TEXT,accepted INTEGER,delivered INTEGER,canceled INTEGER,
 UNIQUE(page,seq,generation,channel),UNIQUE(challenge),UNIQUE(sender,providerId),
 CHECK((generation IS NULL AND challenge IS NOT NULL AND seq IS NULL) OR (generation IS NOT NULL AND seq IS NOT NULL AND challenge IS NULL)),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),FOREIGN KEY(page,seq) REFERENCES publication_receipt(page,seq));
CREATE INDEX claim_due ON delivery_intent(domain,due,id) WHERE state IN ('pending','held');
CREATE INDEX deliveries_due ON delivery_intent(domain,state,due,id);
CREATE INDEX deliveries_work ON delivery_intent(state,due,id);
CREATE INDEX deliveries_lease ON delivery_intent(state,lease);
CREATE INDEX deliveries_order ON delivery_intent(generation,report,seq);
CREATE INDEX deliveries_event ON delivery_intent(page,seq,state);
CREATE INDEX deliveries_gc ON delivery_intent(expires);
CREATE TABLE tenant_turn(domain TEXT PRIMARY KEY REFERENCES platforms,turn INTEGER NOT NULL DEFAULT 0);
CREATE INDEX tenant_order ON tenant_turn(turn,domain);
CREATE TRIGGER tenant_queued AFTER INSERT ON delivery_intent BEGIN INSERT OR IGNORE INTO tenant_turn(domain) VALUES(NEW.domain); END;
CREATE TABLE usage_entry(intent TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,period TEXT NOT NULL,reserved INTEGER NOT NULL,accepted INTEGER,receipt TEXT UNIQUE);
CREATE INDEX usage_month ON usage_entry(domain,period,accepted);
CREATE INDEX usage_unresolved ON usage_entry(domain) WHERE accepted IS NULL;
CREATE TABLE feedback(account TEXT,region TEXT,event TEXT,kind TEXT NOT NULL,occurred INTEGER NOT NULL,received INTEGER NOT NULL,intent TEXT,matched INTEGER NOT NULL,PRIMARY KEY(account,region,event));
CREATE TABLE report_consent(generation TEXT NOT NULL REFERENCES enrollment(generation) ON DELETE CASCADE,report INTEGER NOT NULL,seq INTEGER NOT NULL,keys TEXT NOT NULL,PRIMARY KEY(generation,report,seq));
CREATE TABLE feedback_match(digest TEXT PRIMARY KEY,at INTEGER NOT NULL);
CREATE INDEX match_expiry ON feedback_match(at);
CREATE TABLE unmatched(account TEXT,region TEXT,event TEXT,body TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(account,region,event));
CREATE INDEX feedback_age ON feedback(received);
CREATE TABLE sender_vote(action TEXT,item TEXT,identity TEXT,principal TEXT,credential TEXT,at INTEGER,PRIMARY KEY(action,item,identity));
`,
};

// Keep deployed migration checksums stable. Freshness gates publication, never ownership.
export const continuity: Migration = {
  version: 6,
  name: 'subscriber-continuity',
  sql: `
DROP TRIGGER reclaim;
CREATE TRIGGER reclaim AFTER UPDATE OF host,owner,proof,domain ON pages
WHEN NEW.state='active' AND OLD.state='active' AND (NEW.host<>OLD.host OR NEW.owner<>OLD.owner OR NEW.proof<>OLD.proof OR NEW.domain<>OLD.domain)
BEGIN
INSERT INTO host_claim(page,host) VALUES(NEW.id,NEW.host);
UPDATE page_identity SET binding=last_insert_rowid(),alias='p'||lower(hex(randomblob(16))) WHERE page=NEW.id;
UPDATE pages SET dirty=1,version=version+1 WHERE id=NEW.id;
END;
CREATE TABLE publication_skip(page TEXT,seq INTEGER,reason TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(page,seq),FOREIGN KEY(page,seq) REFERENCES publication_event(page,seq));
INSERT INTO publication_skip SELECT e.page,e.seq,'superseded',e.approvedAt FROM publication_event e JOIN page_identity i USING(page)
WHERE e.seq<=i.visible AND NOT EXISTS(SELECT 1 FROM publication_receipt r WHERE r.page=e.page AND r.seq=e.seq);
CREATE TRIGGER immutable_skip BEFORE UPDATE ON publication_skip BEGIN SELECT RAISE(ABORT,'immutable outcome'); END;
CREATE TRIGGER retain_skip BEFORE DELETE ON publication_skip BEGIN SELECT RAISE(ABORT,'immutable outcome'); END;
ALTER TABLE sender_control ADD COLUMN suppression_scope TEXT NOT NULL DEFAULT 'subscriber';
UPDATE sender_control SET suppression_scope=sender WHERE sender IS NOT NULL;
ALTER TABLE removal ADD COLUMN domain TEXT;
ALTER TABLE removal ADD COLUMN page TEXT;
ALTER TABLE removal ADD COLUMN purpose TEXT;
ALTER TABLE removal ADD COLUMN evidence TEXT;
UPDATE removal SET (domain,page)=(SELECT p.domain,m.page FROM enrollment m JOIN pages p ON p.id=m.page WHERE m.generation=removal.generation);
CREATE TABLE restricted_review(kind TEXT,reference TEXT,at INTEGER,actor TEXT,disposition TEXT,evidence TEXT,PRIMARY KEY(kind,reference));
CREATE TABLE restored_usage(intent TEXT PRIMARY KEY REFERENCES usage_entry(intent),evidence TEXT,at INTEGER);
CREATE TABLE usage_archive(intent TEXT PRIMARY KEY REFERENCES usage_entry(intent),at INTEGER);
INSERT INTO usage_archive SELECT u.intent,u.accepted FROM usage_entry u WHERE u.accepted IS NOT NULL AND NOT EXISTS(SELECT 1 FROM delivery_intent d WHERE d.id=u.intent);
CREATE TRIGGER archive_usage BEFORE DELETE ON delivery_intent WHEN OLD.accepted IS NOT NULL
BEGIN INSERT OR IGNORE INTO usage_archive VALUES(OLD.id,OLD.accepted); END;
CREATE INDEX outcome_review ON delivery_intent(state,created,id);
`,
};
