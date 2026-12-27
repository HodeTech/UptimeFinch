// This bundle never imports the writer, account, tenant, or delivery stores.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  closeSync,
  lstatSync,
  openSync,
  fstatSync,
  fchmodSync,
  constants,
  mkdtempSync,
  linkSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { canonicalizeHostname } from '../domain/domains.ts';
import { parseStrictJson } from '../lib/strict-json.ts';

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Bulletin check failed');
}
function exact(text: string, keys: string[]) {
  const obj = parseStrictJson(text, 8192, 2);
  requireValid(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length &&
      keys.every((k) => Object.hasOwn(obj, k))
  );
  return obj;
}
function publicKey(value: string) {
  requireValid(typeof value === 'string');
  const key = createPublicKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'spki' });
  requireValid(
    key.asymmetricKeyType === 'ed25519' && key.export({ format: 'der', type: 'spki' }).toString('base64') === value
  );
  return key;
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const scopeKeys = ['scope', 'generation', 'host', 'primary'];
type Scope = { scope: string; generation: string; host: string; primary: string };
export function authority(input: string, witness: string) {
  const p = exact(input, [...scopeKeys, 'publisher', 'reviewer']) as Scope & { publisher: string; reviewer: string };
  requireValid(typeof p.scope === 'string' && /^[a-z][a-z0-9-]{1,47}$/u.test(p.scope));
  requireValid(typeof p.generation === 'string' && /^[a-f0-9]{32}$/u.test(p.generation));
  requireValid([p.host, p.primary].every((h) => canonicalizeHostname(h) === h) && p.host !== p.primary);
  requireValid(p.publisher !== p.reviewer);
  return { ...p, witness, author: publicKey(p.publisher), review: publicKey(p.reviewer), stamp: digest(input) };
}
type Authority = ReturnType<typeof authority>;
interface Update extends Scope {
  action: 'publish' | 'correct' | 'withdraw' | 'return';
  revision: number;
  previous: string;
  updated: number;
  next: number;
  expires: number;
  en: string;
  tr: string;
}
function plain(text: string) {
  return (
    typeof text === 'string' &&
    text.length > 0 &&
    Array.from(text).length <= 600 &&
    text.trim() === text &&
    text === text.normalize('NFC') &&
    !/[<>@\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|:\/\/|www\./iu.test(text)
  );
}
export function inspect(policy: Authority, raw: string) {
  const row = exact(raw, [
    ...scopeKeys,
    'action',
    'revision',
    'previous',
    'updated',
    'next',
    'expires',
    'en',
    'tr',
  ]) as Update;
  for (const key of scopeKeys as (keyof Scope)[]) requireValid(row[key] === policy[key]);
  requireValid(['publish', 'correct', 'withdraw', 'return'].includes(row.action));
  requireValid(
    [row.revision, row.updated, row.next, row.expires].every(Number.isSafeInteger) &&
      row.revision > 0 &&
      row.updated > 0 &&
      row.updated < row.next &&
      row.next <= row.expires &&
      row.expires - row.updated <= 86400000 &&
      row.expires < 8.64e15
  );
  requireValid(typeof row.previous === 'string' && /^[a-f0-9]{64}$/u.test(row.previous));
  if (row.action === 'withdraw' || row.action === 'return') requireValid(row.en === '' && row.tr === '');
  else requireValid(plain(row.en) && plain(row.tr));
  return row;
}
export interface Signed {
  raw: string;
  publisher: Uint8Array;
  reviewer: Uint8Array;
}
function verified(policy: Authority, copy: Signed) {
  const row = inspect(policy, copy.raw);
  const bytes = Buffer.from(copy.raw);
  requireValid(verify(null, bytes, policy.author, copy.publisher) && verify(null, bytes, policy.review, copy.reviewer));
  return row;
}
function connect(file: string, readOnly: boolean) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    requireValid(
      info.isFile() && info.nlink === 1 && !(info.mode & 0o7137) && (readOnly || info.uid === process.getuid?.())
    );
    const db = new DatabaseSync(file, { readOnly });
    try {
      const opened = lstatSync(file);
      requireValid(info.dev === opened.dev && info.ino === opened.ino);
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=500');
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  } finally {
    closeSync(fd);
  }
}
// Only completed databases can become visible. Publish without replacing
// another initializer's file. The two custody directories can be on different volumes.
function stage(file: string, setup: (db: DatabaseSync) => void) {
  const dir = mkdtempSync(join(dirname(file), '.bulletin-'));
  const temp = join(dir, 'state');
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try {
      fchmodSync(fd, 0o640);
    } finally {
      closeSync(fd);
    }
    const db = connect(temp, false);
    try {
      db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
      setup(db);
      db.exec('COMMIT');
    } finally {
      db.close();
    }
    linkSync(temp, file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function initialize(file: string, policy: Authority, rebuild = false) {
  requireValid(!lstatSync(file, { throwIfNoEntry: false }));
  if (rebuild) witness(policy, undefined, true);
  else
    stage(policy.witness, (record) => {
      record.exec(
        'CREATE TABLE receipt(stamp TEXT, revision INTEGER PRIMARY KEY, digest TEXT UNIQUE, applied INTEGER)'
      );
      record.prepare('INSERT INTO receipt VALUES(?,0,?,0)').run(policy.stamp, '0'.repeat(64));
    });
  stage(file, (db) => {
    db.exec(`CREATE TABLE origin(stamp TEXT PRIMARY KEY);
    CREATE TABLE current(id INTEGER PRIMARY KEY CHECK(id=1),raw TEXT,publisher BLOB,reviewer BLOB);
    CREATE TABLE audit(revision INTEGER PRIMARY KEY,digest TEXT UNIQUE,action TEXT,updated INTEGER,applied INTEGER);`);
    db.prepare('INSERT INTO origin VALUES(?)').run(policy.stamp);
  });
}
function witness(policy: Authority, revision?: number, recover = false) {
  const receipt = connect(policy.witness, !recover);
  try {
    const record =
      revision === undefined
        ? receipt
            .prepare('SELECT revision,digest,applied FROM receipt WHERE stamp=? ORDER BY revision DESC LIMIT 1')
            .get(policy.stamp)
        : receipt
            .prepare('SELECT revision,digest,applied FROM receipt WHERE stamp=? AND revision=?')
            .get(policy.stamp, revision);
    requireValid(record);
    return record;
  } finally {
    receipt.close();
  }
}
// Commit the independent floor first. A crash can only withhold visibility.
// CAS prevents concurrent copies of the same origin from advancing incompatible heads.
function advance(policy: Authority, row: Update, hash: string, now: number) {
  const db = connect(policy.witness, false);
  try {
    db.exec('PRAGMA synchronous=FULL');
    const updated = db
      .prepare(
        `INSERT INTO receipt SELECT stamp,?,?,? FROM receipt WHERE stamp=? AND revision=? AND digest=?
        AND revision=(SELECT max(revision) FROM receipt)`
      )
      .run(row.revision, hash, now, policy.stamp, row.revision - 1, row.previous);
    requireValid(updated.changes === 1);
  } finally {
    db.close();
  }
}
function checkHistory(db: DatabaseSync, policy: Authority, revision: number, recover: boolean) {
  const receipt = connect(policy.witness, !recover);
  try {
    const prior = receipt
      .prepare('SELECT revision,digest,applied FROM receipt WHERE stamp=? AND revision>0 ORDER BY revision')
      .iterate(policy.stamp);
    let n = 0;
    for (const row of db.prepare('SELECT revision,digest,applied FROM audit ORDER BY revision').iterate()) {
      const record = prior.next().value;
      requireValid(
        row.revision === ++n &&
          record &&
          row.revision === record.revision &&
          row.digest === record.digest &&
          row.applied === record.applied
      );
    }
    requireValid(n === revision);
  } finally {
    receipt.close();
  }
}
function head(db: DatabaseSync, policy: Authority, recover = false) {
  requireValid(db.prepare('SELECT stamp FROM origin').get()?.stamp === policy.stamp);
  const last = db.prepare('SELECT * FROM audit ORDER BY revision DESC LIMIT 1').get();
  const copy = db.prepare('SELECT * FROM current WHERE id=1').get() as unknown as Signed | undefined;
  if (!last) {
    requireValid(!copy);
    return;
  }
  requireValid(copy && digest(copy.raw) === last.digest);
  const row = verified(policy, copy);
  requireValid(row.revision === last.revision && row.updated === last.updated && row.action === last.action);
  checkHistory(db, policy, row.revision, recover);
  return { row, hash: digest(copy.raw) };
}
export function apply(file: string, policy: Authority, copy: Signed, clock = Date.now, replay = false) {
  const row = verified(policy, copy),
    hash = digest(copy.raw);
  const db = connect(file, false);
  try {
    db.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
    const prior = head(db, policy, true);
    const now = clock();
    const floor = witness(policy, undefined, true);
    const record = replay ? witness(policy, row.revision) : floor;
    const committed = record.revision === row.revision && record.digest === hash;
    if (replay) requireValid(committed);
    if (prior?.hash === hash) {
      requireValid(committed);
      return { revision: row.revision, hash, repeated: true, caughtUp: row.revision === floor.revision };
    }
    requireValid(row.previous === (prior?.hash ?? '0'.repeat(64)) && row.revision === (prior?.row.revision ?? 0) + 1);
    requireValid(row.updated >= (prior?.row.updated ?? 0) && row.updated <= now && (committed || now < row.next));
    const active = prior && (prior.row.action === 'publish' || prior.row.action === 'correct');
    if (row.action === 'publish') requireValid(!active || prior.row.expires <= row.updated);
    else if (row.action === 'withdraw') requireValid(prior && prior.row.action !== 'withdraw');
    else requireValid(active && (committed || prior.row.expires > now));
    db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(
      row.revision,
      hash,
      row.action,
      row.updated,
      committed ? record.applied! : now
    );
    db.prepare('INSERT OR REPLACE INTO current VALUES(1,?,?,?)').run(copy.raw, copy.publisher, copy.reviewer);
    if (!committed) advance(policy, row, hash, now);
    db.exec('COMMIT');
    return { revision: row.revision, hash, repeated: false, caughtUp: !replay || row.revision === floor.revision };
  } finally {
    db.close();
  }
}
function document(tr: boolean, title: string, content: string) {
  const lang = tr ? 'tr' : 'en';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/bulletin.css"></head><body><main><a lang="${tr ? 'en' : 'tr'}" href="${tr ? '/' : '/tr'}">${tr ? 'English' : 'Türkçe'}</a><h1>${title}</h1>${content}</main></body></html>`;
}
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function render(policy: Authority, file: string, host: string, path: string, clock = Date.now) {
  if (host === policy.host && path === '/bulletin.css') return { status: 200, body: 'body{font:1.15rem/1.6 system-ui;margin:7vh auto;padding:0 1rem;max-width:38rem;color:#102e28;background:#fffef8;overflow-wrap:anywhere}h1{line-height:1.15}a{color:#005945;padding:.5rem 0;display:inline-block}time{font-variant-numeric:tabular-nums}' };
  if (host !== policy.host || !['/', '/tr'].includes(path)) return { status: 404, body: '' };
  const tr = path === '/tr';
  const t = (en: string, turkish: string) => (tr ? turkish : en);
  const unavailable = { status: 503, body: document(tr, t('No current update', 'Güncel duyuru yok'), '') };
  try {
    const db = connect(file, true);
    let current;
    try {
      db.exec('BEGIN');
      current = head(db, policy);
      const floor = witness(policy);
      requireValid(current && current.hash === floor.digest && current.row.revision === floor.revision);
    } finally {
      db.close();
    }
    const now = clock();
    if (!current || current.row.updated > now || current.row.expires <= now) return unavailable;
    const row = current.row;
    if (row.action === 'withdraw')
      return { status: 410, body: document(tr, t('Notice withdrawn', 'Duyuru geri çekildi'), '') };
    const back = row.action === 'return';
    const title =
      policy.scope +
      ' · ' +
      (back
        ? t('Primary page restored', 'Ana sayfa yeniden erişilebilir')
        : row.action === 'correct'
          ? t('Corrected update', 'Düzeltilmiş duyuru')
          : t('Service update', 'Hizmet duyurusu'));
    const date = (ms: number) =>
      '<time datetime="' +
      new Date(ms).toISOString() +
      '">' +
      new Date(ms).toISOString().replace('T', ' ').replace('Z', ' UTC') +
      '</time>';
    const text = back
      ? '<a href="https://' +
        policy.primary +
        '/">' +
        t('Read the primary status page', 'Ana durum sayfasını aç') +
        '</a>'
      : escape(t(row.en, row.tr));
    const timing = back
      ? ''
      : '<p>' +
        (now >= row.next ? t('Update overdue', 'Güncelleme gecikti') : t('Next check', 'Sonraki kontrol')) +
        ' · ' +
        date(row.next) +
        '</p>';
    return {
      status: 200,
      body: document(
        tr,
        title,
        '<p>' +
          text +
          '</p><p>' +
          t('Revision', 'Sürüm') +
          ' ' +
          row.revision +
          ' · ' +
          date(row.updated) +
          '</p>' +
          timing +
          '<p>' +
          t('Valid until', 'Geçerlilik sonu') +
          ' · ' +
          date(row.expires) +
          '</p>'
      ),
    };
  } catch {
    return unavailable;
  }
}
