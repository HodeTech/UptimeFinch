import type { DatabaseSync } from 'node:sqlite';

export function protect(table: string) {
  return `
 CREATE TRIGGER freeze_${table} BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'Immutable commercial record'); END;
 CREATE TRIGGER retain_${table} BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Retained commercial record'); END;
 CREATE TRIGGER witness_${table} AFTER INSERT ON ${table} BEGIN UPDATE continuity_anchor SET revision=revision+1; END;
 `;
}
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
  validateSnapshots(db);
  for (const query of [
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
 WHERE staff.portal<>'admin' OR recipient.portal<>'management' OR q.issued>t.retired OR a.at>t.retired
 OR q.expires<>q.issued+86400000 OR q.version<1 OR (q.version>1 AND NOT EXISTS(
 SELECT 1 FROM commercial_quote prior WHERE prior.domain=q.domain AND prior.version=q.version-1))
 OR json_extract(q.scope,'$[0].domain') IS NOT q.domain OR json_extract(q.scope,'$[1].lineage') IS NOT h.lineage
 OR json_type(q.scope,'$[1].ownership') IS NOT 'integer'
 OR (json_extract(q.scope,'$[1].ownership')<>0 AND NOT EXISTS(
  SELECT 1 FROM team_transfer x WHERE x.domain=q.domain AND x.seq=json_extract(q.scope,'$[1].ownership') AND x.at<=q.issued))
 OR json_extract(q.scope,'$[0].owner') IS NOT coalesce((SELECT nextOwner FROM team_transfer x
 WHERE x.domain=q.domain AND x.seq=json_extract(q.scope,'$[1].ownership')),t.originalOwner)
 OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=q.domain AND x.at<coalesce(a.at,q.issued)
 AND x.seq>json_extract(q.scope,'$[1].ownership'))
 OR json_extract(q.scope,'$[0].plan') IS NOT json_extract(q.terms,'$.plan') OR a.at<q.issued OR a.at>=q.expires OR (v.quote IS NOT NULL AND a.quote IS NOT NULL)
 OR json_extract(q.terms,'$.currency') IS NOT 'USD' OR json_extract(q.terms,'$.quoteOnly') IS NOT 0
 OR json_extract(q.terms,'$.total') IS NOT json_extract(q.terms,'$.base')-json_extract(q.terms,'$.discount')`,
    `SELECT 1 FROM sponsor_offer o JOIN trial_history h USING(domain) JOIN platforms p USING(domain)
 JOIN platform_term t USING(domain) JOIN principals staff ON staff.id=o.issuer
 WHERE o.issued>t.retired OR o.deadline-o.issued NOT BETWEEN 2592000000 AND 63072000000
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
 WHERE s.accepted>t.retired OR s.domain<>o.domain OR s.recipient<>o.owner OR s.deadline<>o.deadline OR s.version<>o.version
 OR (s.version>1 AND prior.offer IS NULL) OR o.previous IS NOT coalesce(prior.deadline,g.until,t.effectiveEnd)
 OR o.revoked IS NOT NULL OR s.accepted<o.issued OR s.accepted>=o.expires
 OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=s.domain AND x.at<s.accepted AND x.seq>o.ownership)`,
    `SELECT 1 FROM promotion_receipt r JOIN grants g USING(domain) JOIN promotions p ON p.id=g.promotion
 WHERE r.preview>g.at OR r.preview+300000<=g.at OR json_extract(r.terms,'$.revision') IS NULL
 OR (p.kind='percent' AND json_extract(r.terms,'$.total') IS NOT g.quoteCents)`,
  ])
    if (db.prepare(query).get()) throw new Error('Inconsistent commercial history');
}

function validateSnapshots(db: DatabaseSync) {
  const records = db.prepare(`SELECT terms,1 sponsored FROM sponsor_offer UNION ALL SELECT terms,0 FROM commercial_quote
 UNION ALL SELECT terms,2 FROM promotion_receipt`);
  for (const row of records.iterate()) {
    const q = JSON.parse(String(row.terms));
    if (
      !q ||
      !['launch', 'team', 'scale'].includes(q.plan) ||
      !/^\d{4}-\d\d-\d\d\.\d+$/u.test(q.revision) ||
      q.quantity !== 1 ||
      q.currency !== 'USD' ||
      q.precision !== 2 ||
      q.tax !== null ||
      q.credit !== 0 ||
      !Number.isSafeInteger(q.base) ||
      q.base < 1 ||
      q.base > 1000000000 ||
      !Number.isInteger(q.percent) ||
      q.percent < 0 ||
      q.percent > 100 ||
      q.total !== Math.floor((q.base * (100 - q.percent) + 50) / 100) ||
      q.discount !== q.base - q.total ||
      !Array.isArray(q.languages) ||
      q.languages.length !== 5 ||
      !Number.isInteger(q.policy?.archive) ||
      !Number.isInteger(q.policy?.responseHours) ||
      !['pages', 'staff', 'components', 'hostnames', 'email', 'subscribers', 'checks', 'series', 'monthlyCents'].every(
        (k) => Number.isSafeInteger(q.limits?.[k]) && q.limits[k] > 0
      ) ||
      (row.sponsored === 1 &&
        (q.quoteOnly !== false ||
          q.percent !== 100 ||
          !Number.isInteger(q.issuerGeneration) ||
          !Number.isInteger(q.ownerGeneration)))
    )
      throw new Error('Invalid commercial snapshot');
  }
}
