// The writer owns one consumer per application scope. A generation fences readers after restore.
export const mailSchema = `
ALTER TABLE challenges ADD COLUMN digits INTEGER NOT NULL DEFAULT 8 CHECK(digits IN (6,8));
CREATE TABLE hc_feed(
 scope TEXT PRIMARY KEY, generation INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 0,
 phase TEXT NOT NULL DEFAULT 'live' CHECK(phase IN ('live','status','replay','held')),
 cursor TEXT, through TEXT NOT NULL DEFAULT '', polled INTEGER, lag INTEGER NOT NULL DEFAULT 0,
 retry INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, fault TEXT, identityEnd INTEGER);
CREATE TABLE hc_outbox(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES hc_feed, purpose TEXT NOT NULL,
 business TEXT NOT NULL UNIQUE, recipient TEXT NOT NULL, series TEXT NOT NULL,
 created INTEGER NOT NULL, expires INTEGER NOT NULL, due INTEGER NOT NULL, authority TEXT, payload TEXT,
 attempts INTEGER NOT NULL DEFAULT 0, firstTry INTEGER, uncertain INTEGER NOT NULL DEFAULT 0,
 lookup INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0,
 cancel INTEGER NOT NULL DEFAULT 0, reason TEXT, message TEXT, revision INTEGER NOT NULL DEFAULT 0,
 admitted INTEGER, state TEXT NOT NULL DEFAULT 'pending', checked INTEGER NOT NULL DEFAULT 0,
 UNIQUE(scope,message));
CREATE INDEX hc_due ON hc_outbox(scope,state,due);
CREATE INDEX hc_order ON hc_outbox(scope,series,created);
CREATE INDEX hc_age ON hc_outbox(expires);
CREATE TABLE hc_event(
 scope TEXT NOT NULL REFERENCES hc_feed, generation INTEGER NOT NULL, event TEXT NOT NULL,
 message TEXT NOT NULL, seen INTEGER NOT NULL, pending TEXT, PRIMARY KEY(scope,generation,event));
CREATE INDEX hc_mapping ON hc_event(scope,generation,message) WHERE pending IS NOT NULL;
CREATE INDEX hc_retention ON hc_event(seen);
CREATE TABLE hc_stop(
 scope TEXT NOT NULL REFERENCES hc_feed, recipient TEXT NOT NULL, reason TEXT NOT NULL,
 at INTEGER NOT NULL, PRIMARY KEY(scope,recipient));
`;

// The retired adapter has no compatible receipt, event cursor or idempotency namespace.
// Keep its business tombstones and suppressions. Never replay a pre-upgrade request.
export const restMailSchema = `
ALTER TABLE hc_feed ADD COLUMN backlog INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN writeRetry INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN writeFault TEXT;
ALTER TABLE hc_feed ADD COLUMN writeFailures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN quotaRevision INTEGER;
ALTER TABLE hc_feed ADD COLUMN quotaMode TEXT;
ALTER TABLE hc_outbox ADD COLUMN api INTEGER NOT NULL DEFAULT 1 CHECK(api IN(1,2));
ALTER TABLE hc_outbox ADD COLUMN keyHash TEXT;
ALTER TABLE hc_outbox ADD COLUMN intentKey TEXT;
ALTER TABLE hc_outbox ADD COLUMN related TEXT;
ALTER TABLE hc_outbox ADD COLUMN edition TEXT;
CREATE INDEX hc_related ON hc_outbox(related) WHERE related IS NOT NULL;
ALTER TABLE hc_outbox ADD COLUMN locale TEXT;
ALTER TABLE hc_outbox ADD COLUMN policyRevision INTEGER;
ALTER TABLE hc_outbox ADD COLUMN submission TEXT;
ALTER TABLE hc_outbox ADD COLUMN selection TEXT;
ALTER TABLE hc_outbox ADD COLUMN recipientRole TEXT;
ALTER TABLE hc_outbox ADD COLUMN recipientIndex INTEGER;
ALTER TABLE hc_outbox ADD COLUMN initial TEXT;
ALTER TABLE hc_outbox ADD COLUMN updated INTEGER;
ALTER TABLE hc_outbox ADD COLUMN cancelCheck INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_outbox ADD COLUMN checks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_outbox ADD COLUMN result TEXT;
UPDATE hc_feed SET phase='held',generation=generation+1,version=version+1,cursor=NULL,through='',polled=NULL,
 retry=0,failures=0,fault=NULL,identityEnd=NULL;
UPDATE hc_outbox SET epoch=epoch+1,cancel=1,lease=0,authority=NULL,payload=NULL,reason='prior_api',
 state=CASE WHEN attempts>0 OR message IS NOT NULL THEN 'review' ELSE 'stopped' END;
CREATE UNIQUE INDEX hc_key ON hc_outbox(scope,keyHash);
CREATE UNIQUE INDEX hc_receipt ON hc_outbox(scope,submission);
CREATE INDEX hc_limits ON hc_outbox(scope,recipient,firstTry);
CREATE INDEX hc_unmatched ON hc_event(scope,seen) WHERE pending IS NOT NULL;
`;

