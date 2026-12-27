import { hostnameFile } from './bindings.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Database } from '../db/database.ts';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { DAY_MS, formatUtc, parseUtc } from '../domain/time.ts';
import { atomicFile } from '../lib/atomic-file.ts';
import { randomToken, safeEqualText, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { documentHtml, escapeHtml, timeTag } from '../web/html.ts';

interface BulletinCopy {
  version: number;
  title: string;
  updated: string;
  nextCheck: string;
  text: string;
  main: string;
  lang: 'en' | 'tr';
  withdrawn?: true;
}

function safeHost(name: string) {
  const host = canonicalizeHostname(name);
  if (!host.endsWith('-bulletin.localhost')) throw new AppError(422, 'invalid', 'independent synthetic bulletin host required');
  return host;
}

function safeMain(value: string, host: string): string {
  if (typeof value !== 'string' || value.length > 1024 || /[\p{Cc}\p{Cf}]/u.test(value) || !URL.canParse(value)) {
    throw new AppError(422, 'invalid', 'invalid main address');
  }
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.endsWith('.localhost') || url.hostname === host ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new AppError(422, 'invalid', 'a distinct synthetic main address is required');
  return url.href;
}

export class BulletinReader {
  constructor(private readonly publicDir: string, private readonly clock: () => number) {}

  copy(hostname: string): BulletinCopy | undefined {
    try {
      const file = safeDataPath(this.publicDir, hostnameFile(safeHost(hostname)));
      if (fs.statSync(file).size > 8_192) return undefined;
      const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as BulletinCopy;
      if (!Number.isSafeInteger(copy.version) || copy.version < 1 || typeof copy.title !== 'string' ||
          typeof copy.text !== 'string' || !['en','tr'].includes(copy.lang) || parseUtc(copy.nextCheck) <= parseUtc(copy.updated) ||
          (copy.withdrawn !== undefined && copy.withdrawn !== true)) return undefined;
      safeMain(copy.main, hostname);
      return copy;
    } catch { return undefined; }
  }

  read(hostname: string): Response | undefined {
    const copy = this.copy(hostname);
    if (!copy) return undefined;
    const tr = copy.lang === 'tr';
    const passed = this.clock() >= parseUtc(copy.nextCheck);
    const title = tr ? 'Bağımsız durum duyurusu' : 'Independent status bulletin';
    const main = safeMain(copy.main, hostname);
    return new Response(documentHtml({ title: copy.title, lang: copy.lang, header: `<strong>${title}</strong>`,
      main: `<h1>${escapeHtml(copy.title)}</h1><p>${tr ? 'Son güncelleme' : 'Last update'} ${timeTag(copy.updated, copy.lang)}</p>
      <p class="notice-copy">${escapeHtml(copy.text)}</p>${copy.withdrawn ? '' :
        `<p>${passed ? (tr ? 'Yeni doğrulama bekleniyor' : 'Updated verification pending') : (tr ? 'Sonraki kontrol' : 'Next check')} ${timeTag(copy.nextCheck, copy.lang)}</p>`}`,
      footer: copy.withdrawn ? undefined : `<a href="${escapeHtml(main)}">${tr ? 'Ana durum sayfası' : 'Main status page'}</a>`,
    }), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'X-UptimeFinch-Bulletin': hostname,
      ...(copy.withdrawn ? { 'X-UptimeFinch-Withdrawn': 'true' } : { 'X-UptimeFinch-Main': new URL(main).hostname }),
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } });
  }
}

export class BulletinPublisher {
  private readonly custody: Database;
  private readonly publicDir: string;
  private readonly reader: BulletinReader;

  constructor(private readonly directory: string, private readonly clock: () => number) {
    this.publicDir = path.join(directory, 'public');
    this.reader = new BulletinReader(this.publicDir, clock);
    this.custody = new Database(path.join(directory, 'custody', 'bulletins.sqlite'), [{ version: 1, name: 'separate-bulletin-authority', sql: `
      CREATE TABLE custody (hostname TEXT PRIMARY KEY, publisher TEXT NOT NULL, digest TEXT NOT NULL, version INTEGER NOT NULL);
      CREATE TABLE publication_log (id TEXT PRIMARY KEY, hostname TEXT NOT NULL, publisher TEXT NOT NULL,
        channel TEXT NOT NULL, at TEXT NOT NULL, previous_revision INTEGER NOT NULL, revision INTEGER NOT NULL);
    ` }], clock);
  }

