import { auditSchema, auditLocation, beginAudit, installAudit, pruneAudit, verifyAudit, type AuditScope, type AuditTarget, type AuditOutcome } from './audit.ts';
import { expireTransfers } from './admissions/reservations.ts';
import { integritySchema, validateIdentifiers } from './commerce/integrity.ts';
import { paymentSchema } from './admissions/payment-schema.ts';
import { financeSchema, followupSchema } from './commerce/finance-schema.ts';
import { commercialSchema } from './commerce/schema.ts';
import { applyDisplay, zones } from './display-defaults.ts';
import { enterpriseSchema, validateEnterprise, staffDomain, type Enterprise } from './accounts/enterprise.ts';
import { accountSchema, type AccountSettings } from './accounts/schema.ts';
import { admissionSchema } from './admissions/schema.ts';
import { teamSchema } from './team/schema.ts';
import { monitoringRequestSchema } from './monitoring/request-schema.ts';
import { migrationSchema } from './migration/schema.ts';
import { withdrawBinding } from './restricted/storage.ts';
import { restrictedSchema } from './restricted/schema.ts';
import { agent as supportAgent, type Category } from './support/model.ts';
import { supportSchema, cleanupSupport } from './support/schema.ts';
import { portfolioSchema } from './operations/portfolio-schema.ts';
import { termSchema } from './operations/schema.ts';
import { preferredLanguage } from '../lib/language.ts';
import { localAllowed, sessionState } from './accounts/sessions.ts';
import { bridgeSchema } from './editorial/bridge-schema.ts';
import { retirementSchema } from './editorial/retirement-schema.ts';
import { calendarSchema } from './editorial/calendar-schema.ts';
import { engineSchema } from './editorial/engine-schema.ts';
import { brandSchema } from './branding/schema.ts';
import { localeRollbackSchema, localeSchema } from './branding/locale-schema.ts';
import { monitoringReviewSchema } from './monitoring/review-schema.ts';
import { readerReviewSchema } from './reader-data/review-schema.ts';
import { archiveSchema } from './reader-data/archive-schema.ts';
import type { MonitoringSettings } from './monitoring/types.ts';
import { sourceSchema } from './monitoring/sources-schema.ts';
import { intakeSchema } from './monitoring/intake-schema.ts';
import { evaluationSchema } from './monitoring/evaluate-schema.ts';
import { caseSchema } from './monitoring/cases-schema.ts';
import { continuity, subscriptions, type Sender } from './subscribers/schema.ts';
import { destinations, navigation } from './navigation.ts';
import { failure, current, effect } from './telemetry.ts';
import { auditLegacy, publicationSchema } from './identity.ts';
import { commercial } from './schema.ts';
import { networkKey } from '../web/network.ts';
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { Database, schemaObjectsSql, type Migration } from '../db/database.ts';
import { AppError } from '../lib/errors.ts';
import { decryptText, encryptText, hmacSha256Hex, masterSecret, randomToken, safeEqualText, sha256Hex } from '../lib/crypto.ts';
import { readForm } from '../web/http.ts';
import { PLANS, type Plan } from '../domain/plans.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { portalHead } from '../web/portal.ts';
import { mountPortalAssets } from '../web/portal-assets.ts';

import { mailSchema, restMailSchema, mailControlsSchema, mailRecoverySchema, mailEvidenceSchema } from './hodeconnect/schema.ts';
import { validateRoutes, type Routes } from './hodeconnect/catalog.ts';

