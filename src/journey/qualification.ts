import { isContractId } from '../domain/contracts.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import { JOINT_CASES, EXTERNAL_OPENING_GATES } from '../services/release.ts';
import { ensure } from './identity.ts';

const cases = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => prefix + String(i + 1).padStart(2, '0'));
const stages = [
  [
    'hosted',
    [
      ...cases('J', 14),
      ...cases('R', 12),
      'region-cost',
      'isolation-restore',
      'identity-recovery',
      'observers',
      'account-sender',
      'subscriber-sender',
      'privacy',
      'participant-en',
      'participant-tr',
    ],
  ],
  ['relavium', [...JOINT_CASES, 'scale-relavium', 'paired-revisions', 'relavium-opening', 'first-period']],
  ['learnstack', ['R13', 'scale-learnstack', 'classroom-approval', 'learnstack-opening', 'education-period', 'J15']],
  ['sandbox', ['seller', 'terms-tax', 'provider', 'checkout', 'reconciliation', 'cancellation-rollback']],
  ['team', ['pilot-authority', 'J16', 'unit-economics']],
  ['availability', ['offer-launch', 'offer-team', 'offer-scale', 'localized-terms', 'site-readback']],
] as const;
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
const sourceFor = (stage: Stage): Source =>
  stage === 'sandbox' ? 'sandbox' : ['team', 'availability'].includes(stage) ? 'pilot' : 'hosted';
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
// Offline review aide. References must still be opened and attested by the release owners.
// This report is deliberately not an authority input to any hosted process.
export function assess(revision: string, now: number, input: string) {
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
      'relavium-opening': [...JOINT_CASES, 'paired-revisions', 'scale-relavium'],
      'first-period': ['relavium-opening'],
      'learnstack-opening': ['R13', 'classroom-approval', 'scale-learnstack'],
      'education-period': ['learnstack-opening'],
      J15: ['R13', 'classroom-approval', 'scale-learnstack', 'learnstack-opening', 'education-period'],
      checkout: ['seller', 'terms-tax', 'provider'],
      reconciliation: ['checkout'],
      'cancellation-rollback': ['checkout'],
      J16: ['pilot-authority'],
      'unit-economics': ['J16'],
      'site-readback': ['offer-launch', 'offer-team', 'offer-scale', 'localized-terms'],
    };
    const exceptions = gates.flatMap((gate) => {
      const row = rows.get(gate);
      const reason = !row
        ? 'missing'
        : row.outcome === 'fail'
          ? 'failed'
          : row.expires <= now
            ? 'expired'
            : row.observed < prior || dependsOn[gate]?.some((k) => (rows.get(k)?.observed ?? Infinity) > row.observed)
              ? 'out-of-order'
              : '';
      return reason ? [{ gate, reason }] : [];
    });
    const blockedBy = dependency;
    if (!dependency && exceptions.length) dependency = stage;
    prior = Math.max(prior, ...gates.map((g) => rows.get(g)?.observed ?? 0));
    return { stage, state: dependency ? 'held' : 'awaiting independent verification', blockedBy, exceptions };
  });
  return { revision, reports, opening: 'held', liveMail: 'held', collection: 'held', external: EXTERNAL_OPENING_GATES };
}