  provision(hostname: string, publisher: string, title: string, mainUrl: string, stageCustody?: (token: string) => void): string {
    const host = safeHost(hostname);
    const main = safeMain(mainUrl, host);
    if (!isContractId(publisher) || typeof title !== 'string' || !title.trim() || /[\p{Cc}\p{Cf}]/u.test(title) || title.length > 240) throw new AppError(422, 'invalid', 'invalid bulletin setup');
    return this.custody.transaction(() => {
      if (this.custody.get('SELECT hostname FROM custody WHERE hostname=?', [host]) || this.reader.copy(host)) {
        throw new AppError(409, 'conflict', 'bulletin already assigned');
      }
      const token = randomToken();
      const now = Math.floor(this.clock() / 1_000) * 1_000;
      stageCustody?.(token);
      this.custody.run('INSERT INTO custody VALUES (?,?,?,1)', [host, publisher, sha256Hex(token)]);
      this.write(host, { version: 1, title, text: 'This bulletin carries dated updates during a publication interruption.',
        updated: formatUtc(now), nextCheck: formatUtc(now + DAY_MS), main, lang: 'en' });
      return token;
    });
  }

  publish(input: { hostname: string; publisher: string; token: string; expected: number; text: string; lang: 'en' | 'tr'; nextCheck: number; withdraw?: true },
    stageReplacement?: (replacement: { token: string; version: number }) => void) {
    const host = safeHost(input.hostname);
    if ((input.withdraw !== undefined && input.withdraw !== true) || !Number.isSafeInteger(input.nextCheck) ||
        typeof input.text !== 'string' || /[\p{Cc}\p{Cf}]/u.test(input.text.replace(/[\t\n\r]/gu, '')) || !input.text.trim() || input.text.length > 1_000 || /[<>]|\/\/|\b(?:https?|javascript|data|ftp|mailto):/iu.test(input.text) ||
        !['en','tr'].includes(input.lang)) throw new AppError(422, 'invalid', 'bulletin requires bounded plain wording');
    return this.custody.transaction(() => {
      const credential = this.custody.get<{ publisher: string; digest: string; version: number }>(
        'SELECT publisher,digest,version FROM custody WHERE hostname=?', [host]);
      const old = this.reader.copy(host);
      const now = Math.floor(this.clock() / 1_000) * 1_000;
      if (!credential || !old || credential.publisher !== input.publisher || !safeEqualText(credential.digest, sha256Hex(input.token))) {
        throw new AppError(403, 'auth', 'independent bulletin authorization required');
      }
      if (old.withdrawn) throw new AppError(409, 'conflict', 'withdrawn bulletin is read-only');
      if (input.expected !== credential.version || input.expected !== old.version) throw new AppError(412, 'version', 'bulletin requires readback reconciliation');
      if (input.nextCheck <= now || input.nextCheck > now + DAY_MS) throw new AppError(422, 'invalid', 'invalid next verification time');
      const version = old.version + 1;
      const token = randomToken();
      const updated = formatUtc(now);
      stageReplacement?.({ token, version });
      this.custody.run('UPDATE custody SET digest=?,version=? WHERE hostname=?', [sha256Hex(token), version, host]);
      this.custody.run('INSERT INTO publication_log VALUES (?,?,?,?,?,?,?)',
        [`bulletin-${randomUUID()}`, host, input.publisher, 'independent-local', updated, old.version, version]);
      ensureDirectory(path.join(this.directory, 'previous'));
      atomicFile(safeDataPath(this.directory, 'previous', `${sha256Hex(host)}-${old.version}.json`), JSON.stringify(old));
      this.write(host, { ...old, text: input.text, lang: input.lang, version, updated, nextCheck: formatUtc(input.nextCheck), withdrawn: input.withdraw });
      return { token, version };
    });
  }

  recoverReplacement(input: { hostname: string; publisher: string; oldToken: string; nextToken: string; version: number }): boolean {
    const host = safeHost(input.hostname);
    return this.custody.transaction(() => {
      const row = this.custody.get<{ publisher: string; digest: string; version: number }>('SELECT * FROM custody WHERE hostname=?', [host]);
      const current = this.reader.copy(host);
      if (!row || row.publisher !== input.publisher || current?.version !== input.version) return false;
      const digest = sha256Hex(input.nextToken);
      if (row.version === input.version && safeEqualText(row.digest, digest)) return true;
      if (row.version + 1 !== input.version || !safeEqualText(row.digest, sha256Hex(input.oldToken))) return false;
      this.custody.run('UPDATE custody SET digest=?,version=? WHERE hostname=?', [digest, input.version, host]);
      this.custody.run('INSERT INTO publication_log VALUES (?,?,?,?,?,?,?)', [
        `bulletin-${randomUUID()}`, host, input.publisher, 'reconciled-local', current.updated, row.version, input.version,
      ]);
      return true;
    });
  }

  private write(hostname: string, copy: BulletinCopy): void {
    ensureDirectory(this.publicDir);
    atomicFile(safeDataPath(this.publicDir, hostnameFile(hostname)), JSON.stringify(copy));
  }

  close() { this.custody.close(); }
}
