import { lstatSync, realpathSync, openSync, closeSync, constants } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { TransientDeliveryError, type Channel } from './channel.ts';

interface Item {
  seq: number;
  scope: string;
  body: string;
  until: number | null;
  attempt: number;
  due: number;
  expires: number;
}
const lifetime = 15 * 60000;
const lease = 15000;
const delays = [2000, 5000, 15000, 30000, 60000];

// Only authorized observations cross this boundary. Never queue a start grant,
// a diagnostic, the target URL, credentials, or an HTTP response body.
export class ProbeOutbox {
  private readonly db: DatabaseSync;
  lost = 0;
  constructor(
    directory: string,
    private readonly clock = Date.now
  ) {
    const dir = lstatSync(directory);
    if (
      !dir.isDirectory() ||
      realpathSync(directory) !== directory ||
      dir.uid !== process.getuid?.() ||
      dir.mode & 0o077
    )
      throw new Error('Private collector state directory required');
    const file = join(directory, 'observations.sqlite');
    closeSync(
      openSync(file, constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600)
    );
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== dir.uid || stat.mode & 0o077)
      throw new Error('Invalid collector store');
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=3000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS pending(
        seq INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT NOT NULL,body TEXT NOT NULL,
        until INTEGER,attempt INTEGER NOT NULL,due INTEGER NOT NULL,expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS next_pending ON pending(due);`);
    this.lost += Number(this.db.prepare('DELETE FROM pending WHERE expires<=?').run(this.clock()).changes);
  }

  close() {
    this.db.close();
  }

  wrap(scope: string, peer: Channel, expires: number): Channel {
    return {
      producer: peer.producer,
      submit: async (path, body, until) => {
        if (path === '/v1/checks') return peer.submit(path, body, until);
        const now = this.clock();
        const payload = JSON.stringify(body);
        if (Buffer.byteLength(payload) > 8192 || expires <= now) throw new Error('Expired or oversized sample');
        this.db.exec('BEGIN IMMEDIATE');
        let item: Item;
        try {
          item = this.db
            .prepare('INSERT INTO pending(scope,body,until,attempt,due,expires) VALUES(?,?,?,0,?,?) RETURNING *')
            .get(scope, payload, until ?? null, now + lease, Math.min(expires, now + lifetime)) as unknown as Item;
          this.lost += Number(
            this.db
              .prepare(
                'DELETE FROM pending WHERE seq IN (SELECT seq FROM pending ORDER BY seq DESC LIMIT -1 OFFSET 1800)'
              )
              .run().changes
          );
          this.db.exec('COMMIT');
        } catch (error) {
          this.db.exec('ROLLBACK');
          throw error;
        }
        return this.send(item, peer);
      },
    };
  }

  async drain(peers: ReadonlyMap<string, Channel>) {
    const now = this.clock();
    const due = this.db
      .prepare(
        'SELECT * FROM pending WHERE due<=? AND expires>? AND scope IN (SELECT value FROM json_each(?)) ORDER BY due,seq LIMIT 40'
      )
      .all(now, now, JSON.stringify([...peers.keys()])) as unknown as Item[];
    const claimed = new Set<string>();
    const work = due.map(async (item) => {
      const peer = peers.get(item.scope);
      // Changed or removed scopes never inherit pending receipts.
      if (!peer || claimed.has(item.scope)) return;
      if (
        !this.db.prepare('UPDATE pending SET due=? WHERE seq=? AND due=?').run(now + lease, item.seq, item.due)
          .changes
      )
        return;
      claimed.add(item.scope);
      await this.send(item, peer);
    });
    const results = await Promise.allSettled(work);
    return results.filter((r) => r.status === 'rejected').length;
  }

  private async send(item: Item, peer: Channel) {
    const body = JSON.parse(item.body);
    const remove = () => this.db.prepare('DELETE FROM pending WHERE seq=?').run(item.seq);
    try {
      const reply = await peer.submit('/v1/observations', body, item.until ?? undefined);
      if (reply.id !== body.id || !['stored', 'duplicate'].includes(String(reply.state)))
        throw new Error('Invalid receipt');
      remove();
      return reply;
    } catch (error) {
      if (!(error instanceof TransientDeliveryError)) {
        remove();
        this.lost++;
        throw error;
      }
      const delay = delays[Math.min(item.attempt, delays.length - 1)]!;
      const due = this.clock() + Math.max(error.retryMs, delay + randomInt(delay / 5 + 1));
      this.db.prepare('UPDATE pending SET due=?,attempt=attempt+1 WHERE seq=?').run(due, item.seq);
      // The retry worker owns the next attempt. No immediate in-process replay.
      throw new Error('Observation pending');
    }
  }
}
