import { teamRole } from './team/authority.ts';
import { projection, windowDays } from './reader-data/projection.ts';
import { finishEmptyFanout } from './editorial/bridge.ts';
import { metadata, projectThreads, verifyThreads } from './editorial/project.ts';
import { publicLabels } from './branding/locale-data.ts';
import { presentBrand, recordVisibleBrand } from './branding/model.ts';
import { verifyLogo } from './branding/files.ts';
import { detach, invalidate, materialize, prune } from './reader-data/blocks-writer.ts';
import { requireArchiveReady } from './reader-data/archive.ts';
import { available } from './subscribers/journal.ts';
import { AppError } from '../lib/errors.ts';
import { Resolver } from 'node:dns/promises';
import { identity, services } from './identity.ts';
import { sha256Hex } from '../lib/crypto.ts';
import {
  existsSync,
  readFileSync,
  fsyncSync,
  openSync,
  closeSync,
  renameSync,
  writeFileSync,
  rmSync,
  chmodSync,
} from 'node:fs';
import { parse } from 'tldts';
import { PLANS, type Plan } from '../domain/plans.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { check, clean, day, field, plan, type Store, type Actor } from './core.ts';
import {
  validSnapshot,
  colors,
  languages,
  locales,
  type Notice,
  type Setup,
  type Snapshot,
  type Language,
} from './public.ts';

