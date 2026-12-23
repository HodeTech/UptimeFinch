import { protect } from './integrity.ts';
export const financeSchema = `
CREATE TABLE finance_event(
 id TEXT PRIMARY KEY, movement TEXT NOT NULL UNIQUE,quote TEXT NOT NULL REFERENCES quote_acceptance,
 version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 1000),kind TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount BETWEEN 0 AND 1000000000),
 start INTEGER NOT NULL,end INTEGER NOT NULL CHECK(end>start),received INTEGER NOT NULL,
 UNIQUE(quote,version));
CREATE TABLE finance_entry(
 quote TEXT NOT NULL,version INTEGER NOT NULL,at INTEGER NOT NULL,state TEXT NOT NULL,totals TEXT NOT NULL,
 PRIMARY KEY(quote,version),FOREIGN KEY(quote,version) REFERENCES finance_event(quote,version));
CREATE TABLE finance_exception(
 digest TEXT PRIMARY KEY,quote TEXT REFERENCES quote_acceptance,reason TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX issue_quote ON finance_exception(quote,at);
CREATE TABLE finance_review(
 quote TEXT NOT NULL REFERENCES quote_acceptance,version INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 at INTEGER NOT NULL,followup INTEGER NOT NULL,note TEXT NOT NULL,PRIMARY KEY(quote,version));
CREATE TABLE term_request(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,ownership INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 version INTEGER NOT NULL,requested TEXT NOT NULL,deadline INTEGER NOT NULL,at INTEGER NOT NULL,
 UNIQUE(domain,version));
CREATE TABLE cost_record(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,actor TEXT NOT NULL REFERENCES principals,
 at INTEGER NOT NULL,month TEXT NOT NULL,report TEXT NOT NULL);
CREATE INDEX cost_history ON cost_record(domain,at,id);
CREATE INDEX quote_history ON commercial_quote(domain,issued,id);
CREATE INDEX platform_support ON support_case(domain,opened);
${['finance_event', 'finance_entry', 'finance_exception', 'finance_review', 'term_request', 'cost_record'].map(protect).join('')}
`;

export const followupSchema = `
CREATE TABLE finance_alias(id TEXT PRIMARY KEY,event TEXT NOT NULL REFERENCES finance_event,at INTEGER NOT NULL);
CREATE TABLE finance_assignment(seq INTEGER PRIMARY KEY,quote TEXT NOT NULL REFERENCES quote_acceptance,
 version INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,at INTEGER NOT NULL, followup INTEGER NOT NULL,note TEXT NOT NULL);
CREATE INDEX assignment_queue ON finance_assignment(quote,version,seq);
INSERT INTO finance_assignment(quote,version,actor,at,followup,note) SELECT * FROM finance_review;
CREATE TABLE finance_disposition(digest TEXT PRIMARY KEY REFERENCES finance_exception,
 assignment INTEGER NOT NULL REFERENCES finance_assignment,event TEXT UNIQUE REFERENCES finance_event,at INTEGER NOT NULL,note TEXT NOT NULL);
CREATE TABLE request_basis(request TEXT PRIMARY KEY REFERENCES term_request,term INTEGER NOT NULL,plan TEXT NOT NULL,benefit TEXT);
CREATE TABLE cost_revision(seq INTEGER PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,id TEXT UNIQUE NOT NULL REFERENCES cost_record);
CREATE INDEX latest_cost ON cost_revision(domain,seq);
INSERT INTO cost_revision(domain,id) SELECT domain,id FROM cost_record ORDER BY at,rowid;
${['finance_alias', 'finance_assignment', 'finance_disposition', 'request_basis', 'cost_revision'].map(protect).join('')}
`;
