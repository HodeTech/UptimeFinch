import { canonicalizeHostname } from '../domain/domains.ts';
import { isContractId } from '../domain/contracts.ts';
import { parseStrictJson } from '../lib/strict-json.ts';

const phases = ['current', 'writer-offline', 'expired', 'corrupt', 'withdrawn', 'reassigned'] as const;
type Phase = (typeof phases)[number];
const denied = new Set<Phase>(['expired', 'corrupt', 'withdrawn']);
interface Readback {
  phase: Phase;
  revision: string;
  network: string;
  credential: string;
  reference: string;
  host: string;
  page: string;
  generation: number;
  proof: string;
  verified: number;
  nextVerification: number;
  tlsExpires: number;
  snapshot: string;
  validUntil: number;
  observed: number;
  html: number;
  api: number;
  feed: number;
  previousValidator: boolean;
  purge: string;
}
const empty = {
  revision: '',
  network: '',
  credential: '',
  reference: '',
  host: '',
  page: '',
  generation: 0,
  proof: '',
  verified: 0,
  nextVerification: 0,
  tlsExpires: 0,
  snapshot: '',
  validUntil: 0,
  observed: 0,
  html: 0,
  api: 0,
  feed: 0,
  previousValidator: false,
  purge: '',
};
export function worksheet(revision: string) {
  return phases.flatMap((phase) => [0, 1].map(() => ({ ...empty, phase, revision })));
}
function requireValid(value: unknown): asserts value {
  if (!value) throw new Error('Invalid binding evidence');
}
function validate(row: Readback, revision: string, now: number) {
  const expected = { ...empty, phase: '' };
  requireValid(
    row &&
      Object.keys(row).length === Object.keys(expected).length &&
      Object.keys(expected).every((k) => Object.hasOwn(row, k))
  );
  requireValid(phases.includes(row.phase) && row.revision === revision && canonicalizeHostname(row.host) === row.host);
  requireValid([row.network, row.credential, row.reference, row.proof].every(isContractId));
  requireValid(typeof row.page === 'string' && /^[\w-]{1,128}$/u.test(row.page));
  requireValid(typeof row.snapshot === 'string' && /^[a-f0-9]{64}$/u.test(row.snapshot));
  requireValid(
    [row.generation, row.verified, row.nextVerification, row.tlsExpires, row.validUntil, row.observed].every(
      (x) => Number.isSafeInteger(x) && x > 0
    )
  );
  requireValid(
    row.verified <= row.observed &&
      row.observed <= now &&
      row.observed < row.tlsExpires &&
      row.verified < row.nextVerification &&
      row.verified < row.validUntil &&
      row.validUntil <= row.verified + 86400000
  );
  requireValid(typeof row.previousValidator === 'boolean' && (row.phase !== 'reassigned' || row.previousValidator));
  // Record the digest of the expected snapshot even during intentional denial.
  if (row.phase === 'expired') requireValid(row.validUntil <= row.observed);
  else requireValid(row.observed < row.validUntil);
  if (row.phase === 'current' || row.phase === 'reassigned') requireValid(row.observed < row.nextVerification);
  requireValid(row.phase === 'withdrawn' ? isContractId(row.purge) : row.purge === '');
  for (const status of [row.html, row.api, row.feed])
    requireValid(
      row.phase === 'withdrawn' ? [404, 410, 503].includes(status) : status === (denied.has(row.phase) ? 503 : 200)
    );
}
const binding = (r: Readback) =>
  JSON.stringify([
    r.page,
    r.generation,
    r.proof,
    r.verified,
    r.nextVerification,
    r.tlsExpires,
    r.snapshot,
    r.validUntil,
  ]);

// This checks the worksheet, never the truth of the referenced observations.
export function checkReadback(input: string, revision: string, now: number) {
  const rows = parseStrictJson(input, 32768, 4) as Readback[];
  requireValid(
    /^[a-f0-9]{40}$/u.test(revision) &&
      Number.isSafeInteger(now) &&
      Array.isArray(rows) &&
      rows.length === phases.length * 2
  );
  for (const row of rows) validate(row, revision, now);
  const initial = rows.find((row) => row.phase === 'current');
  const renewed = rows.find((row) => row.phase === 'corrupt');
  requireValid(initial && renewed);
  requireValid(new Set(rows.map((row) => row.reference)).size === rows.length);
  const peers = new Map(rows.map((r) => [r.network, r.credential]));
  requireValid(peers.size === 2 && new Set(peers.values()).size === 2);
  let prior = 0;
  for (const phase of phases) {
    const pair = rows.filter((row) => row.phase === phase);
    requireValid(pair.length === 2 && pair[0]!.network !== pair[1]!.network && binding(pair[0]!) === binding(pair[1]!));
    for (const row of pair) {
      requireValid(row.host === initial.host && peers.get(row.network) === row.credential && row.observed > prior);
      if (phase === 'reassigned') {
        requireValid(
          row.page !== initial.page &&
            row.proof !== initial.proof &&
            row.generation > initial.generation &&
            row.snapshot !== initial.snapshot &&
            row.snapshot !== renewed.snapshot &&
            row.verified > prior &&
            Math.min(row.nextVerification, row.validUntil, row.tlsExpires) > now
        );
      } else if (phase === 'corrupt' || phase === 'withdrawn') {
        requireValid(
          row.page === initial.page &&
            row.generation === initial.generation &&
            row.proof === initial.proof &&
            row.snapshot !== initial.snapshot &&
            binding(row) === binding(renewed)
        );
        if (phase === 'corrupt') requireValid(row.verified > prior);
      } else requireValid(binding(row) === binding(initial));
    }
    prior = Math.max(...pair.map((r) => r.observed));
  }
  return {
    revision,
    networks: peers.size,
    receipts: rows.length,
    approval: 'held',
    review: 'Inspect both independent transcripts, content and binding evidence.',
  };
}
