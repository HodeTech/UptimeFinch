import { AppError } from '../lib/errors.ts';
import type { Database } from '../db/database.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { isContractId } from '../domain/contracts.ts';
import {
  parseOnboardingManifest,
  provisionOnboardingPage,
  type OnboardingManifest,
} from '../integrations/onboarding.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { PLAN_CATALOG, PLANS, type Plan } from '../services/commercial.ts';
import { isReservedServiceHost, unpublishedFixturePage, type Registry } from '../services/registry.ts';
import { address, ensure, type Identity, label, minute, ref } from './identity.ts';

export const trialMs = 360 * 60 * minute;
export interface Application {
  id: string;
  owner: string;
  version: number;
  state: 'draft' | 'submitted' | 'changes' | 'declined' | 'placing' | 'ready';
  plan: Plan;
  domain: string;
  host: string;
  locale: string;
  nominee: string;
  manifest: string;
  digest: string;
  submitted: number;
  reason: string;
  page: string | null;
  step: number;
}
interface Proof {
  id: string;
  version: number;
  party: string;
  lineage: string;
  expires: number;
  observer: string;
  checked: number;
}
export interface Term {
  id: string;
  party: string;
  lineage: string;
  start: number;
  deadline: number;
  version: number;
  hard_end: number;
}
export type Candidate = Pick<Application, 'domain' | 'host' | 'locale' | 'nominee' | 'manifest'>;
const fingerprint = (item: unknown) => sha256Hex(JSON.stringify(item));
export function localManifest(m: OnboardingManifest) {
  const id = m.scope.envId;
  ensure(/^env-f-[a-f0-9]{32}$/u.test(id));
  // Private rehearsal only. The bulletin binds exclusively to loopback or a Unix socket.
  const fallback = new URL('http://localhost:8900/');
  fallback.hostname = id + '-bulletin.localhost';
  return parseOnboardingManifest(
    JSON.stringify({
      ...m,
      scope: { ...m.scope, stage: 'local' },
      page: { ...m.page, hostname: id + '.localhost', fallbackUrl: fallback.href },
      components: m.components.map((c, i) =>
        c.source.kind === 'probe'
          ? { ...c, source: { ...c.source, url: `https://source-${i}-${id}.localhost/health` } }
          : c
      ),
    })
  );
}

export function service(
  key: string,
  en: string,
  tr: string,
  kind: string,
  url: string
): OnboardingManifest['components'][number] {
  return {
    key,
    labels: { en: label(en), tr: label(tr || en) },
    dependsOn: [],
    source: setupSource(kind, url, 's-' + key),
  };
}

const defaultProducers = Object.freeze({ a: 'runner-a', b: 'runner-b', exporter: 'aggregate' });
export function setupSource(
  kind: string,
  url: string,
  series: string,
  producers: Readonly<{ a: string; b: string; exporter: string }> = defaultProducers
): OnboardingManifest['components'][number]['source'] {
  ensure(['manual', 'traffic', 'probe'].includes(kind));
  const base = { series, targetRevision: 'v1' };
  if (kind === 'manual') return { kind };
  if (kind === 'probe') return { kind, ...base, url, producers: { a: producers.a, b: producers.b } };
  return { kind: 'traffic', ...base, region: 'all', producer: producers.exporter };
}

export class AddressConflict extends AppError {
  constructor() {
    super(409, 'conflict', 'Status address unavailable.');
  }
}

