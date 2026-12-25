import { isDeepStrictEqual } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';

import { estimate, type Plan, PLANS, maxQuoteCents } from '../../domain/plans.ts';
import { protect, historical, validateIdentifiers } from './integrity.ts';

export const commercialSchema = `
CREATE TABLE commercial_quote(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platform_term,version INTEGER NOT NULL,
 issuer TEXT NOT NULL REFERENCES principals,issued INTEGER NOT NULL,expires INTEGER NOT NULL,terms TEXT NOT NULL,
 scope TEXT NOT NULL,operation TEXT UNIQUE NOT NULL,UNIQUE(domain,version),CHECK(expires>issued));
CREATE TABLE quote_acceptance(quote TEXT PRIMARY KEY REFERENCES commercial_quote,actor TEXT NOT NULL REFERENCES principals,at INTEGER NOT NULL);
CREATE TABLE quote_void(quote TEXT PRIMARY KEY REFERENCES commercial_quote);
${protect('commercial_quote')}${protect('quote_acceptance')}
CREATE TABLE sponsor_offer(
 id TEXT PRIMARY KEY,operation TEXT NOT NULL UNIQUE,digest TEXT UNIQUE NOT NULL,domain TEXT NOT NULL REFERENCES platform_term,
 lineage TEXT NOT NULL,owner TEXT NOT NULL REFERENCES principals,ownership INTEGER NOT NULL,issuer TEXT NOT NULL REFERENCES principals,
 funding TEXT NOT NULL,terms TEXT NOT NULL,issued INTEGER NOT NULL,expires INTEGER NOT NULL,review INTEGER NOT NULL,
 previous INTEGER NOT NULL,deadline INTEGER NOT NULL,version INTEGER NOT NULL,revoked INTEGER,
 CHECK(issued<expires AND expires<=review AND review<deadline AND previous<deadline AND version>0));
CREATE INDEX sponsor_pending ON sponsor_offer(domain,expires) WHERE revoked IS NULL;
CREATE TABLE sponsorship(
 offer TEXT PRIMARY KEY REFERENCES sponsor_offer,domain TEXT NOT NULL REFERENCES platform_term,version INTEGER NOT NULL,
 recipient TEXT NOT NULL REFERENCES principals,accepted INTEGER NOT NULL,deadline INTEGER NOT NULL,receipt TEXT NOT NULL UNIQUE,
 UNIQUE(domain,version));
CREATE TABLE sponsor_stop(offer TEXT PRIMARY KEY REFERENCES sponsorship,actor TEXT NOT NULL REFERENCES principals,at INTEGER NOT NULL);
CREATE TABLE promotion_hold(domain TEXT PRIMARY KEY REFERENCES platforms,promotion TEXT NOT NULL REFERENCES promotions,
 principal TEXT NOT NULL REFERENCES principals,stamp TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX promotion_capacity ON promotion_hold(promotion,expires,principal);
CREATE TABLE promotion_receipt(domain TEXT PRIMARY KEY REFERENCES grants,stamp TEXT UNIQUE NOT NULL,
 page TEXT NOT NULL,version TEXT NOT NULL,preview INTEGER NOT NULL,terms TEXT NOT NULL);
${protect('sponsorship')}${protect('sponsor_stop')}${protect('promotion_receipt')}
CREATE TRIGGER sponsor_issue AFTER INSERT ON sponsor_offer BEGIN UPDATE continuity_anchor SET revision=revision+1; END;
CREATE TRIGGER sponsor_lock BEFORE UPDATE ON sponsor_offer
 WHEN OLD.revoked IS NOT NULL OR NEW.revoked IS NULL OR EXISTS(SELECT 1 FROM sponsorship WHERE offer=OLD.id)
 BEGIN SELECT RAISE(ABORT,'Closed offer'); END;
CREATE TRIGGER sponsor_retain BEFORE DELETE ON sponsor_offer BEGIN SELECT RAISE(ABORT,'Retained offer'); END;
`;

