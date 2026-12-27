import { profiles } from './hodeconnect/catalog.ts';
import { connect, loadIdentities } from './hodeconnect/client.ts';
import { worker as mailWorker } from './hodeconnect/worker.ts';
import { cleanMail } from './hodeconnect/monitor.ts';
import { rotation } from './monitoring/rotation.ts';
import { sep } from 'node:path';
import { restrictedReader } from './restricted/reader.ts';
import { origin as privateOrigin } from './restricted/federation.ts';
import { closeRestricted, reconcileRestricted } from './restricted/storage.ts';
import { Continuity } from './operations/continuity.ts';
import { reminderWork } from './operations/deadlines.ts';
import { qualification } from './operations/qualification.ts';
import { runCalendar } from './editorial/calendar.ts';
import { editorialCleanup } from './editorial/engine-store.ts';
import { cleanBrands } from './branding/model.ts';
import { cleanArchive } from './reader-data/archive.ts';
import { randomUUID } from 'node:crypto';
import { validateDutyRoster, validateMonitoringSettings } from './monitoring/config.ts';
import { cleanSources, sourceWork } from './monitoring/sources.ts';
import { observations, cleanIntake } from './monitoring/intake.ts';
import { observerWork, drainObservers } from './monitoring/observer.ts';
import { evaluateOne, cleanHistory } from './monitoring/evaluate.ts';
import { alertWork, cleanCases } from './monitoring/cases.ts';
import { Journal, reconcile, available } from './subscribers/journal.ts';
import { gateway } from './subscribers/gateway.ts';
import { fanout, runDelivery } from './subscribers/worker.ts';
import { cleanSubscriptions } from './subscribers/ledger.ts';
import { origin } from './subscribers/routes.ts';
import {
  realpathSync,
  rmSync,
  writeFileSync,
  utimesSync,
  accessSync,
  constants,
  lstatSync,
  readdirSync,
} from 'node:fs';
import {
  runDir,
  bind,
  hosts,
  metrics,
  monitor,
  publicDirectory,
  shutdown,
  config,
  held,
  recovering,
} from './runtime.ts';
import { check, productionSettings, Store, type Settings, type Surface, origins } from './core.ts';
import { portals, subscriptions } from './app.ts';
import { invalidate } from './reader-data/blocks-writer.ts';
import { publishOne, refreshOne } from './publication.ts';
import { deliver, resend } from './mail.ts';
import { gauges } from './diagnostics.ts';

const shared = publicDirectory();
const state = process.env.STATE_DIRECTORY;
check(state?.startsWith('/'));
const settings = config('production.json') as Settings & { mailKey?: string };
productionSettings(settings);
const { staff, monitoring, secret, from, mailKey, subscribers, customers = [] } = settings;
validateMonitoringSettings(settings, hosts);
const rotate = monitoring?.rotateGrants ? rotation(monitoring) : undefined;
// A missing rotation file closes monitoring without taking the portals down.
if (rotate) await metrics.task('grant_rotation', rotate);
accessSync(shared, constants.W_OK | constants.X_OK);
const database = state + '/platform.sqlite';
const controls = readdirSync(process.env.UF_CONTROL!);
const file = lstatSync(database, { throwIfNoEntry: false });
check(
  file?.isFile() ||
    (!file && controls.includes('initialize') && controls.includes('hold') && !controls.includes('enrolled'))
);
const maintenance = settings.profile === 'shared-cx33';
if (maintenance) {
  check(controls.includes('hold') && hosts.length === 0 && process.env.UF_JOURNAL?.startsWith('/'), 503);
  if (!file) check(controls.includes('initialize-customer-ledger'), 503);
}
const offline = import.meta.sharedCX33
  ? undefined
  : settings.operations && !maintenance
    ? qualification(runDir)
    : undefined;