export interface PageRecord {
  id: string;
  version: number;
  domain: string;
  owner: string;
  host: string;
  settings: string;
  state: 'submitted' | 'changes' | 'active';
  reason: string;
  proof: string;
  updated: number;
  verified: number;
  checked: number;
  dirty: number;
}
export interface Contract {
  domain: string;
  owner: string;
  plan: Plan;
  trialEnd: number;
  until: number;
}
export const oneLine = (raw: string, max = 64) => {
  check(typeof raw === 'string' && !/[\r\n\u2028\u2029]/u.test(raw));
  return clean(raw, max).replace(/\s+/gu, ' ');
};
function valid(value: unknown, key: string): asserts value {
  if (!value) throw new AppError(422, 'invalid', 'Invalid setting', { detail: { key } });
}
const setupKeys = ['color', 'host', 'languages', 'plan', 'primary', 'services', 'title', 'version'] as const;
export function validate(v: unknown) {
  const raw = v as Setup;
  check(
    raw &&
      typeof raw === 'object' &&
      Object.keys(raw).length === setupKeys.length &&
      setupKeys.every((key) => Object.hasOwn(raw, key)) &&
      raw.version === 1
  );
  const title = oneLine(raw.title),
    offer = plan(oneLine(raw.plan));
  let host = '';
  try {
    host = canonicalizeHostname(raw.host);
  } catch {
    valid(false, 'host');
  }
  const info = parse(host, { allowPrivateDomains: true });
  valid(
    info.isIcann && info.subdomain && info.domain && info.domain !== 'uptimefinch.com' && host.length <= 238,
    'host'
  );
  valid(
    Array.isArray(raw.services) && raw.services.length > 0 && raw.services.length <= PLANS[offer].components,
    'services'
  );
  const services = raw.services.map((n) => {
    try {
      return oneLine(n, 64);
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      throw new AppError(422, 'invalid', 'Invalid service name', { detail: { key: 'service-name' } });
    }
  });
  valid(new Set(services.map((s) => s.toLowerCase())).size === services.length, 'services');
  const list = raw.languages;
  valid(
    Array.isArray(list) &&
      list.length > 0 &&
      list.every((k) => typeof k === 'string' && Object.hasOwn(languages, k)) &&
      new Set(list).size === list.length &&
      list.includes(raw.primary),
    'languages'
  );
  check(typeof raw.color === 'string' && Object.hasOwn(colors, raw.color));
  const settings: Setup = {
    version: 1,
    title,
    plan: offer,
    host,
    services,
    languages: list,
    primary: raw.primary,
    color: raw.color,
  };
  return { settings, domain: info.domain };
}
export function fromFields(f: URLSearchParams) {
  return validate({
    version: 1,
    title: field(f, 'title'),
    host: field(f, 'host'),
    plan: field(f, 'plan'),
    services: field(f, 'services')
      .split(/\r?\n/u)
      .filter((s) => s.trim()),
    languages: locales.filter((l) => field(f, 'show_' + l) === 'on'),
    primary: field(f, 'primary'),
    color: field(f, 'color'),
  });
}
export function mayPublish(store: Store, r: PageRecord, id: string) {
  return (
    !store.config.operations ||
    teamRole(store, r.domain, id, 'publisher', r.id) ||
    teamRole(store, r.domain, id, 'backup', r.id)
  );
}
function pageRole(store: Store, r: PageRecord, user?: Actor) {
  if (!user) return 'reviewer';
  if (store.config.operations) {
    if (r.owner === user.id && teamRole(store, r.domain, user.id, 'admin', r.id)) return 'owner';
    if (mayPublish(store, r, user.id)) return 'editor';
    if (teamRole(store, r.domain, user.id, 'responder', r.id)) return 'responder';
    if (teamRole(store, r.domain, user.id, 'viewer', r.id)) return 'viewer';
    return;
  }
  if (user.id === r.owner) return 'owner';
  const role = store.db.get<{ role: string }>('SELECT role FROM members WHERE page=? AND principal=?', [r.id, user.id])
    ?.role;
  return role === 'editor' || role === 'viewer' || role === 'responder' ? role : undefined;
}
export function getPage(store: Store, id: string, user?: Actor, version?: string) {
  const r = store.db.get<PageRecord>('SELECT * FROM pages WHERE id=?', [id]);
  check(r, 404);
  const role = pageRole(store, r, user);
  check(role, 403);
  if (version !== undefined) check(String(r.version) === version, 409);
  const settings = JSON.parse(r.settings) as Setup;
  const contract =
    r.state === 'active'
      ? store.db.get<Contract>('SELECT * FROM platforms WHERE domain=? AND owner=?', [r.domain, r.owner])
      : undefined;
  return { r, role, settings, contract };
}
export function messages(store: Store, id: string): Notice[] {
  requireArchiveReady(store);
  // Choose the last state including withdrawals before joining the visible
  // archive. Removing a resolution must not bring an older incident back.
  return store.db
    .all<
      Omit<Notice, 'translations' | 'stale' | 'affected' | 'current'> & {
        translations: string;
        stale: string;
        affected: string;
        current: string;
        candidate?: string;
        edition: number;
      }
    >(
      `WITH latest AS MATERIALIZED (SELECT a.publicKey,s.notice
       FROM service a JOIN page_identity i USING(page) JOIN archive_state s USING(page,binding,publicKey)
       WHERE a.page=? AND a.retiredAt IS NULL),
      chosen(id) AS (SELECT notice FROM (SELECT notice FROM current_archive WHERE page=? ORDER BY published DESC,notice DESC LIMIT 30)
       UNION SELECT notice FROM latest
       UNION SELECT notice FROM editorial_event JOIN page_identity USING(page,binding) WHERE page=? AND head=1 AND active=1
       UNION SELECT notice FROM (SELECT notice FROM editorial_event JOIN page_identity USING(page,binding) WHERE page=? AND head=1 ORDER BY seq DESC LIMIT 30))
      SELECT n.id,n.service,n.kind,n.translations,n.stale,n.at,n.edited,c.report,c.event,c.revision,
        t.candidate,t.revision edition,CASE WHEN t.notice IS NULL THEN c.revision>c.membershipChanges+1 ELSE json_extract(t.candidate,'$.change')='correction' END AS wasCorrected,json_group_array(a.label) affected,
        json_group_array(a.label) FILTER (WHERE l.notice=n.id OR t.active=1) current
      FROM chosen CROSS JOIN notices n ON n.page=? AND n.id=chosen.id
      CROSS JOIN current_archive c ON c.page=n.page AND c.notice=n.id
      CROSS JOIN notice_scope s ON s.page=n.page AND s.notice=n.id
      CROSS JOIN service a ON a.page=s.page AND a.publicKey=s.publicKey AND a.retiredAt IS NULL
      LEFT JOIN latest l ON l.publicKey=a.publicKey
      LEFT JOIN editorial_event t ON t.page=c.page AND t.binding=c.binding AND t.notice=n.id AND t.head=1
      WHERE t.notice IS NULL OR s.publicKey IN (SELECT value FROM json_each(t.candidate,'$.keys'))
      GROUP BY n.id ORDER BY n.id DESC`,
      [id, id, id, id, id]
    )
    .map(({ candidate, edition, ...r }) => ({
      ...r,
      ...(candidate ? { story: metadata(JSON.parse(candidate), r.edited, edition) } : {}),
      current: JSON.parse(r.current),
      affected: JSON.parse(r.affected),
      stale: JSON.parse(r.stale),
      translations: JSON.parse(r.translations),
    }));
}
export function frontPage(store: Store, page: string, plan: Plan) {
  const days = windowDays(store, page, identity(store, page).binding, plan);
  const firstDay = (Math.floor(store.now / day) - days + 1) * day;
  const items = messages(store, page);
  const required = items.filter((n) => n.current?.length && (n.kind === 'incident' || n.kind === 'maintenance'));
  check(required.length <= 80, 409);
  const selected = new Set(required.map((n) => n.id));
  for (const n of items.toSorted((a, b) => (b.story?.at ?? b.at) - (a.story?.at ?? a.at) || b.id - a.id)) {
    if (selected.size >= 80) break;
    if ((n.story?.at ?? n.at) >= firstDay) selected.add(n.id);
  }
  return items.filter((n) => selected.has(n.id));
}
export function touch(store: Store, id: string, actor: Actor, action: string) {
  store.db.run('UPDATE pages SET dirty=1,retry=0,version=version+1,updated=? WHERE id=?', [store.now, id]);
  store.event(actor.id, action, id, 'publication', { page: id });
}
export const authorized = (store: Store, r: Pick<PageRecord, 'host' | 'verified'>) =>
  !!store.config.hosts?.includes(r.host) && r.verified + day > store.now;