export function validateCommerce(db: DatabaseSync) {
  const version = Number(db.prepare('SELECT max(version) AS version FROM schema_migrations').get()?.version);
  validateIdentifiers(db, version);
  validateSnapshots(db);
  const period = version >= 20 ? '(SELECT deadline FROM admission_period WHERE domain=t.domain),' : '';
  for (const query of [
    `SELECT 1 FROM sponsorship s LEFT JOIN sponsor_offer o ON o.id=s.offer
    WHERE o.id IS NULL OR EXISTS(SELECT 1 FROM grants g WHERE g.domain=s.domain)`,
    `SELECT 1 FROM promotion_hold h JOIN promotions p ON p.id=h.promotion JOIN principals a ON a.id=h.principal
      WHERE a.portal<>'management' OR typeof(h.expires)<>'integer' OR h.expires<=p.starts OR h.expires>p.ends OR p.revoked IS NOT NULL
       OR length(h.stamp)<>64 OR h.stamp GLOB '*[^a-f0-9]*'`,
    `SELECT 1 FROM (SELECT q.domain,a.actor,a.at FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
       ${version >= 16 ? 'UNION ALL SELECT domain,actor,at FROM term_request' : ''}) a WHERE NOT EXISTS(
     SELECT 1 FROM team_request r JOIN team_receipt x ON x.request=r.id WHERE r.domain=a.domain AND r.page=''
       AND r.target=a.actor AND r.state='accepted' AND x.actor=a.actor AND x.action='accept' AND x.at<=a.at AND x.at>=r.issued
       AND EXISTS(SELECT 1 FROM json_each(r.roles) WHERE value='billing')
       AND NOT EXISTS(SELECT 1 FROM team_request m JOIN team_receipt y ON y.request=m.id WHERE m.domain=a.domain
          AND m.page='' AND m.target=a.actor AND m.state='accepted' AND m.purpose='remove' AND y.action='approve'
          AND y.at>x.at AND y.at<a.at AND EXISTS(SELECT 1 FROM json_each(m.roles) WHERE value='billing')))`,
    `SELECT 1 FROM promotions p JOIN grants g ON g.promotion=p.id GROUP BY p.id
     HAVING count(*)>p.maxUses OR count(DISTINCT g.principal)>p.maxPeople`,
    `SELECT 1 FROM promotions p JOIN grants g ON g.promotion=p.id JOIN principals a ON a.id=g.principal
      WHERE p.recipient IS NOT NULL AND p.recipient<>a.email`,
    `SELECT 1 FROM promotions p JOIN grants g ON g.promotion=p.id GROUP BY p.id,g.principal HAVING count(*)>p.perPerson`,
    `SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM continuity_anchor WHERE id=1)
 AND (EXISTS(SELECT 1 FROM sponsor_offer) OR EXISTS(SELECT 1 FROM commercial_quote))`,
    `SELECT 1 FROM sponsor_stop c JOIN sponsorship s ON s.offer=c.offer JOIN platform_term t USING(domain)
 WHERE c.at<s.accepted OR c.at>=s.deadline OR c.at>t.retired
 OR (c.actor IS NOT coalesce((SELECT nextOwner FROM team_transfer x WHERE x.domain=s.domain AND x.at<c.at ORDER BY seq DESC LIMIT 1),t.originalOwner)
 AND NOT EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=s.domain AND x.at=c.at AND x.nextOwner=c.actor))`,
    `SELECT 1 FROM commercial_quote q LEFT JOIN quote_acceptance a ON a.quote=q.id LEFT JOIN quote_void v ON v.quote=q.id
 JOIN principals staff ON staff.id=q.issuer LEFT JOIN principals recipient ON recipient.id=a.actor
 JOIN trial_history h ON h.domain=q.domain JOIN platform_term t ON t.domain=q.domain
 WHERE typeof(q.issued)<>'integer' OR q.issued<t.originT OR typeof(q.version)<>'integer'
 OR (a.quote IS NOT NULL AND typeof(a.at)<>'integer') OR staff.portal<>'admin' OR recipient.portal<>'management' OR q.issued>t.retired OR a.at>t.retired
 OR q.expires<>q.issued+86400000 OR q.version<1 OR (q.version>1 AND NOT EXISTS(
 SELECT 1 FROM commercial_quote prior WHERE prior.domain=q.domain AND prior.version=q.version-1))
 OR json_extract(q.scope,'$[0].domain') IS NOT q.domain OR json_extract(q.scope,'$[1].lineage') IS NOT h.lineage
 OR (json_type(q.scope,'$[1].ownership') IS NOT 'integer' AND json_array_length(q.scope)<>2)
 OR json_extract(q.scope,'$[0].pool') IS NOT t.pool
 OR json_extract(q.scope,'$[0].effectiveEnd') NOT BETWEEN t.originT+1 AND t.hardEnd
 OR (json_extract(q.scope,'$[0].version')=t.version AND json_extract(q.scope,'$[0].effectiveEnd') IS NOT t.effectiveEnd)
 OR json_extract(q.scope,'$[0].until') IS NOT coalesce((SELECT g.until FROM grants g WHERE g.domain=q.domain AND g.promotion=json_extract(q.scope,'$[1].promotion')),${period}json_extract(q.scope,'$[0].effectiveEnd'))
 OR (json_extract(q.scope,'$[1].promotion') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM grants g JOIN promotions p ON p.id=g.promotion
    WHERE g.domain=q.domain AND g.at<=q.issued AND g.promotion=json_extract(q.scope,'$[1].promotion') AND p.kind=json_extract(q.scope,'$[0].benefit')
     AND (p.kind='days' OR json_extract(q.scope,'$[1].amount') IN (0,p.amount))))
 OR json_extract(q.scope,'$[0].version')<1 OR json_extract(q.scope,'$[0].version')>t.version
 OR json_extract(q.scope,'$[0].originT') IS NOT t.originT OR json_extract(q.scope,'$[0].hardEnd') IS NOT t.hardEnd
 OR (json_extract(q.scope,'$[1].ownership')<>0 AND NOT EXISTS(
  SELECT 1 FROM team_transfer x WHERE x.domain=q.domain AND x.seq=json_extract(q.scope,'$[1].ownership') AND x.at<=q.issued))
 OR json_extract(q.scope,'$[0].owner') IS NOT coalesce((SELECT nextOwner FROM team_transfer x
 WHERE x.domain=q.domain AND x.seq=json_extract(q.scope,'$[1].ownership')),t.originalOwner)
 OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=q.domain AND x.at<coalesce(a.at,q.issued)
 AND x.seq>coalesce(json_extract(q.scope,'$[1].ownership'),0))
 OR json_extract(q.scope,'$[0].plan') IS NOT json_extract(q.terms,'$.plan') OR a.at<q.issued OR a.at>=q.expires OR (v.quote IS NOT NULL AND a.quote IS NOT NULL)
 OR json_extract(q.terms,'$.currency') IS NOT 'USD' OR json_extract(q.terms,'$.quoteOnly') IS NOT 0
 OR json_extract(q.terms,'$.total') IS NOT json_extract(q.terms,'$.base')-json_extract(q.terms,'$.discount')`,
    `SELECT 1 FROM sponsor_offer o JOIN trial_history h USING(domain) JOIN platforms p USING(domain)
 JOIN platform_term t USING(domain) JOIN principals staff ON staff.id=o.issuer
 WHERE typeof(o.issued)<>'integer' OR o.issued<t.originT OR typeof(o.version)<>'integer' OR typeof(o.ownership)<>'integer'
 OR json_extract(o.terms,'$.termVersion')>t.version OR o.issued>t.retired OR o.deadline-o.issued NOT BETWEEN 2592000000 AND 63072000000
 OR (o.deadline-o.issued)%86400000<>0 OR o.expires<>o.issued+604800000 OR o.review<>o.deadline-1209600000
 OR (o.ownership<>0 AND NOT EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=o.domain AND x.seq=o.ownership))
 OR h.lineage<>o.lineage OR p.plan<>'scale' OR staff.portal<>'admin'
 OR o.owner IS NOT coalesce((SELECT nextOwner FROM team_transfer x WHERE x.domain=o.domain AND x.seq=o.ownership),t.originalOwner)
 OR o.ownership NOT BETWEEN coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=o.domain AND x.at<o.issued),0)
 AND coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=o.domain AND x.at<=o.issued),0)
 OR json_extract(o.terms,'$.plan') IS NOT 'scale' OR json_extract(o.terms,'$.total') IS NOT 0
 OR json_extract(o.terms,'$.currency') IS NOT 'USD' OR json_extract(o.terms,'$.revision') IS NULL`,
    `SELECT 1 FROM sponsorship s JOIN sponsor_offer o ON s.offer=o.id JOIN platform_term t ON t.domain=s.domain
 LEFT JOIN sponsorship prior ON prior.domain=s.domain AND prior.version=s.version-1
 LEFT JOIN grants g ON g.domain=s.domain
 WHERE typeof(s.accepted)<>'integer' OR s.accepted>t.retired OR s.domain<>o.domain OR s.recipient<>o.owner OR s.deadline<>o.deadline OR s.version<>o.version
 OR (s.version>1 AND prior.offer IS NULL) OR o.previous IS NOT coalesce(prior.deadline,g.until,${period}t.effectiveEnd)
 OR o.revoked IS NOT NULL OR s.accepted<o.issued OR s.accepted>=o.expires
 OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=s.domain AND x.at<s.accepted AND x.seq>o.ownership)`,
    `SELECT 1 FROM promotion_receipt r JOIN grants g USING(domain) JOIN promotions p ON p.id=g.promotion
 LEFT JOIN pages pg ON pg.id=r.page JOIN platforms platform ON platform.domain=g.domain
 WHERE pg.domain IS NOT g.domain OR CAST(CAST(r.version AS INTEGER) AS TEXT)<>r.version OR CAST(r.version AS INTEGER)<1
 OR length(r.stamp)<>64 OR r.stamp GLOB '*[^a-f0-9]*'
 OR json_extract(r.terms,'$.plan') IS NOT platform.plan
 OR json_extract(r.terms,'$.percent') IS NOT CASE p.kind WHEN 'percent' THEN p.amount ELSE 0 END
 OR (p.kind='days' AND g.quoteCents IS NOT NULL)
 OR r.preview>g.at OR r.preview+300000<=g.at OR json_extract(r.terms,'$.revision') IS NULL
 OR (p.kind='percent' AND json_extract(r.terms,'$.total') IS NOT g.quoteCents)`,
  ])
    if (db.prepare(query).get()) throw new Error('Inconsistent commercial history');
}