const store = new Store(database, {
  profile: settings.profile,
  hodeConnect: settings.hodeConnect,
  transfer: settings.transfer,
  staff,
  monitoring,
  retention: settings.retention,
  operations: settings.operations,
  enterprise: settings.enterprise,
  prove: offline?.prove,
  secret,
  from,
  hosts,
  customers,
  ...(subscribers ? { subscribers } : {}),
});
const db = store.db;
validateDutyRoster(db.raw, settings);
store.onHold = () => maintenance || held() || !!store.continuity?.paused;
store.invalidateProjection = (host) => invalidate(shared, host);
check(db.get<{ quick_check: string }>('PRAGMA quick_check(1)')?.quick_check === 'ok');
db.run("UPDATE pages SET dirty=1 WHERE state='active'");
const ledgerDirectory = process.env.UF_CUSTOMER_LEDGER ?? '';
let continuity: Continuity | undefined;
if (settings.operations) {
  check(
    ledgerDirectory.startsWith('/') && lstatSync(ledgerDirectory, { throwIfNoEntry: false })?.isDirectory(),
    503
  );
  const root = realpathSync(ledgerDirectory) + sep;
  const data = realpathSync(state!) + sep;
  check(!root.startsWith(data) && !data.startsWith(root) && (lstatSync(ledgerDirectory).mode & 0o077) === 0, 503);
  continuity = new Continuity(
    store,
    ledgerDirectory + '/continuity.sqlite',
    controls.includes('initialize-customer-ledger') && !db.get('SELECT 1 FROM continuity_anchor')
  );
  reconcileRestricted(store);
} else check(!db.get('SELECT 1 FROM continuity_anchor'), 503);
const apps = portals(store, metrics);
const send = import.meta.sharedCX33 ? undefined : (offline?.send ?? (mailKey ? resend(mailKey) : undefined));
let journal: Journal | undefined;
let visitor: ReturnType<typeof subscriptions> | undefined;
const journalDir = process.env.UF_JOURNAL;
let registryReady = false,
  lastAvailable = false;
function connectRegistry() {
  if (!journalDir?.startsWith('/')) return;
  try {
    if (!journal) {
      journal = new Journal(journalDir + '/revocations.sqlite', store.clock, !db.get('SELECT 1 FROM sender_control'));
      // A readable registry can still accept removal while reconciliation is held.
      visitor = subscriptions(store, journal, () => maintenance || held());
    }
    registryReady = reconcile(store, journal);
  } catch {
    registryReady = false;
    metrics.observe('subscriber_hold', () => new Response(null, { status: 503 }));
  }
  const current = registryReady && available(store);
  const marker = shared + '/.subscriber-ready';
  if (current) {
    const now = new Date();
    if (!lstatSync(marker, { throwIfNoEntry: false })) writeFileSync(marker, '', { flag: 'wx', mode: 0o640 });
    else utimesSync(marker, now, now);
  } else rmSync(marker, { force: true });
  if (lastAvailable !== current) {
    db.run("UPDATE pages SET dirty=1,retry=0 WHERE state='active'");
    lastAvailable = current;
  }
}
function registryHealthy() {
  if (!journalDir && !subscribers) return true;
  try {
    journal?.current();
    return !!journal && registryReady;
  } catch {
    return false;
  }
}
connectRegistry();
await bind('subscriptions', (req) => {
  if (req.headers.get('host') !== new URL(origin).host) return new Response(null, { status: 404 });
  if (!visitor) connectRegistry();
  if (!visitor)
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  return metrics.route('subscribe', visitor, req);
});
// Only the writer account can reach this socket. No route from the public proxy.
if (monitoring) {
  const ingest = observations(store);
  await bind('observations', (req) =>
    held()
      ? Response.json(
          { error: 'unavailable', reference: 'ref-' + randomUUID() },
          { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } }
        )
      : metrics.route('observations', ingest, req)
  );
}
const routes = new Map(Object.entries(origins).map(([key, value]) => [new URL(value).host, key as Surface]));
if (settings.operations && !maintenance) {
  const restricted = restrictedReader(store);
  await bind('restricted', (req) => {
    if (req.headers.get('host') !== new URL(privateOrigin).host) return new Response(null, { status: 404 });
    const uri = new URL(req.url);
    const local = new Request(privateOrigin + uri.pathname + uri.search, req);
    return metrics.route('restricted', restricted, local);
  });
}
await bind('portals', (req) => {
  const surface = routes.get(req.headers.get('host') ?? '');
  if (!surface) return new Response(null, { status: 404 });
  if (!maintenance && req.method === 'POST' && store.onHold())
    return metrics.observe(surface + '_paused_write', () => {
      const url = new URL(req.url);
      const headers = { 'Retry-After': '60', 'Cache-Control': 'no-store' };
      if (surface === 'management' && url.pathname.startsWith('/v1/pages/'))
        return Response.json({ error: 'unavailable', reference: 'ref-' + randomUUID() }, { status: 503, headers });
      return new Response(
        url.searchParams.get('lang') === 'tr'
          ? 'UptimeFinch bakımda. Lütfen bir dakika sonra tekrar deneyin.'
          : 'UptimeFinch maintenance. Try again in one minute.',
        { status: 503, headers }
      );
    });
  return metrics.route(surface, apps[surface], req);
});
let failures = 0,
  stopping = false;
