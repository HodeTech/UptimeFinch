import { setTimeout as wait } from 'node:timers/promises';
import { loadConfigFromEnv } from '../src/config.ts';
import { formatUtc, MINUTE_MS } from '../src/domain/time.ts';
import { loadOnboardingManifest, preparePrivateEvidence } from '../src/integrations/onboarding.ts';
import { submitPrivateEvidence } from '../src/integrations/private-evidence.ts';
import { createRuntime } from '../src/runtime.ts';
import { AppError } from '../src/lib/errors.ts';

const [action, request, file] = process.argv.slice(2);
if ((action !== 'prepare' && action !== 'rehearse') || !request || !file) {
  throw new Error('usage: commercial-signals.ts prepare|rehearse REQUEST-REFERENCE MANIFEST.json');
}
const manifest = loadOnboardingManifest(file);
const config = loadConfigFromEnv();
const runtime = createRuntime(config);
try {
  const setup = preparePrivateEvidence(runtime.registry, runtime.intake, runtime.audit, request, manifest);
  if (action === 'prepare' || !setup.registrations.length) {
    process.stdout.write(`${JSON.stringify({ scope: 'local-synthetic', envId: setup.scope.envId, activeFrom: formatUtc(setup.activeFrom),
      registrations: setup.registrations.length })}\n`);
  } else {
    const slot = setup.activeFrom;
    const pending = slot + MINUTE_MS - config.clock();
    if (pending > 0) {
      process.stdout.write(`Waiting for the first fixture minute to close at ${formatUtc(slot + MINUTE_MS)}.\n`);
      await wait(pending);
    }
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const result = await submitPrivateEvidence(runtime.registry, runtime.intake, setup, slot);
        process.stdout.write(`${JSON.stringify(result)}\n`);
        break;
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 429 || attempt === 3) throw error;
        await wait((error.retryAfterSeconds ?? 1) * 1000);
      }
    }
  }
} finally {
  runtime.delivery.close();
  runtime.stores.close();
}
