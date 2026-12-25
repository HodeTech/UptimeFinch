// Optional local journey stores share the registry. Reuse the exact DDL
// both at installation and when validating a reopened migration prefix.
export const localExtensions = {
  custody: 'CREATE TABLE IF NOT EXISTS custody(id TEXT PRIMARY KEY)',
  applications: `CREATE TABLE IF NOT EXISTS applications(
      id TEXT PRIMARY KEY,owner TEXT REFERENCES applicants(id),version INTEGER DEFAULT 1,state TEXT DEFAULT 'draft',
      plan TEXT,domain TEXT DEFAULT '',host TEXT DEFAULT '',locale TEXT DEFAULT 'en',nominee TEXT DEFAULT '',
      manifest TEXT,digest TEXT DEFAULT '',submitted INTEGER,reason TEXT DEFAULT '',page TEXT,step INTEGER DEFAULT 1);
      CREATE INDEX IF NOT EXISTS application_owner ON applications(owner);
      CREATE INDEX IF NOT EXISTS awaiting_placement ON applications(submitted,id) WHERE state IN ('submitted','placing');
      CREATE UNIQUE INDEX IF NOT EXISTS reserved_status ON applications(host) WHERE state IN ('submitted','placing','ready');
      CREATE TABLE IF NOT EXISTS application_versions(id TEXT,version INTEGER,domain TEXT,host TEXT,locale TEXT,nomination TEXT,plan TEXT,catalog TEXT,PRIMARY KEY(id,version));
      CREATE TABLE IF NOT EXISTS submissions(id TEXT,version INTEGER,digest TEXT,manifest TEXT,at INTEGER,ack INTEGER,
        PRIMARY KEY(id,version));
      CREATE TABLE IF NOT EXISTS proofs(id TEXT PRIMARY KEY,version INTEGER,party TEXT,lineage TEXT,expires INTEGER,observer TEXT,checked INTEGER);
      CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, proof TEXT);
      CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY,party TEXT,lineage TEXT UNIQUE,version INTEGER,digest TEXT,
        reviewer TEXT,approver TEXT,at INTEGER);
      CREATE TABLE IF NOT EXISTS terms(id TEXT PRIMARY KEY,party TEXT,lineage TEXT UNIQUE,start INTEGER,deadline INTEGER,
        hard_end INTEGER,version INTEGER, CHECK(hard_end=start+1296000000 AND deadline>start AND deadline<=hard_end));
      CREATE TABLE IF NOT EXISTS domain_history(domain TEXT PRIMARY KEY, lineage TEXT);
      CREATE TABLE IF NOT EXISTS memberships(id TEXT,subject TEXT,role TEXT,PRIMARY KEY(id,subject,role));`,
  applicants: `
      CREATE TABLE IF NOT EXISTS applicants(
        id TEXT PRIMARY KEY,name TEXT,company TEXT,email TEXT UNIQUE,zone TEXT,plan TEXT,catalog TEXT,
        password TEXT,verified INTEGER DEFAULT 0,factor TEXT,last_step INTEGER DEFAULT -1,
        elevated INTEGER DEFAULT 0, created INTEGER);
      CREATE TABLE IF NOT EXISTS entry_sessions(token TEXT PRIMARY KEY,subject TEXT REFERENCES applicants(id) ON DELETE CASCADE,
        stage TEXT,csrf TEXT,expires INTEGER,issued INTEGER,pending TEXT);
      CREATE INDEX IF NOT EXISTS entry_owner ON entry_sessions(subject);
      CREATE TABLE IF NOT EXISTS plan_intent(token TEXT PRIMARY KEY REFERENCES entry_sessions(token) ON DELETE CASCADE,plan TEXT);
      CREATE TABLE IF NOT EXISTS account_retry(id TEXT PRIMARY KEY,attempts INTEGER,due INTEGER);
      CREATE TABLE IF NOT EXISTS challenges(subject TEXT PRIMARY KEY REFERENCES applicants(id) ON DELETE CASCADE,
        digest TEXT,issued INTEGER,attempts INTEGER);
      CREATE TABLE IF NOT EXISTS recovery_keys(subject TEXT REFERENCES applicants(id) ON DELETE CASCADE, digest TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS entry_budget(bucket TEXT PRIMARY KEY, count INTEGER, until_ms INTEGER);
      CREATE TABLE IF NOT EXISTS account_mail(id TEXT PRIMARY KEY, subject TEXT, kind TEXT, at INTEGER, sent INTEGER);
      CREATE TABLE IF NOT EXISTS journey_audit(seq INTEGER PRIMARY KEY, at INTEGER, actor TEXT, action TEXT, target TEXT);`,
  term_changes: `CREATE TABLE IF NOT EXISTS term_changes(request TEXT PRIMARY KEY,id TEXT,version INTEGER,before_ms INTEGER,
      after_ms INTEGER,actor TEXT,reason TEXT,expires INTEGER,applied INTEGER,approver TEXT);
      CREATE TABLE IF NOT EXISTS contracts(id TEXT PRIMARY KEY,state TEXT,until INTEGER,grace INTEGER,plan TEXT,source TEXT);
      CREATE TABLE IF NOT EXISTS orders(invoice TEXT PRIMARY KEY,id TEXT,catalog TEXT,plan TEXT,amount INTEGER,currency TEXT,
        issued INTEGER,expires INTEGER,accepted INTEGER,status TEXT,period_start INTEGER,period_end INTEGER,version INTEGER,
        refunded INTEGER,settlement TEXT UNIQUE);
      CREATE INDEX IF NOT EXISTS customer_orders ON orders(id,issued);
      CREATE UNIQUE INDEX IF NOT EXISTS open_checkout ON orders(id) WHERE status IN ('pending','failed');
      CREATE TABLE IF NOT EXISTS provider_events(event TEXT PRIMARY KEY,invoice TEXT,digest TEXT,at INTEGER,result TEXT);
      CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,invoice TEXT,id TEXT,at INTEGER,kind TEXT,
        transaction_id TEXT UNIQUE,amount INTEGER,currency TEXT,version INTEGER);
      CREATE INDEX IF NOT EXISTS journal_invoice ON journal(invoice,seq);
      CREATE INDEX IF NOT EXISTS journal_customer ON journal(id,seq);
      CREATE TABLE IF NOT EXISTS checkout_scope(invoice TEXT PRIMARY KEY,accounts TEXT,actor TEXT);
      CREATE TABLE IF NOT EXISTS invoice_accounts(id TEXT,invoice TEXT,PRIMARY KEY(id,invoice));
      CREATE INDEX IF NOT EXISTS invoice_members ON invoice_accounts(invoice,id);
      CREATE TRIGGER IF NOT EXISTS invoice_origin AFTER INSERT ON orders BEGIN
        INSERT INTO invoice_accounts VALUES(NEW.id,NEW.invoice);
      END;
      INSERT OR IGNORE INTO invoice_accounts SELECT id,invoice FROM orders;
      INSERT OR IGNORE INTO invoice_accounts SELECT account.value,s.invoice
        FROM checkout_scope s,json_each(s.accounts) account;
      CREATE TABLE IF NOT EXISTS sponsorships(id TEXT PRIMARY KEY,reference TEXT UNIQUE,owner TEXT,reviewer TEXT,starts INTEGER,until INTEGER);
      CREATE TABLE IF NOT EXISTS discrepancies(digest TEXT PRIMARY KEY,at INTEGER,reason TEXT);
      CREATE INDEX IF NOT EXISTS discrepancy_time ON discrepancies(at DESC,digest);
      CREATE INDEX IF NOT EXISTS provider_digest ON provider_events(digest,result);`,
  team_requests: `CREATE TABLE IF NOT EXISTS team_requests(request TEXT PRIMARY KEY,id TEXT,email TEXT,role TEXT,issuer TEXT,
        approver TEXT,expires INTEGER,state TEXT);
      CREATE INDEX IF NOT EXISTS pending_seats ON team_requests(id,state,expires);
      CREATE TABLE IF NOT EXISTS witnessed_seats(request TEXT PRIMARY KEY REFERENCES team_requests(request) ON DELETE CASCADE,
        reviewer TEXT,first_grant TEXT,approver TEXT,second_grant TEXT);
      CREATE TABLE IF NOT EXISTS removal_requests(request TEXT PRIMARY KEY,id TEXT,target TEXT,role TEXT,issuer TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS cases(ticket TEXT PRIMARY KEY,id TEXT,customer TEXT,subject TEXT,category TEXT,priority TEXT,lang TEXT,
        state TEXT,agent TEXT,access_until INTEGER,changed INTEGER,version INTEGER);
      CREATE INDEX IF NOT EXISTS cases_owner ON cases(id,customer,changed);
      CREATE INDEX IF NOT EXISTS support_priority ON cases((state='closed'),(priority='urgent') DESC,changed,ticket);
      CREATE INDEX IF NOT EXISTS seats_due ON team_requests(expires,request) WHERE state='pending' AND approver IS NULL;
      CREATE TABLE IF NOT EXISTS conversations(seq INTEGER PRIMARY KEY,ticket TEXT,at INTEGER,author TEXT,body TEXT,internal INTEGER);
      CREATE INDEX IF NOT EXISTS case_history ON conversations(ticket,seq);`,
  capabilities: `CREATE TABLE IF NOT EXISTS capabilities(subject TEXT,role TEXT,expires INTEGER,PRIMARY KEY(subject,role));
      CREATE TABLE IF NOT EXISTS inbox(id TEXT,version INTEGER,digest TEXT,at INTEGER,assigned TEXT,reviewed INTEGER,
        proof TEXT,grant_id TEXT,approved TEXT,closed INTEGER,PRIMARY KEY(id,version));
      CREATE TABLE IF NOT EXISTS seat_reviews(request TEXT PRIMARY KEY,actor TEXT,grant_id TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS task_search(id TEXT,version INTEGER,keywords TEXT,PRIMARY KEY(id,version));
      CREATE INDEX IF NOT EXISTS oldest ON inbox(closed,at,id);`,
  page_proposals: `CREATE TABLE IF NOT EXISTS page_proposals(request TEXT PRIMARY KEY,id TEXT,author TEXT,kind TEXT,payload TEXT,
      version INTEGER,expires INTEGER,applied INTEGER);
      CREATE INDEX IF NOT EXISTS page_pending ON page_proposals(id,applied,expires);
      CREATE TABLE IF NOT EXISTS compositions(draft TEXT PRIMARY KEY,id TEXT,author TEXT,template INTEGER,created INTEGER,content TEXT);
      CREATE INDEX IF NOT EXISTS composition_owner ON compositions(id,author,template,created);
      CREATE TABLE IF NOT EXISTS export_reviews(request TEXT PRIMARY KEY,approver TEXT);
      CREATE TABLE IF NOT EXISTS local_imports(id TEXT,digest TEXT,request TEXT,applied INTEGER,reversed INTEGER,PRIMARY KEY(id,digest));
      CREATE TABLE IF NOT EXISTS receipt_checks(id TEXT PRIMARY KEY,at INTEGER,stored INTEGER,duplicates INTEGER);`,
};
