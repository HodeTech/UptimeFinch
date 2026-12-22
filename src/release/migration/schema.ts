import type { DatabaseSync } from 'node:sqlite';
import { check } from '../core.ts';
import { sha256Hex } from '../../lib/crypto.ts';

// Imported copy only lives here during review. Once applied, the archive owns
// the only copy, including its correction and independent withdrawal rules.
export const migrationSchema = `
CREATE TABLE migration_batch(
 id TEXT PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,source TEXT NOT NULL,evidence TEXT NOT NULL,
 digest TEXT NOT NULL,context TEXT NOT NULL,author TEXT NOT NULL REFERENCES principals,session TEXT NOT NULL,
 created INTEGER NOT NULL,expires INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('staged','invalid','expired','applied','reversed')),
 reviewer TEXT REFERENCES principals,approved INTEGER,reversed INTEGER,rows INTEGER NOT NULL CHECK(rows BETWEEN 1 AND 25),
 occupied INTEGER NOT NULL,body TEXT,
 CHECK(reviewer IS NULL OR reviewer<>author),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding), UNIQUE(id,page,binding,source));
CREATE INDEX migration_batches ON migration_batch(page,binding,source,digest);
CREATE INDEX migration_recent ON migration_batch(page,binding,created DESC);
CREATE INDEX migration_session ON migration_batch(session) WHERE state='staged';
CREATE INDEX migration_pending ON migration_batch(expires) WHERE state='staged';
CREATE TABLE migration_item(
 batch TEXT NOT NULL,page TEXT NOT NULL,binding INTEGER NOT NULL,source TEXT NOT NULL,
 position INTEGER NOT NULL,external TEXT,service TEXT,published INTEGER,error TEXT,
 notice INTEGER,report TEXT,held INTEGER NOT NULL DEFAULT 0 CHECK(held IN(0,1)),
 edited INTEGER NOT NULL DEFAULT 0 CHECK(edited=0 OR (edited=1 AND notice IS NOT NULL)),
 PRIMARY KEY(batch,position),UNIQUE(page,notice),
 FOREIGN KEY(batch,page,binding,source) REFERENCES migration_batch(id,page,binding,source),
 FOREIGN KEY(page,notice) REFERENCES archive_report(page,notice));
CREATE UNIQUE INDEX migration_origin ON migration_item(page,binding,source,external) WHERE notice IS NOT NULL;
-- A draft for a disabled language can change without a public archive revision.
-- Keep only evidence of editing. Withdrawal and retention erase the copy.
CREATE TRIGGER migration_edit AFTER UPDATE OF translations,stale ON notices
 WHEN NEW.translations<>'{}' AND (OLD.translations<>NEW.translations OR OLD.stale<>NEW.stale)
 BEGIN UPDATE migration_item SET edited=1 WHERE page=NEW.page AND notice=NEW.id AND edited=0; END;
CREATE TRIGGER migration_discard AFTER UPDATE OF state ON migration_batch WHEN NEW.state<>'staged' AND NEW.body IS NOT NULL
 BEGIN UPDATE migration_batch SET body=NULL WHERE id=NEW.id; END;
CREATE TABLE migration_export(
 id TEXT PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,owner TEXT NOT NULL REFERENCES principals,
 session TEXT NOT NULL,context TEXT NOT NULL,purpose TEXT NOT NULL,digest TEXT NOT NULL,afterReport TEXT,
 created INTEGER NOT NULL,expires INTEGER NOT NULL,reviewer TEXT REFERENCES principals,reviewSession TEXT,approved INTEGER,
 redeemed INTEGER,revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1)),
 CHECK(reviewer IS NULL OR reviewer<>owner),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,binding,afterReport) REFERENCES archive_report(page,binding,report));
CREATE INDEX migration_files ON migration_export(page,binding,expires);
CREATE INDEX migration_requester ON migration_export(session) WHERE redeemed IS NULL AND revoked=0;
CREATE INDEX migration_reviewer ON migration_export(reviewSession) WHERE redeemed IS NULL AND revoked=0;
CREATE TRIGGER migration_logout AFTER DELETE ON sessions BEGIN
 UPDATE migration_export SET revoked=1 WHERE session=OLD.digest AND redeemed IS NULL AND revoked=0;
 UPDATE migration_export SET revoked=1 WHERE reviewSession=OLD.digest AND redeemed IS NULL AND revoked=0;
 UPDATE migration_batch SET state='expired' WHERE session=OLD.digest AND state='staged';
END;
CREATE TRIGGER migration_fixed_request BEFORE UPDATE OF page,binding,owner,session,context,purpose,digest,afterReport,created,expires ON migration_export
 BEGIN SELECT RAISE(ABORT,'Immutable export request'); END;
CREATE TRIGGER migration_fixed_approval BEFORE UPDATE OF reviewer,approved,reviewSession ON migration_export
 WHEN OLD.reviewer IS NOT NULL OR OLD.revoked=1 OR OLD.redeemed IS NOT NULL
 BEGIN SELECT RAISE(ABORT,'Final export review'); END;
CREATE TRIGGER migration_fixed_receipt BEFORE UPDATE OF redeemed,revoked ON migration_export
 WHEN OLD.redeemed IS NOT NULL OR NEW.revoked<OLD.revoked
 BEGIN SELECT RAISE(ABORT,'Final export receipt'); END;
CREATE TABLE migration_consent(
 id TEXT PRIMARY KEY,page TEXT NOT NULL,binding INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES principals,
 source TEXT NOT NULL,evidence TEXT,recorded INTEGER NOT NULL,result TEXT NOT NULL CHECK(result IN('missing','fresh-opt-in-required')),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX migration_assessments ON migration_consent(page,binding,recorded DESC);
CREATE TRIGGER migration_retired AFTER UPDATE OF retired ON platform_term WHEN NEW.retired IS NOT NULL BEGIN
 UPDATE migration_export SET revoked=1 WHERE redeemed IS NULL AND page IN (SELECT id FROM pages WHERE domain=NEW.domain);
 UPDATE migration_batch SET state='expired' WHERE state='staged' AND page IN (SELECT id FROM pages WHERE domain=NEW.domain);
END;
CREATE TRIGGER migration_rebind AFTER UPDATE OF binding ON page_identity WHEN NEW.binding<>OLD.binding BEGIN
 UPDATE migration_export SET revoked=1 WHERE page=OLD.page AND binding=OLD.binding AND redeemed IS NULL;
 UPDATE migration_batch SET state='expired' WHERE page=OLD.page AND binding=OLD.binding AND state='staged';
END;
`;