const active = new Set<Promise<string>>();
function schedule(name: string, delay: number, fn: () => string | Promise<string>) {
  async function run() {
    if (stopping) return;
    if (
      name === 'grant_rotation' ||
      name === 'retention' ||
      name === 'customer_retention' ||
      name === 'revocations' ||
      (!maintenance && !held() && (!store.continuity?.paused || name === 'exit_retry')) ||
      (!maintenance && (name === 'publish' || name === 'dns') && recovering()) ||
      (!maintenance && name.startsWith('hc_') && !store.continuity?.paused && recovering(true))
    ) {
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
if (journalDir) {
  if (subscribers) {
    const transport = gateway(subscribers);
    schedule('audience', 500, () => (registryReady && fanout(store) ? 'queued' : 'idle'));
    schedule('subscriber', Math.ceil(1000 / subscribers.rate), () =>
      journal && registryReady && available(store) ? runDelivery(store, journal, transport, held) : 'idle'
    );
  }
  schedule('revocations', 1500, () => {
    connectRegistry();
    return registryReady ? 'idle' : 'failed';
  });
  schedule('retention', 60000, () => {
    if (journal) cleanSubscriptions(store, journal);
    return 'idle';
  });
}
if (monitoring) {
  if (rotate) schedule('grant_rotation', 5000, rotate);
  schedule('source', 500, () => {
    let result = sourceWork(store);
    for (let i = 1; i < 16 && result === 'active'; i++) {
      const next = sourceWork(store);
      if (next === 'idle') break;
      result = next;
    }
    return result;
  });
  for (const region of ['a', 'b'] as const)
    if (monitoring.regions?.[region] || monitoring.observer?.[region])
      schedule('observer_' + region, 1000, () => observerWork(store, region));
}
schedule('maintenance', 1000, () => (runCalendar(store) ? 'advanced' : 'idle'));
schedule('evaluation', 500, () => evaluateOne(store));
schedule('staff_signal', 500, () => alertWork(store));
let turn = 0;
if (store.continuity) schedule('exit_retry', 1000, () => store.continuity!.retry());
if (continuity)
  schedule('customer_retention', 60000, () => {
    if (store.onHold()) store.expireCustomerData();
    return 'idle';
  });
if (store.config.operations && !maintenance) schedule('terms', 1000, () => reminderWork(store));
if (offline)
  schedule('offline', 60000, () => {
    offline.purge();
    return 'idle';
  });
if (!import.meta.sharedCX33 && settings.hodeConnect) {
  for (const profile of profiles) {
    const route = settings.hodeConnect[profile];
    if (!route) continue;
    const owner = route.eventOwner ?? profile;
    const task = mailWorker(store, profile, (part) => connect(profile, route, loadIdentities(part === 'write' ? profile : owner),
      (operation,status,ms,id) => metrics.mail(profile,operation,status,ms,id)), () => !maintenance && recovering(true));
    const name = 'hc_' + profile;
    schedule(name, 400, task.work);
    schedule(name + '_cancel', 400, task.cancel);
    schedule(name + '_lookup', 600, task.lookup);
    schedule(name + '_status', 600, task.status);
    if (profile === owner) {
      schedule(name + '_events', 400, task.events);
      schedule(name + '_proof', 1000, task.proof);
    }
  }
}
if (!send && settings.hodeConnect && db.get("SELECT 1 FROM letters WHERE state='queued' AND expires>?", [store.now]))
  throw new Error('Unexpired legacy mail queue. Retain the hold and reconcile before removing the previous sender.');
if (send) schedule('mail', 550, () => deliver(store, send, ++turn % 4 !== 0));
schedule('publish', 500, () => (publishOne(store, shared) ? 'written' : 'idle'));
schedule('dns', 5000, () => refreshOne(store, recovering));
schedule('monitor_retention', 5000, () => {
  cleanHistory(store);
  cleanIntake(store);
  return 'done';
});
schedule('housekeeping', 60000, () => {
  cleanArchive(store);
  cleanBrands(store);
  editorialCleanup(store);
  cleanSources(store);
  cleanCases(store);
  cleanMail(store);
  store.cleanup();
  return 'done';
});
const sample = () =>
  metrics.sample({
    ...gauges(store),
    worker_failures_total: failures,
    subscriber_registry_hold: Number(!registryHealthy() || (!!subscribers && !available(store))),
    writes_paused: Number(store.onHold()),
    continuity_paused: Number(!!store.continuity?.paused),
    shared_hold: Number(
      maintenance && lstatSync(process.env.UF_CONTROL + '/hold', { throwIfNoEntry: false })?.isFile()
    ),
  });
sample();
setInterval(sample, 15000).unref();
await monitor(
  () => {
    if (!registryReady && held()) connectRegistry();
    return !!db.get('SELECT 1') && registryHealthy();
  },
  () => available(store)
);
shutdown(
  () => {
    closeRestricted(store);
    continuity?.db.close();
    offline?.close();
    journal?.db.close();
    db.close();
  },
  () => {
    stopping = true;
    return Promise.allSettled(active).then(() => drainObservers(store));
  }
);