export const origins = {
  site: 'https://uptimefinch.com',
  management: 'https://management.uptimefinch.com',
  admin: 'https://admin.uptimefinch.com',
};
export type Surface = keyof typeof origins;
export const duties = [
  'sales',
  'support',
  'integrations',
  'review',
  'promotions',
  'operations',
  'privacy',
  'suppression',
  'custody',
  'terms',
  'finance',
  'admin',
  'revokePromotions',
] as const;
export type Duty = (typeof duties)[number];
export function mailbox(address: string) {
  const [local, domain] = email(address).split('@');
  return local!.split('+')[0] + '@' + domain;
}
export interface Invitation {
  access: 'owner' | 'member';
  email: string;
  customer: string;
  platform: string;
  domain: string;
}
export interface Staff {
  identity?: string;
  certificate?: string;
  email: string;
  name: string;
  factor: string;
  roles: Duty[];
  monitorDomains?: string[];
  alertLocale?: 'en' | 'tr';
  financeDomains?: string[];
  supportDomains?: string[];
  reviewDomains?: string[];
  privacyDomains?: string[];
}
export function reviewDomains(store: Store, email: string) {
  const person = store.person(email);
  return person?.roles.includes('review') ? (person.reviewDomains ?? []) : [];
}
export function productionSettings(settings: Settings & { mailKey?: string }) {
  // A runtime override would diverge from the static website. Holds are build decisions.
  check(!Object.hasOwn(settings, 'applicationHolds'));
  const shared = settings.profile === 'shared-cx33';
  if (import.meta.packagedPortal) check(shared === !!import.meta.sharedCX33);
  if (settings.profile !== undefined) {
    check(shared && !process.env.UF_DISPOSABLE && settings.operations === true);
    check(Object.keys(settings).every((k) => ['profile', 'secret', 'staff', 'from', 'operations'].includes(k)));
  }
  if (settings.enterprise !== undefined) {
    check(settings.operations === true);
    validateEnterprise(settings.enterprise);
  }
  if (!shared && (settings.operations !== undefined || settings.accounts !== undefined))
    check(settings.operations === true && process.env.UF_DISPOSABLE === '1' && !settings.accounts);
  if (settings.retention !== undefined)
    check(
      process.env.UF_DISPOSABLE === '1' &&
        Array.isArray(settings.retention) &&
        settings.retention.length <= 500 &&
        settings.retention.every(
          (r) =>
            r &&
            typeof r.page === 'string' &&
            r.page.length > 0 &&
            r.page.length <= 128 &&
            Number.isSafeInteger(r.binding) &&
            r.binding > 0 &&
            r.days === 365 &&
            typeof r.revision === 'string' &&
            /^[a-z0-9_-]{1,64}$/u.test(r.revision)
        )
    );
  const { staff, mailKey, from, subscribers: s } = settings;
  if (settings.hodeConnect !== undefined) {
    check(!shared);
    validateRoutes(settings.hodeConnect, process.env.UF_DISPOSABLE === '1');
  }
  if (settings.monitoring !== undefined) {
    const m = settings.monitoring;
    check(m && !m.observer && !shared);
    if (m.mode === 'external') {
      check(m.rotateGrants === undefined || m.rotateGrants === true);
      check(!m.regions && !m.diagnostics && !process.env.UF_DISPOSABLE);
      check(Object.keys(m).every((k) => ['mode', 'targets', 'grants', 'bulletinHosts', 'publicDays', 'rotateGrants'].includes(k)));
    } else check(process.env.UF_DISPOSABLE === '1' && m.mode === undefined && m.rotateGrants === undefined);
  }
  if (s !== undefined) {
    check(
      process.env.UF_DISPOSABLE === '1' &&
        s?.mode === 'qualification' &&
        email(s.from) === s.from &&
        s.from.endsWith('@alerts.uptimefinch.com') &&
        [s.account, s.region].every((x) => typeof x === 'string' && /^[a-z0-9_-]{1,48}$/u.test(x)) &&
        [s.key, s.callback].every((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{43,128}$/u.test(x)) &&
        new Set([s.key, s.callback, mailKey, settings.secret]).size === 4 &&
        Number.isSafeInteger(s.rate) &&
        s.rate > 0 &&
        s.rate <= 10 &&
        Number.isSafeInteger(s.daily) &&
        s.daily > 0 &&
        s.daily <= 60000 &&
        Array.isArray(s.recipients) &&
        s.recipients.length > 0 &&
        s.recipients.length <= 100 &&
        new Set(s.recipients).size === s.recipients.length &&
        s.recipients.every((x) => typeof x === 'string' && /^[a-f0-9]{64}$/u.test(x)) &&
        (s.paused === undefined || typeof s.paused === 'boolean')
    );
  }
  check(
    (shared ||
      (!mailKey && settings.hodeConnect?.accounts && settings.hodeConnect.operations) ||
      (typeof mailKey === 'string' && /^re_[A-Za-z0-9_-]{20,200}$/u.test(mailKey))) &&
      from.endsWith('@uptimefinch.com')
  );
  check(
    staff.every((s) => /^[a-z0-9_-]{3,64}$/u.test(s.identity ?? '') && /^[a-f0-9]{64}$/u.test(s.certificate ?? '')) &&
      new Set(staff.map((s) => s.certificate)).size === staff.length &&
      new Set(staff.map((s) => s.identity)).size === staff.length &&
      staff.filter((x) => x.roles.includes('operations')).length >= (s ? 2 : 1) &&
      staff.filter((s) => s.roles.includes('review')).length >= 2
  );
}
export function device(c: Context, person: Staff) {
  return !person.certificate || safeEqualText(person.certificate, c.req.header('x-uf-client') ?? '');
}
export interface Settings {
  profile?: 'shared-cx33';
  hodeConnect?: Routes;
  transfer?: { beneficiary: string; bank: string; iban: string; swift: string };
  operations?: boolean;
  accounts?: AccountSettings;
  enterprise?: Enterprise[];
  secret: string;
  staff: readonly Staff[];
  from: string;
  retention?: { page: string; binding: number; revision: string; days: 365 }[];
  monitoring?: MonitoringSettings;
  subscribers?: Sender;
  hosts?: string[];
  customers?: Invitation[];
  prove?: (domain: string, host: string, proof: string) => Promise<boolean>;
}
export interface Actor {
  operations?: boolean;
  sessionId?: string;
  grantVersion?: number;
  assuredAt?: number;
  scope?: string;
  monitored?: boolean;
  enterpriseLinked?: boolean;
  investigations?: boolean;
  id: string;
  email: string;
  portal: Surface;
  csrf: string;
  issued: number;
  expires: number;
  plan: Plan | null;
  roles: Duty[];
}
export function check(value: unknown, status = 422): asserts value {
  if (!value) throw new AppError(status, status === 403 ? 'scope' : 'invalid', 'Request declined');
}
export function email(raw: string) {
  const value = raw.toLowerCase().trim();
  check(
    value.length <= 254 &&
      !value.includes('.@') &&
      !value.includes('..') &&
      /^[a-z0-9_+%-][a-z0-9._+%-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/u.test(
        value
      )
  );
  return value;
}
export function clean(raw: string, max = 120, min = 1) {
  const text = raw.trim().normalize('NFC');
  check(
    text.length >= min && text.length <= max && !/[\p{Cc}\p{Cf}\p{Cs}\uFFFD]/u.test(text.replaceAll(/\r?\n/gu, ''))
  );
  return text;
}
export function plan(raw: string): Plan {
  check(Object.hasOwn(PLANS, raw));
  return raw as Plan;
}
export const minute = 60000,
  day = 86400000;
const initial: Migration = {
  version: 1,
  name: 'finch-release',
  sql: `
CREATE TABLE principals(id TEXT PRIMARY KEY, portal TEXT NOT NULL,email TEXT NOT NULL,factor TEXT NOT NULL,counter INTEGER NOT NULL,UNIQUE(portal,email));
CREATE TABLE challenges(digest TEXT PRIMARY KEY,portal TEXT,email TEXT,plan TEXT,register INTEGER,ticket TEXT,proof TEXT,expires INTEGER,attempts INTEGER DEFAULT 0,enrollment TEXT);
CREATE INDEX challenge_expiry ON challenges(expires);
CREATE TABLE sessions(digest TEXT PRIMARY KEY,principal TEXT REFERENCES principals,csrf TEXT,issued INTEGER,expires INTEGER,plan TEXT);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE budget(bucket TEXT PRIMARY KEY,hits INTEGER,expires INTEGER);
CREATE INDEX budget_expiry ON budget(expires);
CREATE TABLE events(seq INTEGER PRIMARY KEY,actor TEXT,action TEXT,entity TEXT,at INTEGER);
CREATE INDEX event_history ON events(entity,seq);
CREATE TABLE letters(id TEXT PRIMARY KEY,kind TEXT,recipient TEXT,reference TEXT,payload TEXT,state TEXT DEFAULT 'queued',attempts INTEGER DEFAULT 0,due INTEGER,expires INTEGER);
CREATE INDEX letters_due ON letters(state,due);
CREATE INDEX letters_expiry ON letters(expires);
CREATE INDEX letters_ref ON letters(reference);
CREATE TABLE contacts(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,topic TEXT,role TEXT,plan TEXT,body TEXT,opened INTEGER,assignee TEXT,state TEXT,updated INTEGER,closed INTEGER,version INTEGER DEFAULT 1);
CREATE UNIQUE INDEX active_contact ON contacts(fingerprint) WHERE closed IS NULL;
CREATE INDEX contact_open ON contacts(opened DESC,id DESC,role,topic,assignee,state) WHERE closed IS NULL;
CREATE INDEX contact_closed ON contacts(opened DESC,id DESC,role,topic,assignee,state,closed) WHERE closed IS NOT NULL;
CREATE INDEX contact_retention ON contacts(closed) WHERE closed IS NOT NULL;
`,
};
export const migrationsForRelease = [
  initial,
  commercial,
  { version: 3, name: 'correlated-delivery', sql: 'ALTER TABLE letters ADD COLUMN trace TEXT;' },
  publicationSchema,
  subscriptions,
  continuity,
  { version: 7, name: 'scoped-monitoring', sql: sourceSchema + intakeSchema + evaluationSchema + caseSchema },
  {
    version: 8,
    name: 'public-history',
    sql:
      archiveSchema +
      `
    CREATE TABLE reader_generation(page TEXT NOT NULL, binding INTEGER NOT NULL, generation INTEGER NOT NULL CHECK(generation>0),
      PRIMARY KEY(page,binding), FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
  `,
  },
  { version: 9, name: 'monitoring-continuity', sql: monitoringReviewSchema + readerReviewSchema },
  { version: 10, name: 'page-appearance', sql: brandSchema + localeSchema },
  { version: 11, name: 'reviewed-publications', sql: bridgeSchema + engineSchema + calendarSchema },
  { version: 12, name: 'publication-recovery', sql: localeRollbackSchema + retirementSchema },
  { version: 13, name: 'customer-operations', sql: accountSchema + termSchema + admissionSchema + teamSchema },
  {
    version: 14,
    name: 'customer-lifecycle',
    sql: portfolioSchema + supportSchema + restrictedSchema + migrationSchema + enterpriseSchema,
  },
  { version: 15, name: 'commercial-agreements', sql: commercialSchema },
  { version: 16, name: 'commercial-statements', sql: financeSchema },
  { version: 17, name: 'commercial-followup', sql: followupSchema },
  { version: 18, name: 'commercial-integrity', sql: integritySchema },
  { version: 19, name: 'monitoring-requests', sql: monitoringRequestSchema },
  { version: 20, name: 'application-checkout', sql: paymentSchema },
  { version: 21, name: 'hodeconnect-outbox', sql: mailSchema },
  { version: 22, name: 'hodeconnect-rest-v2', sql: restMailSchema },
  { version: 23, name: 'mail-delivery-controls', sql: mailControlsSchema },
  { version: 24, name: 'mail-reconciliation', sql: mailRecoverySchema },
  { version: 25, name: 'mail-delivery-evidence', sql: mailEvidenceSchema },
  { version: 26, name: 'scoped-audit', sql: auditSchema },
];
export const schemaFingerprint = sha256Hex(JSON.stringify(migrationsForRelease));
function validateInvitations(invitations: readonly Invitation[], staff: readonly Staff[]) {
  check(Array.isArray(invitations) && invitations.length <= 1000);
  const owners = new Map<string, Invitation>();
  const accounts = new Set<string>();
  for (const row of invitations) {
    check(email(row.email) === row.email && !staff.some((s) => mailbox(s.email) === mailbox(row.email)));
    check([row.customer, row.platform].every((id) => typeof id === 'string' && /^[a-z0-9._-]{3,64}$/u.test(id)));
    check(typeof row.domain === 'string' && /^[a-z0-9.-]{3,238}$/u.test(row.domain));
    const key = row.domain + '/' + mailbox(row.email);
    check(!accounts.has(key));
    accounts.add(key);
    if (row.access === 'owner') {
      check(!owners.has(row.domain));
      owners.set(row.domain, row);
    } else check(row.access === 'member');
  }
  for (const row of invitations) {
    const owner = owners.get(row.domain);
    check(owner && owner.customer === row.customer && owner.platform === row.platform);
  }
}
export const releaseSchema = schemaObjectsSql;
export function checkSchema(db: Database, migrations: Migration[]) {
  const reference = new Database(':memory:', migrations, Date.now);
  try {
    check(JSON.stringify(db.all(releaseSchema)) === JSON.stringify(reference.all(releaseSchema)), 503);
  } finally {
    reference.close();
  }
}
function validateTransfer(config: Settings) {
  if (!config.transfer) return;
  const { beneficiary, bank, iban, swift } = config.transfer;
  check(config.operations && clean(beneficiary, 120) && clean(bank, 120));
  check(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(iban) && /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/u.test(swift));
}

export class Store {
  /** In-memory rehearsal only. Deliberately absent from serialized settings. */
  rehearsalHolds?: readonly Plan[];
  readonly db: Database;
  continuity?: import('./operations/continuity.ts').Continuity;
  invalidateProjection?: (host: string) => void;
  registry?: import('./subscribers/journal.ts').Journal;
  onHold = () => false;
  constructor(
    file: string,
    readonly config: Settings,
    readonly clock: () => number = Date.now,
    migrations: Migration[] = []
  ) {
    check(masterSecret(config.secret) && /^[A-Za-z0-9_-]{43,128}$/u.test(config.secret) && email(config.from) === config.from);
    validateTransfer(config);
    const staff = config.staff;
    check(
      staff.length > 0 &&
        staff.length <= 100 &&
        new Set(staff.map((s) => mailbox(s.email))).size === staff.length &&
        new Set(staff.map((s) => s.factor)).size === staff.length
    );
    for (const s of staff)
      check(
        email(s.email) === s.email &&
          clean(s.name, 80) &&
          (s.alertLocale === undefined || (['en','tr'].includes(s.alertLocale) && s.roles.includes('operations') && s.monitorDomains?.length)) &&
          /^[A-Z2-7]{32}$/u.test(s.factor) &&
          Array.isArray(s.roles) &&
          s.roles.length &&
          s.roles.every((r) => duties.includes(r)) &&
          (s.reviewDomains === undefined ||
            (Array.isArray(s.reviewDomains) &&
              s.reviewDomains.length <= 500 &&
              s.reviewDomains.every((x) => typeof x === 'string' && /^[a-z0-9.-]{3,238}$/u.test(x)))) &&
          (s.roles.includes('finance')
            ? Array.isArray(s.financeDomains) &&
              s.financeDomains.length > 0 &&
              s.financeDomains.length <= 500 &&
              new Set(s.financeDomains).size === s.financeDomains.length &&
              s.financeDomains.every(
                (x) =>
                  typeof x === 'string' &&
                  x.length <= 238 &&
                  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(x)
              )
            : s.financeDomains === undefined) &&
          (s.supportDomains === undefined ||
            (Array.isArray(s.supportDomains) &&
              s.supportDomains.length <= 500 &&
              s.supportDomains.every((x) => typeof x === 'string' && /^[a-z0-9.-]{3,238}$/u.test(x)))) &&
          (s.monitorDomains === undefined ||
            (Array.isArray(s.monitorDomains) &&
              s.monitorDomains.length <= 500 &&
              s.monitorDomains.every((x) => typeof x === 'string' && /^[a-z0-9.-]{3,238}$/u.test(x)))) &&
          (!s.roles.includes('privacy') ||
            (s.roles.includes('operations') &&
              Array.isArray(s.privacyDomains) &&
              s.privacyDomains.length &&
              s.privacyDomains.every((x) => typeof x === 'string' && /^[a-z0-9.-]{3,238}$/u.test(x))))
      );
    for (const role of ['sales', 'integrations', 'support'] as const) check(staff.some((s) => s.roles.includes(role)));
    validateInvitations(config.customers ?? [], staff);
    const stamp = this.hash('store', config.profile ?? 'release');
    const expected = [...migrationsForRelease, ...migrations];
    this.db = new Database(
      file,
      expected.map((entry) => entry.version === 26
        ? { ...entry, afterApply: (db: Database) => beginAudit(db.raw, config.secret) }
        : entry),
      clock,
      (db) => {
        check(!db.get("SELECT 1 FROM sqlite_schema WHERE name='recovery_hold'"), 503);
        const existing = db.all<{ version: number; name: string }>(
          'SELECT version,name FROM schema_migrations ORDER BY version'
        );
        check(
          existing.length > 0 &&
            existing.every((entry, index) => entry.version === index + 1 && entry.name === expected[index]?.name),
          503
        );
        checkSchema(db, expected.slice(0, existing.length));
        validateIdentifiers(db.raw, existing.length);
        if (existing.length >= 26) verifyAudit(db.raw, config.secret);
        if (existing.length >= 16)
          check(
            !db.get(`SELECT 1 FROM finance_entry WHERE NOT json_valid(totals) OR json_extract(totals,'$.state') IS NOT state
         OR json_extract(totals,'$.version') IS NOT version OR state NOT IN('pending','disputed','mismatch','ending','held','unpaid','refunded','credited','balanced','unconfirmed') LIMIT 1`),
            503
          );
        if (existing.length < 4) {
          const { ambiguous, unmatched } = auditLegacy(db);
          check(!ambiguous && !unmatched, 503);
        }
        check(db.get('SELECT 1 FROM authority WHERE id=1 AND stamp=?', [stamp]), 503);
      },
      (db) => {
        db.run('INSERT INTO authority VALUES(1,?)', [stamp]);
      }
    );
    this.db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=750; PRAGMA secure_delete=ON');
    // Local to the sole writable connection. Remove old authority before its
    // replacement commits, even if the async publisher is stopped. Recovery
    // builds a separate quarantined copy without these filesystem callbacks.
    this.db.raw.function('withdraw_projection', (host) => {
      check(typeof host === 'string', 503);
      // Files are outside SQLite. Requeue surviving claims only after the outer write rolls back.
      this.db.afterRollback(() => {
        this.db.run("UPDATE pages SET dirty=1,retry=0 WHERE host=? AND state='active'", [host]);
      });
      this.invalidateProjection?.(host);
      return 1;
    });
    this.db.raw.function('withdraw_private', (id) => {
      check(typeof id === 'string', 503);
      withdrawBinding(this, id);
      return 1;
    });
    this.db.raw.function(
      'support_assignment_id',
      { directOnly: true },
      (id, domain, category) =>
        supportAgent(this, { id: String(id), domain: String(domain), category: category as Category })?.id ?? null
    );
    this.db.raw.function('writer_ms', () => this.now);
    installAudit(this.db.raw, config.secret);
    this.db.exec(`
      CREATE TEMP TRIGGER event_immutable BEFORE UPDATE ON main.events BEGIN
        SELECT RAISE(ABORT,'Immutable event');
      END;
      CREATE TEMP TRIGGER event_retention BEFORE DELETE ON main.events
      WHEN OLD.seq>(SELECT floor FROM event_state) OR OLD.at IS NULL OR OLD.at>=writer_ms()-${400 * day} BEGIN
        SELECT RAISE(ABORT,'Retained event');
      END;
      CREATE TEMP TRIGGER private_hold BEFORE UPDATE OF state ON main.restricted_binding
      WHEN NEW.state='held' AND OLD.state<>'held' BEGIN
        SELECT withdraw_private(OLD.id);
        UPDATE restricted_grant SET revoked=writer_ms(),generation=generation+1 WHERE binding=OLD.id AND revoked IS NULL;
      END;
      CREATE TEMP TRIGGER support_clock BEFORE UPDATE OF status,generation ON main.account_state
      WHEN NEW.status<>OLD.status OR NEW.generation<>OLD.generation BEGIN
        UPDATE support_assignment SET ended=writer_ms() WHERE agent=OLD.principal AND ended IS NULL;
      END;
      CREATE TEMP TRIGGER support_archive_clock BEFORE UPDATE OF binding ON main.page_identity
      WHEN NEW.binding<>OLD.binding BEGIN
        UPDATE support_case SET archived=writer_ms() WHERE page=OLD.page AND binding=OLD.binding AND archived IS NULL;
      END;
      CREATE TEMP TRIGGER restrict_plan BEFORE UPDATE OF plan,until ON main.platforms
      WHEN NEW.plan<>OLD.plan OR NEW.until<OLD.until BEGIN
        SELECT withdraw_projection(host) FROM pages WHERE domain=OLD.domain AND state='active';
        UPDATE pages SET dirty=1,retry=0 WHERE domain=OLD.domain AND state='active';
      END;
      CREATE TEMP TRIGGER restrict_claim BEFORE UPDATE OF binding ON main.page_identity WHEN NEW.binding<>OLD.binding BEGIN
        SELECT withdraw_projection(host) FROM host_claim WHERE binding=OLD.binding;
      END;
      CREATE TEMP TRIGGER restrict_page BEFORE UPDATE OF state,verified ON main.pages
      WHEN OLD.state='active' AND (NEW.state<>'active' OR NEW.verified<OLD.verified) BEGIN
        SELECT withdraw_projection(OLD.host);
      END;
    `);
  }
  get now() {
    return this.clock();
  }
  hash(scope: string, value: string) {
    return hmacSha256Hex(this.config.secret, scope + '\0' + value);
  }
  seal(scope: string, value: string) {
    return encryptText(this.config.secret, scope, value);
  }
  open(scope: string, value: string) {
    return decryptText(this.config.secret, scope, value);
  }
  credential(person: Staff) {
    return this.hash('staff', JSON.stringify([person.identity, person.certificate, person.factor]));
  }
  person(address: string) {
    return this.config.staff.find((s) => s.email === address);
  }
  event(actor: string, action: string, entity: string, scope: AuditScope, target: AuditTarget = {}, outcome: AuditOutcome = 'recorded') {
    effect(action);
    const location = auditLocation(this.db, this.config.secret, entity, target);
    this.db.run('INSERT INTO events(actor,action,entity,at,scope,tenant,page,binding,outcome) VALUES(?,?,?,?,?,?,?,?,?)',
      [actor, action, entity, this.now, scope, ...location, outcome]);
  }
  limit(scope: string, value: string, max: number, period = 15 * minute) {
    const count = this.db.get<{ hits: number; expires: number }>(
      `INSERT INTO budget VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET
 hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING hits,expires`,
      [this.hash(scope, value), this.now + period, this.now, this.now]
    );
    if (!count || count.hits > max)
      throw new AppError(429, 'throttled', 'Too many attempts', {
        retryAfterSeconds: Math.max(1, Math.ceil(((count?.expires ?? this.now + period) - this.now) / 1000)),
      });
  }
  enqueue(
    kind: string,
    recipient: string,
    reference: string,
    subject: string,
    text: string,
    expires = this.now + 23 * 60 * minute
  ) {
    const id = randomToken(18);
    const payload = this.seal(
      'mail/' + id,
      JSON.stringify({ from: this.config.from, to: [email(recipient)], subject, text })
    );
    this.db.run('INSERT INTO letters(id,kind,trace,recipient,reference,payload,due,expires) VALUES(?,?,?,?,?,?,?,?)', [
      id,
      kind,
      current()?.id ?? null,
      this.hash('recipient', recipient),
      reference,
      payload,
      this.now,
      expires,
    ]);
  }
  expireCustomerData() {
    if (!this.config.operations) return;
    const { db, now } = this;
    db.transaction(() => {
      db.run(
        "UPDATE migration_batch SET state='expired' WHERE rowid IN (SELECT rowid FROM migration_batch WHERE state='staged' AND expires<=? LIMIT 200)",
        [now]
      );
      for (const name of ['restricted_session', 'restricted_request', 'restricted_export', 'account_challenge'])
        db.run('DELETE FROM ' + name + ' WHERE rowid IN (SELECT rowid FROM ' + name + ' WHERE expires<=? LIMIT 200)', [
          now,
        ]);
      db.run(
        "UPDATE restricted_binding SET state='held' WHERE rowid IN (SELECT rowid FROM restricted_binding WHERE state='pending' AND expires<=? LIMIT 50)",
        [now]
      );
      db.run(
        'DELETE FROM account_decision WHERE rowid IN (SELECT rowid FROM account_decision WHERE confirmedBy IS NULL AND requestedAt<=? LIMIT 200)',
        [now - 5 * minute]
      );
      db.run(
        'DELETE FROM admission_owner WHERE rowid IN (SELECT rowid FROM admission_owner WHERE expires<=? LIMIT 200)',
        [now]
      );
      for (const name of ['admission_command', 'admission_notice', 'restricted_receipt', 'migration_export'])
        db.run('DELETE FROM ' + name + ' WHERE rowid IN (SELECT rowid FROM ' + name + ' WHERE created<=? LIMIT 200)', [
          now - 90 * day,
        ]);
      db.run(
        `DELETE FROM team_receipt WHERE rowid IN (SELECT x.rowid FROM team_receipt x JOIN team_request r ON r.id=x.request
       WHERE x.at<=? AND NOT (r.state='accepted' AND ((r.purpose='remove' AND x.action='approve')
         OR (x.action='accept' AND x.actor=r.target))) LIMIT 200)`,
        [now - 90 * day]
      );
      // Accepted requests are durable authority for grants, removals and ownership.
      // Other requests may be pruned only after the last replay receipt expires.
      const stale = db.all<{ id: string }>(
        `SELECT id FROM team_request WHERE expires<=? AND state<>'accepted'
          AND id NOT IN (SELECT request FROM team_receipt)
          AND id NOT IN (SELECT request FROM team_grant)
          AND id NOT IN (SELECT request FROM team_transfer)
          LIMIT 200`,
        [now - 90 * day]
      );
      if (stale.length) {
        const ids = JSON.stringify(stale.map((row) => row.id));
        db.run('DELETE FROM team_vote WHERE request IN (SELECT value FROM json_each(?))', [ids]);
        db.run('DELETE FROM team_request WHERE id IN (SELECT value FROM json_each(?))', [ids]);
      }
    });
  }
  cleanup() {
    if (this.config.operations) {
      expireTransfers(this);
      cleanupSupport(this);
      this.expireCustomerData();
    }
    for (const table of ['sessions', 'budget', 'challenges'])
      this.db.run('DELETE FROM ' + table + ' WHERE expires<=?', [this.now]);
    this.db.run("UPDATE letters SET state='expired',payload=NULL WHERE expires<=? AND state='queued'", [this.now]);
    this.db.run('DELETE FROM letters WHERE expires<?', [this.now - 30 * day]);
    this.db.run('DELETE FROM publication_command WHERE at<?', [this.now - 90 * day]);
    this.db.run('DELETE FROM template_receipt WHERE at<?', [this.now - 90 * day]);
    this.db.run('DELETE FROM brand_receipt WHERE at<?', [this.now - 90 * day]);
    this.db.run('DELETE FROM locale_receipt WHERE at<?', [this.now - 90 * day]);
    this.db.run(
      'DELETE FROM promotion_hold WHERE rowid IN (SELECT rowid FROM promotion_hold WHERE expires<=? LIMIT 200)',
      [this.now]
    );
    this.db.run(
      'DELETE FROM admission_discount WHERE rowid IN (SELECT rowid FROM admission_discount WHERE expires<=? LIMIT 200)',
      [this.now]
    );
    pruneAudit(this.db, this.config.secret, this.now - 400 * day);
    this.db.run('DELETE FROM contacts WHERE closed<=?', [this.now - 90 * day]);
  }
}
export const cookie = '__Host-uf-session';
function checkedSession(store: Store, id: string, digest: string) {
  if (store.config.operations) {
    const session = sessionState(store, id, digest, true);
    check(session, 401);
    return session;
  }
  check(localAllowed(store, id) && !store.db.get('SELECT 1 FROM account_session WHERE digest=?', [digest]), 401);
  return undefined;
}

export function account(c: Context, store: Store, portal: Surface, form?: URLSearchParams): Actor {
  const digest = sha256Hex(getCookie(c, cookie) ?? '');
  const row = store.db.get<Omit<Actor, 'roles'> & { factor: string }>(
    `SELECT p.id,p.email,p.portal,p.factor,s.csrf,s.issued,s.expires,s.plan FROM principals p JOIN sessions s ON p.id=s.principal WHERE s.digest=? AND p.portal=? AND s.expires>?`,
    [digest, portal, store.now]
  );
  check(row, 401);
  const { factor, ...actor } = row;
  const person = portal === 'admin' ? store.person(row.email) : undefined;
  if (portal === 'admin') check(person && device(c, person) && safeEqualText(factor, store.credential(person)), 403);
  if (form) check(safeEqualText(row.csrf, field(form, 'csrf')), 403);
  const session = checkedSession(store, actor.id, digest);
  if (portal === 'management') applyDisplay(c, !!session);
  const scope =
    portal === 'management' && !session
      ? store.config.customers?.find((x) => x.access === 'owner' && x.email === actor.email)?.domain
      : undefined;
  const contract = scope
    ? store.db.get<{ plan: Plan }>('SELECT plan FROM platforms WHERE owner=? AND domain=?', [actor.id, scope])
    : undefined;
  return {
    ...actor,
    operations: store.config.operations,
    sessionId: session ? digest : undefined,
    grantVersion: session?.generation,
    assuredAt: session?.issued ?? actor.issued,
    plan: contract?.plan ?? actor.plan,
    scope,
    enterpriseLinked: portal === 'management' && !!session && !!staffDomain(store, actor.id),
    monitored:
      portal === 'management'
        ? !!scope || !!(session && store.db.get('SELECT 1 FROM platforms WHERE owner=? LIMIT 1', [actor.id]))
        : !!person?.monitorDomains?.length,
    investigations: !!store.config.monitoring && !!person?.monitorDomains?.length,
    roles: person?.roles ?? [],
  };
}
export const field = (f: URLSearchParams, key: string) => {
  check(f.getAll(key).length <= 1, 400);
  return f.get(key) ?? '';
};
export async function body(c: Context, limit = 16384) {
  check(
    !c.req.header('content-encoding') &&
      /^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/iu.test(c.req.header('content-type') ?? ''),
    415
  );
  return readForm(c, limit);
}
// Persisted command digests and feedback use UTF-16 code unit order. Keep
// the original comma-joined representation of entry pairs across upgrades.
export function compareText(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
export function compareEntries(a: readonly unknown[], b: readonly unknown[]) {
  return compareText(a.join(','), b.join(','));
}
export function ip(c: Context) {
  const address = c.req.header('x-real-ip') ?? '';
  return networkKey(address);
}
export const contentLanguage = (c: Context) => {
  const explicit = c.get('ufLoginLocale') ?? c.req.query('lang');
  if (explicit !== undefined) return explicit === 'tr' ? 'tr' : 'en';
  return preferredLanguage(c.req.header('accept-language'), ['en', 'tr'] as const, 'en');
};
function usingDisplayLanguage(c: Context) {
  return !c.get('ufLoginLocale') && c.req.query('lang') === undefined && c.get('displayLanguage');
}
export const lang = (c: Context) => usingDisplayLanguage(c) || contentLanguage(c);
export const t = (c: Context) => (en: string, tr: string) => (lang(c) === 'tr' ? tr : en);
export function url(c: Context, path: string) {
  // An implicit UI preference must not turn into an explicit draft language on the next request.
  if (usingDisplayLanguage(c)) return path;
  return path + (path.includes('?') ? '&' : '?') + 'lang=' + lang(c);
}
export function link(c: Context, path: string, text: string, primary = false) {
  return `<a ${primary && c.req.path === '/inbox' && path.startsWith('/inbox') ? 'aria-current="page" ' : ''}class="${primary ? 'button' : ''}" href="${esc(url(c, path))}">${esc(text)}</a>`;
}
export const hidden = (key: string, v: string | number) => `<input type="hidden" name="${key}" value="${esc(v)}">`;
export const form = (c: Context, path: string, content: string, user?: Actor) =>
  `<form method="post" action="${esc(url(c, path))}">${user ? hidden('csrf', user.csrf) : ''}${content}</form>`;
export const button = (text: string, action = '', secondary = false) =>
  `<button class="${secondary ? 'secondary' : ''}" name="action" value="${action}">${esc(text)}</button>`;
// A disabled first submitter prevents implicit Enter from confirming a destructive action.
export function confirmAction(c: Context, label: string, action: string, secondary = false) {
  return (
    '<button type="submit" disabled hidden></button><details><summary>' +
    esc(label) +
    '</summary>' +
    button(t(c)('Confirm · ', 'Onayla · ') + label, action, secondary) +
    '</details>'
  );
}
export const input = (key: string, label: string, value = '', attrs = 'required') =>
  `<label>${esc(label)}<input name="${key}" value="${esc(value)}" ${attrs}></label>`;
export function translateDraft(
  c: Context,
  user: Actor,
  endpoint: '/setup' | '/promotions',
  action: 'preview' | 'import' | 'translate',
  fields: URLSearchParams,
  keys: string[]
) {
  const tr = t(c);
  const values = keys
    .filter((key) => fields.has(key))
    .map((key) => hidden(key, field(fields, key)))
    .join('');
  return `<form method="post" action="${endpoint}?lang=${tr('tr', 'en')}">${hidden('csrf', user.csrf)}${values}${button(tr('Türkçe', 'English'), action, true)}</form>`;
}
function portalName(c: Context, surface: Surface) {
  const tr = t(c);
  if (surface === 'admin') return tr('Admin Portal', 'Platform Yönetimi');
  if (surface === 'management') return tr('Management Portal', 'Yönetim Paneli');
  return '';
}
const portalPages = {
  admin: [
    '/',
    '/help',
    '/signin',
    '/verify',
    '/account',
    '/recover',
    '/identity/complete',
    '/identity/retry',
    '/applications',
    '/team',
    '/portfolio',
    '/billing',
    '/support',
    '/migration',
    '/restricted',
    '/retirement',
    '/inbox',
    '/reviews',
    '/customers',
    '/promotions',
    '/diagnostics',
    '/sources',
    '/cases',
  ],
  management: [
    '/sso/start',
    '/',
    '/settings',
    '/signin',
    '/account',
    '/recover',
    '/identity/complete',
    '/identity/retry',
    '/applications',
    '/applications/workspace',
    '/team',
    '/portfolio',
    '/billing',
    '/support',
    '/migration',
    '/restricted',
    '/retirement',
    '/opening',
    '/signup',
    '/verify',
    '/setup',
    '/page',
    '/help',
    '/sources',
    '/languages',
    '/brand',
    '/updates',
    '/templates',
  ],
} as const;
function languageLink(c: Context, surface: Surface) {
  if (surface === 'site') return t(c)('/iletisim.html', '/contact.html');
  const alternate = t(c)('tr', 'en');
  const managed = c.get('managedPage');
  if (managed && c.req.path === '/manage') return '/page?id=' + encodeURIComponent(managed) + '&lang=' + alternate;
  if (c.req.path.startsWith('/account/')) return '/account?lang=' + alternate;
  if (c.req.method !== 'GET') {
    const target = ['/access', '/verify'].includes(c.req.path)
      ? '/verify'
      : (portalPages[surface].find((route) => route === c.req.path) ?? '/');
    return target + '?lang=' + alternate;
  }
  const path = portalPages[surface].find((route) => route === c.req.path) ?? '/';
  const params = new URL(c.req.url).searchParams;
  if (path.startsWith('/identity/') || path === '/sso/start' || path !== c.req.path) {
    const allowed =
      path === '/sso/start' ? ['domain', 'confirm'] : path.startsWith('/identity/') ? ['plan', 'resume'] : [];
    for (const key of Array.from(params.keys())) if (!allowed.includes(key)) params.delete(key);
  }
  if (path === '/settings') params.delete('result');
  params.set('lang', alternate);
  return path + '?' + params;
}
export function portalRoutes(c: Context, user: Actor) {
  return destinations(user, t(c), c.get('ufDiagnostics') === true);
}
function menuLink(c: Context, path: string) {
  const zone = c.req.query('zone');
  const target = zone && zones.includes(zone) ? path + '?zone=' + encodeURIComponent(zone) : path;
  return url(c, target);
}
function workspaceStyle(c: Context, surface: Surface, user?: Actor) {
  return (surface === 'management' && user?.operations && c.req.path === '/') ||
    surface === 'admin' ||
    [
      '/portfolio',
      '/settings',
      '/billing',
      '/support',
      '/applications',
      '/sources',
      '/restricted',
      '/migration',
      '/account',
    ].includes(c.req.path)
      ? '<link rel="stylesheet" href="/ui/management.css">'
      : '';
}
export function page(
  c: Context,
  surface: Surface,
  title: string,
  content: string,
  user?: Actor,
  entry = false,
  localeControl?: string
) {
  const tr = lang(c) === 'tr',
    translate = t(c);
  const name = portalName(c, surface);
  const alternate = languageLink(c, surface);
  const home = surface === 'site' ? translate('/', '/tr.html') : url(c, '/');
  const logout = user ? form(c, '/logout', button(translate('Sign out', 'Çıkış yap'), '', true), user) : '';
  const editing = c.req.path === '/setup' && (c.req.query('id') || c.get('editingPage'));
  const current = editing || ['/page', '/manage', '/redeem', '/brand', '/updates', '/templates', '/languages'].includes(c.req.path) ? 'workspace' : c.req.path;
  const nav = user ? navigation(portalRoutes(c, user), name, current, (path) => menuLink(c, path), translate('Menu', 'Menü')) : '';
  const locale =
    localeControl ??
    `<a lang="${tr ? 'en' : 'tr'}" hreflang="${tr ? 'en' : 'tr'}" href="${esc(alternate)}">${tr ? 'English' : 'Türkçe'}</a>`;
  const managementStyle = workspaceStyle(c, surface, user);
  const teamStyle = c.req.path === '/team' ? '<link rel="stylesheet" href="/ui/team.css">' : '';
  const applicationStyle = ['/applications','/applications/workspace','/opening'].includes(c.req.path)
    ? '<link rel="stylesheet" href="/ui/application.css">' : '';
  const head = `<!doctype html><html lang="${lang(c)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · UptimeFinch</title>${portalHead}<link rel="stylesheet" href="/ui/workspace.css">${applicationStyle}${teamStyle}${managementStyle}</head><body class="portal journey live ${surface}"><a class="skip" href="#main">${translate('Skip to content', 'İçeriğe geç')}</a><header><div class="portal-bar"><a class="signature" href="${esc(home)}"><picture><source media="(max-width:34rem)" srcset="/ui/symbol.svg"><img alt="UptimeFinch" src="/ui/logo.svg"></picture><span>${name}</span></a><nav class="utilities" aria-label="${translate('Account', 'Hesap')}">${locale}${logout}</nav></div></header>`;
  const main = `<h1>${esc(title)}</h1>${content}`;
  const policy = `<footer><span>UptimeFinch</span><small><a href="${origins.site}/${tr ? 'iletisim' : 'contact'}.html#privacy">${c.get('heldProfile') || import.meta.sharedCX33 ? translate('Privacy', 'Gizlilik') : translate('Pilot terms and privacy', 'Pilot koşulları ve gizlilik')}</a></small></footer>`;
  const contentHtml = entry ? `<div class="entry"><div>${main}</div></div>` : main;
  const mainContent = `<main id="main" tabindex="-1">${contentHtml}</main>`;
  return head + (nav ? `<div class="desk">${nav}${mainContent}</div>` : mainContent) + policy + '</body></html>';
}
function errorMessage(c: Context, code: number) {
  const tr = t(c);
  if (
    c.req.path === '/applications' &&
    [400, 413, 415].includes(code) &&
    c.req.header('content-type')?.startsWith('multipart/')
  )
    return tr(
      'Check the upload. Choose one UTF-8 JSON manifest of up to 65,536 bytes and preview it again. The saved draft is unchanged.',
      'Yüklemeyi kontrol edin. En fazla 65.536 baytlık tek bir UTF-8 JSON dosyası seçip yeniden önizleyin. Kayıtlı taslak değişmedi.'
    );
  switch (code) {
    case 404:
      return tr(
        'This record is unavailable. Return to the list and check your access.',
        'Bu kayda ulaşılamıyor. Listeye dönüp erişiminizi kontrol edin.'
      );
    case 429:
      return tr(
        'Too many requests. Please wait before trying again.',
        'Çok fazla istek. Lütfen bekleyip tekrar deneyin.'
      );
    case 409:
      return tr('This record has changed. Reload it to continue.', 'Kayıt değişti. Devam etmek için tekrar açın.');
    case 503:
      return tr(
        'Service unavailable. Check the saved result before retrying.',
        'Hizmete ulaşılamıyor. Tekrarlamadan önce sonucu kontrol edin.'
      );
    case 403:
      return tr(
        'You do not have permission for this action. Check your role and refresh the page.',
        'Bu işlem için yetkiniz yok. Rolünüzü kontrol edin ve sayfayı yenileyin.'
      );
    case 401:
      return tr('Sign in to continue.', 'Devam etmek için giriş yapın.');
    default:
      return tr('Check the fields and your access.', 'Alanları ve yetkinizi kontrol edin.');
  }
}
function returnPath(c: Context, surface: Surface, signIn: boolean) {
  if (surface === 'site') return t(c)('/contact.html', '/iletisim.html');
  if (!signIn) {
    if (c.req.path.startsWith('/account/')) return '/account';
    if (
      c.req.method === 'POST' &&
      ['/support', '/applications', '/restricted', '/team', '/migration', '/portfolio', '/account', '/settings'].includes(c.req.path)
    )
      return c.req.path;
    return '/';
  }
  const ticket = c.req.query('id') ?? '';
  const intent = c.req.query('plan') ?? '';
  if (surface === 'admin' && ['/inbox', '/verify'].includes(c.req.path) && /^[\w-]{24}$/u.test(ticket))
    return '/signin?ticket=' + ticket;
  if (surface === 'management' && c.req.queries('plan')?.length === 1 && Object.hasOwn(PLANS, intent))
    return '/signin?plan=' + intent;
  return '/signin';
}
export function apiErrorCode(code: number, fallback: AppError['code'] = 'invalid') {
  const codes = {
    401: 'auth',
    403: 'scope',
    404: 'missing',
    409: 'conflict',
    412: 'version',
    413: 'size',
    429: 'throttled',
    503: 'unavailable',
  } as const;
  return codes[code as keyof typeof codes] ?? fallback;
}
export function protect(app: Hono, surface: Surface, federation = false) {
  const host = new URL(origins[surface]).host;
  app.onError((e, c) => {
    failure(e);
    const code = e instanceof AppError ? e.status : 503;
    const tr = t(c);
    if (e instanceof AppError && code === 429) c.header('Retry-After', String(e.retryAfterSeconds ?? 60));
    if (surface === 'management' && c.req.path.startsWith('/v1/pages/'))
      return c.json(
        {
          error: apiErrorCode(code),
          reference: e instanceof AppError ? e.reference : 'ref-' + randomToken(12),
        },
        code as 403
      );
    const signIn = surface !== 'site' && code === 401;
    const trace = current();
    const reference = trace ? `<p><code>${trace.id}</code></p>` : '';
    const label = signIn ? tr('Sign in', 'Giriş yap') : tr('Return', 'Geri dön');
    return c.html(
      page(
        c,
        surface,
        tr('Action needs attention', 'İşlem tamamlanamadı'),
        `<p role="alert" tabindex="-1" autofocus>${errorMessage(c, code)}</p>${reference}` +
          link(c, returnPath(c, surface, signIn), label, true)
      ),
      code as 422
    );
  });
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'strict-origin');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" +
        (surface === 'management' && c.req.path === '/updates' ? "; connect-src 'self'" : '')
    );
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    check((c.req.header('host') ?? new URL(c.req.url).host) === host, 403);
    check(['GET', 'HEAD', 'POST'].includes(c.req.method), 405);
    // Only the signed, correlated enterprise POST accepts an external origin.
    const callback = federation && surface === 'management' && c.req.path === '/sso/acs';
    if (c.req.method === 'POST' && !callback) check(c.req.header('origin') === origins[surface], 403);
    await next();
  });
  mountPortalAssets(app);
}
