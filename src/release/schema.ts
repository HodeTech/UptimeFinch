import type { Migration } from '../db/database.ts';
export const commercial: Migration = {
  version: 2,
  name: 'managed-platforms',
  sql: `
CREATE TABLE authority(id INTEGER PRIMARY KEY CHECK(id=1),stamp TEXT NOT NULL);
CREATE TABLE trial_history(lineage TEXT PRIMARY KEY,domain TEXT UNIQUE NOT NULL,started INTEGER NOT NULL);
CREATE TABLE approvals(page TEXT NOT NULL REFERENCES pages,version INTEGER NOT NULL,digest TEXT NOT NULL,reviewer TEXT NOT NULL REFERENCES principals,identity TEXT NOT NULL,credential TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(page,version,identity));
CREATE TABLE platforms(domain TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES principals,plan TEXT NOT NULL,trialEnd INTEGER NOT NULL,until INTEGER NOT NULL);
CREATE TABLE pages(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES principals,domain TEXT NOT NULL,host TEXT NOT NULL,settings TEXT NOT NULL,state TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,proof TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',updated INTEGER NOT NULL,checked INTEGER NOT NULL DEFAULT 0,verified INTEGER NOT NULL DEFAULT 0,decision INTEGER DEFAULT 0,dirty INTEGER DEFAULT 0,retry INTEGER NOT NULL DEFAULT 0);
CREATE INDEX owned_pages ON pages(owner,updated);
CREATE INDEX review_pages ON pages(state,updated,id);
CREATE INDEX page_domains ON pages(domain,state);
CREATE UNIQUE INDEX approved_hosts ON pages(host) WHERE state='active';
CREATE INDEX publication_queue ON pages(dirty) WHERE dirty=1;
CREATE TABLE members(page TEXT REFERENCES pages,principal TEXT REFERENCES principals,role TEXT NOT NULL,PRIMARY KEY(page,principal));
CREATE INDEX memberships ON members(principal);
CREATE TABLE notices(id INTEGER PRIMARY KEY,page TEXT NOT NULL REFERENCES pages,service TEXT NOT NULL,kind TEXT NOT NULL,translations TEXT NOT NULL,stale TEXT NOT NULL DEFAULT '[]',at INTEGER NOT NULL,edited INTEGER NOT NULL);
CREATE INDEX latest_service ON notices(page,service,id DESC);
CREATE INDEX history ON notices(page,id DESC);
CREATE TABLE promotions(id TEXT PRIMARY KEY,operation TEXT UNIQUE NOT NULL,digest TEXT UNIQUE NOT NULL,label TEXT NOT NULL,kind TEXT NOT NULL,amount INTEGER NOT NULL,plan TEXT,recipient TEXT,starts INTEGER NOT NULL,ends INTEGER NOT NULL,maxUses INTEGER NOT NULL,maxPeople INTEGER NOT NULL,perPerson INTEGER NOT NULL,issuer TEXT REFERENCES principals,revoked INTEGER);
CREATE INDEX campaigns ON promotions(ends);
CREATE TABLE grants(domain TEXT PRIMARY KEY REFERENCES platforms,promotion TEXT REFERENCES promotions,principal TEXT REFERENCES principals,at INTEGER NOT NULL,quoteCents INTEGER,until INTEGER NOT NULL);
CREATE INDEX uses ON grants(promotion,principal);
`,
};
