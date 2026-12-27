import { applicationPlans } from '../domain/application-intake.mjs';
import type { Plan } from '../domain/plans.ts';
import { isContractId } from '../domain/contracts.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import { JOINT_CASES, EXTERNAL_OPENING_GATES } from '../services/release.ts';
import { ensure } from './identity.ts';

const cases = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => prefix + String(i + 1).padStart(2, '0'));
// Assign each observation once for the roadmap view. Independent reviews can still
// require the same underlying receipts (for example provider migration).
const preparation = [
  ['runtime-comparison', 'region-cost'],
  ['staging-impact', 'deployment-reversal', 'isolation-restore'],
  ['custom-host', 'observers', 'transport', 'R01', 'R10'],
  ['independent-bulletin', 'duty-coverage'],
  ['operational-support', 'R03', 'R04', 'R06'],
];
const prerequisites = [[], [0], [], [], [1, 2, 3]];
const hostedDependencies = Object.fromEntries(
  preparation.flatMap((gates, i) => gates.map((gate) => [gate, prerequisites[i]!.flatMap((p) => preparation[p]!)]))
);
const stages = [
  [
    'hosted',
    [
      ...preparation.flat(),
      ...cases('J', 14),
      ...cases('R', 11).filter((id) => !Object.hasOwn(hostedDependencies, id)),
      'owner-uat',
      'quality-import',
      'maintenance-triage',
      'ownership-transfer',
      'remediation',
      'workspace-usability',
      'incident-delivery',
      'migration-exit',
      'assurance-review',
      'identity-recovery',
      'account-sender',
      'subscriber-sender',
      'privacy',
      'participant-en',
      'participant-tr',
      'R12',
    ],
  ],
  ['relavium', [...JOINT_CASES, 'scale-relavium', 'paired-revisions', 'relavium-opening', 'first-period']],
  ['learnstack', ['R13', 'scale-learnstack', 'classroom-approval', 'learnstack-opening', 'education-period', 'J15']],
  [
    'sandbox',
    [
      'seller',
      'terms-tax',
      'provider',
      'price-revision',
      'checkout',
      'verified-callbacks',
      'invoice-documents',
      'renewal',
      'failed-collection',
      'retry-recovery',
      'settlement',
      'refund-dispute',
      'reconciliation',
      'cancellation-rollback',
      'financial-restore',
      'provider-migration',
    ],
  ],
  ['team', ['pilot-authority', 'J16', 'unit-economics']],
  [
    'availability',
    [
      'offer-launch',
      'offer-team',
      'offer-scale',
      'localized-terms',
      'support-capacity',
      'trial-readback',
      'site-readback',
    ],
  ],
] as const;
// One owner for each evidence row. A checklist item can require several observations.
// External settlement is exercised after the independent zero-charge pilots.
const requirements: Record<string, readonly string[]> = {
  'P1-UAT': ['owner-uat', 'quality-import', 'maintenance-triage'],
  'P1-HOST': ['runtime-comparison', 'identity-recovery', 'J01', 'J02'],
  'P2-PROOF': ['ownership-transfer', 'J03', 'J04', 'J05'],
  'P3-TRANSPORT': ['transport', 'observers'],
  'P3-REVIEW': ['remediation', 'J06', 'J07'],
  'P4-CONTROL': ['custom-host', 'J08', 'J09'],
  'P4-INCIDENT': ['incident-delivery', 'J10'],
  'P4-USABILITY': ['workspace-usability', 'participant-en', 'participant-tr'],
  'P5-OPS': ['operational-support', 'J11', 'J12', 'J13'],
  'P5-FINANCE': ['invoice-documents', 'settlement', 'reconciliation'],
  'P5-EXIT': ['migration-exit', 'J14'],
  'P6-RUNTIME': [
    'staging-impact',
    'deployment-reversal',
    'assurance-review',
    'isolation-restore',
    'region-cost',
    'R02',
    'R11',
    'R12',
  ],
  'P6-CONTINUITY': ['independent-bulletin', 'duty-coverage', 'R01', 'R03', 'R04', 'R05', 'R06', 'R07', 'R09', 'R10'],
  'P6-PRIVACY': ['privacy', 'account-sender', 'subscriber-sender', 'R08'],
  'P6-RELAVIUM': stages[1][1],
  'P6-LEARNSTACK': stages[2][1],
  'P7-PROVIDER': stages[3][1].filter((g) => !['invoice-documents', 'settlement', 'reconciliation'].includes(g)),
  'P7-TEAM': stages[4][1],
  'P7-ROLLOUT': stages[5][1],
};
type Stage = (typeof stages)[number][0];
type Source = 'hosted' | 'sandbox' | 'pilot';
export interface Evidence {
  gate: string;
  revision: string;
  stage: Stage;
  source: Source;
  owner: string;
  reviewer: string;
  reference: string;
  observed: number;
  expires: number;
  outcome: 'pass' | 'fail';
}
function sourceFor(stage: Stage): Source {
  if (stage === 'sandbox') return 'sandbox';
  return ['team', 'availability'].includes(stage) ? 'pilot' : 'hosted';
}

