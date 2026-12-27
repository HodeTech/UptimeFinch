import { allocatedUses } from './reservations.ts';
import type { DatabaseSync } from 'node:sqlite';
import { hmacSha256Hex } from '../../lib/crypto.ts';
import { check, minute } from '../core.ts';
import { monthEnd } from './payment.ts';
import { normalize, settings } from './proposal.ts';

export function validateAdmissions(db: DatabaseSync, secret: string) {
  for (const sql of [
    `SELECT 1 FROM admission_application a LEFT JOIN admission_task t ON t.application=a.id AND t.version=a.version
 LEFT JOIN admission_workspace w ON w.application=a.id LEFT JOIN principals p ON p.id=a.owner
 WHERE p.portal IS NOT 'management' OR (a.state='ready')<>(w.id IS NOT NULL) OR (a.state='ready' AND t.state IS NOT 'ready')
 OR (a.state='submitted' AND coalesce(t.state,'') NOT IN ('queued','held','open'))
 OR (a.state='preparing' AND (coalesce(t.state,'') NOT IN ('held','preparing') OR t.reservation IS NULL))
 OR (t.state='preparing' AND a.state<>'preparing')`,
    `SELECT 1 FROM admission_placement m LEFT JOIN admission_task t USING(reservation)
     LEFT JOIN admission_application a ON a.id=t.application AND a.version=t.version
     WHERE a.id IS NULL OR t.state NOT IN ('preparing','held','ready') OR m.staged<t.approved`,
    `SELECT 1 FROM admission_task t JOIN admission_submission s USING(application,version)
 JOIN admission_application a ON a.id=s.application LEFT JOIN admission_workspace w ON w.application=a.id
 WHERE (a.version=t.version AND (s.digest<>a.digest OR s.candidate<>a.candidate OR s.terms<>a.terms OR s.accepted<>a.accepted))
 OR (a.version<>t.version AND t.state NOT IN ('closed','replaced')) OR (t.state='ready' AND w.id IS NULL)
 OR (t.state IN ('preparing','ready') AND (t.reviewer IS NULL OR t.approver IS NULL OR t.reviewer=t.approver OR t.reservation IS NULL
 OR t.approved IS NULL OR t.recommended IS NULL OR t.checked IS NULL OR t.expires IS NULL OR t.evidence IS NULL OR t.approved<t.recommended OR t.approved>=t.expires OR t.checked<t.submitted))`,
    `SELECT 1 FROM admission_workspace w JOIN admission_application a ON w.application=a.id JOIN platform_term x ON w.domain=x.domain
 JOIN admission_task t ON t.application=a.id AND t.version=a.version LEFT JOIN admission_placement m ON m.reservation=t.reservation
 WHERE m.receipt IS NOT w.receipt OR w.id<>a.id OR w.digest<>a.digest OR w.lineage<>t.lineage OR w.organization<>t.organization
 OR w.host<>a.host OR w.domain<>a.domain OR (w.proof<>a.proof)<>EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=w.domain) OR w.ready<>x.originT OR a.owner<>x.originalOwner
 OR m.staged<t.approved OR m.staged>w.ready OR w.ready>=t.expires OR w.ready>=t.approved+${5 * minute}`,
  ])
    check(!db.prepare(sql + ' LIMIT 1').get());
  const hash = (purpose: string, input: string) => hmacSha256Hex(secret, purpose + '\0' + input);
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='admission_order' AND type='table'").get())
    validateOrders(db, hash);
  for (const row of db.prepare("SELECT * FROM admission_application WHERE digest<>''").iterate()) {
    const d = normalize(String(row.id), JSON.parse(String(row.candidate)));
    check(JSON.stringify(d) === row.candidate && d.domain === row.domain && d.host === row.host && d.plan === row.plan);
    check(
      row.digest ===
        hash(
          'admission-candidate',
          JSON.stringify([row.id, row.owner, row.offer, row.terms, row.locale, row.candidate])
        )
    );
  }
  for (const m of db
    .prepare(
      `SELECT m.*,t.*,a.id,a.owner,a.digest,a.candidate,w.settings,w.manifest,p.pool FROM admission_placement m
 JOIN admission_task t USING(reservation) JOIN admission_application a ON t.application=a.id AND t.version=a.version
 LEFT JOIN admission_workspace w ON w.application=a.id LEFT JOIN platform_term p ON p.domain=w.domain`
    )
    .iterate()) {
    const d = JSON.parse(String(m.candidate));
    const body = JSON.stringify([
      m.reservation,
      m.id,
      m.owner,
      d.manifest.scope,
      m.version,
      m.digest,
      m.evidence,
      m.lineage,
      m.reviewer,
      m.approver,
      m.candidate,
    ]);
    check(body === m.payload && m.receipt === hash('private-placement', body));
    check(m.lineage === hash('trial-lineage', JSON.stringify([m.organization, m.product])));
    if (m.state === 'ready')
      check(
        m.pool === 'org/' + hash('organization', String(m.organization)) &&
          settings(d) === m.settings &&
          JSON.stringify(d.manifest) === m.manifest
      );
  }
}

