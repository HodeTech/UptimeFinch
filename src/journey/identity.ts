import { randomInt, randomUUID } from 'node:crypto';
import type { StoreManager } from '../db/stores.ts';
import {
  decryptText,
  encryptText,
  generateTotpSecret,
  hashPassword,
  hmacSha256Hex,
  randomToken,
  safeEqualText,
  sha256Hex,
  totpStep,
  verifyPassword,
} from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { PLAN_CATALOG, PLANS, type Plan } from '../services/commercial.ts';
import { syntheticAddress } from '../services/mail.ts';

export const minute = 60_000;
export const ref = () => 'f-' + randomUUID().replaceAll('-', '');
export function address(value: string) {
  const result = syntheticAddress(value).toLowerCase();
  ensure(!result.endsWith('@finch.test'));
  return result;
}
function errorCode(status: number) {
  if (status === 403) return 'scope';
  if (status === 409) return 'conflict';
  return 'invalid';
}
export function ensure(value: unknown, status = 422): asserts value {
  if (!value) throw new AppError(status, errorCode(status), 'Check this step.');
}
export function label(value: string, limit = 100) {
  ensure(value.trim() && value.length <= limit && !/[<>\p{Cc}\p{Cf}]/u.test(value));
  return value.trim();
}
export function plan(value: string): value is Plan {
  return Object.hasOwn(PLANS, value);
}
export interface Profile {
  name: string;
  company: string;
  email: string;
  zone: string;
  plan: Plan;
  catalog: string;
}
export interface Account extends Profile {
  id: string;
  password: string;
  verified: number;
  factor: string | null;
  last_step: number;
  elevated: number;
}
export type Stage = 'email' | 'enroll' | 'login' | 'ready';
export interface Session {
  token: string;
  subject: string;
  stage: Stage;
  csrf: string;
  expires: number;
  issued: number;
  pending: string | null;
}
type Sink = (id: string, email: string, code: string, until: number) => void;
export class Identity {
  readonly db;
  get now() {
    return this.stores.config.clock();
  }
  private get key() {
    return this.stores.config.secret;
  }
  constructor(
    readonly stores: StoreManager,
    private readonly deliver: Sink
  ) {
    this.db = stores.registry;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS applicants(
        id TEXT PRIMARY KEY,name TEXT,company TEXT,email TEXT UNIQUE,zone TEXT,plan TEXT,catalog TEXT,
        password TEXT,verified INTEGER DEFAULT 0,factor TEXT,last_step INTEGER DEFAULT -1,
        elevated INTEGER DEFAULT 0, created INTEGER);
      CREATE TABLE IF NOT EXISTS entry_sessions(token TEXT PRIMARY KEY,subject TEXT REFERENCES applicants(id) ON DELETE CASCADE,
        stage TEXT,csrf TEXT,expires INTEGER,issued INTEGER,pending TEXT);
      CREATE INDEX IF NOT EXISTS entry_owner ON entry_sessions(subject);
      CREATE TABLE IF NOT EXISTS plan_intent(token TEXT PRIMARY KEY REFERENCES entry_sessions(token) ON DELETE CASCADE,plan TEXT);
      CREATE TABLE IF NOT EXISTS account_retry(id TEXT PRIMARY KEY,attempts INTEGER,due INTEGER);
      CREATE TABLE IF NOT EXISTS challenges(subject TEXT PRIMARY KEY REFERENCES applicants(id) ON DELETE CASCADE,
        digest TEXT,issued INTEGER,attempts INTEGER);
      CREATE TABLE IF NOT EXISTS recovery_keys(subject TEXT REFERENCES applicants(id) ON DELETE CASCADE, digest TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS entry_budget(bucket TEXT PRIMARY KEY, count INTEGER, until_ms INTEGER);
      CREATE TABLE IF NOT EXISTS account_mail(id TEXT PRIMARY KEY, subject TEXT, kind TEXT, at INTEGER, sent INTEGER);
      CREATE TABLE IF NOT EXISTS journey_audit(seq INTEGER PRIMARY KEY, at INTEGER, actor TEXT, action TEXT, target TEXT);`);
  }

  event(actor: string, action: string, target: string) {
    this.db.run('INSERT INTO journey_audit(at,actor,action,target) VALUES(?,?,?,?)', [this.now, actor, action, target]);
  }
  notify(id: string, subject: string, kind: string) {
    this.db.run('INSERT OR IGNORE INTO account_mail VALUES(?,?,?,?,NULL)', [id, subject, kind, this.now]);
  }
  account(id: string) {
    const row = this.db.get<Account>('SELECT * FROM applicants WHERE id=?', [id]);
    ensure(row, 401);
    return row;
  }
  noticeCurrent?: (id: string, kind: string) => boolean;
  flush(deliver: (id: string, email: string, kind: string) => void) {
    const rows = this.db.all<{ id: string; subject: string; kind: string; attempts: number }>(
      `SELECT m.*,COALESCE(r.attempts,0) attempts FROM account_mail m
      LEFT JOIN account_retry r USING(id) WHERE sent IS NULL AND COALESCE(r.due,0)<=? AND COALESCE(r.attempts,0)<6 ORDER BY at LIMIT 25`,
      [this.now]
    );
    for (const row of rows) {
      try {
        if (this.noticeCurrent && !this.noticeCurrent(row.id, row.kind)) {
          this.db.run('DELETE FROM account_retry WHERE id=?', [row.id]);
          this.db.run('DELETE FROM account_mail WHERE id=? AND sent IS NULL', [row.id]);
          continue;
        }
        deliver(row.id, this.account(row.subject).email, row.kind);
        this.db.run('UPDATE account_mail SET sent=? WHERE id=?', [this.now, row.id]);
      } catch {
        this.db.run('INSERT OR REPLACE INTO account_retry VALUES(?,?,?)', [
          row.id,
          row.attempts + 1,
          this.now + minute * 2 ** row.attempts,
        ]);
        this.event('account-sink', 'delivery.held', row.id);
      }
    }
  }
  intent(s: Session) {
    return this.db.get<{ plan: Plan }>('SELECT plan FROM plan_intent WHERE token=?', [s.token])?.plan;
  }
  private budget(name: string, max: number) {
    const key = hmacSha256Hex(this.key, 'entry:' + name);
    this.db.run('DELETE FROM entry_budget WHERE until_ms<=?', [this.now]);
    const count = this.db.get<{ count: number }>(
      `INSERT INTO entry_budget VALUES(?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`,
      [key, this.now + 10 * minute]
    );
    ensure(count && count.count <= max, 429);
  }
  supportBudget(actor: string, action: 'open' | 'reply') {
    this.budget('support:' + action + ':' + actor, action === 'open' ? 10 : 30);
  }
  fresh(s: Session, input: string) {
    ensure(s.stage === 'ready' && s.expires > this.now, 403);
    if (s.issued + 5 * minute > this.now) return;
    this.budget('refresh:' + s.subject, 6);
    this.db.transaction(() => {
      const a = this.account(s.subject);
      ensure(a.factor && a.verified, 403);
      const step = totpStep(decryptText(this.key, 'mfa:' + a.id, a.factor), input.trim(), this.now);
      ensure(step !== null && step > a.last_step, 403);
      this.db.run('UPDATE applicants SET last_step=? WHERE id=?', [step, a.id]);
      ensure(
        this.db.run("UPDATE entry_sessions SET issued=? WHERE token=? AND subject=? AND stage='ready' AND expires>?", [
          this.now,
          s.token,
          a.id,
          this.now,
        ]).changes,
        403
      );
      this.event(a.id, 'identity.reverified', a.id);
    });
    s.issued = this.now;
  }
  private rotate(id: string, stage: Stage, prior?: Session) {
    const intent = prior && this.intent(prior);
    if (prior) this.logout(prior);
    if (stage === 'enroll') this.db.run("DELETE FROM entry_sessions WHERE subject=? AND stage='enroll'", [id]);
    const token = randomToken();
    this.db.run('INSERT INTO entry_sessions VALUES(?,?,?,?,?,?,?)', [
      sha256Hex(token),
      id,
      stage,
      randomToken(),
      this.now + (stage === 'ready' ? 30 : 10) * minute,
      this.now,
      stage === 'enroll' ? encryptText(this.key, 'setup:' + id, generateTotpSecret()) : null,
    ]);
    if (intent) this.db.run('INSERT INTO plan_intent VALUES(?,?)', [sha256Hex(token), intent]);
    return token;
  }
  issueLinkedAccount(id: string, ageMs:number, offer?: Plan) {
    return this.db.transaction(() => {
      const a = this.account(id);
      ensure(a.verified && a.factor, 403);
      this.db.run('DELETE FROM entry_sessions WHERE expires<=?', [this.now]);
      const token = this.rotate(id, 'ready');
      this.db.run('UPDATE entry_sessions SET issued=issued-? WHERE token=?', [ageMs, sha256Hex(token)]);
      if (offer) this.db.run('INSERT INTO plan_intent VALUES(?,?)', [sha256Hex(token), offer]);
      this.event(id, 'identity.federated', id);
      return token;
    });
  }
  session(token: string) {
    const session = this.db.get<Session>('SELECT * FROM entry_sessions WHERE token=? AND expires>?', [
      sha256Hex(token),
      this.now,
    ]);
    ensure(session, 401);
    return session;
  }
  logout(s: Session) {
    this.db.run('DELETE FROM entry_sessions WHERE token=?', [s.token]);
  }
  async enter(email: string, password: string, network: string, profile?: Profile) {
    this.budget('network:' + network, 60);
    ensure(password.length >= 12 && password.length <= 256);
    const to = address(email);
    this.budget('address:' + to, 10);
    this.db.run('DELETE FROM entry_sessions WHERE expires<=?', [this.now]);
    this.db.run('DELETE FROM applicants WHERE verified=0 AND created<=?', [this.now - 1440 * minute]);
    const current = this.db.get<Account>('SELECT * FROM applicants WHERE email=?', [to]);
    if (!profile) {
      const valid = current
        ? await verifyPassword(password, current.password)
        : await hashPassword(password).then(() => false);
      ensure(current && valid, 401);
      return this.db.transaction(() => {
        const fresh = this.account(current.id);
        ensure(fresh.password === current.password, 401);
        if (fresh.factor) return this.rotate(fresh.id, 'login');
        return this.rotate(fresh.id, fresh.verified ? 'enroll' : 'email');
      });
    }
    ensure(plan(profile.plan) && profile.catalog === PLAN_CATALOG && profile.zone.length < 80);
    const zone = new Intl.DateTimeFormat('en', { timeZone: profile.zone }).resolvedOptions().timeZone;
    const hash = await hashPassword(password);
    const id = ref();
    const added = this.db.run(
      `INSERT OR IGNORE INTO applicants(id,name,company,email,zone,plan,catalog,password,created)
      VALUES(?,?,?,?,?,?,?,?,?)`,
      [id, label(profile.name), label(profile.company), to, zone, profile.plan, profile.catalog, hash, this.now]
    );
    // A duplicate signup must never hand out an existing enrollment session.
    if (!added.changes) return null;
    const token = this.rotate(id, 'email');
    this.send(this.session(token));
    return token;
  }
  send(s: Session) {
    ensure(s.stage === 'email' && !this.account(s.subject).verified, 403);
    ensure(!this.db.get('SELECT 1 FROM challenges WHERE subject=? AND issued>?', [s.subject, this.now - minute]), 429);
    this.budget('send:' + s.subject, 5);
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const at = this.now;
    const wrote = this.db.run(
      `INSERT INTO challenges VALUES(?,?,?,0) ON CONFLICT(subject) DO UPDATE
      SET digest=excluded.digest,issued=excluded.issued,attempts=0 WHERE issued<=?`,
      [s.subject, hmacSha256Hex(this.key, 'mail:' + s.subject + ':' + code), at, at - minute]
    );
    ensure(wrote.changes, 429);
    this.db.run('UPDATE entry_sessions SET expires=? WHERE token=?', [at + 10 * minute, s.token]);
    try {
      this.deliver(s.subject, this.account(s.subject).email, code, at + 10 * minute);
    } catch {
      this.db.run('DELETE FROM challenges WHERE subject=?', [s.subject]);
      this.event(s.subject, 'mail.held', s.subject);
      return false;
    }
    return true;
  }
  setup(s: Session) {
    ensure(
      s.stage === 'enroll' &&
        s.pending &&
        s.expires > this.now &&
        this.db.get('SELECT 1 FROM entry_sessions WHERE token=?', [s.token]),
      403
    );
    return decryptText(this.key, 'setup:' + s.subject, s.pending);
  }
  prove(s: Session, input: string, network: string, recover = false): { token: string; codes: string[] } {
    this.budget('proof:' + network, 80);
    this.budget('factor:' + s.subject, 12);
    const a = this.account(s.subject);
    const code = input.trim();
    ensure(
      this.db.get('SELECT 1 FROM entry_sessions WHERE token=? AND expires>? AND stage=?', [s.token, this.now, s.stage]),
      401
    );
    if (s.stage === 'email') {
      const challenge = this.db.get<{ digest: string }>(
        `UPDATE challenges SET attempts=attempts+1
        WHERE subject=? AND attempts<5 AND issued>? RETURNING digest`,
        [a.id, this.now - 10 * minute]
      );
      ensure(
        !a.verified && challenge && safeEqualText(challenge.digest, hmacSha256Hex(this.key, 'mail:' + a.id + ':' + code)),
        403
      );
      return this.db.transaction(() => {
        this.db.run('DELETE FROM challenges WHERE subject=?', [a.id]);
        this.db.run('UPDATE applicants SET verified=1 WHERE id=?', [a.id]);
        const token = this.rotate(a.id, 'enroll', s);
        this.db.run("DELETE FROM entry_sessions WHERE subject=? AND stage='email'", [a.id]);
        return { token, codes: [] };
      });
    }
    ensure(a.verified && (s.stage === 'login' || s.stage === 'enroll'), 403);
    return this.db.transaction(() => {
      if (recover) {
        ensure(
          s.stage === 'login' &&
            !a.elevated &&
            this.db.get('SELECT 1 FROM recovery_keys WHERE subject=? AND digest=?', [a.id, sha256Hex(a.id + code)]),
          403
        );
        this.db.run('DELETE FROM recovery_keys WHERE subject=?', [a.id]);
        this.db.run('DELETE FROM entry_sessions WHERE subject=?', [a.id]);
        this.db.run('UPDATE applicants SET factor=NULL,last_step=-1 WHERE id=?', [a.id]);
        this.notify(ref(), a.id, 'recovery');
        return { token: this.rotate(a.id, 'enroll'), codes: [] };
      }
      const enrolling = s.stage === 'enroll';
      ensure(enrolling ? !a.factor : a.factor, 403);
      const secret = enrolling ? this.setup(s) : decryptText(this.key, 'mfa:' + a.id, a.factor!);
      const step = totpStep(secret, code, this.now);
      ensure(step !== null && step > a.last_step, 403);
      const codes: string[] = [];
      if (enrolling) {
        this.db.run('DELETE FROM entry_sessions WHERE subject=? AND token<>?', [a.id, s.token]);
        for (let i = 0; i < 6; i++) {
          const recovery = randomToken(12);
          this.db.run('INSERT INTO recovery_keys VALUES(?,?)', [a.id, sha256Hex(a.id + recovery)]);
          codes.push(recovery);
        }
      }
      this.db.run('UPDATE applicants SET factor=?,last_step=? WHERE id=?', [
        encryptText(this.key, 'mfa:' + a.id, secret),
        step,
        a.id,
      ]);
      this.event(a.id, enrolling ? 'identity.enrolled' : 'identity.login', a.id);
      return { token: this.rotate(a.id, 'ready', s), codes };
    });
  }
}
