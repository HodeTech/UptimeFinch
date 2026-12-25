import { protect } from '../commerce/integrity.ts';

// A submission made before v20 carries no promise to pay. Seal the list during upgrade.
export const paymentSchema = `
CREATE TABLE admission_legacy(application TEXT NOT NULL,version INTEGER NOT NULL,
 PRIMARY KEY(application,version), FOREIGN KEY(application,version) REFERENCES admission_submission);
INSERT INTO admission_legacy SELECT application,version FROM admission_submission;
${protect('admission_legacy')}
CREATE TRIGGER seal_legacy_admissions BEFORE INSERT ON admission_legacy BEGIN SELECT RAISE(ABORT,'Sealed'); END;
CREATE TABLE admission_order(
 application TEXT PRIMARY KEY NOT NULL,version INTEGER NOT NULL,owner TEXT NOT NULL REFERENCES principals,
 domain TEXT NOT NULL,plan TEXT NOT NULL,revision TEXT NOT NULL,currency TEXT NOT NULL CHECK(currency='USD'),
 base INTEGER NOT NULL CHECK(base>0),percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 100),
 total INTEGER NOT NULL CHECK(total>=0 AND total=(base*(100-percent)+50)/100),
 promotion TEXT REFERENCES promotions,reference TEXT NOT NULL UNIQUE,method TEXT NOT NULL,
 created INTEGER NOT NULL,seal TEXT NOT NULL,
 CHECK((promotion IS NULL)=(percent=0)), CHECK(method=CASE WHEN total=0 THEN 'waived' ELSE 'transfer' END),
 FOREIGN KEY(application,version) REFERENCES admission_submission) STRICT;
CREATE INDEX admission_coupon ON admission_order(promotion,owner);
CREATE INDEX admission_payable ON admission_order(created,application) WHERE total>0;
${protect('admission_order')}
CREATE TABLE admission_settlement(
 application TEXT PRIMARY KEY NOT NULL REFERENCES admission_order,actor TEXT NOT NULL REFERENCES principals,
 duty TEXT NOT NULL CHECK(duty IN ('finance','admin')),movement TEXT UNIQUE NOT NULL,
 total INTEGER NOT NULL CHECK(total>0),confirmed INTEGER NOT NULL,seal TEXT NOT NULL) STRICT;
${protect('admission_settlement')}
CREATE TABLE admission_period(
 domain TEXT PRIMARY KEY NOT NULL REFERENCES platforms,application TEXT NOT NULL UNIQUE REFERENCES admission_order,
 starts INTEGER NOT NULL,deadline INTEGER NOT NULL CHECK(deadline>starts)) STRICT;
${protect('admission_period')}
CREATE TABLE admission_discount(
 application TEXT PRIMARY KEY NOT NULL REFERENCES admission_application,version INTEGER NOT NULL,
 promotion TEXT NOT NULL REFERENCES promotions,principal TEXT NOT NULL REFERENCES principals,
 expires INTEGER NOT NULL) STRICT;
CREATE INDEX discount_capacity ON admission_discount(promotion,expires);
CREATE VIEW campaign_uses AS SELECT promotion,principal FROM grants
 UNION ALL SELECT promotion,owner FROM admission_order WHERE promotion IS NOT NULL;
CREATE VIEW admission_unpaid AS SELECT o.* FROM admission_order o
 WHERE o.total>0 AND NOT EXISTS(SELECT 1 FROM admission_settlement s WHERE s.application=o.application);
CREATE VIEW admission_cleared AS SELECT application,version FROM admission_legacy
 UNION ALL SELECT a.id,a.version FROM admission_application a JOIN admission_order o
 ON a.id=o.application AND a.owner=o.owner AND a.domain=o.domain AND a.plan=o.plan AND a.version>=o.version
 WHERE o.total=0 OR EXISTS(SELECT 1 FROM admission_settlement s WHERE s.application=o.application AND s.total=o.total);
`;
