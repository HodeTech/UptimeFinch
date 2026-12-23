import type { DatabaseSync } from 'node:sqlite';

function protect(table: string) {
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
  for (const query of [
    `SELECT 1 FROM commercial_quote q LEFT JOIN quote_acceptance a ON a.quote=q.id LEFT JOIN quote_void v ON v.quote=q.id
 WHERE a.at<q.issued OR a.at>=q.expires OR (v.quote IS NOT NULL AND a.quote IS NOT NULL)
 OR json_extract(q.terms,'$.currency') IS NOT 'USD' OR json_extract(q.terms,'$.quoteOnly') IS NOT 0
 OR json_extract(q.terms,'$.total') IS NOT json_extract(q.terms,'$.base')-json_extract(q.terms,'$.discount')`,
    `SELECT 1 FROM sponsor_offer o JOIN trial_history h USING(domain) JOIN platforms p USING(domain)
 JOIN platform_term t USING(domain) JOIN principals staff ON staff.id=o.issuer
 WHERE h.lineage<>o.lineage OR p.plan<>'scale' OR staff.portal<>'admin'
 OR o.owner IS NOT coalesce((SELECT nextOwner FROM team_transfer x WHERE x.domain=o.domain AND x.seq=o.ownership),t.originalOwner)
 OR o.ownership NOT BETWEEN coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=o.domain AND x.at<o.issued),0)
 AND coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=o.domain AND x.at<=o.issued),0)
 OR json_extract(o.terms,'$.plan') IS NOT 'scale' OR json_extract(o.terms,'$.total') IS NOT 0
 OR json_extract(o.terms,'$.currency') IS NOT 'USD' OR json_extract(o.terms,'$.revision') IS NULL`,
    `SELECT 1 FROM sponsorship s JOIN sponsor_offer o ON s.offer=o.id JOIN platform_term t ON t.domain=s.domain
 LEFT JOIN sponsorship prior ON prior.domain=s.domain AND prior.version=s.version-1
 LEFT JOIN grants g ON g.domain=s.domain
 WHERE s.domain<>o.domain OR s.recipient<>o.owner OR s.deadline<>o.deadline OR s.version<>o.version
 OR (s.version>1 AND prior.offer IS NULL) OR o.previous IS NOT coalesce(prior.deadline,g.until,t.effectiveEnd)
 OR o.revoked IS NOT NULL OR s.accepted<o.issued OR s.accepted>=o.expires
 OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=s.domain AND x.at<s.accepted AND x.seq>o.ownership)`,
    `SELECT 1 FROM promotion_receipt r JOIN grants g USING(domain) JOIN promotions p ON p.id=g.promotion
 WHERE r.preview>g.at OR r.preview+300000<=g.at OR json_extract(r.terms,'$.revision') IS NULL
 OR (p.kind='percent' AND json_extract(r.terms,'$.total') IS NOT g.quoteCents)`,
  ])
    if (db.prepare(query).get()) throw new Error('Inconsistent commercial history');
}
