import type { StoreManager } from '../db/stores.ts';
import { environmentStoreExists } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { parseUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import type { AuditService } from './audit.ts';
import type { Registration } from './intake.ts';
import { utcNow } from './registry.ts';

export const PLAN_CATALOG = 'local-2026-12-20-v1';
export const PLANS = {
  launch: { name: 'Launch', monthlyCents: 1900, pages: 1, hostnames: 1, components: 15, staff: 3, checks: 3, series: 5, subscribers: 250, email: 1500 },
  team: { name: 'Team', monthlyCents: 5900, pages: 3, hostnames: 3, components: 35, staff: 10, checks: 8, series: 15, subscribers: 2000, email: 10000 },
  scale: { name: 'Scale', monthlyCents: 19900, pages: 10, hostnames: 10, components: 50, staff: 25, checks: 25, series: 40, subscribers: 10000, email: 60000 },
} as const;

export type Plan = keyof typeof PLANS;
type PaidState = 'active' | 'grace' | 'ending' | 'closed';
const PAID_STATES: readonly PaidState[] = ['active', 'grace', 'ending', 'closed'];

interface Agreement {
  org_id: string;
  id: string;
  catalog: string;
  plan: Plan;
  kind: 'sponsor' | 'paid-fixture';
  state: PaidState | 'pending';
  period: string;
  plan_period: string | null;
  beneficiary: string | null;
  funding_owner: string | null;
  review_at: string | null;
  source_version: number;
  source_digest: string | null;
}

export interface LocalBillingEvent {
  id: string;
  agreement: string;
  version: number;
  period: string;
  plan: Plan;
  state: PaidState;
}

function isPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^20\d\d-(?:0[1-9]|1[0-2])$/u.test(value);
}

function normalizeEvent(input: unknown): LocalBillingEvent {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 6) {
    throw new AppError(422, 'invalid', 'invalid local billing event');
  }
  const { id, agreement, version, period, plan, state } = input as Record<string, unknown>;
  if (!isContractId(id) || !isContractId(agreement) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 ||
      !isPeriod(period) || typeof plan !== 'string' || !Object.hasOwn(PLANS, plan) ||
      typeof state !== 'string' || !PAID_STATES.includes(state as PaidState)) {
    throw new AppError(422, 'invalid', 'invalid local billing event');
  }
  return { id, agreement, version, period, plan: plan as Plan, state: state as PaidState };
}

export function parseLocalBillingEvent(raw: string): LocalBillingEvent {
  return normalizeEvent(parseStrictJson(raw, 4096));
}

export function commercialAgreement(stores: StoreManager, orgId: string): Agreement | undefined {
  const agreement = stores.registry.get<Agreement>('SELECT * FROM commercial_agreements WHERE org_id=?', [orgId]);
  if (agreement && agreement.catalog !== PLAN_CATALOG) throw new AppError(503, 'unavailable', 'plan revision unavailable');
  return agreement;
}

function canGrow(stores: StoreManager, agreement: Agreement): boolean {
  if (agreement.kind === 'sponsor') return agreement.state === 'active';
  const period = utcNow(stores.config.clock).slice(0, 7);
  return agreement.state === 'active' && agreement.period === period;
}

function activeStoreIds(stores: StoreManager, orgId: string): string[] {
  return stores.registry.all<{ id: string }>(`SELECT e.id FROM environments e JOIN products p ON p.id=e.product_id
    WHERE p.org_id=? AND NOT EXISTS (SELECT 1 FROM environment_retirements r WHERE r.env_id=e.id)
    AND NOT EXISTS (SELECT 1 FROM local_provisioning r WHERE r.env_id=e.id AND r.ready_at IS NULL) ORDER BY e.id`, [orgId])
    .map(({ id }) => id);
}