export function template(id: string, name: string): OnboardingManifest {
  return {
    version: '1.0',
    scope: { stage: 'staging', orgId: 'org-' + id, productId: 'product-' + id, envId: 'env-' + id },
    map: 'map-' + id,
    release: 'release-' + id,
    owners: {
      product: id,
      responder: 'responder-' + id,
      publisher: 'primary-' + id,
      backupPublisher: 'alternate-' + id,
      domain: 'dns-' + id,
      privacy: 'privacy-' + id,
    },
    page: {
      key: 'status',
      productName: name,
      titles: { en: name + ' status', tr: name + ' durumu' },
      environmentName: 'Staging',
      hostname: id + '.stage.example',
      fallbackUrl: 'https://' + id + '.bulletin.example/',
    },
    components: [service('main', name, name, 'manual', '')],
  };
}
function setupField(field: 'domain' | 'host' | 'nominee', read: () => string) {
  try {
    return read();
  } catch {
    throw new AppError(422, 'invalid', 'Invalid setup field.', { detail: { field } });
  }
}
function normalize(app: Application, data: Candidate) {
  const domain = setupField('domain', () => {
    const value = canonicalizeHostname(data.domain);
    ensure(value.endsWith('.test'));
    return value;
  });
  const host = setupField('host', () => {
    const value = canonicalizeHostname(data.host);
    ensure(value.endsWith('.' + domain));
    return value;
  });
  ensure(['en', 'tr'].includes(data.locale));
  const m = parseOnboardingManifest(data.manifest);
  const expected = parseOnboardingManifest(JSON.stringify(template(app.id, m.page.productName)));
  const fixed = (v: OnboardingManifest) => [
    v.scope,
    v.owners,
    v.map,
    v.release,
    v.page.key,
    v.page.environmentName,
    v.page.hostname,
    v.page.fallbackUrl,
  ];
  ensure(fingerprint(fixed(m)) === fingerprint(fixed(expected)));
  const plan = PLANS[app.plan];
  ensure(
    m.components.length <= plan.components &&
      m.components.filter((c) => c.source.kind === 'probe').length <= plan.checks &&
      m.components.filter((c) => c.source.kind === 'traffic').length <= plan.series
  );
  for (const { source } of m.components)
    if (source.kind === 'probe') {
      const url = new URL(source.url);
      ensure(url.hostname === domain && url.pathname === '/health' && source.url === 'https://' + domain + '/health');
    }
  const candidate = {
    domain,
    host,
    locale: data.locale,
    nominee: data.nominee ? setupField('nominee', () => address(data.nominee)) : '',
    manifest: JSON.stringify(m),
  };
  ensure(Buffer.byteLength(candidate.manifest) <= 65536);
  localManifest(m);
  return { ...candidate, digest: fingerprint([app.id, app.plan, PLAN_CATALOG, candidate]) };
}
export function setupLedger(db: Database, ledger: Database) {
  ledger.exec(`CREATE TABLE IF NOT EXISTS anchors(domain TEXT PRIMARY KEY, lineage TEXT);
    CREATE TABLE IF NOT EXISTS consumed(lineage TEXT PRIMARY KEY, id TEXT UNIQUE, party TEXT, digest TEXT, started INTEGER);
    CREATE TABLE IF NOT EXISTS custody(id TEXT PRIMARY KEY);`);
  db.exec('CREATE TABLE IF NOT EXISTS custody(id TEXT PRIMARY KEY)');
  db.run('ATTACH DATABASE ? AS custody_store', [ledger.path]);
  db.transaction(() => {
    const stamps = db.all<{ id: string }>('SELECT id FROM main.custody');
    const seals = db.all<{ id: string }>('SELECT id FROM custody_store.custody');
    ensure(stamps.length <= 1 && seals.length <= 1, 503);
    const stamp = stamps[0], seal = seals[0];
    if (stamp && seal) return ensure(stamp.id === seal.id, 503);
    // Only a never-used registry can resume an interrupted first pairing.
    ensure(!db.get("SELECT 1 FROM main.sqlite_master WHERE name='applications'") &&
      !db.get('SELECT 1 FROM custody_store.anchors UNION ALL SELECT 1 FROM custody_store.consumed LIMIT 1'), 503);
    const id = stamp?.id ?? seal?.id ?? ref();
    if (!stamp) db.run('INSERT INTO main.custody VALUES(?)', [id]);
    if (!seal) db.run('INSERT INTO custody_store.custody VALUES(?)', [id]);
  });
}

