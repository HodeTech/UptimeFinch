import { verifyAudit } from './audit.ts';
import { privateFile } from '../lib/private-file.ts';
import { knownEdition } from './hodeconnect/content.ts';
import type { Profile } from './hodeconnect/catalog.ts';
import { ledgerSchema } from './operations/continuity.ts';
import { privateSchema, withdrawalStamp } from './restricted/storage.ts';
import { validateDecisions } from './operations/deadlines.ts';
import { validateSupport } from './support/schema.ts';
import { validateRestricted } from './restricted/schema.ts';
import { validateMigration } from './migration/schema.ts';
import { validateCosts } from './commerce/resources.ts';
import { validateBook } from './commerce/book.ts';
import { validateCommerce } from './commerce/schema.ts';
import { validateOwnership, validateTerms } from './operations/terms.ts';
import { validateMembers, validateTeam } from './team/schema.ts';
import { validateAccounts } from './accounts/schema.ts';
import { validateAdmissions } from './admissions/validate.ts';
import { Database, verifyMigrations } from '../db/database.ts';
import { validateCalendar } from './editorial/templates.ts';
import { validateEditorial } from './editorial/engine-store.ts';
import { validateBridge } from './editorial/bridge.ts';
import { validateBrand } from './branding/model.ts';
import { validateLocales } from './branding/locale-data.ts';
import { validateDutyRoster, validateMonitoringSettings } from './monitoring/config.ts';
import { validateArchive } from './reader-data/archive.ts';
import { validateCases } from './monitoring/cases.ts';
import { validateRequestStore } from './monitoring/requests.ts';
import { validateSources } from './monitoring/sources.ts';
import { validateIntake } from './monitoring/intake.ts';
import { validateEvaluation } from './monitoring/evaluate.ts';
import { readFileSync, lstatSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { sha256Hex } from '../lib/crypto.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import {
  check,
  compareEntries,
  productionSettings,
  releaseSchema,
  Store,
  migrationsForRelease,
  type Settings,
} from './core.ts';

const dir = process.env.CREDENTIALS_DIRECTORY ?? process.env.UF_CONFIG ?? '/etc/uptimefinch';
check(dir.startsWith('/'));
const config = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(privateFile(dir + '/production.json', 131072)), 131072, 10) as Settings & {
  mailKey: string;
};
productionSettings(config);
if (config.profile === 'shared-cx33') {
  const approved = parseStrictJson(readFileSync(dir + '/hosts.json', 'utf8'), 131072, 10);
  check(Array.isArray(approved) && approved.length === 0);
}
const restorePolicy = config.monitoring
  ? {
      monitoring: config.monitoring,
      hosts: parseStrictJson(readFileSync(dir + '/hosts.json', 'utf8'), 131072, 10) as string[],
    }
  : undefined;
