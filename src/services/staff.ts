import { mkdirSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicFile } from '../lib/atomic-file.ts';
import { randomUUID } from 'node:crypto';
import type { StoreManager } from '../db/stores.ts';
import { SECOND_MS, formatUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import {
  decryptText, deriveKey, encryptText, generateTotpSecret, hashPassword, hmacSha256Hex,
  randomToken, safeEqualText, totpStep, verifyPassword,
} from '../lib/crypto.ts';
import type { AuditService } from './audit.ts';
import { admitStaffSeat } from './commercial.ts';
import { covers, pageFor, type Scope } from './registry.ts';

export const ROLES = ['org_admin', 'product_operator', 'responder', 'communications_owner', 'privacy_reviewer'] as const;
export type Role = typeof ROLES[number];

export interface StaffGrant extends Scope {
  id: string;
  userId: string;
  role: Role;
}

interface GrantRow {
  id: string;
  user_id: string;
  role: Role;
  org_id: string;
  product_id: string | null;
  env_id: string | null;
  page_id: string | null;
}

interface UserRow {
  id: string;
  display_name: string;
  password_hash: string;
  totp_secret_encrypted: string;
  last_totp_step: number | null;
}

interface SessionRow {
  id: string;
  user_id: string;
  csrf_token: string;
  fresh_until: string | null;
  absolute_expires_at: string;
  requires_rotation: number;
  custody_json: string | null;
}

export interface StaffSession {
  id: string;
  userId: string;
  csrf: string;
  recoveryRequired: boolean;
}

interface Invitation {
  id: string; email: string; display_name: string; org_id: string;
  invited_by: string; grant_id: string; expires_at: string;
}

interface Credentials {
  id: string;
  email: string;
  displayName: string;
  password: string;
  secret: string;
  passwordHash: string;
}

interface EnrollmentAccount { id: string; email: string; password: string; totpSecret: string }
interface EnrollmentCustody { accountId: string; custodianId: string; code: string }
type StaffIdentity = { email: string; displayName: string };

const SESSION_TOKEN = /^[\w-]{43}$/u;
const CHALLENGE_MS = 5 * 60_000;

export class StaffAccess {
  private readonly secret: string;
  private readonly tokenKey: Buffer;
  private readonly recoveryKey: Buffer;
  private readonly csrfKey: Buffer;
  private readonly dummyHash = hashPassword(randomToken());

  constructor(readonly stores: StoreManager, private readonly audit: AuditService) {
    this.secret = stores.config.secret;
    this.tokenKey = deriveKey(this.secret, 'uptimefinch/session-token');
    this.recoveryKey = deriveKey(this.secret, 'uptimefinch/recovery-code');
    this.csrfKey = deriveKey(this.secret, 'uptimefinch/browser-csrf');
  }

  private get db() { return this.stores.registry; }
  private get now() { return Math.floor(this.stores.config.clock() / SECOND_MS) * SECOND_MS; }
  private digest(token: string, purpose: 'session' | 'challenge' | 'invite'): string {
    return hmacSha256Hex(this.tokenKey, `${purpose}:${token}`);
  }

  private normalizedEmail(email: string, displayName: string) {
    const normalized = email.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9.-]+\.(?:test|example)$/u.test(normalized) ||
        normalized.length > 160 || !displayName.trim() || displayName.length > 120) {
      throw new AppError(422, 'invalid', 'use a synthetic name and address');
    }
    return normalized;
  }

  private async prepare(email: string, displayName: string, password = randomToken()): Promise<Credentials> {
    return {
      id: `staff-${randomUUID()}`, email: this.normalizedEmail(email, displayName), displayName, password, secret: generateTotpSecret(),
      passwordHash: await hashPassword(password),
    };
  }

  private addUser(input: Credentials, orgId: string) {
    const at = formatUtc(this.now);
    this.db.run(`INSERT INTO staff_users
      (id, email, display_name, password_hash, totp_secret_encrypted, created_at, updated_at, home_org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
      input.id, input.email, input.displayName, input.passwordHash,
      encryptText(this.secret, `uptimefinch/totp/${input.id}`, input.secret), at, at, orgId,
    ]);
  }

  async bootstrap(orgId: string, users: readonly [StaffIdentity, StaffIdentity]) {
    return this.bootstrapAdministrators(orgId, users, true);
  }

  /** The operator issues the first two local customer accounts offline after verifying ownership. */
  async bootstrapOrganization(orgId: string, users: readonly [StaffIdentity, StaffIdentity]) {
    return this.bootstrapAdministrators(orgId, users, false);
  }

  /** The offline handoff must durably write all files before committing the enrolled accounts. */
  async bootstrapLocalCustody(orgId: string, users: readonly [StaffIdentity, StaffIdentity, StaffIdentity], emptyRegistry: boolean,
    stage: (accounts: EnrollmentAccount[], custody: EnrollmentCustody[]) => void) {
    return this.bootstrapAdministrators(orgId, users, emptyRegistry, (accounts) => {
      const custody = accounts.flatMap(({ id }) => {
        const [first, second] = accounts.filter((account) => account.id !== id);
        if (!first || !second) throw new Error('two independent custodians required');
        return [first.id, second.id].map((custodianId) => ({ accountId: id, custodianId, code: this.issueRecoveryCode(id, custodianId) }));
      });
      stage(accounts, custody);
    });
  }

  private async bootstrapAdministrators(orgId: string, users: readonly StaffIdentity[], emptyRegistry: boolean,
    stage?: (accounts: EnrollmentAccount[]) => void) {
    const alreadyInitialized = () => emptyRegistry ? this.db.get('SELECT 1 FROM staff_users LIMIT 1') :
      this.db.get(`SELECT 1 FROM staff_users WHERE home_org_id=? UNION ALL SELECT 1 FROM role_grants WHERE org_id=? LIMIT 1`, [orgId, orgId]);
    if (alreadyInitialized()) throw new AppError(409, 'conflict', 'already initialized');
    const prepared = await Promise.all(users.map((user) => this.prepare(user.email, user.displayName)));
    return this.db.transaction(() => {
      if (alreadyInitialized() || new Set(prepared.map(({ email }) => email)).size !== prepared.length ||
          prepared.some(({ email }) => this.db.get('SELECT 1 FROM staff_users WHERE email=?', [email]))) {
        throw new AppError(409, 'conflict', 'bootstrap requires an uninitialized scope and separate accounts');
      }
      const accounts = prepared.map((user, index) => {
        this.addUser(user, orgId);
        if (index < 2) this.insertGrant(user.id, 'org_admin', { orgId }, 'local-bootstrap', 'local-bootstrap', 'bootstrap',
          this.now + 365 * 24 * 60 * 60_000);
        this.audit.record({ scope: { orgId }, actor: { type: 'bootstrap', id: 'local-bootstrap' },
          action: 'staff.bootstrap', targetType: 'staff', targetId: user.id, outcome: 'allowed' }, 'registry');
        return { id: user.id, email: user.email, password: user.password, totpSecret: user.secret };
      });
      stage?.(accounts);
      return accounts;
    });
  }

  private get invitationDir() { return path.join(this.stores.config.dataDir, 'staff-invitations'); }

  // Only the synthetic offline operator can read the private handoff file. Never return its token to the inviter.
  async invite(session: StaffSession, orgId: string, email: string, displayName: string) {
    const address = this.normalizedEmail(email, displayName);
    const id = `staff-${randomUUID()}`;
    const invitationPath = path.join(this.invitationDir, `${id}.json`);
    try {
      return this.db.transaction(() => {
        this.requireFresh(session);
        const grant = this.requireGrant(session, { orgId }, ['org_admin']);
        const at = formatUtc(this.now);
        if (this.db.get('SELECT 1 FROM staff_users WHERE email=? UNION ALL SELECT 1 FROM staff_invitations WHERE email=? AND expires_at>?',
          [address, address, at])) throw new AppError(409, 'conflict', 'account or invitation already exists');
        this.db.run('DELETE FROM staff_invitations WHERE email=? AND expires_at<=?', [address, at]);
        const token = randomToken();
        const expiresAt = formatUtc(this.now + 24 * 60 * 60_000);
        this.db.run(`INSERT INTO staff_invitations (id,org_id,email,display_name,token_digest,invited_by,grant_id,expires_at)
          VALUES (?,?,?,?,?,?,?,?)`, [id, orgId, address, displayName, this.digest(token, 'invite'), session.userId, grant.id, expiresAt]);
        this.audit.record({ scope: { orgId }, actor: { type: 'staff', id: session.userId }, action: 'staff.invite',
          targetType: 'staff', targetId: id, outcome: 'allowed' }, 'registry');
        mkdirSync(this.invitationDir, { recursive: true, mode: 0o700 });
        atomicFile(invitationPath, JSON.stringify({ id, email: address, token, expiresAt }));
        return { id, email: address };
      });
    } catch (error) {
      await rm(invitationPath, { force: true });
      throw error;
    }
  }

  async enroll(token: string, password: string, secret: string, code: string, network = 'local'): Promise<void> {
    this.limitSource('enroll', network, 20);
    const digest = this.digest(token, 'invite');
    const invitation = () => this.db.get<Invitation>(
      'SELECT * FROM staff_invitations WHERE token_digest=? AND expires_at>?', [digest, formatUtc(this.now)]);
    const pending = invitation();
    const step = /^[A-Z2-7]{32}$/u.test(secret) ? totpStep(secret, code, this.now) : null;
    if (!pending || password.length < 12 || password.length > 256 || step === null) {
      this.denied('staff.enroll', 'unidentified');
      throw new AppError(422, 'invalid', 'check invitation and new factors');
    }
    const passwordHash = await hashPassword(password);
    this.db.transaction(() => {
      const current = invitation();
      if (!current || !this.matchesGrant(current.invited_by, current.grant_id, { orgId: current.org_id }, 'org_admin')) {
        throw new AppError(403, 'scope', 'invitation no longer available');
      }
      const [one, two] = this.activeAdmins(current.org_id);
      if (!one || !two) throw new AppError(409, 'conflict', 'two administrators required for custody');
      this.addUser({ id: current.id, email: current.email, displayName: current.display_name, password, secret, passwordHash }, current.org_id);
      this.db.run('UPDATE staff_users SET last_totp_step=? WHERE id=?', [step, current.id]);
      this.db.run('DELETE FROM staff_invitations WHERE id=?', [current.id]);
      this.assignRecovery(current.id, [one, two]);
      this.audit.record({ scope: { orgId: current.org_id }, actor: { type: 'staff', id: current.id }, action: 'staff.enroll',
        targetType: 'staff', targetId: current.id, outcome: 'allowed', detail: { custodians: [one, two] } }, 'registry');
    });
    // A failed cleanup cannot restore a consumed invitation. Scheduled retention also removes old handoffs.
    try { rmSync(path.join(this.invitationDir, `${pending.id}.json`), { force: true }); } catch { this.denied('staff.handoff-cleanup', pending.id); }
  }

  activeAdmins(orgId: string): string[] {
    return this.db.all<{ id: string }>(`SELECT DISTINCT u.id FROM staff_users u JOIN role_grants g ON g.user_id=u.id
      WHERE u.status='active' AND u.recovery_pending=0 AND u.home_org_id=? AND g.org_id=u.home_org_id
      AND g.active=1 AND g.expires_at>? AND g.role='org_admin' AND g.product_id IS NULL AND g.env_id IS NULL
      AND g.page_id IS NULL ORDER BY u.id`, [orgId, formatUtc(this.now)]).map(({ id }) => id);
  }

  private limitSource(operation: string, source: string, max: number) {
    this.rate(`${operation}:network:${hmacSha256Hex(this.tokenKey, source)}`, max);
  }

  private rate(scope: string, max: number): void {
    const bucket = Math.floor(this.now / CHALLENGE_MS);
    const result = this.db.get<{ attempts: number }>(`INSERT INTO rate_windows VALUES (?, ?, 1)
      ON CONFLICT (scope, bucket) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`, [scope, bucket]);
    this.db.run('DELETE FROM rate_windows WHERE bucket < ?', [bucket - 1]);
    if ((result?.attempts ?? max + 1) > max) {
      throw new AppError(429, 'throttled', 'verification rate exceeded', { retryAfterSeconds: CHALLENGE_MS / 1000 });
    }
  }

  async beginLogin(email: string, password: string, network = 'local'): Promise<{ challenge: string; csrf: string }> {
    const normalized = email.trim().toLowerCase();
    this.limitSource('login', network, 120);
    this.rate(`login:${hmacSha256Hex(this.tokenKey, normalized)}`, 5);
    const row = this.db.get<UserRow>('SELECT * FROM staff_users WHERE email = ? AND status = ? AND recovery_pending = 0', [normalized, 'active']);
    const verified = await verifyPassword(password, row?.password_hash ?? await this.dummyHash);
    if (!verified || !row) {
      this.denied('staff.login', row?.id ?? 'unidentified');
      throw new AppError(401, 'auth', 'verification failed');
    }
    const upgrade = row.password_hash.startsWith('scrypt$16384$8$1$') ? await hashPassword(password) : undefined;
    const challenge = randomToken();
    const id = `mfa-${randomUUID()}`;
    const csrf = hmacSha256Hex(this.csrfKey, id);
    this.db.transaction(() => {
      const active = this.db.get('SELECT id FROM staff_users WHERE id = ? AND status = ? AND password_hash = ? AND recovery_pending = 0',
        [row.id, 'active', row.password_hash]);
      if (!active) throw new AppError(401, 'auth', 'verification failed');
      if (upgrade) this.db.run('UPDATE staff_users SET password_hash=? WHERE id=?', [upgrade, row.id]);
      this.db.run('DELETE FROM mfa_challenges WHERE user_id = ? OR expires_at <= ?', [row.id, formatUtc(this.now)]);
      this.db.run(`INSERT INTO mfa_challenges (id,user_id,token_hash,csrf_token,expires_at,created_at)
        VALUES (?,?,?,?,?,?)`, [id, row.id, this.digest(challenge, 'challenge'), csrf, formatUtc(this.now + CHALLENGE_MS), formatUtc(this.now)]);
    });
    return { challenge, csrf };
  }

  challengeCsrf(challenge: string): string {
    if (!SESSION_TOKEN.test(challenge)) throw new AppError(401, 'auth', 'verification failed');
    const row = this.db.get<{ csrf_token: string }>('SELECT csrf_token FROM mfa_challenges WHERE token_hash = ? AND expires_at > ?',
      [this.digest(challenge, 'challenge'), formatUtc(this.now)]);
    if (!row) throw new AppError(401, 'auth', 'verification failed');
    return row.csrf_token;
  }

  finishLogin(challenge: string, csrf: string, code: string): { token: string; session: StaffSession } {
    if (!SESSION_TOKEN.test(challenge)) throw new AppError(401, 'auth', 'verification failed');
    const result = this.db.transaction(() => {
      const row = this.db.get<UserRow & { challenge_id: string; csrf_token: string; attempts: number }>(
        `SELECT u.*, c.id AS challenge_id, c.csrf_token, c.attempts FROM mfa_challenges c
        JOIN staff_users u ON u.id = c.user_id WHERE c.token_hash = ? AND c.expires_at > ? AND u.status = 'active' AND u.recovery_pending = 0`,
        [this.digest(challenge, 'challenge'), formatUtc(this.now)],
      );
      if (!row || row.attempts >= 5 || !safeEqualText(csrf, row.csrf_token)) return null;
      if (!this.acceptTotp(row, code)) {
        this.db.run('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ?', [row.challenge_id]);
        this.denied('staff.mfa', row.id);
        return null;
      }
      this.db.run('DELETE FROM mfa_challenges WHERE id = ?', [row.challenge_id]);
      const issued = this.issue(row.id, false);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: row.id }, action: 'staff.login',
        targetType: 'staff', targetId: row.id, outcome: 'allowed' }, 'registry');
      return issued;
    });
    if (!result) throw new AppError(401, 'auth', 'verification failed');
    return result;
  }

  private acceptTotp(row: UserRow, code: string) {
    const secret = decryptText(this.secret, `uptimefinch/totp/${row.id}`, row.totp_secret_encrypted);
    const step = totpStep(secret, code, this.now);
    if (step === null || (row.last_totp_step !== null && row.last_totp_step >= step)) return false;
    return this.db.run('UPDATE staff_users SET last_totp_step = ? WHERE id = ? AND (last_totp_step IS NULL OR last_totp_step < ?)',
      [step, row.id, step]).changes === 1;
  }

  issueLinkedAccount(id: string, ageMs: number) {
    return this.db.transaction(() => {
      const user = this.db.get("SELECT 1 FROM staff_users WHERE id=? AND status='active' AND recovery_pending=0", [id]);
      if (!user) throw new AppError(403, 'scope', 'account unavailable');
      const issued = this.issue(id, false);
      this.db.run('UPDATE sessions SET last_verified_at=? WHERE id=?',
        [formatUtc(Math.floor((this.now - ageMs) / SECOND_MS) * SECOND_MS), issued.session.id]);
      this.audit.record({ scope: {}, actor: { type: 'staff', id }, action: 'staff.federated',
        targetType: 'staff', targetId: id, outcome: 'allowed' }, 'registry');
      return issued.token;
    });
  }

  private issue(userId: string, recoveryRequired: boolean, custodians?: readonly [string, string]): { token: string; session: StaffSession } {
    const token = randomToken();
    const id = `session-${randomUUID()}`;
    const csrf = hmacSha256Hex(this.csrfKey, id);
    const now = this.now;
    const at = formatUtc(now);
    this.db.run(`INSERT INTO sessions (id,user_id,token_hash,csrf_token,recovery_used,requires_rotation,
      created_at,last_seen_at,last_verified_at,idle_expires_at,absolute_expires_at,custody_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, userId, this.digest(token, 'session'), csrf, Number(recoveryRequired), Number(recoveryRequired), at, at, at,
      formatUtc(now + this.stores.config.sessionIdleMs), formatUtc(now + this.stores.config.sessionAbsoluteMs), custodians ? JSON.stringify(custodians) : null]);
    return { token, session: { id, userId, csrf, recoveryRequired } };
  }

  private sessionRow(field: 'id' | 'token_hash', value: string): SessionRow | undefined {
    const at = formatUtc(this.now);
    return this.db.get<SessionRow>(`SELECT s.* FROM sessions s JOIN staff_users u ON u.id = s.user_id
      WHERE s.${field} = ? AND s.revoked_at IS NULL AND s.idle_expires_at > ? AND s.absolute_expires_at > ?
      AND s.mfa_verified = 1 AND u.status = 'active' AND s.requires_rotation = u.recovery_pending`, [value, at, at]);
  }

  authenticate(token: string, touch = true): StaffSession {
    if (!SESSION_TOKEN.test(token)) throw new AppError(401, 'auth', 'staff sign-in required');
    const row = this.sessionRow('token_hash', this.digest(token, 'session'));
    if (!row) throw new AppError(401, 'auth', 'staff sign-in required');
    if (touch) {
      const at = formatUtc(this.now);
      this.db.run(`UPDATE sessions SET last_seen_at = ?, idle_expires_at = MIN(absolute_expires_at, ?)
        WHERE id = ? AND revoked_at IS NULL AND last_seen_at < ?`,
      [at, formatUtc(this.now + this.stores.config.sessionIdleMs), row.id, at]);
    }
    return { id: row.id, userId: row.user_id, csrf: row.csrf_token, recoveryRequired: row.requires_rotation === 1 };
  }

  checkMutation(session: StaffSession, origin: string | undefined, csrf: string | undefined): void {
    if (origin !== this.stores.config.staffOrigin || typeof csrf !== 'string' || !safeEqualText(session.csrf, csrf)) {
      this.denied('staff.browser-guard', session.userId);
      throw new AppError(403, 'scope', 'request verification failed');
    }
  }

  private assertActiveSession(session: StaffSession): SessionRow {
    const current = this.sessionRow('id', session.id);
    if (!current || current.user_id !== session.userId) throw new AppError(401, 'auth', 'staff sign-in required');
    return current;
  }

  reverify(session: StaffSession, code: string): void {
    this.rate(`fresh:${session.userId}`, 5);
    const ok = this.db.transaction(() => {
      const current = this.assertActiveSession(session);
      const row = this.db.get<UserRow>('SELECT * FROM staff_users WHERE id = ?', [session.userId]);
      if (current.requires_rotation || !row || !this.acceptTotp(row, code)) return false;
      this.db.run('UPDATE sessions SET last_verified_at = ?, fresh_until = ? WHERE id = ?',
        [formatUtc(this.now), formatUtc(this.now + this.stores.config.freshVerificationMs), session.id]);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: session.userId }, action: 'staff.reverify',
        targetType: 'staff', targetId: session.userId, outcome: 'allowed' }, 'registry');
      return true;
    });
    if (!ok) {
      this.denied('staff.reverify', session.userId);
      throw new AppError(403, 'scope', 'fresh factor required');
    }
  }

  requireFresh(session: StaffSession): void {
    const row = this.assertActiveSession(session);
    if (row.requires_rotation || !row.fresh_until || row.fresh_until <= formatUtc(this.now)) {
      this.denied('staff.fresh-required', session.userId);
      throw new AppError(403, 'scope', 'fresh factor required');
    }
  }

  grants(userId: string): StaffGrant[] {
    return this.db.all<GrantRow>(`SELECT g.* FROM role_grants g JOIN staff_users u ON u.id = g.user_id
      WHERE g.user_id = ? AND g.active = 1 AND g.expires_at > ? AND u.status = 'active' AND u.home_org_id=g.org_id AND u.recovery_pending=0 ORDER BY g.id`,
    [userId, formatUtc(this.now)]).map((row) => ({
      id: row.id, role: row.role, userId: row.user_id, orgId: row.org_id,
      productId: row.product_id ?? undefined, envId: row.env_id ?? undefined, pageId: row.page_id ?? undefined,
    }));
  }

  requireGrant(session: StaffSession, scope: Scope, roles: readonly Role[]): StaffGrant {
    const current = this.assertActiveSession(session);
    const grant = !current.requires_rotation && this.grants(session.userId).find(
      (candidate) => roles.includes(candidate.role) && covers(candidate, scope),
    );
    if (!grant) {
      this.denied('staff.grant-denied', session.userId, scope);
      throw new AppError(403, 'scope', 'access denied for this scope');
    }
    return grant;
  }

  matchesGrant(userId: string, grantId: string, scope: Scope, role: Role): boolean {
    return this.grants(userId).some((grant) => grant.id === grantId && grant.role === role && covers(grant, scope));
  }

  insertGrant(userId: string, role: Role, scope: Scope, by: string, reviewer: string, approvalId: string, expiresAt: number) {
    const env = scope.envId && this.stores.getActiveEnvironmentInfo(scope.envId);
    if (!ROLES.includes(role) || !Number.isSafeInteger(expiresAt) || expiresAt <= this.now ||
        !this.db.get('SELECT id FROM staff_users WHERE id=? AND status=? AND home_org_id=? AND recovery_pending=0', [userId, 'active', scope.orgId]) ||
        (scope.productId !== undefined && !this.db.get('SELECT id FROM products WHERE id = ? AND org_id = ?', [scope.productId, scope.orgId])) ||
        (scope.envId !== undefined && (!env || env.orgId !== scope.orgId || env.productId !== scope.productId)) ||
        (scope.pageId !== undefined && (!scope.envId || !pageFor(this.stores, scope.envId, scope.pageId)))) {
      throw new AppError(422, 'invalid', 'invalid grant target');
    }
    const id = `grant-${randomUUID()}`;
    return this.db.transaction(() => {
      admitStaffSeat(this.stores, scope.orgId, userId);
      this.db.run(`INSERT INTO role_grants (id,user_id,role,org_id,product_id,env_id,page_id,expires_at,
      granted_by,approved_by,approval_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, userId, role, scope.orgId, scope.productId ?? null, scope.envId ?? null, scope.pageId ?? null,
      formatUtc(expiresAt), by, reviewer, approvalId, formatUtc(this.now)]);
      this.db.run('UPDATE staff_users SET authority_version = authority_version + 1 WHERE id = ?', [userId]);
      this.revokeSessions(userId);
      return id;
    });
  }

  revokeSessions(userId: string): void {
    const at = formatUtc(this.now);
    this.db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [at, userId]);
    this.db.run('DELETE FROM mfa_challenges WHERE user_id = ?', [userId]);
  }

  logout(session: StaffSession): void {
    this.db.transaction(() => {
      this.assertActiveSession(session);
      this.db.run('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?', [formatUtc(this.now), session.id, session.userId]);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: session.userId }, action: 'staff.logout',
        targetType: 'staff', targetId: session.userId, outcome: 'allowed' }, 'registry');
    });
  }

  assignRecovery(userId: string, custodians: readonly [string, string]): void {
    if (custodians[0] === custodians[1] || custodians.includes(userId) ||
        !custodians.every((id) => this.db.get(`SELECT c.id FROM staff_users c JOIN staff_users u ON u.home_org_id = c.home_org_id
          WHERE c.id = ? AND c.status = 'active' AND c.recovery_pending=0 AND u.id = ? AND u.status='active'`, [id, userId]))) {
      throw new AppError(422, 'invalid', 'recovery requires two distinct active custodians');
    }
    this.renewCustody(userId, custodians);
  }

  // Keep existing custodians while either account is replacing factors. A pending
  // custodian cannot claim a code until they complete their own ordinary login.
  private renewCustody(userId: string, custodians: readonly [string, string]) {
    this.db.run('DELETE FROM recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]);
    this.db.run('DELETE FROM custody_handoffs WHERE user_id=?', [userId]);
    this.db.run('UPDATE staff_users SET custody_version = custody_version + 1 WHERE id = ?', [userId]);
    for (const custodian of custodians) this.db.run('INSERT INTO custody_handoffs VALUES (?,?)', [userId, custodian]);
  }

  private issueRecoveryCode(userId: string, custodianId: string) {
    const code = randomToken();
    this.db.run('INSERT INTO recovery_codes (id,user_id,custodian_user_id,code_hash,created_at) VALUES (?,?,?,?,?)',
      [`recovery-${randomUUID()}`, userId, custodianId, hmacSha256Hex(this.recoveryKey, code), formatUtc(this.now)]);
    return code;
  }

  pendingCustody(session: StaffSession) {
    if (this.assertActiveSession(session).requires_rotation) throw new AppError(403, 'scope', 'rotate factors first');
    return this.db.all<{ id: string; display_name: string }>(`SELECT u.id,u.display_name FROM custody_handoffs h
      JOIN staff_users u ON h.user_id=u.id JOIN staff_users c ON c.id=h.custodian_user_id
      WHERE c.id=? AND u.status='active' AND u.home_org_id=c.home_org_id ORDER BY u.id LIMIT 100`, [session.userId]);
  }

  claimCustody(session: StaffSession, userId: string): string {
    this.requireFresh(session);
    return this.db.transaction(() => {
      this.requireFresh(session);
      if (!this.pendingCustody(session).some(({ id }) => id === userId)) throw new AppError(403, 'scope', 'custody unavailable');
      this.db.run('DELETE FROM custody_handoffs WHERE user_id=? AND custodian_user_id=?', [userId, session.userId]);
      const code = this.issueRecoveryCode(userId, session.userId);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: session.userId }, action: 'staff.claim-custody',
        targetType: 'staff', targetId: userId, outcome: 'allowed' }, 'registry');
      return code;
    });
  }

  recover(email: string, codes: readonly [string, string], network = 'local'): { token: string; session: StaffSession } {
    this.limitSource('recovery', network, 20);
    this.rate(`recover:${hmacSha256Hex(this.tokenKey, email.trim().toLowerCase())}`, 5);
    const recovered = this.db.transaction(() => {
      const user = this.db.get<{ id: string }>('SELECT id FROM staff_users WHERE email = ? AND status = ?',
        [email.trim().toLowerCase(), 'active']);
      if (!user || codes[0] === codes[1] || !codes.every((code) => SESSION_TOKEN.test(code))) return null;
      const rows = codes.map((code) => this.db.get<{ id: string; custodian_user_id: string }>(`
        SELECT r.id, r.custodian_user_id FROM recovery_codes r JOIN staff_users u ON u.id = r.custodian_user_id
        WHERE r.code_hash = ? AND r.user_id = ? AND r.used_at IS NULL AND u.status = 'active'`,
      [hmacSha256Hex(this.recoveryKey, code), user.id]));
      const [first, second] = rows;
      if (!first || !second || first.custodian_user_id === second.custodian_user_id) return null;
      this.db.run('UPDATE recovery_codes SET used_at = ? WHERE id IN (?, ?)', [formatUtc(this.now), first.id, second.id]);
      this.renewCustody(user.id, [first.custodian_user_id, second.custodian_user_id]);
      this.db.run('UPDATE staff_users SET recovery_pending = 1 WHERE id = ?', [user.id]);
      this.revokeSessions(user.id);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: user.id }, action: 'staff.recovery',
        targetType: 'staff', targetId: user.id, outcome: 'allowed', detail: { custodians: [first.custodian_user_id, second.custodian_user_id] } }, 'registry');
      return this.issue(user.id, true, [first.custodian_user_id, second.custodian_user_id]);
    });
    if (!recovered) {
      this.denied('staff.recovery', 'unidentified');
      throw new AppError(401, 'auth', 'recovery verification failed');
    }
    return recovered;
  }

  async rotateRecovery(session: StaffSession, password: string, secret: string, code: string) {
    try {
      this.rate(`rotate:${session.userId}`, 5);
      await this.replaceFactors(session, password, secret, code);
    } catch (error) {
      this.denied('staff.recovery-rotated', session.userId);
      throw error;
    }
  }

  private async replaceFactors(session: StaffSession, password: string, secret: string, code: string) {
    const current = this.assertActiveSession(session);
    if (!current.requires_rotation || !current.custody_json) throw new AppError(403, 'scope', 'recovery session required');
    const row = this.db.get<UserRow>('SELECT * FROM staff_users WHERE id = ?', [session.userId]);
    if (!row || password.length < 12 || password.length > 256 || secret === decryptText(this.secret, `uptimefinch/totp/${row.id}`, row.totp_secret_encrypted) ||
        await verifyPassword(password, row.password_hash)) {
      throw new AppError(422, 'invalid', 'choose new password and authenticator factors');
    }
    const step = /^[A-Z2-7]{32}$/u.test(secret) ? totpStep(secret, code, this.now) : null;
    if (step === null) throw new AppError(422, 'invalid', 'verify the replacement authenticator');
    const passwordHash = await hashPassword(password);
    return this.db.transaction(() => {
      if (!this.assertActiveSession(session).requires_rotation) throw new AppError(403, 'scope', 'recovery session required');
      const custodians = JSON.parse(current.custody_json!) as [string, string];
      this.renewCustody(session.userId, custodians);
      this.db.run(`UPDATE staff_users SET password_hash = ?, totp_secret_encrypted = ?, last_totp_step = ?,
        recovery_pending = 0, updated_at = ? WHERE id = ?`,
        [passwordHash, encryptText(this.secret, `uptimefinch/totp/${session.userId}`, secret), step, formatUtc(this.now), session.userId]);
      this.revokeSessions(session.userId);
      this.audit.record({ scope: {}, actor: { type: 'staff', id: session.userId }, action: 'staff.recovery-rotated',
        targetType: 'staff', targetId: session.userId, outcome: 'allowed', detail: { custodians } }, 'registry');
    });
  }

  private denied(action: string, actorId: string, scope: Scope | Record<string, never> = {}) {
    this.audit.record({ scope, actor: { type: 'staff', id: actorId }, action, targetType: 'staff', targetId: actorId,
      outcome: 'denied' }, 'registry');
  }
}