export class Applications {
  readonly db: Database;
  retired?: (id: string) => boolean;
  existingAgreement?: (party: string) => boolean;
  currentOffer?: (id: string) => Plan;
  // A paid or sponsored addition must inherit a live, compatible agreement.
  extension?: (party: string, plan: Plan) => { id: string; source: string; until: number } | undefined;
  inherit?: (id: string, from: string) => void;
  constructor(
    readonly accounts: Identity,
    readonly registry: Registry,
    readonly history: Database
  ) {
    this.db = accounts.db;
    setupLedger(this.db, history);
    this.db.exec(`CREATE TABLE IF NOT EXISTS applications(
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
      CREATE TABLE IF NOT EXISTS memberships(id TEXT,subject TEXT,role TEXT,PRIMARY KEY(id,subject,role));`);
    if (!this.db.get("SELECT 1 FROM pragma_table_info('applications') WHERE name='touched'"))
      this.db.exec('ALTER TABLE applications ADD COLUMN touched INTEGER');
    this.db.run('UPDATE applications SET touched=? WHERE touched IS NULL', [this.now]);
    this.reconcile();
  }
  // A restored registry and custody store must agree in both directions.
  reconcile() {
    // A partially restored registry can lose both the reservation and its independent
    // receipt. An inner join alone would silently discard the surviving term.
    ensure(
      !this.db.get(`SELECT 1 FROM terms t
      LEFT JOIN reservations r ON r.id=t.id
      LEFT JOIN applications a ON a.id=t.id
      WHERE r.id IS NULL OR a.id IS NULL OR a.state IS NOT 'ready'
        OR r.lineage IS NOT t.lineage OR r.party IS NOT t.party
        OR NOT EXISTS (SELECT 1 FROM memberships m WHERE m.id=a.id AND m.subject=a.owner AND m.role='owner')
        OR EXISTS (SELECT 1 FROM memberships m WHERE m.id=a.id AND m.subject IS NOT a.owner AND m.role='owner')
        OR r.version IS NOT a.version OR r.digest IS NOT a.digest
      UNION ALL SELECT 1 FROM reservations r LEFT JOIN applications a ON a.id=r.id
        WHERE NOT EXISTS (SELECT 1 FROM domain_history h WHERE h.domain=a.domain AND h.lineage=r.lineage)
      UNION ALL SELECT 1 FROM applications a LEFT JOIN terms t ON t.id=a.id
        WHERE a.state='ready' AND t.id IS NULL LIMIT 1`),
      503
    );
    for (const [local, external] of [
      ['SELECT domain,lineage FROM domain_history', 'SELECT domain,lineage FROM custody_store.anchors'],
      [
        'SELECT t.lineage,t.id,t.party,r.digest,t.start FROM terms t JOIN reservations r USING(id)',
        'SELECT lineage,id,party,digest,started FROM custody_store.consumed',
      ],
    ] as const) {
      ensure(
        !this.db.get(local + ' EXCEPT ' + external + ' LIMIT 1') &&
          !this.db.get(external + ' EXCEPT ' + local + ' LIMIT 1'),
        503
      );
    }
  }
  reserved(id: string) {
    return !!this.db.get('SELECT 1 FROM local_provisioning WHERE request_id=?', [id]);
  }
  reopen(id: string, version: number, actor: string) {
    this.db.transaction(() => {
      const a = this.get(id, undefined, version);
      ensure(a.state === 'placing', 409);
      // A staged page remains bound to its approved revision and lineage during re-review.
      if (!this.reserved(id)) this.db.run('DELETE FROM reservations WHERE id=?', [id]);
      this.db.run("UPDATE applications SET state='submitted' WHERE id=?", [id]);
      this.accounts.event(actor, 'approval.reopened', id);
    });
  }
  get now() {
    return this.accounts.now;
  }
  get(id: string, owner?: string, version?: number) {
    const row = this.db.get<Application>('SELECT * FROM applications WHERE id=?', [id]);
    ensure(row && (!owner || row.owner === owner), 403);
    ensure(version === undefined || row.version === version, 409);
    return row;
  }
  create(owner: string, requested?: Plan) {
    const user = this.accounts.account(owner);
    ensure(user.verified && user.factor && user.catalog === PLAN_CATALOG, 403);
    return this.db.transaction(() => {
      const current = this.db.get<{ id: string }>(
        "SELECT id FROM applications WHERE owner=? AND state NOT IN ('ready','declined')",
        [owner]
      );
      if (current) return current.id;
      const id = ref();
      this.db.run('INSERT INTO applications(id,owner,plan,manifest,touched) VALUES(?,?,?,?,?)', [
        id,
        owner,
        requested ?? user.plan,
        JSON.stringify(template(id, user.company)),
        this.now,
      ]);
      return id;
    });
  }
  validate(app: Application, data: Candidate) {
    let result;
    try {
      result = normalize(app, data);
    } catch (error) {
      if (error instanceof AppError && error.detail?.field) throw error;
      const field =
        error instanceof Error
          ? /^(?:scope|page|owners|components|version|manifest)[a-z0-9.[\]]{0,65}(?=:)/iu.exec(error.message)?.[0]
          : undefined;
      const limit = PLANS[app.plan];
      throw new AppError(422, 'invalid', (field ?? 'manifest') + ': invalid settings', {
        detail: {
          id: app.id,
          field: field ?? 'manifest',
          components: limit.components,
          checks: limit.checks,
          series: limit.series,
        },
      });
    }
    if (result.nominee === this.accounts.account(app.owner).email)
      throw new AppError(422, 'invalid', 'Invalid second administrator.', { detail: { field: 'nominee' } });
    if (
      isReservedServiceHost(this.registry.stores, result.host) ||
      this.db.get(
        `SELECT 1 FROM applications WHERE id<>? AND host=? AND state IN ('submitted','placing','ready')
        UNION ALL SELECT 1 FROM host_bindings WHERE hostname=? LIMIT 1`,
        [app.id, result.host, result.host]
      )
    )
      throw new AddressConflict();
    return result;
  }
  save(owner: string, id: string, version: number, data: Candidate, step: number) {
    this.db.transaction(() => {
      const a = this.get(id, owner, version);
      ensure(a.state === 'draft' && Number.isInteger(step) && step >= 1 && step <= 4, 409);
      const d = this.validate(a, data);
      this.db.run(
        `UPDATE applications SET domain=?,host=?,locale=?,nominee=?,manifest=?,digest=?,version=version+1,step=?,touched=? WHERE id=?`,
        [d.domain, d.host, d.locale, d.nominee, d.manifest, d.digest, step, this.now, id]
      );
    });
  }
  edit(owner: string, id: string, version: number) {
    this.db.transaction(() => {
      const a = this.get(id, owner, version);
      ensure(['submitted', 'changes'].includes(a.state) && !this.reserved(id), 409);
      this.db.run("UPDATE applications SET state='draft',version=version+1,step=1,touched=? WHERE id=?", [this.now, id]);
      this.db.run('UPDATE submissions SET ack=NULL WHERE id=? AND version=?', [id, version]);
      this.accounts.event(owner, 'application.edit', id);
    });
  }
  submit(owner: string, id: string, version: number, digest: string) {
    this.db.transaction(() => {
      const a = this.get(id, owner, version);
      ensure(digest === a.digest && this.validate(a, a).digest === digest, 409);
      if (a.state === 'submitted') return;
      ensure(a.state === 'draft' && a.step === 4, 409);
      this.db.run("UPDATE applications SET state='submitted',submitted=?,touched=?,reason='' WHERE id=?", [this.now, this.now, id]);
      this.db.run('INSERT INTO application_versions VALUES(?,?,?,?,?,?,?,?)', [
        id,
        version,
        a.domain,
        a.host,
        a.locale,
        a.nominee ? fingerprint(a.nominee) : '',
        a.plan,
        PLAN_CATALOG,
      ]);
      this.db.run('INSERT INTO submissions VALUES(?,?,?,?,?,NULL)', [id, version, digest, a.manifest, this.now]);
      this.accounts.notify(id + ':' + version, owner, 'submitted');
      this.accounts.event(owner, 'application.submit', id);
    });
  }
  // Offline fixture custodian supplies reviewed identity and observer evidence. Never called by an applicant.
  attest(
    id: string,
    version: number,
    domain: string,
    party: string,
    lineage: string,
    observer: 'pass' | 'failed' | 'pending'
  ) {
    this.db.transaction(() => {
      const a = this.get(id, undefined, version);
      ensure(a.domain === domain && a.state === 'submitted' && isContractId(party) && isContractId(lineage));
      this.reconcile();
      ensure(!this.db.get('SELECT 1 FROM reservations WHERE id=? AND (party<>? OR lineage<>?)', [id, party, lineage]), 409);
      this.db.run('INSERT OR IGNORE INTO custody_store.anchors VALUES(?,?)', [domain, lineage]);
      this.db.run('INSERT OR IGNORE INTO domain_history VALUES(?,?)', [domain, lineage]);
      ensure(this.db.get('SELECT 1 FROM custody_store.anchors WHERE domain=? AND lineage=?', [domain, lineage]), 409);
      this.db.run('INSERT OR REPLACE INTO proofs VALUES(?,?,?,?,?,?,?)', [
        id,
        version,
        party,
        lineage,
        this.now + 1440 * minute,
        observer,
        this.now,
      ]);
      this.accounts.event('fixture-custodian', 'proof.recorded', id);
    });
  }
  evidence(a: Application) {
    this.reconcile();
    const p = this.db.get<Proof>('SELECT * FROM proofs WHERE id=? AND version=?', [a.id, a.version]);
    if (
      !p ||
      p.expires <= this.now ||
      !this.history.get('SELECT 1 FROM anchors WHERE domain=? AND lineage=?', [a.domain, p.lineage])
    )
      return;
    const m = parseOnboardingManifest(a.manifest);
    if (
      m.components.some((c) => c.source.kind !== 'manual') &&
      (p.observer !== 'pass' || p.checked + 10 * minute <= this.now)
    )
      return;
    if (this.db.get('SELECT 1 FROM reservations WHERE lineage=? AND id<>?', [p.lineage, a.id])) return;
    if (this.history.get('SELECT 1 FROM consumed WHERE lineage=? AND id<>?', [p.lineage, a.id])) return;
    const extension = this.extension?.(p.party, a.plan);
    if (this.existingAgreement?.(p.party) && !extension) return;
    const others = this.db
      .all<{ id: string; plan: Plan; manifest: string; owner: string }>(
        `SELECT a.id,a.plan,a.manifest,a.owner FROM reservations r
      JOIN applications a ON a.id=r.id WHERE r.party=? AND a.id<>?`,
        [p.party, a.id]
      )
      .filter((row) => !this.retired?.(row.id));
    const cap = PLANS[a.plan];
    if (
      others.length >= cap.pages ||
      others.some((o) => (this.currentOffer?.(o.id) ?? o.plan) !== a.plan || o.owner !== a.owner)
    )
      return;
    const services = [m, ...others.map((o) => parseOnboardingManifest(o.manifest))].flatMap((o) => o.components);
    if (
      services.filter((c) => c.source.kind === 'probe').length > cap.checks ||
      services.filter((c) => c.source.kind === 'traffic').length > cap.series
    )
      return;
    return fingerprint([p, a.digest, a.owner, extension]);
  }
  respond(id: string, version: number, actor: string, state: 'changes' | 'declined', reason: string) {
    this.db.transaction(() => {
      const a = this.get(id, undefined, version);
      ensure(a.state === 'submitted' && !this.reserved(id), 409);
      this.db.run('UPDATE applications SET state=?,reason=?,touched=? WHERE id=?', [state, label(reason, 500), this.now, id]);
      this.accounts.notify(id + ':' + version + state, a.owner, state);
      this.db.run('UPDATE submissions SET ack=NULL WHERE id=? AND version=?', [id, version]);
      this.accounts.event(actor, state, id);
    });
  }
  approve(id: string, version: number, digest: string, proof: string, reviewer: string, approver: string) {
    this.db.transaction(() => {
      const a = this.get(id, undefined, version);
      ensure(
        a.state === 'submitted' &&
          reviewer !== approver &&
          reviewer &&
          approver &&
          proof &&
          proof === this.evidence(a) &&
          a.digest === digest &&
          this.validate(a, a).digest === digest,
        409
      );
      const p = this.db.get<Proof>('SELECT * FROM proofs WHERE id=?', [id])!;
      ensure(!this.db.get('SELECT 1 FROM reservations WHERE lineage=? AND id<>?', [p.lineage, id]), 409);
      this.db.run('INSERT OR REPLACE INTO approvals VALUES(?,?)', [id, proof]);
      ensure(this.db.run(`INSERT INTO reservations VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET reviewer=excluded.reviewer,approver=excluded.approver,at=excluded.at
        WHERE party=excluded.party AND lineage=excluded.lineage AND version=excluded.version AND digest=excluded.digest`, [
        id,
        p.party,
        p.lineage,
        version,
        digest,
        reviewer,
        approver,
        this.now,
      ]).changes, 409);
      this.db.run("UPDATE applications SET state='placing' WHERE id=?", [id]);
      this.accounts.event(approver, 'placement.approved', id);
    });
  }
  private placementProof(a: Application, party: string, lineage: string, actor: string) {
    const proof = this.evidence(a);
    ensure(
      proof &&
        this.accounts.account(a.owner).factor &&
        this.db.get(
          `SELECT 1 FROM reservations r JOIN approvals p USING(id)
        WHERE r.id=? AND r.party=? AND r.lineage=? AND r.version=? AND r.digest=?
          AND r.approver=? AND r.reviewer<>r.approver AND p.proof=? AND r.at>?
          AND EXISTS(SELECT 1 FROM proofs f WHERE f.id=r.id AND f.party=r.party AND f.lineage=r.lineage)`,
          [a.id, party, lineage, a.version, a.digest, actor, proof, this.now - 15 * minute]
        ),
      409
    );
  }
  place(id: string, actor: string) {
    const a = this.get(id);
    if (a.state === 'ready') {
      this.reconcile();
      return;
    }
    ensure(a.state === 'placing' && this.validate(a, a).digest === a.digest, 409);
    const r = this.db.get<Proof & { digest: string; approver: string; at: number }>(
      'SELECT * FROM reservations WHERE id=?',
      [id]
    );
    ensure(r?.version === a.version && r.digest === a.digest, 409);
    this.placementProof(a, r.party, r.lineage, actor);
    const m = localManifest(parseOnboardingManifest(a.manifest));
    const { scope } = provisionOnboardingPage(this.registry, id, m);
    ensure(unpublishedFixturePage(this.registry.stores, scope.envId) === scope.pageId, 503);
    this.db.transaction(() => {
      const current = this.get(id);
      if (current.state === 'ready') return;
      ensure(current.state === 'placing' && current.digest === a.digest && this.accounts.account(a.owner).factor, 409);
      this.placementProof(current, r.party, r.lineage, actor);
      const extension = this.extension?.(r.party, current.plan);
      ensure(!this.existingAgreement?.(r.party) || extension, 409);
      // The immutable lineage receipt carries forward the original claim window.
      const prior = extension && this.term(extension.id);
      const at = prior?.start ?? this.now;
      this.db.run('INSERT INTO custody_store.consumed VALUES(?,?,?,?,?)', [r.lineage, id, r.party, a.digest, at]);
      this.db.run('INSERT INTO terms VALUES(?,?,?,?,?,?,1)', [
        id, r.party, r.lineage, at, prior?.deadline ?? at + trialMs, at + trialMs,
      ]);
      if (extension) {
        ensure(this.inherit, 409);
        this.inherit(id, extension.id);
      }
      this.db.run("INSERT INTO memberships VALUES(?,?,'owner')", [id, a.owner]);
      this.db.run("UPDATE applications SET state='ready',page=?,touched=? WHERE id=?", [scope.pageId, this.now, id]);
      this.db.run('UPDATE applicants SET elevated=1 WHERE id=?', [a.owner]);
      this.db.run('DELETE FROM recovery_keys WHERE subject=?', [a.owner]);
      this.db.run('DELETE FROM entry_sessions WHERE subject=?', [a.owner]);
      this.db.run('UPDATE submissions SET ack=NULL WHERE id=? AND version=?', [id, current.version]);
      this.accounts.event(actor, 'workspace.ready', id);
      this.accounts.notify(id + ':ready', a.owner, 'ready');
    });
  }
  term(id: string) {
    const t = this.db.get<Term>('SELECT * FROM terms WHERE id=?', [id]);
    ensure(t, 403);
    return t;
  }
}