export const mailControlsSchema = `
ALTER TABLE challenges ADD COLUMN connected INTEGER NOT NULL DEFAULT 0 CHECK(connected IN(0,1));
UPDATE challenges SET connected=1 WHERE digits=6 OR (enrollment IS NULL AND
  EXISTS(SELECT 1 FROM hc_outbox WHERE api=2 AND purpose='accounts') AND
  NOT EXISTS(SELECT 1 FROM letters WHERE kind='access' AND reference=challenges.digest));
ALTER TABLE hc_feed ADD COLUMN controlRetry INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN controlFault TEXT;
ALTER TABLE hc_feed ADD COLUMN controlFailures INTEGER NOT NULL DEFAULT 0;
CREATE INDEX hc_predecessor ON hc_outbox(series);
CREATE INDEX hc_active ON hc_outbox(scope,due)
 WHERE api=2 AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown');
CREATE INDEX hc_restore ON hc_outbox(scope,reason) WHERE state='review';
`;

export const mailRecoverySchema = `
ALTER TABLE hc_feed ADD COLUMN cancelRetry INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN cancelFailures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN cancelFault TEXT;
ALTER TABLE hc_feed ADD COLUMN retentionDays INTEGER NOT NULL DEFAULT 32;
ALTER TABLE hc_feed ADD COLUMN syntheticDrops INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN acceptedTotal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_feed ADD COLUMN deliveredTotal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hc_outbox ADD COLUMN everDelivered INTEGER NOT NULL DEFAULT 0 CHECK(everDelivered IN(0,1));
UPDATE hc_outbox SET everDelivered=1 WHERE api=2 AND state='delivered';
UPDATE hc_feed SET acceptedTotal=(SELECT count(*) FROM hc_outbox j WHERE j.scope=hc_feed.scope AND j.api=2 AND submission IS NOT NULL),
 deliveredTotal=(SELECT count(*) FROM hc_outbox j WHERE j.scope=hc_feed.scope AND everDelivered=1);
CREATE INDEX hc_stop_recipient ON hc_stop(recipient,reason);
`;

export const mailEvidenceSchema = `
ALTER TABLE hc_event ADD COLUMN fingerprint TEXT;
ALTER TABLE hc_outbox ADD COLUMN classified INTEGER NOT NULL DEFAULT 0 CHECK(classified IN (0,1));
CREATE TABLE hc_profile(
 scope TEXT NOT NULL REFERENCES hc_feed, purpose TEXT NOT NULL,
 acceptedTotal INTEGER NOT NULL DEFAULT 0, deliveredTotal INTEGER NOT NULL DEFAULT 0,
 syntheticDrops INTEGER NOT NULL DEFAULT 0, writeRetry INTEGER NOT NULL DEFAULT 0,
 writeFailures INTEGER NOT NULL DEFAULT 0, writeFault TEXT, identityEnd INTEGER,
 lookupRetry INTEGER NOT NULL DEFAULT 0, lookupFailures INTEGER NOT NULL DEFAULT 0, lookupFault TEXT,
 PRIMARY KEY(scope,purpose));
-- Before v25 a scope could serve only one profile. Preserve even retired totals.
INSERT INTO hc_profile(scope,purpose,acceptedTotal,deliveredTotal,syntheticDrops,writeRetry,writeFailures,writeFault)
 SELECT f.scope,min(j.purpose),f.acceptedTotal,f.deliveredTotal,f.syntheticDrops,f.writeRetry,f.writeFailures,f.writeFault
 FROM hc_feed f JOIN hc_outbox j USING(scope) GROUP BY f.scope HAVING count(distinct j.purpose)=1;
CREATE INDEX hc_reconcile_due ON hc_outbox(scope,purpose,due) WHERE uncertain AND state='pending';
CREATE INDEX hc_profile_jobs ON hc_outbox(scope,purpose,state,due);
CREATE INDEX hc_profile_limits ON hc_outbox(scope,purpose,recipient,firstTry);
CREATE TABLE hc_cursor(scope TEXT NOT NULL REFERENCES hc_feed, digest TEXT NOT NULL, seen INTEGER NOT NULL,
 PRIMARY KEY(scope,digest));
CREATE INDEX hc_cursor_age ON hc_cursor(seen);
CREATE TABLE hc_proof(
 job TEXT PRIMARY KEY NOT NULL REFERENCES hc_outbox(id) ON DELETE CASCADE, scope TEXT NOT NULL REFERENCES hc_feed,
 generation INTEGER NOT NULL, due INTEGER, attempts INTEGER NOT NULL DEFAULT 0, state TEXT,
 cancellationRequested INTEGER NOT NULL DEFAULT 0 CHECK(cancellationRequested IN(0,1)),
 providerAcceptedAt INTEGER, deliveredAt INTEGER, fault TEXT);
CREATE INDEX hc_proof_due ON hc_proof(scope,due) WHERE due IS NOT NULL;
INSERT INTO hc_proof(job,scope,generation,due)
 SELECT j.id,j.scope,f.generation,0 FROM hc_outbox j JOIN hc_feed f USING(scope)
 WHERE j.api=2 AND j.message IS NOT NULL AND j.reason IS NOT 'review_closed' AND
 (j.cancel=1 OR j.state IN ('unknown','submitted','delayed','delivered','complained','bounced'));
`;
