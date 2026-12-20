export interface FirstPeriodSample {
  expectedMinutes: number;
  coveredMinutes: number;
  reviewedAlerts: number;
  falseAlerts: number;
  modeledMonthlyUsd: number;
  budgetUsd: number;
  optOutDelayMs: number[];
  submitted: number;
  providerErrors: number;
  updatesPerSubscriber: number;
  incidentReview: 'unreviewed' | 'meets-fixture-expectations' | 'needs-correction';
}

export function compareSyntheticFirstPeriod(sample: FirstPeriodSample) {
  const counts = [sample.expectedMinutes, sample.coveredMinutes, sample.reviewedAlerts, sample.falseAlerts,
    sample.submitted, sample.providerErrors, sample.updatesPerSubscriber, ...sample.optOutDelayMs];
  if (!counts.every((value) => Number.isSafeInteger(value) && value >= 0) ||
      sample.coveredMinutes > sample.expectedMinutes || sample.falseAlerts > sample.reviewedAlerts ||
      sample.providerErrors > sample.submitted ||
      ![sample.modeledMonthlyUsd, sample.budgetUsd].every((value) => Number.isFinite(value) && value >= 0)) {
    throw new RangeError('invalid first-period comparison');
  }
  return {
    scope: 'local-synthetic' as const,
    coverage: { coveredMinutes: sample.coveredMinutes, expectedMinutes: sample.expectedMinutes,
      fraction: sample.expectedMinutes ? sample.coveredMinutes / sample.expectedMinutes : null },
    alerts: { reviewed: sample.reviewedAlerts, false: sample.falseAlerts,
      fraction: sample.reviewedAlerts ? sample.falseAlerts / sample.reviewedAlerts : null },
    cost: { modeledMonthlyUsd: sample.modeledMonthlyUsd, budgetUsd: sample.budgetUsd, fitsModel: sample.modeledMonthlyUsd <= sample.budgetUsd },
    delivery: { submitted: sample.submitted, providerErrors: sample.providerErrors, updatesPerSubscriber: sample.updatesPerSubscriber,
      optOutSamples: sample.optOutDelayMs.length, longestOptOutDelayMs: sample.optOutDelayMs.reduce<number | null>(
        (longest, value) => longest === null ? value : Math.max(longest, value), null) },
    incidentReview: sample.incidentReview,
    expansion: 'held' as const,
    evidenceRequired: ['paired first-period Portal and UptimeFinch observations and actual cost',
      'reviewed false alarms, opt-outs, delivery frequency and incident quality',
      'verified LearnStack classroom capability, cohort approval and accountable owners'],
  };
}
