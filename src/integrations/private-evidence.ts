import { emptyTrafficCounts } from '../domain/m1/types.ts';
import { formatUtc, isMinuteAligned, MINUTE_MS } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { Intake } from '../services/intake.ts';
import type { Registry } from '../services/registry.ts';
import { requireUnpublishedFixture, type preparePrivateEvidence } from './onboarding.ts';

export async function submitPrivateEvidence(registry: Registry, intake: Intake, setup: ReturnType<typeof preparePrivateEvidence>, slot: number) {
  const { scope, credentials, registrations, activeFrom } = setup;
  if (!isMinuteAligned(slot) || slot < activeFrom || slot + MINUTE_MS > registry.stores.config.clock()) {
    throw new AppError(422, 'invalid', 'choose a closed UTC minute after fixture registration');
  }
  requireUnpublishedFixture(registry, scope);
  const tokens = new Map<string, Awaited<ReturnType<Intake['authenticate']>>>();
  for (const [producer, id] of credentials) tokens.set(producer, await intake.authenticate(`Bearer ${await intake.token(id)}`));
  let stored = 0;
  let duplicateReceipts = 0;
  for (const { kind, series, region, producer, map, release } of registrations) {
    const auth = tokens.get(producer);
    if (!auth) throw new AppError(409, 'conflict', 'fixture producer is unavailable');
    const id = `fixture-${sha256Hex(JSON.stringify([scope.envId, producer, series, region, slot])).slice(0, 40)}`;
    const identity = { schema: '1.0', id, kind, series, region, producer, map, release, start: formatUtc(slot), revision: 1 };
    const event = kind === 'probe' ? { ...identity, observed: formatUtc(slot + 4_000), durationMs: 20, result: 'pass' }
      : { ...identity, observed: formatUtc(slot + MINUTE_MS), complete: true, counts: { ...emptyTrafficCounts(), ok: 20 } };
    const result = await intake.submit(auth, id, async () => event, undefined, () => requireUnpublishedFixture(registry, scope));
    if (result.state === 'stored') stored += 1;
    else duplicateReceipts += 1;
  }
  return { scope: 'local-synthetic', envId: scope.envId, slot: formatUtc(slot), stored, duplicateReceipts };
}
