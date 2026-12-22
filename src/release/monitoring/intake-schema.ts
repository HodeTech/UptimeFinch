// The receipt is also the immutable, normalized evidence. Never key a vote by
// map or release, which would let a rollout contribute a second vote.
export const intakeSchema = `
CREATE TABLE observation(
 page TEXT NOT NULL,binding INTEGER NOT NULL,producer TEXT NOT NULL,event TEXT NOT NULL,
 series TEXT NOT NULL,region TEXT NOT NULL,slot INTEGER NOT NULL,revision INTEGER NOT NULL,
 registration TEXT NOT NULL,received INTEGER NOT NULL,digest TEXT NOT NULL,body TEXT NOT NULL,
 eligibility TEXT NOT NULL CHECK(eligibility IN ('observed','revised')),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 PRIMARY KEY(page,binding,producer,event),
 UNIQUE(page,binding,series,region,slot,revision));
CREATE INDEX observation_slot ON observation(page,binding,slot);
CREATE INDEX observation_expiry ON observation(received);
CREATE TRIGGER observation_immutable BEFORE UPDATE ON observation BEGIN SELECT RAISE(ABORT,'immutable observation'); END;

CREATE TABLE observation_attempt(
 page TEXT NOT NULL,binding INTEGER NOT NULL,producer TEXT NOT NULL,at INTEGER NOT NULL,
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX observation_window ON observation_attempt(page,binding,producer,at);
CREATE INDEX attempt_expiry ON observation_attempt(at);

CREATE TABLE observer_run(
 page TEXT NOT NULL,binding INTEGER NOT NULL,series TEXT NOT NULL,slot INTEGER NOT NULL,
 region TEXT NOT NULL CHECK(region IN ('a','b')),registration TEXT NOT NULL,producer TEXT NOT NULL,
 heartbeat INTEGER NOT NULL,skew INTEGER,selfTest INTEGER,started INTEGER,
 result TEXT,reason TEXT,duration INTEGER,
 PRIMARY KEY(page,binding,series,region,slot),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX interrupted_run ON observer_run(region,started) WHERE result IS NULL AND reason IS NULL;
CREATE INDEX probe_schedule ON source_registration(ends,starts) WHERE json_extract(source,'$.kind')='probe';
CREATE INDEX run_expiry ON observer_run(slot);

CREATE TABLE observation_queue(
 page TEXT NOT NULL,binding INTEGER NOT NULL,producer TEXT NOT NULL,event TEXT NOT NULL,
 lane TEXT NOT NULL CHECK(lane IN ('a','b','traffic')),slot INTEGER NOT NULL,revision INTEGER NOT NULL,
 predecessor TEXT,digest TEXT NOT NULL,body TEXT NOT NULL,expires INTEGER NOT NULL,
 due INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,lease TEXT,
 PRIMARY KEY(page,binding,producer,event),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX queue_oldest ON observation_queue(page,binding,expires);
CREATE INDEX queue_due ON observation_queue(page,binding,lane,due);
CREATE INDEX queue_dispatch ON observation_queue(lane,due);
CREATE INDEX queue_children ON observation_queue(page,binding,producer,predecessor) WHERE predecessor IS NOT NULL;
CREATE INDEX queue_expiry ON observation_queue(expires);
`;
