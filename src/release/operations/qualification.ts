import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, openSync, rmSync } from 'node:fs';
import { check, minute } from '../core.ts';
import type { Delivery } from '../mail.ts';

// Runtime-only fixtures for a disposable writer. Never serve this file or
// include it in a restore. The harness supplies the exact ownership response.
export function qualification(runtime: string) {
  check(process.env.UF_DISPOSABLE === '1', 503);
  const file = runtime + '/qualification.sqlite';
  rmSync(file, { force: true });
  closeSync(openSync(file, 'wx', 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE inbox(recipient TEXT PRIMARY KEY,code TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE ownership(domain TEXT,host TEXT,proof TEXT,expires INTEGER,PRIMARY KEY(domain,host));`);
  function purge() {
    db.prepare('DELETE FROM inbox WHERE expires<=?').run(Date.now());
    db.prepare('DELETE FROM ownership WHERE expires<=?').run(Date.now());
  }
  const send: Delivery = async (_id, body) => {
    const { to, text } = JSON.parse(body);
    const code = /^([0-9]{8})\n/u.exec(text)?.[1];
    if (!code || !/\.(?:test|invalid)$/u.test(to[0])) return 'held';
    db.prepare('INSERT OR REPLACE INTO inbox VALUES(?,?,?)').run(to[0], code, Date.now() + 10 * minute);
    return 'accepted';
  };
  async function prove(domain: string, host: string, proof: string) {
    if (!/(^|\.)example\.(?:com|org|net)$/u.test(domain) || !host.endsWith('.' + domain)) return false;
    return !!db
      .prepare('SELECT 1 FROM ownership WHERE domain=? AND host=? AND proof=? AND expires>? AND expires<=?')
      .get(domain, host, proof, Date.now(), Date.now() + 15 * minute);
  }
  function close() {
    db.close();
    rmSync(file);
  }
  return { send, prove, close, purge };
}