function evidenceIssue(gate: string, inputs: string[], rows: Map<string, Evidence>, now: number, prior: number) {
  const row = rows.get(gate);
  if (!row) return 'missing';
  if (row.outcome === 'fail') return 'failed';
  if (row.expires <= now) return 'expired';
  if (row.observed < prior || inputs.some((k) => (rows.get(k)?.observed ?? 0) > row.observed)) return 'out-of-order';
  return '';
}

export function register(revision: string): Evidence[] {
  return stages.flatMap(([stage, gates]) =>
    gates.map((gate) => ({
      gate,
      revision,
      stage,
      source: sourceFor(stage),
      owner: '',
      reviewer: '',
      reference: '',
      observed: 0,
      expires: 0,
      outcome: 'fail' as const,
    }))
  );
}
const steps = [
  ...preparation,
  stages[0][1].filter((gate) => !preparation.some((list) => list.includes(gate))),
  ...stages.slice(1).map(([, gates]) => gates),
];

type Exception = { gate: string; reason: string; blockedByGate?: string };
function roadmap(reports: { stage: Stage; exceptions: Exception[] }[]) {
  // Public read and bulletin checks can run independently of the deployment rehearsal.
  // F06-05 needs all three. F06-06 and later stages then follow in sequence.
  const holds: (string | undefined)[] = [];
  return steps.map((gates: readonly string[], index) => {
    const report = reports[Math.max(0, index - preparation.length)]!;
    const id = 'F06-' + String(index + 1).padStart(2, '0');
    // Count only the observations that need new evidence. Dependency holds still
    // propagate through blockedBy, and the full report retains their causes.
    const outstanding = report.exceptions.filter((e) => e.reason !== 'prerequisite' && gates.includes(e.gate));
    const inputs = prerequisites[index] ?? [index - 1];
    const blockedBy = inputs.map((i) => holds[i]).find(Boolean);
    holds.push(blockedBy ?? (outstanding.length ? id : undefined));
    return {
      id,
      stage: report.stage,
      total: gates.length,
      outstanding: outstanding.length,
      blockedBy,
      next: outstanding.find((e) => !e.blockedByGate) ?? outstanding[0],
      state: outstanding.length || blockedBy ? 'held' : 'awaiting independent verification',
    };
  });
}