const fail = () => {
  throw new Error('Invalid commercial snapshot');
};
type Snapshot = ReturnType<typeof estimate>;
function validateQuote(scopeText: string, q: Snapshot, expected: Snapshot, legacy: boolean) {
  const scope = JSON.parse(scopeText);
  const old = legacy && scope.length === 2;
  if (
    !Array.isArray(scope) ||
    !Number.isSafeInteger(scope[0].effectiveEnd) ||
    !Number.isSafeInteger(scope[0].until) ||
    ![null, 'percent', 'days'].includes(scope[0].benefit) ||
    (scope[1].promotion === null) !== (scope[0].benefit === null) ||
    (!old &&
      (scope.length !== 4 ||
        !Number.isInteger(scope[1].ownership) ||
        !scope.slice(2).every((g) => Number.isInteger(g) && g > 0))) ||
    !Number.isInteger(scope[1].team) ||
    scope[1].team < 0 ||
    !Number.isInteger(scope[0].version) ||
    scope[0].retired !== null ||
    (scope[1].amount ?? 0) !== q.percent
  )
    fail();
  if (q.plan === 'scale') {
    if (!Number.isSafeInteger(q.base) || q.base < (legacy ? 1 : PLANS.scale.monthlyCents) || q.base > maxQuoteCents)
      fail();
    expected.base = q.base;
    expected.total = Math.floor((q.base * (100 - q.percent) + 50) / 100);
    expected.discount = q.base - expected.total;
    expected.quoteOnly = false;
  }
}
function validateFunding(q: Snapshot & Record<string, unknown>, expected: Snapshot, legacy: boolean) {
  if (q.plan !== 'scale' || q.percent !== 100) fail();
  if (!legacy || q.quoteOnly === false) {
    expected.quoteOnly = false;
    for (const k of ['issuerGeneration', 'ownerGeneration', 'termVersion']) {
      if (legacy && k === 'termVersion' && q[k] === undefined) continue;
      if (typeof q[k] !== 'number' || !Number.isSafeInteger(q[k]) || q[k] < 1) fail();
      Object.assign(expected, { [k]: q[k] });
    }
  }
}
function validateSnapshots(db: DatabaseSync) {
  const prior = historical(db);
  const rows = db.prepare(`SELECT terms,'offer' kind,id, NULL scope FROM sponsor_offer
 UNION ALL SELECT terms,'quote',id,scope FROM commercial_quote
 UNION ALL SELECT terms,'promotion',domain,NULL FROM promotion_receipt`);
  for (const row of rows.iterate()) {
    const q = JSON.parse(String(row.terms));
    const plan = q?.plan as Plan;
    if (!Object.hasOwn(PLANS, plan) || !Number.isSafeInteger(q.percent) || q.percent < 0 || q.percent > 100) fail();
    const legacy = prior(String(row.kind), String(row.id));
    const expected = estimate(plan, q.percent);
    if (row.kind === 'quote') validateQuote(String(row.scope), q, expected, legacy);
    if (row.kind === 'offer') validateFunding(q, expected, legacy);
    if (!isDeepStrictEqual(q, expected)) fail();
  }
}
