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
