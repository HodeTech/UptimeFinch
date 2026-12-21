import fs from 'node:fs';
import type { Database } from '../db/database.ts';
import { PLANS, commercialAgreement } from './commercial.ts';
import { utcNow } from './registry.ts';
import { ensureDirectory, safeDataPath, type StoreManager } from '../db/stores.ts';
import { atomicFile } from '../lib/atomic-file.ts';

export function syntheticAddress(value: string): string {
  const split = value.trim().split('@');
  const [local, domain] = split;
  if (split.length !== 2 || !local || !domain || local.length > 64 || value.length > 254 ||
      !/^[A-Za-z0-9_+][A-Za-z0-9_.+-]*$/u.test(local) ||
      !/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.(?:test|example)$/iu.test(domain)) {
    throw new RangeError('use a synthetic email address such as visitor@example.test');
  }
  return `${local}@${domain.toLowerCase()}`;
}

/** Keep the submitted spelling for mail, but share consent limits and suppressions across case variants. */
export function addressIdentity(value: string): string {
  return syntheticAddress(value).toLowerCase();
}

export interface SinkMessage {
  id: string;
  kind: 'verification' | 'notice';
  to: string;
  subject: string;
  text: string;
  verificationUrl?: string;
  preferencesUrl?: string;
  unsubscribeUrl?: string;
  pageUrl?: string;
}

export class LocalMailSink {
  constructor(private readonly directory: string) {}

  put(message: SinkMessage): string {
    syntheticAddress(message.to);
    ensureDirectory(this.directory);
    const destination = safeDataPath(this.directory, `${message.id}.json`);
    const payload = JSON.stringify(message);
    if (fs.existsSync(destination)) {
      if (fs.readFileSync(destination, 'utf8') !== payload) throw new Error('sink message identity conflicts');
    } else {
      atomicFile(destination, payload);
    }
    return `local-${message.id}`;
  }

  remove(id: string): void {
    fs.rmSync(safeDataPath(this.directory, `${id}.json`), { force: true });
  }

  receipt(id: string): string | undefined {
    try {
      const file = safeDataPath(this.directory, `${id}.json`);
      if (fs.statSync(file).size > 16_384) return undefined;
      const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as SinkMessage;
      return copy.id === id && copy.kind === 'notice' ? `local-${id}` : undefined;
    } catch { return undefined; }
  }

  minimize(id: string): void {
    const file = safeDataPath(this.directory, `${id}.json`);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 16_384) throw new Error('notice copy is invalid');
      const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as { id?: string; kind?: string; minimized?: boolean };
      if (copy.id !== id || copy.kind !== 'notice') throw new Error('notice copy identity changed');
      if (copy.minimized === true && Object.keys(copy).length === 3) return;
      atomicFile(file, JSON.stringify({ id, kind: 'notice', minimized: true }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

/** Count an unresolved handoff until a definitive refusal. Serialize with the registry writer. */
export function reserveMail(stores: StoreManager, orgId: string, id: string): boolean {
  const agreement = commercialAgreement(stores, orgId);
  if (!agreement) return true;
  const period = utcNow(stores.config.clock).slice(0, 7);
  const db = stores.registry;
  if (db.get('SELECT 1 FROM mail_reservations WHERE message_id=? AND org_id=?', [id, orgId])) return true;
  const used = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM mail_reservations WHERE org_id=? AND period=?', [orgId, period])!;
  if (used.n >= PLANS[agreement.plan].email) return false;
  db.run('INSERT INTO mail_reservations VALUES (?,?,?)', [id, orgId, period]);
  return true;
}

/** A committed queue lets failed file operations retry without undoing revocation. */
export function cleanNotices(db: Database, sink: LocalMailSink): void {
  for (const row of db.all<{ id: string; remove: number }>('SELECT * FROM notice_cleanup ORDER BY rowid LIMIT 100')) {
    try {
      if (row.remove === 1) sink.remove(row.id);
      else sink.minimize(row.id);
      db.run('DELETE FROM notice_cleanup WHERE id=? AND remove=?', [row.id, row.remove]);
    } catch {
      // Move persistent failures behind the other pending copies.
      db.run('UPDATE notice_cleanup SET rowid=(SELECT MAX(rowid)+1 FROM notice_cleanup) WHERE id=?', [row.id]);
    }
  }
}