export function validateMigration(db: DatabaseSync) {
  for (const query of [
    `SELECT 1 FROM migration_batch b WHERE
 (state='staged')<>(body IS NOT NULL) OR (state IN ('applied','reversed'))<>(approved IS NOT NULL)
 OR (reviewer IS NULL)<>(approved IS NULL) OR (state='reversed')<>(reversed IS NOT NULL)
 OR approved<created OR approved>=expires OR reversed<approved OR expires<>created+900000
 OR length(digest)<>64 OR digest GLOB '*[^a-f0-9]*' OR occupied NOT BETWEEN 0 AND 512
 OR rows<>(SELECT count(*) FROM migration_item i WHERE i.batch=b.id)
 OR (state='invalid')<>EXISTS(SELECT 1 FROM migration_item i WHERE i.batch=b.id AND i.error IS NOT NULL)`,
    `SELECT 1 FROM migration_item i JOIN migration_batch b ON b.id=i.batch
 LEFT JOIN archive_report a ON a.page=i.page AND a.notice=i.notice
 LEFT JOIN publication_event e ON e.page=i.page AND e.binding=i.binding AND e.eventId=i.notice AND e.revision=1
 WHERE (b.approved IS NOT NULL)<>(i.notice IS NOT NULL) OR (i.report IS NULL)<>(i.notice IS NULL)
 OR i.position NOT BETWEEN 1 AND b.rows OR (i.held=1 AND b.state<>'reversed')
 OR (i.notice IS NOT NULL AND (i.external IS NULL OR a.report IS NOT i.report OR a.binding IS NOT i.binding OR a.published IS NOT i.published
 OR e.kind IS NOT 'notice' OR e.actor IS NOT b.reviewer OR e.approvedAt IS NOT b.approved
 OR json_extract(e.scope,'$[0]') IS NOT i.service OR EXISTS(SELECT 1 FROM publication_event p WHERE p.page=i.page AND p.eventId=i.notice AND p.notify=1)
 OR (b.state='reversed' AND i.held=0 AND a.removed IS NULL)))`,
    `SELECT 1 FROM migration_export WHERE expires<=created OR expires>created+300000 OR length(digest)<>64 OR digest GLOB '*[^a-f0-9]*'
 OR (reviewer IS NULL)<>(approved IS NULL) OR (reviewer IS NULL)<>(reviewSession IS NULL)
 OR approved<created OR approved>=expires OR (redeemed IS NOT NULL AND (approved IS NULL OR redeemed<approved OR redeemed>=expires OR revoked=1))`,
    `SELECT 1 FROM migration_consent WHERE (result='missing')<>(evidence IS NULL)`,
  ])
    check(!db.prepare(query).get(), 503);
  for (const row of db.prepare('SELECT digest,body,rows FROM migration_batch WHERE body IS NOT NULL').iterate()) {
    check(
      typeof row.body === 'string' &&
        sha256Hex(row.body) === row.digest &&
        JSON.parse(row.body).rows.length === row.rows,
      503
    );
  }
}
