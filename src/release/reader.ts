import { reader } from './public.ts';
import { bind, hosts, metrics, monitor, publicDirectory, shutdown } from './runtime.ts';
const shared = publicDirectory();
import { accessSync, constants, lstatSync } from 'node:fs';
accessSync(shared, constants.R_OK | constants.X_OK);
// A short writer heartbeat may hide an optional link, never gate the snapshot.
let validUntil = 0;
function refreshAvailability() {
  try {
    const marker = lstatSync(shared + '/.subscriber-ready', { throwIfNoEntry: false });
    validUntil = marker?.isFile() && marker.mtimeMs <= Date.now() + 1000 ? marker.mtimeMs + 5000 : 0;
  } catch {
    validUntil = 0;
  }
}
refreshAvailability();
setInterval(refreshAvailability, 500).unref();
const app = reader(shared, Date.now, hosts, () => Date.now() < validUntil);
await bind('public', (req) => metrics.route('reader', app, req));
metrics.sample();
setInterval(() => metrics.sample(), 15000).unref();
await monitor(() => true);
shutdown(() => {});