export function publishOne(store: Store, dir: string, interrupted?: () => void) {
  if (store.continuity?.paused) return false;
  const row = store.db.get<PageRecord>(
    "SELECT * FROM pages WHERE dirty=1 AND state='active' AND retry<=? ORDER BY updated,id LIMIT 1",
    [store.now]
  );
  if (!row) return false;
  try {
    return project(store, dir, row, interrupted);
  } catch (error) {
    store.db.run('UPDATE pages SET retry=? WHERE id=? AND version=?', [store.now + 60000, row.id, row.version]);
    store.event('writer', 'projection_failed', row.id, 'publication', { page: row.id }, 'failed');
    throw error;
  }
}
interface Switch {
  page: string;
  binding: number;
  version: number;
  payload: string;
  sequences: string;
  started: number;
}

// A crash can occur after atomic installation and before the receipt
// transaction. Recognize only the exact readable, claim-bound generation.
// A fresh build and normal readback are still required for delivery.
function recoverVisibility(store: Store, row: PageRecord, dir: string, pending: Switch) {
  const editions: [string, number][] = [];
  try {
    const snapshot = materialize(dir, JSON.parse(pending.payload) as Snapshot);
    if (snapshot.binding !== pending.binding || !validSnapshot(snapshot, row.host)) return;
    verifyLogo(dir, snapshot);
    verifyThreads(dir, snapshot, (report, revision) => editions.push([report, revision]));
  } catch {
    // Missing or corrupt sidecars must be rebuilt under current authority.
    return;
  }
  // A single interrupted switch can contain multiple approved versions
  // per report. Its delivery sequence list only covers the newest one.
  const remember = store.db.raw.prepare(`INSERT OR IGNORE INTO editorial_readback
   SELECT t.page,t.seq,? FROM archive_report a JOIN editorial_event t USING(page,binding,notice)
   WHERE a.page=? AND a.binding=? AND a.report=? AND t.revision=? AND t.candidate IS NOT NULL`);
  for (const [report, revision] of editions) remember.run(pending.started, row.id, pending.binding, report, revision);
}
// The synthetic continuity window preserves an already verified publication.
// Commercial actions still use the original half-open term, including renewal.
export function readUntil(store: Store, contract: Contract, row: PageRecord) {
  const until = contract.until + (store.config.operations ? day : 0);
  return Math.min(until, row.verified + day);
}
function prepare(store: Store, row: PageRecord, contract: Contract, dir: string) {
  requireArchiveReady(store);
  const { db } = store;
  const id = identity(store, row.id);
  const pending = db.get<Switch>('SELECT * FROM projection_switch WHERE page=?', [row.id]);
  if (pending) {
    // A staged generation may predate a grant or map change. Rebuild every time.
    // When the prior file is still in place the rename never exposed this payload.
    // A missing root alone is inconclusive. A matching staging file, however,
    // cannot survive its own successful atomic rename.
    const path = dir + '/' + row.host + '.json';
    const staged = path + '.tmp';
    if (pending.binding === id.binding && pending.started >= 0) {
      const root = existsSync(path);
      const changed = root
        ? readFileSync(path, 'utf8') !== pending.payload
        : existsSync(staged) && readFileSync(staged, 'utf8') === pending.payload;
      if (changed) db.run('UPDATE projection_switch SET started=-1 WHERE page=?', [row.id]);
      else if (root) recoverVisibility(store, row, dir, pending);
    }
    db.run('DELETE FROM projection_switch WHERE page=?', [row.id]);
  }
  const { settings: s } = getPage(store, row.id);
  const labels = services(store, row.id);
  check(labels.length === s.services.length && labels.every((x) => s.services.includes(x.label)), 503);
  const data = projection(store, row.id, id.binding, s.languages, contract.plan);
  const items = frontPage(store, row.id, contract.plan).map(({ stale: _private, ...n }) => ({
    ...n,
    translations: Object.fromEntries(
      s.languages.map((l) => {
        check(n.translations[l] && !_private?.includes(l), 503);
        return [l, n.translations[l]];
      })
    ),
  }));
  const payload: Snapshot = {
    data,
    title: s.title,
    host: s.host,
    primary: s.primary,
    color: s.color,
    languages: s.languages,
    services: s.services,
    subscribe: store.config.subscribers ? available(store) : undefined,
    page: id.alias,
    binding: id.binding,
    items,
    expires: readUntil(store, contract, row),
    version: row.version,
  };
  const sequences = db
    .all<{ seq: number }>(
      `SELECT max(seq) seq FROM publication_event
    WHERE page=? AND binding=? AND seq>? AND eventId IN (SELECT value FROM json_each(?)) GROUP BY eventId ORDER BY seq`,
      [row.id, id.binding, id.visible, JSON.stringify(items.map((n) => n.id))]
    )
    .map((x) => x.seq);
  payload.labels = publicLabels(store, row.id, id.binding);
  presentBrand(store, row, { ...s, plan: contract.plan }, payload, dir);
  const reviewed = projectThreads(store, row.id, payload, dir);
  check(validSnapshot(payload, row.host), 503);
  const value = JSON.stringify(detach(dir, payload));
  check(Buffer.byteLength(value) <= 4194304, 503);
  // A negative value means the durable intent has not reached rename.
  // Only a visible or uncertain switch may fence the eventual receipt.
  const started = -1;
  db.run('INSERT INTO projection_switch VALUES(?,?,?,?,?,?)', [
    row.id,
    id.binding,
    row.version,
    value,
    JSON.stringify(sequences),
    started,
  ]);
  return {
    page: row.id,
    binding: id.binding,
    version: row.version,
    payload: value,
    reviewed,
    sequences: JSON.stringify(sequences),
    started,
  };
}
function project(store: Store, dir: string, row: PageRecord, interrupted?: () => void) {
  check(canonicalizeHostname(row.host) === row.host, 503);
  const { db } = store;
  const contract = db.get<Contract>('SELECT * FROM platforms WHERE owner=? AND domain=?', [row.owner, row.domain]);
  const path = dir + '/' + row.host + '.json',
    temp = path + '.tmp';
  if (!authorized(store, row) || !contract || readUntil(store, contract, row) <= store.now) {
    invalidate(dir, row.host);
    db.transaction(() => {
      db.run('DELETE FROM projection_switch WHERE page=?', [row.id]);
      db.run('UPDATE pages SET dirty=0,verified=0 WHERE id=?', [row.id]);
    });
    return true;
  }
  store.invalidateProjection ??= (host) => invalidate(dir, host);
  const entry = db.transaction(() => prepare(store, row, contract, dir));
  try {
    const digest = sha256Hex(entry.payload);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== entry.payload) {
      rmSync(temp, { force: true });
      writeFileSync(temp, entry.payload, { mode: 0o600, flag: 'wx', flush: true });
      chmodSync(temp, 0o640);
      entry.started = store.now;
      db.run('UPDATE projection_switch SET started=? WHERE page=?', [entry.started, row.id]);
      try {
        renameSync(temp, path);
      } catch (error) {
        db.run('UPDATE projection_switch SET started=-1 WHERE page=?', [row.id]);
        throw error;
      }
      const fd = openSync(dir, 'r');
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      interrupted?.();
    }
    db.transaction(() => {
      const value = readFileSync(path, 'utf8');
      const snapshot = materialize(dir, JSON.parse(value) as Snapshot);
      check(value === entry.payload && validSnapshot(snapshot, row.host) && snapshot.expires > store.now, 503);
      verifyLogo(dir, snapshot);
      verifyThreads(dir, snapshot);
      for (const seq of entry.reviewed)
        db.run('INSERT INTO editorial_readback VALUES(?,?,?)', [row.id, seq, store.now]);
      recordVisibleBrand(store, row.id, snapshot);
      check(identity(store, row.id).binding === entry.binding, 503);
      const sequences = JSON.parse(entry.sequences) as number[];
      const prior = new Map(
        db
          .all<{ seq: number; started: number }>(
            'SELECT seq,started FROM publication_fence WHERE page=? AND binding=?',
            [row.id, entry.binding]
          )
          .map((r) => [r.seq, r.started])
      );
      for (const seq of sequences) {
        const at = Math.min(prior.get(seq) ?? entry.started, entry.started);
        db.run('INSERT INTO publication_receipt VALUES(?,?,?,?)', [row.id, seq, at, digest]);
        finishEmptyFanout(store, row.id, seq);
      }
      if (sequences.length) {
        // Resolve every gap within this switch, including revisions outside the reader's bounded history.
        db.run(
          `INSERT INTO publication_skip SELECT e.page,e.seq,'superseded',? FROM publication_event e JOIN page_identity i USING(page)
          WHERE e.page=? AND e.seq>i.visible AND e.seq<=? AND NOT EXISTS(SELECT 1 FROM publication_receipt r WHERE r.page=e.page AND r.seq=e.seq)`,
          [entry.started, row.id, sequences.at(-1)!]
        );
        db.run('UPDATE page_identity SET visible=max(visible,?) WHERE page=?', [sequences.at(-1)!, row.id]);
      }
      check(
        db.run('DELETE FROM projection_switch WHERE page=? AND binding=? AND version=?', [
          row.id,
          entry.binding,
          entry.version,
        ]).changes,
        503
      );
      db.run('DELETE FROM publication_fence WHERE page=?', [row.id]);
      const current =
        db.get<{ generation: number }>('SELECT generation FROM m1_cursor WHERE page=? AND binding=?', [
          row.id,
          entry.binding,
        ])?.generation ?? 0;
      if (
        snapshot.data?.measurement === current &&
        !!snapshot.subscribe === available(store) &&
        snapshot.expires === readUntil(store, contract, row)
      )
        db.run('UPDATE pages SET dirty=0,retry=0 WHERE id=? AND version=? AND verified=?', [
          row.id,
          entry.version,
          row.verified,
        ]);
    });
    const saved = JSON.parse(entry.payload) as Snapshot;
    prune(
      dir,
      row.host,
      [...(saved.data?.blocks ?? []), ...Object.values(saved.data?.threads ?? {}).flat()],
      saved.brand?.logo
    );
  } finally {
    rmSync(temp, { force: true });
  }
  return true;
}
export const recordName = (domain: string) => '_uptimefinch.' + domain;
export async function verifyDomain(store: Store, r: PageRecord) {
  return (await probe(store, r)) === true;
}
async function probe(store: Store, r: PageRecord): Promise<boolean | null> {
  if (!store.config.hosts?.includes(r.host)) return false;
  if (store.config.prove) return store.config.prove(r.domain, r.host, r.proof);
  if (store.config.operations) return null;
  const resolver = new Resolver({ timeout: 2000, tries: 2 });
  try {
    const [tokens, edges] = await Promise.all([
      resolver.resolveTxt(recordName(r.domain)),
      resolver.resolveCname(r.host),
    ]);
    return (
      tokens.some((x) => x.join('') === r.proof) &&
      edges.length === 1 &&
      edges[0]!.toLowerCase() === 'edge.uptimefinch.com'
    );
  } catch (e) {
    return ['ENOTFOUND', 'ENODATA'].includes((e as NodeJS.ErrnoException).code ?? '') ? false : null;
  }
}
export async function refreshOne(store: Store, recovery = () => false) {
  // During grace a check may only renew a proof that is still valid when it finishes.
  const eligible = `EXISTS (SELECT 1 FROM platforms a JOIN platform_term t USING(domain)
    WHERE a.domain=p.domain AND a.owner=p.owner AND t.retired IS NULL
      AND (a.until>? OR (? AND a.until>? AND p.verified>0 AND p.verified>?)))`;
  const window = (at: number) => [at, Number(!!store.config.operations), at - day, at - day];
  const started = store.now;
  const r = store.db.get<PageRecord>(
    `SELECT p.* FROM pages p WHERE p.state='active' AND p.host IN (SELECT value FROM json_each(?))
      AND ${eligible} AND p.verified<=? AND p.checked<=?
      AND (p.verified>0 OR NOT EXISTS (SELECT 1 FROM team_transfer x WHERE x.domain=p.domain))
      ORDER BY p.checked LIMIT 1`,
    [JSON.stringify(store.config.hosts ?? []), ...window(started), started - 10 * 60000, started - 5 * 60000]
  );
  if (!r) return 'idle';
  const valid = await probe(store, r);
  const allowed = !!store.config.hosts?.includes(r.host);
  // Editorial revisions do not change DNS identity. A newer ownership decision must still win.
  const now = store.now;
  if (store.continuity?.paused || (store.onHold() && !recovery())) return 'idle';
  const result = store.db.transaction(() =>
    store.db.run(
      `UPDATE pages AS p SET checked=?,verified=CASE WHEN ? THEN ? WHEN ? THEN verified ELSE 0 END,dirty=1,retry=0
      WHERE id=? AND state='active' AND owner=? AND host=? AND domain=? AND proof=? AND checked=? AND verified=?
      AND ${eligible}`,
      [
        now,
        Number(valid === true && allowed),
        now,
        Number(valid === null && allowed),
        r.id,
        r.owner,
        r.host,
        r.domain,
        r.proof,
        r.checked,
        r.verified,
        ...window(now),
      ]
    )
  );
  if (!result.changes) return 'idle';
  return valid && allowed ? 'verified' : 'unconfirmed';
}
export const allTranslations = (langs: Language[], ns: Notice[]) =>
  langs.every((l) => ns.every((n) => n.translations[l] && !n.stale?.includes(l)));
