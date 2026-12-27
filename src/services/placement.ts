import { chmodSync, lstatSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { dirname, isAbsolute } from 'node:path';
import { isContractId } from '../domain/contracts.ts';
import { parseOnboardingManifest, provisionOnboardingPage } from '../integrations/onboarding.ts';
import { AppError } from '../lib/errors.ts';
import { isReservedServiceHost, type Registry } from './registry.ts';

type State = ReturnType<Registry['placementState']>;
type Operation = 'validate' | 'place' | 'state';
interface Result { slotId?: string; state?: State }
export type Placement = (operation: Operation, reference: string, manifest: string) => Promise<Result>;
const limit = 2 * 64 * 1024 + 1024;

function unavailable() {
  return new AppError(503, 'unavailable', 'Workspace preparation is temporarily unavailable. Retry this reference.');
}

/** Management owns all customer stores. Never return a DB handle, grant, page contents or secret. */
export function placementService(registry: Registry): Placement {
  return async (operation, reference, source) => {
    if (!isContractId(reference) || typeof source !== 'string') throw new AppError(422, 'invalid', 'Invalid request.');
    let manifest;
    try {
      manifest = parseOnboardingManifest(source);
    } catch {
      throw new AppError(422, 'invalid', 'Invalid onboarding manifest.');
    }
    const { scope, page } = manifest;
    if (scope.stage !== 'local' || scope.orgId === 'platform-operations' ||
        [page.hostname, new URL(page.fallbackUrl).hostname].some(host => isReservedServiceHost(registry.stores, host))) {
      throw new AppError(422, 'invalid', 'Use a local workspace and unreserved hostnames.');
    }
    if (operation === 'validate') return {};
    if (operation === 'place') return { slotId: provisionOnboardingPage(registry, reference, manifest).slotId };
    if (operation !== 'state') throw new AppError(422, 'invalid', 'Invalid operation.');
    const match = registry.stores.registry.get('SELECT 1 FROM local_provisioning WHERE env_id=? AND request_id=?',
      [scope.envId, reference]);
    return { state: match ? registry.placementState(scope.orgId, scope.envId) : 'unavailable' };
  };
}

/** The socket directory is writable only by management. Its group may connect, never replace it. */
export function servePlacement(socketPath: string, registry: Registry) {
  if (!isAbsolute(socketPath)) throw new Error('absolute placement socket path required');
  const directory = lstatSync(dirname(socketPath));
  if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o027))
    throw new Error('Private placement directory required');
  const old = lstatSync(socketPath, { throwIfNoEntry: false });
  if (old) throw new Error('placement socket already exists');
  const execute = placementService(registry);
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    try {
      const size = Number(req.headers['content-length']);
      if (req.method !== 'POST' || req.url !== '/placement' || !Number.isSafeInteger(size) || size < 1 || size > limit) {
        res.writeHead(400).end();
        return;
      }
      const bytes: Buffer[] = [];
      for await (const chunk of req) bytes.push(chunk);
      const { operation, reference, manifest } = JSON.parse(Buffer.concat(bytes).toString('utf8'));
      const result = await execute(operation, reference, manifest);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch (error) {
      res.writeHead(error instanceof AppError ? error.status : 503).end();
    }
  });
  server.maxConnections = 16;
  server.listen(socketPath, () => chmodSync(socketPath, 0o660));
  return server;
}

export function placementClient(socketPath: string): Placement {
  if (!isAbsolute(socketPath)) throw new Error('absolute placement socket path required');
  return (operation, reference, manifest) => new Promise((resolve, reject) => {
    const body = JSON.stringify({ operation, reference, manifest });
    const req = request({ socketPath, path: '/placement', method: 'POST', agent: false,
      headers: { 'Content-Length': Buffer.byteLength(body) } }, res => {
      let result = '';
      res.on('error', () => reject(unavailable()));
      res.setEncoding('utf8').on('data', chunk => {
        result += chunk;
        if (result.length > 1024) res.destroy(unavailable());
      });
      res.on('end', () => {
        if (res.statusCode === 422) return reject(new AppError(422, 'invalid', 'Use a local workspace and unreserved hostnames.'));
        if (res.statusCode === 409) return reject(new AppError(409, 'conflict', 'Check the existing reservation and request reference.'));
        if (res.statusCode !== 200) return reject(unavailable());
        try {
          const data = JSON.parse(result);
          if (!data || (operation === 'place' && !isContractId(data.slotId)) ||
              (operation === 'state' && !['pending','ready','retired','unavailable'].includes(data.state))) throw unavailable();
          resolve(data);
        } catch { reject(unavailable()); }
      });
    });
    req.setTimeout(10_000, () => req.destroy(unavailable()));
    req.on('error', () => reject(unavailable()));
    req.end(body);
  });
}