function validateOrders(db: DatabaseSync, hash: (purpose: string, input: string) => string) {
  for (const sql of [
    `SELECT 1 FROM admission_submission x LEFT JOIN admission_legacy l USING(application,version)
     LEFT JOIN admission_order o ON o.application=x.application AND o.version<=x.version
     WHERE (l.application IS NULL)=(o.application IS NULL)
     OR (o.application IS NOT NULL AND (json_extract(x.candidate,'$.domain') IS NOT o.domain
       OR json_extract(x.candidate,'$.plan') IS NOT o.plan))`,
    `SELECT 1 FROM admission_order o JOIN admission_application a ON a.id=o.application
     JOIN admission_submission x ON x.application=o.application AND x.version=o.version
     LEFT JOIN promotions p ON p.id=o.promotion LEFT JOIN admission_period u ON u.application=o.application
     LEFT JOIN platforms b ON b.domain=u.domain
     WHERE a.owner<>o.owner OR a.domain IS NOT o.domain OR a.plan<>o.plan OR a.version<o.version
     OR o.created<>x.submitted OR (a.state='ready')<>(u.domain IS NOT NULL)
     OR u.domain<>o.domain OR b.plan<>o.plan OR b.trialEnd<>u.starts
     OR EXISTS(SELECT 1 FROM grants WHERE domain=u.domain)
     OR (o.promotion IS NOT NULL AND (p.kind IS NOT 'percent' OR p.amount<>o.percent OR p.plan<>o.plan
       OR p.starts>o.created OR p.ends<=o.created OR p.revoked<o.created
       OR p.recipient<>(SELECT email FROM principals WHERE id=o.owner)))`,
    `SELECT 1 FROM admission_task t JOIN admission_order o ON o.application=t.application AND t.version>=o.version
     LEFT JOIN admission_settlement s ON s.application=o.application
     WHERE (s.total IS NOT NULL AND (s.total<>o.total OR s.confirmed<o.created
       OR (SELECT portal FROM principals WHERE id=s.actor) IS NOT 'admin' OR t.claimed<s.confirmed))
     OR (o.total>0 AND s.application IS NULL AND (t.state NOT IN ('queued','replaced','held') OR t.reviewer IS NOT NULL))`,
    `SELECT 1 FROM ${allocatedUses} g JOIN promotions p ON p.id=g.promotion GROUP BY p.id
     HAVING count(*)>p.maxUses OR count(DISTINCT g.principal)>p.maxPeople`,
    `SELECT 1 FROM ${allocatedUses} g JOIN promotions p ON p.id=g.promotion GROUP BY p.id,g.principal HAVING count(*)>p.perPerson`,
    `SELECT 1 FROM admission_discount d JOIN admission_application a ON d.application=a.id
      JOIN promotions p ON d.promotion=p.id WHERE d.principal<>a.owner OR d.version<>a.version OR a.state<>'draft'
      OR p.kind<>'percent' OR d.expires>p.ends OR p.plan<>a.plan`,
  ])
    check(!db.prepare(sql + ' LIMIT 1').get());
  for (const row of db.prepare('SELECT * FROM admission_period').iterate())
    check(row.deadline === monthEnd(Number(row.starts)));
  for (const row of db
    .prepare('SELECT o.*,x.digest FROM admission_order o JOIN admission_submission x USING(application,version)')
    .iterate()) {
    const { seal, digest, ...fields } = row;
    check(seal === hash('admission-order', JSON.stringify([digest, ...Object.values(fields)])));
  }
  for (const row of db
    .prepare('SELECT s.*,o.seal AS original FROM admission_settlement s JOIN admission_order o USING(application)')
    .iterate()) {
    const { seal, original, ...fields } = row;
    check(seal === hash('admission-settlement', JSON.stringify([original, ...Object.values(fields)])));
  }
}
