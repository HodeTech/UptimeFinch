// Applicant data never enters pages, public projections or the mail dispatcher.
export const admissionSchema = `
CREATE TABLE admission_owner(
 recipient TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, issuer TEXT NOT NULL REFERENCES principals, plan TEXT NOT NULL,
 locale TEXT NOT NULL, expires INTEGER NOT NULL, accepted TEXT REFERENCES principals);
CREATE TABLE admission_application(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES principals, origin TEXT NOT NULL, locale TEXT NOT NULL,
 plan TEXT NOT NULL, offer TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('draft','submitted','changes','declined','preparing','ready')),
 version INTEGER NOT NULL, candidate TEXT NOT NULL, digest TEXT NOT NULL DEFAULT '', domain TEXT, host TEXT,
 terms TEXT, accepted INTEGER, updated INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL);
CREATE UNIQUE INDEX admission_pending ON admission_application(owner) WHERE state IN ('draft','submitted','changes','preparing');
CREATE UNIQUE INDEX admission_address ON admission_application(host) WHERE state IN ('submitted','preparing','ready');
CREATE INDEX admission_mine ON admission_application(owner,updated,id);
CREATE TABLE admission_submission(
 application TEXT NOT NULL REFERENCES admission_application, version INTEGER NOT NULL, candidate TEXT NOT NULL, digest TEXT NOT NULL,
 submitted INTEGER NOT NULL, terms TEXT NOT NULL, accepted INTEGER NOT NULL, PRIMARY KEY(application,version));
CREATE TRIGGER retain_admission BEFORE UPDATE ON admission_submission BEGIN SELECT RAISE(ABORT,'immutable submission'); END;
CREATE TABLE admission_task(
 application TEXT NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('queued','open','held','replaced','closed','preparing','ready')),
 submitted INTEGER NOT NULL, reviewer TEXT REFERENCES principals, reviewerSession TEXT, claimed INTEGER,
 organization TEXT, product TEXT, lineage TEXT, evidence TEXT, checked INTEGER, expires INTEGER, recommended INTEGER,
 approver TEXT REFERENCES principals, approverSession TEXT, approved INTEGER, reservation TEXT UNIQUE,
 PRIMARY KEY(application,version), FOREIGN KEY(application,version) REFERENCES admission_submission);
CREATE INDEX admission_queue ON admission_task(state,submitted,application);
CREATE UNIQUE INDEX admission_lineage ON admission_task(lineage) WHERE state IN ('preparing','ready');
CREATE UNIQUE INDEX admission_product ON admission_task(product) WHERE state IN ('preparing','ready');
CREATE INDEX admission_pool ON admission_task(organization,state);
CREATE TABLE admission_placement(
 reservation TEXT PRIMARY KEY REFERENCES admission_task(reservation), payload TEXT NOT NULL, receipt TEXT NOT NULL, staged INTEGER NOT NULL);
CREATE TABLE admission_workspace(
 id TEXT PRIMARY KEY, application TEXT NOT NULL UNIQUE REFERENCES admission_application, owner TEXT NOT NULL REFERENCES principals,
 domain TEXT NOT NULL UNIQUE REFERENCES platforms, organization TEXT NOT NULL, lineage TEXT NOT NULL UNIQUE REFERENCES trial_history,
 host TEXT NOT NULL UNIQUE, manifest TEXT NOT NULL, settings TEXT NOT NULL, digest TEXT NOT NULL, receipt TEXT NOT NULL, ready INTEGER NOT NULL, proof TEXT NOT NULL);
CREATE INDEX admission_access ON admission_workspace(owner,id);
CREATE TABLE admission_notice(
 reference TEXT PRIMARY KEY, recipient TEXT NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE admission_command(
 actor TEXT NOT NULL REFERENCES principals, operation TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(actor,operation));
`;