// Offline review aide. References must still be opened and attested by the release owners.
// This report is deliberately not an authority input to any hosted process.
export function assess(revision: string, now: number, input: string, rehearsalHolds?: readonly Plan[]) {
  const offered = new Set<string>(applicationPlans(rehearsalHolds).map((id) => 'offer-' + id));
  ensure(/^[a-f0-9]{40}$/u.test(revision) && Number.isSafeInteger(now));
  const required = register(revision);
  const raw = parseStrictJson(input, 128 * 1024);
  ensure(Array.isArray(raw) && raw.length <= required.length);
  const rows = new Map<string, Evidence>();
  for (const entry of raw) {
    ensure(entry && typeof entry === 'object' && !Array.isArray(entry));
    const item = entry as Evidence;
    const expected = required.find((r) => r.gate === item.gate);
    ensure(
      expected &&
        !rows.has(item.gate) &&
        Object.keys(item).length === Object.keys(expected).length &&
        Object.keys(expected).every((k) => Object.hasOwn(item, k)) &&
        item.stage === expected.stage &&
        item.source === expected.source &&
        item.revision === revision &&
        ['pass', 'fail'].includes(item.outcome)
    );
    ensure(
      isContractId(item.reference) &&
        isContractId(item.owner) &&
        isContractId(item.reviewer) &&
        item.owner !== item.reviewer &&
        Number.isSafeInteger(item.observed) &&
        Number.isSafeInteger(item.expires) &&
        item.observed > 0 &&
        item.observed <= now &&
        item.expires > item.observed
    );
    rows.set(item.gate, item);
  }
  let dependency: Stage | undefined;
  let prior = 0;
  const reports = stages.map(([stage, gates]) => {
    const dependsOn: Record<string, string[]> = {
      ...hostedDependencies,
      R12: stages[0][1].filter((gate) => gate !== 'R12'),
      'relavium-opening': [...JOINT_CASES, 'paired-revisions', 'scale-relavium'],
      'first-period': ['relavium-opening'],
      'learnstack-opening': ['R13', 'classroom-approval', 'scale-learnstack'],
      'education-period': ['learnstack-opening'],
      J15: ['R13', 'classroom-approval', 'scale-learnstack', 'learnstack-opening', 'education-period'],
      // Each sandbox receipt attests the preceding step, including retry before settlement.
      ...Object.fromEntries(stages[3][1].slice(1).map((gate, i) => [gate, [stages[3][1][i]!]])),
      J16: ['pilot-authority'],
      'unit-economics': ['J16'],
      'trial-readback': ['offer-launch', 'offer-team', 'offer-scale', 'localized-terms', 'support-capacity'],
      'site-readback': ['trial-readback', 'localized-terms', 'support-capacity'],
    };
    const blocked = new Map<string, string>();
    const evaluated = new Set<string>();
    // Each stage is ordered by prerequisites. Fail closed on a missing or forward declaration.
    const exceptions = gates.flatMap((gate) => {
      const inputs = dependsOn[gate] ?? [];
      ensure(inputs.every((input) => evaluated.has(input)));
      evaluated.add(gate);
      const prerequisite = inputs.find((input) => blocked.has(input));
      const reason =
        gate.startsWith('offer-') && !offered.has(gate)
          ? 'offer paused'
          : evidenceIssue(gate, inputs, rows, now, prior);
      if (!reason && !prerequisite) return [];
      const cause = prerequisite ? blocked.get(prerequisite)! : gate;
      blocked.set(gate, cause);
      return [{ gate, reason: reason || 'prerequisite', blockedByGate: prerequisite ? cause : undefined }];
    });
    const blockedBy = dependency;
    if (!dependency && exceptions.length) dependency = stage;
    prior = Math.max(prior, ...gates.map((g) => rows.get(g)?.observed ?? 0));
    return { stage, state: dependency ? 'held' : 'awaiting independent verification', blockedBy, exceptions };
  });
  let firstHostedHold: string | undefined;
  const checklist = Object.entries(requirements).map(([id, gates]) => {
    const report = reports.find((r) => r.stage === required.find((row) => row.gate === gates[0])?.stage);
    ensure(report && gates.every((gate) => required.some((r) => r.gate === gate && r.stage === report.stage)));
    // The provider owns migration evidence. Finance relies on its outcome too.
    const prerequisites = id === 'P5-FINANCE' ? ['provider-migration'] : [];
    const outstanding = report.exceptions.filter((e) => gates.includes(e.gate) || prerequisites.includes(e.gate));
    const blockedByRequirement =
      report.stage === 'hosted' && firstHostedHold && firstHostedHold.slice(0, 2) !== id.slice(0, 2)
        ? firstHostedHold
        : undefined;
    if (report.stage === 'hosted' && outstanding.length) firstHostedHold ??= id;
    return {
      id,
      stage: report.stage,
      gates,
      outstanding,
      prerequisites,
      blockedByRequirement,
      blockedBy: report.blockedBy,
      state:
        outstanding.length || report.blockedBy || blockedByRequirement ? 'held' : 'awaiting independent verification',
    };
  });
  return {
    revision,
    reports,
    roadmap: roadmap(reports),
    checklist,
    offers: ['launch', 'team', 'scale'].map((plan) => ({
      plan,
      evidence:
        reports.at(-1)!.blockedBy || reports.at(-1)!.exceptions.some((e) => e.gate === 'offer-' + plan)
          ? 'held'
          : 'awaiting independent verification',
      rollout: reports.at(-1)!.state,
      sales: 'held',
    })),
    separateScope: ['R14', 'R15', 'R16'].map((gate) => ({ gate, state: 'requires separate decision' })),
    opening: 'held',
    liveMail: 'held',
    collection: 'held',
    external: EXTERNAL_OPENING_GATES,
  };
}