if (restorePolicy) validateMonitoringSettings(config, restorePolicy.hosts);
const key = new Store(':memory:', config);
function validateClassification(value: unknown, edition: unknown, revision: number) {
  if (value === undefined) return; // Unclassified, already sealed retries remain valid.
  check(revision >= 25 && value && typeof value === 'object' && Object.keys(value).length === 2);
  check('key' in value && typeof value.key === 'string' && 'version' in value && typeof value.version === 'string');
  // knownEdition below checks both the template catalog and its owning profile.
  check(/^[1-9]\d{0,8}$/u.test(value.version) && value.key + '/' + value.version === edition);
}
function validateMailEvidence(database: DatabaseSync) {
  check(!database.prepare('SELECT 1 FROM hc_outbox WHERE classified=1 AND (api<>2 OR edition IS NULL)').get());
  check(!database.prepare(`SELECT 1 FROM hc_profile WHERE purpose NOT IN ('accounts','alerts','billing','operations')
    OR acceptedTotal<0 OR deliveredTotal<0 OR syntheticDrops<0 OR writeRetry<0 OR writeFailures<0
    OR lookupRetry<0 OR lookupFailures<0`).get());
  check(!database.prepare(`SELECT 1 FROM hc_event WHERE fingerprint IS NOT NULL
    AND (typeof(fingerprint)<>'text' OR length(fingerprint)<>64 OR fingerprint GLOB '*[^0-9a-f]*')`).get());
  check(!database.prepare(`SELECT 1 FROM hc_cursor WHERE length(digest)<>64 OR digest GLOB '*[^0-9a-f]*'
    OR typeof(seen)<>'integer' OR seen<0`).get());
  check(!database.prepare(`SELECT 1 FROM hc_proof p LEFT JOIN hc_outbox j ON j.id=p.job JOIN hc_feed f ON f.scope=p.scope
    WHERE j.id IS NULL OR j.scope<>p.scope OR j.api<>2 OR j.message IS NULL OR p.generation<>f.generation
    OR typeof(p.attempts)<>'integer' OR p.attempts<0 OR typeof(p.due) NOT IN ('integer','null')
    OR p.due<0 OR (p.state='cancelled' AND NOT p.cancellationRequested) OR (j.reason='review_closed' AND p.due IS NOT NULL)
    OR typeof(p.providerAcceptedAt) NOT IN ('integer','null') OR typeof(p.deliveredAt) NOT IN ('integer','null')
    OR p.state NOT IN ('scheduled','queued','retry_wait','dispatching','unknown','submitted','delayed',
      'delivered','bounced','complained','suppressed','failed','expired','cancelled')`).get());
}
function companion(name: string, schema: typeof ledgerSchema, inspect: (copy: DatabaseSync) => void) {
  const path = dir + '/' + name + '.sqlite';
  check(lstatSync(path).isFile());
  for (const suffix of ['-wal', '-shm', '-journal']) check(!lstatSync(path + suffix, { throwIfNoEntry: false }));
  const copy = new DatabaseSync(path, { readOnly: true });
  const expected = new Database(':memory:', schema, Date.now);
  try {
    copy.exec('PRAGMA trusted_schema=OFF');
    verifyMigrations(copy, schema, true);
    check(JSON.stringify(copy.prepare(releaseSchema).all()) === JSON.stringify(expected.all(releaseSchema)));
    check(
      copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
        !copy.prepare('PRAGMA foreign_key_check').get()
    );
    inspect(copy);
  } finally {
    expected.close();
    copy.close();
  }
}
function validateCustody(platform: DatabaseSync) {
  const anchor = platform.prepare('SELECT stamp,revision FROM continuity_anchor WHERE id=1').get();
  if (!anchor) {
    check(!config.operations && !platform.prepare('SELECT 1 FROM restricted_binding LIMIT 1').get());
    return;
  }
  check(config.operations);
  companion('continuity', ledgerSchema, (ledger) => {
    const row = ledger.prepare('SELECT nonce,revision FROM anchor WHERE id=1').get();
    check(row && anchor.stamp === key.hash('exit-ledger', String(row.nonce)) && anchor.revision === row.revision);
    const claim = ledger.prepare('SELECT 1 FROM consumed WHERE domain=? AND lineage=? AND started=?');
    for (const item of platform.prepare('SELECT domain,lineage,started FROM trial_history').iterate())
      check(claim.get(item.domain!, item.lineage!, item.started!));
    const retired = ledger.prepare('SELECT 1 FROM retirement WHERE domain=? AND digest=?');
    for (const item of platform.prepare('SELECT domain,digest FROM exit_receipt').iterate())
      check(retired.get(item.domain!, item.digest!));
    companion('restricted', privateSchema, (assets) => {
      check(assets.prepare('SELECT 1 FROM guard WHERE stamp=?').get(key.hash('restricted-store', 'v1')));
      const floor = ledger.prepare('SELECT * FROM private_floor').get();
      if (floor) {
        const item = assets.prepare('SELECT kind,ref FROM withdrawn WHERE rowid=?').get(floor.seq!);
        check(item && floor.stamp === withdrawalStamp(key, Number(floor.seq), String(item.kind), String(item.ref)));
      }
      const available = assets.prepare(
        "SELECT 1 FROM asset WHERE binding=? AND NOT EXISTS(SELECT 1 FROM withdrawn WHERE kind='binding' AND ref=asset.binding)"
      );
      for (const item of platform.prepare("SELECT id FROM restricted_binding WHERE state<>'held'").iterate())
        check(available.get(item.id!));
    });
  });
}
const file = 'platform.sqlite';
check(lstatSync(file).isFile());
for (const suffix of ['-wal', '-shm', '-journal']) check(!lstatSync(file + suffix, { throwIfNoEntry: false }));
const db = new DatabaseSync(file, { readOnly: true });
try {
  const revision = db.prepare('SELECT max(version) AS version FROM schema_migrations').get()?.version;
  const legacy = revision === 12;
  const older = legacy || revision === 13;
  check(typeof revision === 'number' && revision >= 12 && revision <= migrationsForRelease.length);
  const prefix = revision < migrationsForRelease.length;
  const migrations = prefix ? migrationsForRelease.slice(0, Number(revision)) : migrationsForRelease;
  verifyMigrations(db, migrations, true);
  const reference = prefix ? new Database(':memory:', migrations, Date.now) : key.db;
  try {
    check(JSON.stringify(db.prepare(releaseSchema).all()) === JSON.stringify(reference.all(releaseSchema)));
  } finally {
    if (prefix) reference.close();
  }
  check(!db.prepare(`SELECT 1 FROM events WHERE typeof(at)<>'integer' OR typeof(actor)<>'text'
    OR typeof(action)<>'text' OR action='' OR typeof(entity)<>'text' LIMIT 1`).get());
  if (revision >= 26) verifyAudit(db, config.secret);
  validateMembers(db);
  validateOwnership(db, config);
  if (revision >= 19) validateRequestStore(db);
  if (revision >= 15) validateCommerce(db);
  if (revision >= 16) {
    validateBook(db, revision === 16);
    validateCosts(db);
  }
  if (!older) {
    validateCustody(db);
    validateDecisions(db);
    validateSupport(db, config.secret);
    validateRestricted(db);
    validateMigration(db);
  }
  if (!legacy) {
    validateAccounts(db);
    validateAdmissions(db, config.secret);
    validateTeam(db);
    validateTerms(db);
  }
  validateDutyRoster(db, config);
  validateSources(db, config.secret, restorePolicy);
  validateIntake(db);
  validateEvaluation(db);
  validateCases(db);
  validateArchive(db);
  validateBrand(db);
  validateBridge(db);
  validateEditorial(db);
  validateCalendar(db);
  validateLocales(db);
  check(
    db.prepare('SELECT 1 FROM authority WHERE id=1 AND stamp=?').get(key.hash('store', config.profile ?? 'release'))
  );
  check(
    db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
      !db.prepare('PRAGMA foreign_key_check').get()
  );
  check(
    !db
      .prepare(
        "SELECT 1 FROM pages p LEFT JOIN platforms a ON p.domain=a.domain WHERE p.state='active' AND (a.owner IS NOT p.owner OR substr(p.host,-length(p.domain)-1)<>'.'||p.domain OR json_extract(p.settings,'$.host') IS NOT p.host OR json_extract(p.settings,'$.plan') IS NOT a.plan)"
      )
      .get()
  );
  if (legacy)
    check(
      !db
        .prepare(
          'SELECT 1 FROM platforms a LEFT JOIN trial_history t ON t.domain=a.domain LEFT JOIN grants g ON g.domain=a.domain WHERE a.until<>COALESCE(g.until,a.trialEnd) OR t.started IS NULL OR a.trialEnd<>t.started+1296000000'
        )
        .get()
    );
  if (legacy)
    check(
      !db
        .prepare(
          `SELECT 1 FROM grants g JOIN platforms a ON a.domain=g.domain LEFT JOIN promotions p ON g.promotion=p.id
         WHERE a.owner IS NOT g.principal OR a.until<>g.until OR p.id IS NULL OR p.kind NOT IN ('percent','days')
            OR g.at<p.starts OR g.at>=p.ends OR (p.plan IS NOT NULL AND p.plan<>a.plan)
            OR p.amount NOT BETWEEN 1 AND CASE p.kind WHEN 'days' THEN 365 ELSE 100 END
            OR g.until<>CASE p.kind WHEN 'days' THEN MAX(a.trialEnd,g.at)+p.amount*86400000 ELSE a.trialEnd END`
        )
        .get()
    );
  check(db.prepare('SELECT 1 FROM sender_control WHERE id=1 AND length(anchor)=64').get());
  for (const invalid of [
    `SELECT 1 FROM sender_control WHERE accounting NOT IN (0,1) OR cursor IS NULL OR cursor<0 OR anchor GLOB '*[^a-f0-9]*' OR
    length(witness)<>64 OR length(handoff)<>43 OR suppression_scope='' OR (accounting=1 AND paused IS NULL)`,
    `SELECT 1 FROM usage_entry u LEFT JOIN delivery_intent d ON d.id=u.intent WHERE
     u.intent IS NULL OR u.reserved<=0 OR u.period IS NOT strftime('%Y-%m',coalesce(u.accepted,u.reserved)/1000,'unixepoch')
     OR (u.accepted IS NULL)<>(u.receipt IS NULL) OR length(u.receipt)<>64 OR u.receipt GLOB '*[^a-f0-9]*'
     OR (d.id IS NULL AND (u.accepted IS NULL OR (NOT EXISTS(SELECT 1 FROM usage_archive a WHERE a.intent=u.intent AND a.at=u.accepted)
      AND NOT EXISTS(SELECT 1 FROM restored_usage a WHERE a.intent=u.intent AND length(a.evidence)=64))))`,
    `SELECT 1 FROM delivery_intent d WHERE (generation IS NOT NULL AND (json_type(eligibleKeys) IS NOT 'array' OR json_array_length(eligibleKeys) NOT BETWEEN 1 AND 50
    OR EXISTS(SELECT value FROM json_each(d.eligibleKeys) EXCEPT SELECT publicKey FROM service WHERE page=d.page)
    OR json_array_length(eligibleKeys)<>(SELECT count(DISTINCT value) FROM json_each(d.eligibleKeys))))
    OR channel<>'email' OR attempts<0 OR (attempts>0 AND reason IS NOT 'restore' AND (sender IS NULL OR target IS NULL))
    OR length(target)<>64 OR target GLOB '*[^0-9a-f]*' OR sender NOT LIKE '%/%/%@alerts.uptimefinch.com'`,
    `SELECT 1 FROM fanout f JOIN publication_event e USING(page,seq) WHERE e.notify<>1 OR cursor<0 OR turn<0 OR
    (finished IS NULL AND cursor>0 AND NOT EXISTS(SELECT 1 FROM enrollment m WHERE m.id=f.cursor AND m.page=f.page AND m.binding=e.binding))`,
    `SELECT 1 FROM publication_event e JOIN page_identity i USING(page) LEFT JOIN publication_receipt r USING(page,seq) LEFT JOIN publication_skip k USING(page,seq)
   WHERE (e.seq<=i.visible AND (r.seq IS NULL)=(k.seq IS NULL)) OR (k.seq IS NOT NULL AND (e.seq>i.visible OR k.reason<>'superseded'))`,
    `SELECT 1 FROM removal WHERE action NOT IN ('unsubscribe','one-click','deletion') OR at<=0 OR applied<=0
   OR (reviewed IS NULL)<>(reviewer IS NULL) OR (page IS NULL)<>(domain IS NULL)
   OR (page IS NOT NULL AND (length(page) NOT BETWEEN 1 AND 128 OR length(domain) NOT BETWEEN 3 AND 238 OR domain GLOB '*[^a-z0-9.-]*'))
   OR EXISTS(SELECT 1 FROM enrollment m WHERE m.generation=removal.generation AND m.page IS NOT removal.page)
   OR (evidence IS NOT NULL AND (purpose IS NOT 'backup-erasure' OR length(evidence)<>64 OR reviewed IS NULL))`,
    `SELECT 1 FROM sender_vote WHERE action IS NULL OR action NOT IN ('accounting','rotate','erased','adjust','abandon','resume') OR item IS NULL OR identity IS NULL
    OR NOT EXISTS(SELECT 1 FROM principals WHERE id=sender_vote.principal AND portal='admin') OR length(credential) IS NOT 64 OR at IS NULL OR at<=0`,
    `SELECT 1 FROM subscriber_limit WHERE length(bucket) IS NOT 64 OR bucket GLOB '*[^a-f0-9]*' OR at IS NULL OR at<=0`,
    `SELECT 1 FROM feedback_match WHERE length(digest) IS NOT 64 OR digest GLOB '*[^a-f0-9]*' OR at<=0`,
    `SELECT 1 FROM feedback f LEFT JOIN unmatched u USING(account,region,event) WHERE f.matched NOT IN (0,1) OR (f.matched=0)<>(u.event IS NOT NULL)`,
    `SELECT 1 FROM enrollment m LEFT JOIN destination d USING(generation) WHERE
     (m.withdrawn IS NULL AND (d.sealed IS NULL OR m.lookup IS NULL OR m.manage IS NULL OR NOT EXISTS(SELECT 1 FROM preference v WHERE v.generation=m.generation))) OR
     (m.withdrawn IS NOT NULL AND (d.sealed IS NOT NULL OR m.lookup IS NOT NULL OR m.manage IS NOT NULL))`,
    `SELECT 1 FROM preference v JOIN enrollment m USING(generation) JOIN page_identity i ON i.page=m.page
      WHERE v.boundary>i.visible OR EXISTS (SELECT value FROM json_each(v.choices,'$.keys') EXCEPT SELECT publicKey FROM service WHERE page=m.page)`,
    `SELECT 1 FROM delivery_intent j JOIN pages p ON p.id=j.page LEFT JOIN usage_entry u ON u.intent=j.id WHERE j.domain<>p.domain OR
     ((j.state IN ('submitting','uncertain','submitted','confirmed') OR j.accepted IS NOT NULL
       OR (j.state='abandoned' AND j.reason IS NOT 'adjusted')) AND u.intent IS NULL)
     OR (j.reason='adjusted' AND (j.state<>'abandoned' OR j.canceled IS NULL OR j.accepted IS NOT NULL OR u.intent IS NOT NULL))
     OR (u.intent IS NOT NULL AND (u.domain<>j.domain OR u.accepted IS NOT j.accepted))
     OR (j.state IN ('pending','held','leased') AND j.generation IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM enrollment m WHERE m.generation=j.generation AND m.page=j.page AND m.binding=j.binding AND m.withdrawn IS NULL))`,
    `SELECT 1 FROM pages p LEFT JOIN page_identity i ON p.id=i.page LEFT JOIN host_claim h ON h.binding=i.binding WHERE p.state='active' AND
      (h.host IS NOT p.host OR json_array_length(p.settings,'$.services')<>(SELECT count(*) FROM service s WHERE s.page=p.id AND retiredAt IS NULL)
      OR EXISTS (SELECT value FROM json_each(p.settings,'$.services') EXCEPT SELECT label FROM service WHERE page=p.id AND retiredAt IS NULL))`,
    `SELECT 1 FROM page_identity i WHERE visible<>coalesce((SELECT max(seq) FROM publication_receipt WHERE page=i.page),0)
      OR allocated<>(SELECT count(*) FROM publication_event WHERE page=i.page)
      OR allocated<>coalesce((SELECT max(seq) FROM publication_event WHERE page=i.page),0)`,
    `SELECT 1 FROM publication_receipt WHERE length(digest)<>64 OR digest GLOB '*[^0-9a-f]*'`,
    `SELECT 1 FROM notices n WHERE NOT EXISTS (SELECT 1 FROM publication_event e WHERE e.page=n.page AND e.eventId=n.id)`,
    `SELECT 1 FROM notices n WHERE NOT EXISTS (SELECT 1 FROM notice_scope s JOIN service a ON a.page=s.page AND a.publicKey=s.publicKey
      WHERE s.page=n.page AND s.notice=n.id AND a.retiredAt IS NULL AND a.label=n.service)`,
    `SELECT 1 FROM notice_scope s JOIN service a ON a.page=s.page AND a.publicKey=s.publicKey WHERE a.retiredAt IS NOT NULL`,
    `SELECT 1 FROM notice_scope s JOIN notices n ON n.page=s.page AND n.id=s.notice WHERE s.isState<>(n.kind<>'notice' AND NOT EXISTS(SELECT 1 FROM editorial_event t WHERE t.page=n.page AND t.notice=n.id))`,
    `SELECT 1 FROM notice_scope s WHERE NOT EXISTS (
      SELECT 1 FROM publication_event e, json_each(e.scope) j
      WHERE e.page=s.page AND e.eventId=s.notice AND j.value=s.publicKey)`,
    `SELECT 1 FROM publication_event e JOIN notices n ON n.id=e.eventId WHERE e.schemaVersion<>1 OR e.page<>n.page OR (e.kind<>n.kind AND NOT EXISTS(SELECT 1 FROM editorial_event t WHERE t.page=e.page AND t.seq=e.seq AND t.head=0)) OR
      NOT EXISTS(SELECT 1 FROM notices r WHERE r.page=e.page AND r.id=e.report) OR
      json_array_length(e.scope)=0 OR EXISTS (SELECT value FROM json_each(e.scope) EXCEPT SELECT publicKey FROM notice_scope WHERE page=e.page AND notice=e.eventId)
      OR (NOT EXISTS(SELECT 1 FROM editorial_event t WHERE t.page=e.page AND t.seq=e.seq) AND EXISTS (SELECT publicKey FROM notice_scope WHERE page=e.page AND notice=e.eventId EXCEPT SELECT value FROM json_each(e.scope)))`,
  ])
    check(!db.prepare(invalid).get());
  for (const row of db.prepare('SELECT * FROM unmatched').iterate()) {
    const tag = [row.account, row.region, row.event].join('/');
    const raw = key.open('quarantine/' + tag, String(row.body));
    const pairs = JSON.parse(raw);
    const event = Object.fromEntries(pairs);
    check(
      pairs.length === 10 &&
        Object.keys(event).length === 10 &&
        JSON.stringify(Object.entries(event).sort(compareEntries)) === raw &&
        event.account === row.account &&
        event.region === row.region &&
        event.event === row.event &&
        [event.event, event.attempt, event.intent, event.target, event.message].every(
          (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(v)
        ) &&
        Number.isSafeInteger(event.acceptedAt) &&
        Number.isSafeInteger(event.at) &&
        event.acceptedAt <= event.at &&
        ['accepted', 'delivered', 'hard', 'soft', 'complaint'].includes(event.kind)
    );
    check(
      db
        .prepare(
          'SELECT 1 FROM feedback WHERE account=? AND region=? AND event=? AND kind=? AND occurred=? AND matched=0'
        )
        .get(event.account, event.region, event.event, event.kind, event.at)
    );
  }
  for (const row of db
    .prepare(
      'SELECT d.sender,d.providerId,u.receipt FROM delivery_intent d JOIN usage_entry u ON u.intent=d.id WHERE d.accepted IS NOT NULL AND NOT EXISTS(SELECT 1 FROM restored_usage a WHERE a.intent=d.id)'
    )
    .iterate()) {
    check(row.providerId && row.receipt === sha256Hex(JSON.stringify([row.sender, row.providerId])));
  }
  for (const [scope, sql] of [
    ['challenge/', 'SELECT id,destination sealed,page,lookup FROM challenge'],
    [
      'destination/',
      'SELECT m.generation id,d.sealed,m.page,m.lookup FROM destination d JOIN enrollment m USING(generation)',
    ],
  ] as const)
    for (const row of db.prepare(sql).iterate()) {
      const address = key.open(scope + String(row.id), String(row.sealed));
      check(key.hash('address/' + String(row.page), address.toLowerCase()) === row.lookup);
    }
  if (revision >= 21) {
    check(
      !db
        .prepare(
          `SELECT 1 FROM hc_outbox WHERE (state='pending')<>(payload IS NOT NULL)
      OR (message IS NOT NULL AND payload IS NOT NULL) OR (lookup AND attempts=0)
      OR (uncertain AND firstTry IS NULL) OR expires<=created OR purpose NOT IN ('accounts','alerts','billing','operations')`
        )
        .get()
    );
    for (const row of db.prepare('SELECT * FROM hc_outbox WHERE authority IS NOT NULL OR payload IS NOT NULL').iterate()) {
      const auth = JSON.parse(key.open('hc-auth/' + row.id, String(row.authority)));
      check(auth.kind === row.purpose);
      if (row.payload) {
        const sealed = JSON.parse(key.open('hc-body/' + row.id, String(row.payload)));
        const data = JSON.parse(sealed.body);
        validateClassification(data.classification, row.edition, revision);
        if (revision >= 25) check(row.classified === Number(data.classification !== undefined));
        check(
          data.sender.profile === row.purpose &&
            data.reference === row.id &&
            Date.parse(data.expiresAt) === row.expires &&
            /^[\w-]{32}$/u.test(sealed.key)
        );
        if (revision === 21) {
          const { organization, project, application, environment } = data.sender;
          check(
            [organization, project, application, environment].join('/') === row.scope &&
              key.hash('hc-recipient', data.to.address) === row.recipient
          );
        } else
          check(
            row.api === 2 &&
              data.template === undefined &&
              data.unsubscribe === undefined &&
              data.to.length === 1 &&
              data.content.locale === row.locale &&
              key.hash('hc-recipient', data.to[0].address) === row.recipient &&
              key.hash('hc-key', sealed.key) === row.keyHash
          );
      }
    }
  }
  if (revision >= 22) {
    check(
      !db
        .prepare(
          `SELECT 1 FROM hc_outbox WHERE (api=1 AND (state NOT IN('stopped','review') OR payload IS NOT NULL OR authority IS NOT NULL)) OR
      (api=2 AND (state NOT IN ('pending','review','stopped','scheduled','queued','retry_wait','dispatching','unknown','submitted','delayed','delivered','bounced','complained','suppressed','failed','expired','cancelled')
      OR attempts<0 OR checks<0 OR epoch<0 OR revision<0 OR cancel NOT IN (0,1) OR uncertain NOT IN (0,1)
      OR (attempts=0)<>(firstTry IS NULL) OR (message IS NOT NULL AND (attempts=0 OR intentKey IS NOT NULL OR uncertain=1))
      OR (uncertain=1 AND intentKey IS NULL) OR length(keyHash)<>64 OR keyHash GLOB '*[^0-9a-f]*' OR keyHash IS NULL OR policyRevision IS NULL OR edition IS NULL OR locale IS NULL OR locale NOT IN('en-US','tr-TR')
      OR (state='pending' AND intentKey IS NULL) OR (submission IS NULL)<>(message IS NULL) OR (message IS NOT NULL AND (recipientRole IS NOT 'to'
      OR recipientIndex IS NOT 0 OR initial IS NULL OR admitted IS NULL OR selection IS NULL))))`
        )
        .get()
    );
    for (const row of db.prepare('SELECT DISTINCT purpose,edition FROM hc_outbox WHERE api=2').iterate())
      check(knownEdition(row.edition, row.purpose as Profile));
    if (revision >= 23)
      check(!db.prepare(`SELECT 1 FROM challenges WHERE digits=6 AND (connected<>1 OR register=1 OR ticket='recovery')
       OR connected=1 AND digits=8 AND register IS NOT 1 AND ticket IS NOT 'recovery'`).get());
    for (const row of db
      .prepare('SELECT id,keyHash,intentKey FROM hc_outbox WHERE intentKey IS NOT NULL')
      .iterate())
      check(key.hash('hc-key', key.open('hc-key/' + row.id, String(row.intentKey))) === row.keyHash);
  }
  if (revision >= 25) validateMailEvidence(db);
  check(!db.prepare('SELECT count(*) FROM events HAVING count(*)<>max(seq)-min(seq)+1').get());
  for (const [scope, sql] of [
    ['factor/', "SELECT id,factor AS sealed FROM principals WHERE portal='management'"],
    [
      'join/',
      "SELECT digest AS id,enrollment AS sealed FROM challenges WHERE enrollment IS NOT NULL AND enrollment<>'bound'",
    ],
    ['contact/', 'SELECT id,body AS sealed FROM contacts'],
    ['mail/', 'SELECT id,payload AS sealed FROM letters WHERE payload IS NOT NULL'],
  ] as const) {
    for (const row of db.prepare(sql).iterate()) {
      const value = key.open(scope + String(row.id), String(row.sealed));
      if (scope === 'factor/' || scope === 'join/') check(/^[A-Z2-7]{32}$/u.test(value));
      else check(JSON.parse(value));
    }
  }
} finally {
  db.close();
  key.db.close();
}
