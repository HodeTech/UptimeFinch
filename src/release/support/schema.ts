import type { DatabaseSync } from 'node:sqlite';
import { decryptText } from '../../lib/crypto.ts';
import type { Store } from '../core.ts';
import { transcriptLimit } from './model.ts';

export const supportSchema = `
CREATE TABLE support_case(
 id TEXT PRIMARY KEY,domain TEXT NOT NULL REFERENCES platforms,customer TEXT NOT NULL REFERENCES principals,
 page TEXT,binding INTEGER,category TEXT NOT NULL CHECK(category IN('service','access','privacy','billing','closure')),
 locale TEXT NOT NULL CHECK(locale IN ('en','tr')),subject TEXT NOT NULL,priority TEXT NOT NULL CHECK(priority IN ('normal','urgent')),
 calendar TEXT NOT NULL CHECK(calendar IN('launch-v1','team-v1','scale-v1')),
 state TEXT NOT NULL CHECK(state IN('open','assigned','waiting','investigating','resolved','closed')),
 version INTEGER NOT NULL,publicVersion INTEGER NOT NULL,opened INTEGER NOT NULL,updated INTEGER NOT NULL,
 due INTEGER NOT NULL,resolved INTEGER,closed INTEGER,escalated INTEGER,archived INTEGER,
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),CHECK((page IS NULL)=(binding IS NULL)),
 CHECK(version>=publicVersion AND publicVersion>=1 AND updated>=opened),CHECK((state='closed')=(closed IS NOT NULL)));
CREATE INDEX support_queue ON support_case(domain,due,id) WHERE archived IS NULL;
CREATE INDEX support_customer ON support_case(customer,due,id) WHERE archived IS NULL;
CREATE INDEX support_state ON support_case(domain,state,due,id) WHERE archived IS NULL;
CREATE INDEX support_closed ON support_case(closed,id) WHERE closed IS NOT NULL;
CREATE INDEX support_archive ON support_case(archived,id) WHERE archived IS NOT NULL;
CREATE TABLE support_message(
 ticket TEXT NOT NULL REFERENCES support_case ON DELETE CASCADE,ordinal INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 action TEXT NOT NULL CHECK(action IN('open','reply','wait','investigate','resolve','close','reopen')),
 body TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(ticket,ordinal));
CREATE TABLE support_note(
 ticket TEXT NOT NULL REFERENCES support_case ON DELETE CASCADE,revision INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 kind TEXT NOT NULL CHECK(kind IN ('note','escalate')),body TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(ticket,revision));
CREATE TABLE support_assignment(
 id INTEGER PRIMARY KEY,ticket TEXT NOT NULL REFERENCES support_case ON DELETE CASCADE,agent TEXT NOT NULL REFERENCES principals,
 purpose TEXT NOT NULL CHECK(purpose IN('service','access','privacy','billing','closure')),
 generation INTEGER NOT NULL,started INTEGER NOT NULL,expires INTEGER NOT NULL,ended INTEGER,
 CHECK(expires=started+1800000));
CREATE UNIQUE INDEX support_agent ON support_assignment(ticket) WHERE ended IS NULL;
CREATE INDEX support_access ON support_assignment(agent,expires) WHERE ended IS NULL;
CREATE INDEX support_expiry ON support_assignment(expires) WHERE ended IS NULL;
CREATE INDEX support_history ON support_assignment(ticket,id);
CREATE TABLE support_link(contact TEXT PRIMARY KEY,proof TEXT NOT NULL UNIQUE,expires INTEGER NOT NULL,
 consumed INTEGER,ticket TEXT UNIQUE,CHECK((consumed IS NULL)=(ticket IS NULL)));
CREATE INDEX support_link_expiry ON support_link(expires);
CREATE TABLE support_command(actor TEXT NOT NULL REFERENCES principals,operation TEXT NOT NULL,
 digest TEXT NOT NULL,ticket TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(actor,operation));
CREATE INDEX support_receipt ON support_command(ticket,at);
CREATE INDEX support_command_expiry ON support_command(at);
CREATE TABLE support_export(
 id TEXT PRIMARY KEY,ticket TEXT NOT NULL REFERENCES support_case ON DELETE CASCADE,actor TEXT NOT NULL REFERENCES principals,
 session TEXT NOT NULL,version INTEGER NOT NULL,afterOrdinal INTEGER NOT NULL CHECK(afterOrdinal>=0 AND afterOrdinal<version),
 digest TEXT NOT NULL,expires INTEGER NOT NULL,redeemed INTEGER);
CREATE INDEX support_export_expiry ON support_export(expires);
CREATE INDEX support_export_copies ON support_export(ticket,actor);
CREATE TABLE support_notice(
 ticket TEXT NOT NULL REFERENCES support_case ON DELETE CASCADE,ordinal INTEGER NOT NULL,recipient TEXT NOT NULL REFERENCES principals,
 at INTEGER NOT NULL,PRIMARY KEY(ticket,ordinal),FOREIGN KEY(ticket,ordinal) REFERENCES support_message(ticket,ordinal) ON DELETE CASCADE);
CREATE TRIGGER support_account AFTER UPDATE OF status,generation ON account_state
 WHEN NEW.status<>OLD.status OR NEW.generation<>OLD.generation BEGIN
 UPDATE support_assignment SET ended=unixepoch()*1000 WHERE agent=OLD.principal AND ended IS NULL;
 DELETE FROM support_export WHERE actor=OLD.principal;
END;
CREATE TRIGGER support_transfer AFTER INSERT ON team_transfer BEGIN
 UPDATE support_case SET archived=NEW.at WHERE domain=NEW.domain AND archived IS NULL;
END;
CREATE TRIGGER support_retirement AFTER UPDATE OF retired ON platform_term WHEN NEW.retired IS NOT NULL BEGIN
 UPDATE support_case SET archived=NEW.retired WHERE domain=NEW.domain AND archived IS NULL;
END;
CREATE TRIGGER support_binding AFTER UPDATE OF binding ON page_identity WHEN NEW.binding<>OLD.binding BEGIN
 UPDATE support_case SET archived=unixepoch()*1000 WHERE page=OLD.page AND binding=OLD.binding AND archived IS NULL;
END;
CREATE TRIGGER support_access_end AFTER UPDATE OF archived ON support_case WHEN NEW.archived IS NOT NULL BEGIN
 UPDATE support_assignment SET ended=NEW.archived WHERE ticket=NEW.id AND ended IS NULL;
 DELETE FROM support_export WHERE ticket=NEW.id;
END;
CREATE TRIGGER support_revoke AFTER DELETE ON team_grant BEGIN
 DELETE FROM support_export WHERE actor=OLD.principal AND ticket IN(SELECT id FROM support_case WHERE domain=OLD.domain);
END;
`;