function verifiedSubscriptions(stores: StoreManager, orgId: string): number {
  return activeStoreIds(stores, orgId).reduce((count, envId) => {
    if (!environmentStoreExists(stores.config, envId)) throw new AppError(503, 'unavailable', 'subscription capacity could not be verified');
    try {
      const db = stores.environment(envId);
      return count + (db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM subscriptions s JOIN consent_generations c
        ON c.subscription_id=s.id AND c.generation=s.generation WHERE s.active=1 AND c.revoked_at IS NULL`)?.n ?? 0);
    } catch {
      throw new AppError(503, 'unavailable', 'subscription capacity could not be verified');
    }
  }, 0);
}

/** Check only new memberships. Existing preference, withdrawal and recovery actions bypass commercial state. */
export function admitNewSubscription(stores: StoreManager, orgId: string): void {
  const agreement = commercialAgreement(stores, orgId);
  if (agreement && (!canGrow(stores, agreement) || verifiedSubscriptions(stores, orgId) >= PLANS[agreement.plan].subscribers)) {
    throw new AppError(409, 'conflict', 'new subscriptions are temporarily unavailable');
  }
}

/** Called under the placement reservation transaction. Open reservations consume capacity too. */
export function admitInitialPage(stores: StoreManager, orgId: string, componentCount: number, alreadyReserved = false): void {
  const agreement = commercialAgreement(stores, orgId);
  if (!agreement) return;
  const plan = PLANS[agreement.plan];
  const assigned = stores.registry.get<{ pages: number; hosts: number }>(`SELECT COUNT(DISTINCT h.page_id) AS pages,COUNT(*) AS hosts
    FROM host_bindings h JOIN environments e ON e.id=h.env_id JOIN products p ON p.id=e.product_id
    WHERE p.org_id=? AND h.state<>'retired'`, [orgId]);
  const additional = alreadyReserved ? 0 : 1;
  if (!canGrow(stores, agreement) || componentCount > plan.components ||
      (assigned?.pages ?? 0) + additional > plan.pages || (assigned?.hosts ?? 0) + additional > plan.hostnames) {
    throw new AppError(409, 'conflict', 'workspace placement is outside its plan or current commercial state');
  }
}

export function admitHostname(stores: StoreManager, orgId: string, alreadyReserved = false): void {
  const agreement = commercialAgreement(stores, orgId);
  if (!agreement) return;
  const hosts = stores.registry.get<{ n: number }>(`SELECT COUNT(*) AS n FROM host_bindings h
    JOIN environments e ON e.id=h.env_id JOIN products p ON p.id=e.product_id WHERE p.org_id=? AND h.state<>'retired'`, [orgId])?.n ?? 0;
  if (!canGrow(stores, agreement) || hosts + (alreadyReserved ? 0 : 1) > PLANS[agreement.plan].hostnames) {
    throw new AppError(409, 'conflict', 'new hostnames are outside the organization’s plan or current commercial state');
  }
}

export function admitStaffSeat(stores: StoreManager, orgId: string, userId: string): void {
  const agreement = commercialAgreement(stores, orgId);
  if (!agreement) return;
  const current = stores.registry.get<{ members: number; existing: number }>(`SELECT COUNT(DISTINCT g.user_id) AS members,
    COALESCE(MAX(g.user_id=?),0) AS existing FROM role_grants g JOIN staff_users u ON u.id=g.user_id
    WHERE g.org_id=? AND g.active=1 AND g.expires_at>? AND u.status='active'`, [userId, orgId, utcNow(stores.config.clock)]);
  if (current?.existing === 1) return;
  if (!canGrow(stores, agreement) || (current?.members ?? 0) >= PLANS[agreement.plan].staff) {
    throw new AppError(409, 'conflict', 'new staff access is outside the organization’s plan or current commercial state');
  }
}

interface SourceReservation { key: string; kind: 'probe' | 'traffic'; start: number; end: number | null }

function sourceKey(envId: string, kind: 'probe' | 'traffic', series: string, region: string): string {
  return kind === 'probe' ? `${envId}:${series}` : `${envId}:${series}:${region}`;
}

function evidenceReservations(stores: StoreManager, orgId: string, from: number): SourceReservation[] {
  try {
    return activeStoreIds(stores, orgId).flatMap((id) => {
      if (!environmentStoreExists(stores.config, id)) throw new Error('workspace unavailable');
      return stores.readEnvironment<{ series: string; region: string; kind: 'probe' | 'traffic'; from_slot: number; to_slot: number | null }>(id,
        'SELECT series,region,kind,from_slot,to_slot FROM series_registrations WHERE to_slot IS NULL OR to_slot>?', [from]).map((row) => ({
        key: sourceKey(id, row.kind, row.series, row.region), kind: row.kind, start: row.from_slot, end: row.to_slot,
      }));
    });
  } catch {
    throw new AppError(503, 'unavailable', 'evidence capacity could not be verified');
  }
}

export function admitEvidenceSources(stores: StoreManager, orgId: string, envId: string, inputs: readonly Registration[]): void {
  const agreement = commercialAgreement(stores, orgId);
  if (!agreement) return;
  const local = stores.readEnvironment<{ kind: string; series: string; region: string; from_slot: number }>(envId,
    'SELECT kind,series,region,from_slot FROM series_registrations WHERE to_slot IS NULL');
  const addsSource = inputs.some((input) => !local.some((row) => row.kind === input.kind && row.series === input.series &&
    row.from_slot <= input.activeFrom && (input.kind === 'probe' || row.region === input.region)));
  if (!addsSource) return;
  const plan = PLANS[agreement.plan];
  const earliest = Math.min(...inputs.map(({ activeFrom }) => activeFrom));
  const reservations = evidenceReservations(stores, orgId, earliest).concat(inputs.map((input) => ({
    key: sourceKey(envId, input.kind, input.series, input.region), kind: input.kind, start: input.activeFrom, end: null,
  })));
  const events = reservations.flatMap(({ key, kind, start, end }) => [{ key, kind, at: Math.max(earliest, start), delta: 1 },
    ...(end === null ? [] : [{ key, kind, at: end, delta: -1 }])]).sort((a, b) => a.at - b.at);
  const present = { probe: new Map<string, number>(), traffic: new Map<string, number>() };
  for (const [index, event] of events.entries()) {
    const slots = present[event.kind];
    const count = (slots.get(event.key) ?? 0) + event.delta;
    if (count === 0) slots.delete(event.key);
    else slots.set(event.key, count);
    if (events[index + 1]?.at !== event.at && (present.probe.size > plan.checks || present.traffic.size > plan.series)) {
      throw new AppError(409, 'conflict', 'new evidence sources are outside the organization’s plan or current commercial state');
    }
  }
  if (!canGrow(stores, agreement)) {
    throw new AppError(409, 'conflict', 'new evidence sources are outside the organization’s plan or current commercial state');
  }
}

export class CommercialAccounts {
  constructor(private readonly stores: StoreManager, private readonly audit: AuditService) {}

  private get db() { return this.stores.registry; }
  private get now() { return utcNow(this.stores.config.clock); }

  sponsor(orgId: string, beneficiary: 'relavium' | 'learnstack', fundingOwner: string, reviewAt: string): Agreement {
    if (!isContractId(orgId) || !isContractId(fundingOwner) || !['relavium', 'learnstack'].includes(beneficiary)) {
      throw new AppError(422, 'invalid', 'invalid sponsorship terms');
    }
    const id = `sponsor-${beneficiary}`;
    return this.db.transaction(() => {
      const current = commercialAgreement(this.stores, orgId);
      if (current?.id === id && current.funding_owner === fundingOwner && current.review_at === reviewAt) return current;
      if (parseUtc(reviewAt) <= this.stores.config.clock()) throw new AppError(422, 'invalid', 'the sponsorship review must be in the future');
      if (current || this.db.get('SELECT id FROM commercial_agreements WHERE id=?', [id])) throw new AppError(409, 'conflict', 'sponsorship conflicts with an existing agreement');
      if (!this.db.get('SELECT id FROM products WHERE org_id=? AND id=?', [orgId, beneficiary])) {
        throw new AppError(403, 'scope', 'sponsorship requires the named product in its own organization');
      }
      this.db.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period,beneficiary,funding_owner,review_at)
        VALUES (?,?,?,'scale','sponsor','active',?,?,?,?)`, [orgId, id, PLAN_CATALOG, this.now.slice(0, 7), beneficiary, fundingOwner, reviewAt]);
      this.record(orgId, id, 'commercial.sponsor');
      return commercialAgreement(this.stores, orgId)!;
    });
  }

  startPaidFixture(orgId: string, id: string): Agreement {
    if (!isContractId(orgId) || !isContractId(id) || !id.startsWith('fixture-')) throw new AppError(422, 'invalid', 'use a synthetic agreement reference');
    return this.db.transaction(() => {
      const current = commercialAgreement(this.stores, orgId);
      if (current?.id === id && current.kind === 'paid-fixture') return current;
      if (current || this.db.get('SELECT id FROM commercial_agreements WHERE id=?', [id])) throw new AppError(409, 'conflict', 'agreement reference already assigned');
      if (!this.db.get('SELECT id FROM organizations WHERE id=?', [orgId])) throw new AppError(404, 'missing', 'organization unavailable');
      this.db.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
        VALUES (?,?,?,'team','paid-fixture','pending',?)`, [orgId, id, PLAN_CATALOG, this.now.slice(0, 7)]);
      this.record(orgId, id, 'commercial.fixture-order');
      return commercialAgreement(this.stores, orgId)!;
    });
  }

  reviewSponsorship(orgId: string, expected: string, next: string): Agreement {
    if (parseUtc(next) <= this.stores.config.clock() || parseUtc(next) <= parseUtc(expected)) {
      throw new AppError(422, 'invalid', 'choose a later future sponsorship review');
    }
    return this.db.transaction(() => {
      const agreement = commercialAgreement(this.stores, orgId);
      if (!agreement || agreement.kind !== 'sponsor') throw new AppError(404, 'missing', 'sponsorship unavailable');
      if (agreement.review_at === next) return agreement;
      if (agreement.review_at !== expected) throw new AppError(409, 'conflict', 'sponsorship review already changed');
      this.db.run('UPDATE commercial_agreements SET review_at=? WHERE org_id=?', [next, orgId]);
      this.record(orgId, agreement.id, 'commercial.sponsor-reviewed');
      return commercialAgreement(this.stores, orgId)!;
    });
  }

  reconcileFixture(orgId: string, input: LocalBillingEvent): 'applied' | 'obsolete' | 'equivalent' | 'replayed' {
    const event = normalizeEvent(input);
    const digest = sha256Hex(JSON.stringify([event.agreement, event.version, event.period, event.plan, event.state]));
    return this.db.transaction(() => {
      const agreement = commercialAgreement(this.stores, orgId);
      if (!agreement || agreement.id !== event.agreement || agreement.kind !== 'paid-fixture') {
        throw new AppError(403, 'scope', 'billing event does not match this fixture agreement');
      }
      const receipt = this.db.get<{ agreement_id: string; digest: string }>('SELECT agreement_id,digest FROM commercial_billing_events WHERE id=?', [event.id]);
      if (receipt) {
        if (receipt.agreement_id === agreement.id && receipt.digest === digest) return 'replayed';
        throw new AppError(409, 'conflict', 'billing event reference already used');
      }
      const priorVersion = this.db.get<{ digest: string }>(`SELECT digest FROM commercial_billing_events WHERE agreement_id=? AND source_version=? LIMIT 1`,
        [agreement.id, event.version]);
      if ((priorVersion && priorVersion.digest !== digest) || (event.version === agreement.source_version && digest !== agreement.source_digest)) {
        throw new AppError(409, 'conflict', 'billing facts differ at the same version');
      }
      const disposition = event.version === agreement.source_version ? 'equivalent' : event.version < agreement.source_version ||
        event.period < agreement.period || agreement.state === 'closed' ? 'obsolete' : 'applied';
      if (disposition === 'applied') {
        if (event.period > this.now.slice(0, 7)) throw new AppError(409, 'conflict', 'billing period is not effective yet');
        if (agreement.state === 'pending' && event.state === 'active' && event.plan !== 'team') {
          throw new AppError(409, 'conflict', 'first fixture activation requires the Team offer');
        }
        if (event.state === 'active' && agreement.plan !== event.plan && event.period <= (agreement.plan_period ?? agreement.period)) {
          throw new AppError(409, 'conflict', 'a plan change requires a newly effective period and active state');
        }
      }
      this.db.run('INSERT INTO commercial_billing_events VALUES (?,?,?,?,?,?)', [event.id, event.agreement, digest, event.version, disposition, this.now]);
      if (disposition === 'applied') {
        const inForce = event.state === 'active';
        this.db.run('UPDATE commercial_agreements SET state=?,plan=?,period=?,plan_period=?,source_version=?,source_digest=? WHERE org_id=?',
          [event.state, inForce ? event.plan : agreement.plan, event.period, inForce ? event.period : (agreement.plan_period ?? agreement.period),
            event.version, digest, orgId]);
        this.record(orgId, agreement.id, 'commercial.fixture-reconciled');
      }
      return disposition;
    });
  }

  summary(orgId: string) {
    const agreement = commercialAgreement(this.stores, orgId);
    if (!agreement) return undefined;
    const plan = PLANS[agreement.plan];
    const hosts = this.db.get<{ pages: number; hostnames: number }>(`SELECT COUNT(DISTINCT h.page_id) AS pages,COUNT(*) AS hostnames
      FROM host_bindings h JOIN environments e ON e.id=h.env_id JOIN products p ON p.id=e.product_id
      WHERE p.org_id=? AND h.state<>'retired'`, [orgId]);
    const staff = this.db.get<{ n: number }>(`SELECT COUNT(DISTINCT g.user_id) AS n FROM role_grants g JOIN staff_users u ON u.id=g.user_id
      WHERE g.org_id=? AND g.active=1 AND g.expires_at>? AND u.status='active'`, [orgId, this.now])?.n ?? 0;
    let subscribers: number | undefined;
    try { subscribers = verifiedSubscriptions(this.stores, orgId); } catch { /* A partial count would hide the missing store. */ }
    let evidence: SourceReservation[] | undefined;
    try { evidence = evidenceReservations(this.stores, orgId, this.stores.config.clock()); } catch { /* Recover the store before comparing evidence limits. */ }
    const email = this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM mail_reservations WHERE org_id=? AND period=?',
      [orgId, this.now.slice(0, 7)])!.n;
    return { agreement, plan, recurringCents: agreement.kind === 'sponsor' ? 0 : plan.monthlyCents,
      growth: canGrow(this.stores, agreement), usage: { email, pages: hosts?.pages ?? 0, hostnames: hosts?.hostnames ?? 0, staff, subscribers,
        checks: evidence && new Set(evidence.filter(({ kind }) => kind === 'probe').map(({ key }) => key)).size,
        series: evidence && new Set(evidence.filter(({ kind }) => kind === 'traffic').map(({ key }) => key)).size } };
  }

  private record(orgId: string, id: string, action: string): void {
    this.audit.record({ scope: { orgId }, actor: { type: 'bootstrap', id: 'local-commercial' }, action,
      targetType: 'commercial-agreement', targetId: id, outcome: 'allowed' }, 'registry');
  }
}
