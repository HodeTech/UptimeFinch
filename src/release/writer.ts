import { accessSync, constants } from 'node:fs';
import { bind, hosts, metrics, monitor, shared, shutdown, config, held } from './runtime.ts';
import { check, Store, type Settings, type Surface, origins } from './core.ts';
import { portals } from './app.ts';
import { publishOne, refreshOne } from './publication.ts';
import { deliver, resend } from './mail.ts';
import { gauges } from './diagnostics.ts';

const state = process.env.STATE_DIRECTORY;
check(state?.startsWith('/'));
const { staff, secret, from, mailKey } = config('production.json') as Settings & { mailKey: string };
check(typeof mailKey === 'string' && /^re_[A-Za-z0-9_-]{20,200}$/u.test(mailKey) && from.endsWith('@uptimefinch.com'));
check(staff.some((s) => s.roles.includes('operations')) && staff.some((s) => s.roles.includes('review')));
accessSync(shared, constants.W_OK | constants.X_OK);
const store = new Store(state + '/platform.sqlite', { staff, secret, from, hosts });
const db = store.db;
check(db.get<{ quick_check: string }>('PRAGMA quick_check(1)')?.quick_check === 'ok');
db.run("UPDATE pages SET dirty=1 WHERE state='active'");
const apps = portals(store, metrics),
  send = resend(mailKey);
const routes = new Map(Object.entries(origins).map(([key, value]) => [new URL(value).host, key as Surface]));
await bind('portals', async (req) => {
  const surface = routes.get(req.headers.get('host') ?? '');
  if (!surface) return new Response(null, { status: 404 });
  if (req.method === 'POST' && held())
    return new Response('Maintenance · UptimeFinch', {
      status: 503,
      headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' },
    });
  return metrics.route(surface, apps[surface], req);
});
let failures = 0;
function schedule(name: string, delay: number, fn: () => string | Promise<string>) {
  async function run() {
    if (!held()) {
      const result = await metrics.task(name, fn);
      if (result === 'failed') failures++;
    }
    setTimeout(() => void run(), delay).unref();
  }
  setTimeout(() => void run(), delay).unref();
}
let turn = 0;
schedule('mail', 550, () => deliver(store, send, ++turn % 4 !== 0));
schedule('publish', 500, () => (publishOne(store, shared) ? 'written' : 'idle'));
schedule('dns', 5000, () => refreshOne(store));
schedule('housekeeping', 60000, () => {
  store.cleanup();
  return 'done';
});
const sample = () =>
  metrics.sample({ ...gauges(store), worker_failures_total: failures, writes_paused: Number(held()) });
sample();
setInterval(sample, 15000).unref();
await monitor(() => !!db.get('SELECT 1'));
shutdown(() => db.close());