export function cleanupSupport(store: Store) {
  const { db, now } = store;
  db.transaction(() => {
    db.run(
      'UPDATE support_assignment SET ended=expires WHERE id IN (SELECT id FROM support_assignment WHERE ended IS NULL AND expires<=? LIMIT 200)',
      [now]
    );
    db.run('DELETE FROM support_export WHERE rowid IN (SELECT rowid FROM support_export WHERE expires<=? LIMIT 200)', [
      now,
    ]);
    db.run(
      'DELETE FROM support_link WHERE rowid IN (SELECT rowid FROM support_link WHERE expires<=? AND NOT EXISTS(SELECT 1 FROM support_case c WHERE c.id=support_link.ticket AND c.archived IS NULL AND c.closed IS NULL) LIMIT 200)',
      [now - 90 * 86400000]
    );
    db.run('DELETE FROM support_command WHERE rowid IN (SELECT rowid FROM support_command WHERE at<=? LIMIT 200)', [
      now - 90 * 86400000,
    ]);
    const cutoff = now - 90 * 86400000;
    db.run(
      'DELETE FROM support_case WHERE id IN (SELECT id FROM support_case WHERE closed<=? OR archived<=? LIMIT 50)',
      [cutoff, cutoff]
    );
  });
}

export function validateSupport(db: DatabaseSync, secret?: string) {
  for (const query of [
    `SELECT 1 FROM support_case c JOIN principals p ON p.id=c.customer JOIN platform_term t USING(domain)
    WHERE p.portal<>'management' OR length(c.id)<>24 OR c.id GLOB '*[^a-zA-Z0-9_-]*'
    OR ((c.state IN('resolved','closed'))<>(c.resolved IS NOT NULL))
    OR (c.resolved IS NOT NULL AND c.resolved NOT BETWEEN c.opened AND c.updated)
    OR (c.closed IS NOT NULL AND c.closed<>c.updated)
    OR (c.state IN('waiting','resolved','closed'))<>(c.due=8640000000000000)
    OR (t.retired IS NOT NULL AND c.archived IS NULL)
    OR (c.page IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pages q JOIN page_identity i ON q.id=i.page
      WHERE q.id=c.page AND q.domain=c.domain AND (c.archived IS NOT NULL OR i.binding=c.binding)))
    OR c.publicVersion<>(SELECT count(*) FROM support_message WHERE ticket=c.id)
    OR NOT EXISTS(SELECT 1 FROM support_message WHERE ticket=c.id AND ordinal=1 AND actor=c.customer AND action='open')`,
    `SELECT 1 FROM support_message m JOIN support_case c ON c.id=m.ticket JOIN principals p ON p.id=m.actor
      WHERE m.ordinal NOT BETWEEN 1 AND c.publicVersion OR m.at NOT BETWEEN c.opened AND c.updated
       OR (p.portal='management' AND (m.actor<>c.customer OR m.action NOT IN ('open','reply','reopen')))
       OR (m.action='open')<>(m.ordinal=1)
       OR (p.portal='admin' AND (m.action IN('open','reopen') OR NOT EXISTS(
          SELECT 1 FROM support_notice n WHERE n.ticket=m.ticket AND n.ordinal=m.ordinal)))`,
    `SELECT 1 FROM support_note n JOIN support_case c ON c.id=n.ticket JOIN principals p ON p.id=n.actor
    WHERE n.revision>c.version OR p.portal<>'admin'`,
    `SELECT 1 FROM support_assignment a JOIN support_case c ON c.id=a.ticket JOIN principals p ON p.id=a.agent
    WHERE p.portal<>'admin' OR c.category<>a.purpose OR (c.archived IS NOT NULL AND a.ended IS NULL)`,
    `SELECT 1 FROM support_export x JOIN support_case c ON c.id=x.ticket WHERE c.customer<>x.actor OR c.archived IS NOT NULL
     OR length(x.digest)<>64 OR x.version>c.publicVersion OR x.redeemed>=x.expires
     OR x.afterOrdinal % ${transcriptLimit}<>0`,
    `SELECT 1 FROM support_notice n JOIN support_case c ON c.id=n.ticket JOIN support_message m USING(ticket,ordinal)
      WHERE c.customer<>n.recipient OR n.at<>m.at OR m.actor=c.customer`,
    'SELECT 1 FROM support_link WHERE length(proof)<>64 OR consumed>=expires',
  ])
    if (db.prepare(query + ' LIMIT 1').get()) throw new Error('Invalid case evidence');
  if (secret)
    for (const row of db
      .prepare(
        `SELECT 'subject/'||id scope,subject value FROM support_case
    UNION ALL SELECT 'message/'||ticket||'/'||ordinal,body FROM support_message
    UNION ALL SELECT 'note/'||ticket||'/'||revision,body FROM support_note`
      )
      .iterate()) {
      if (!decryptText(secret, 'support/' + row.scope, String(row.value))) throw new Error('Invalid support text');
    }
}
