import { accessSync, constants, lstatSync, readdirSync } from 'node:fs';
import { bind, hosts, metrics, monitor, shared, shutdown, config, held, recovering } from './runtime.ts';
import { check, productionStaff, Store, type Settings, type Surface, origins } from './core.ts';
import { portals } from './app.ts';
import { publishOne, refreshOne } from './publication.ts';
import { deliver, resend } from './mail.ts';
import { gauges } from './diagnostics.ts';

const state = process.env.STATE_DIRECTORY;
check(state?.startsWith('/'));
const { staff, secret, from, mailKey, customers = [] } = config('production.json') as Settings & { mailKey: string };
check(typeof mailKey === 'string' && /^re_[A-Za-z0-9_-]{20,200}$/u.test(mailKey) && from.endsWith('@uptimefinch.com'));
productionStaff(staff);
accessSync(shared, constants.W_OK | constants.X_OK);
const database = state + '/platform.sqlite';
const controls = readdirSync(process.env.UF_CONTROL!);
const file = lstatSync(database, { throwIfNoEntry: false });
check(
  file?.isFile() ||
    (!file && controls.includes('initialize') && controls.includes('hold') && !controls.includes('enrolled'))
);
const store = new Store(database, { staff, secret, from, hosts, customers });
const db = store.db;
check(db.get<{ quick_check: string }>('PRAGMA quick_check(1)')?.quick_check === 'ok');
db.run("UPDATE pages SET dirty=1 WHERE state='active'");
const apps = portals(store, metrics),
  send = resend(mailKey);
const routes = new Map(Object.entries(origins).map(([key, value]) => [new URL(value).host, key as Surface]));
await bind('portals', (req) => {
  const surface = routes.get(req.headers.get('host') ?? '');
  if (!surface) return new Response(null, { status: 404 });
  if (req.method === 'POST' && held())
    return metrics.observe(
      surface + '_paused_write',
      () =>
        new Response(
          new URL(req.url).searchParams.get('lang') === 'tr'
            ? 'UptimeFinch bakımda. Lütfen bir dakika sonra tekrar deneyin.'
            : 'UptimeFinch maintenance. Try again in one minute.',
          {
            status: 503,
            headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' },
          }
        )
    );
  return metrics.route(surface, apps[surface], req);
});
let failures = 0,
  stopping = false;
const active = new Set<Promise<string>>();
function schedule(name: string, delay: number, fn: () => string | Promise<string>) {
  async function run() {
    if (stopping) return;
    if (!held() || ((name === 'publish' || name === 'dns') && recovering())) {
      const pending = metrics.task(name, fn);
      active.add(pending);
      const result = await pending;
      active.delete(pending);
      if (result === 'failed') failures++;
    }
    if (!stopping) setTimeout(() => void run(), delay).unref();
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
shutdown(
  () => db.close(),
  () => {
    stopping = true;
    return Promise.allSettled(active);
  }
);
