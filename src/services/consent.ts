import { randomUUID } from 'node:crypto';
import { publicOrigin } from '../config.ts';
import type { Suppression } from './suppression.ts';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { compareIdentifiers } from '../domain/identifiers.ts';
import { isContractId } from '../domain/contracts.ts';
import { DAY_MS, HOUR_MS } from '../domain/time.ts';
import { decryptText, deriveKey, encryptText, hmacSha256Hex, randomToken } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { admitNewSubscription } from './commercial.ts';
import { addressIdentity, cleanNotices, reserveMail, syntheticAddress, type LocalMailSink, type SinkMessage } from './mail.ts';
import { pageFor, type Binding } from './registry.ts';

const POLICY = 'consent-local-v1';

export interface Preferences {
  pageWide: boolean;
  keys: string[];
  incidents: boolean;
  maintenance: boolean;
  lang: 'en' | 'tr';
}

interface Challenge {
  id: string;
  page_id: string;
  address_digest: string;
  contact_cipher: string;
  management_digest: string;
  binding_id: string;
  binding_generation: number;
  options_json: string;
  submitted_at: number;
}

export interface SubscriptionRow {
  id: string;
  page_id: string;
  address_digest: string;
  contact_cipher: string | null;
  generation: number;
  active: number;
  enrollment_epoch: number;
  binding_generation?: number;
}

interface Proof {
  envId: string;
  pageId: string;
  generation: number;
  token: string;
}

// Retain only opaque references while consent evidence or unresolved delivery rows still need a parent.
const unlinkContact = `UPDATE subscriptions SET address_digest='retired:'||id,contact_cipher=NULL,
  management_digest=NULL,withdrawal_digest=NULL,purge_at=NULL WHERE active=0`;

/** Called in the same environment transaction as the review audit. A later enrollment is independent. */
export function reviewDeletionRequest(db: Database, request: string, page: string | null, reviewer: string, purpose: string, now: number) {
  const row = db.get<{ page_id: string; subscription_id: string; generation: number }>(
    `UPDATE privacy_requests SET reviewed_at=?,reviewer_id=? WHERE id=? AND (? IS NULL OR page_id=?) AND reviewed_at IS NULL
      RETURNING page_id,subscription_id,generation`, [now, reviewer, request, page, page]);
  if (row && purpose === 'erasure') {
    const target = [row.page_id, row.subscription_id, row.generation];
    if (db.get('SELECT 1 FROM subscriptions WHERE page_id=? AND id=? AND generation=? AND active=1', target))
      throw new AppError(409, 'conflict', 'deletion has not completed');
    db.run(`${unlinkContact} AND page_id=? AND id=? AND generation=?`, target);
  }
  return row;
}

export function retainConsent(db: Database, now: number) {
  const cutoff = now - 90 * DAY_MS;
  db.run(`${unlinkContact} AND purge_at<=?`, [now]);
  db.run('DELETE FROM challenge_attempts WHERE at<=?', [now - DAY_MS]);
  db.run(`DELETE FROM consent_generations WHERE revoked_at<=? AND NOT EXISTS (SELECT 1 FROM subscriptions s
    WHERE s.id=subscription_id AND s.active=1 AND s.generation=consent_generations.generation)`, [cutoff]);
  db.run('DELETE FROM privacy_requests WHERE COALESCE(reviewed_at,requested_at)<=?', [cutoff]);
  db.run(`DELETE FROM subscriptions WHERE active=0 AND revoked_at<=? AND purge_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM consent_generations g WHERE g.subscription_id=subscriptions.id)
    AND NOT EXISTS (SELECT 1 FROM delivery_intents i WHERE i.subscription_id=subscriptions.id)`, [cutoff]);
}

export class Consent {
  private readonly key: Buffer;
  private readonly bindings: PublishedBindings;

  constructor(readonly stores: StoreManager, private readonly audit: AuditService, private readonly sink: LocalMailSink,
    private readonly suppression: Pick<Suppression, 'allows'>, private readonly admit = admitNewSubscription,
    private readonly reserve: (stores: StoreManager, orgId: string, id: string, existing: boolean) => boolean = reserveMail) {
    this.key = deriveKey(stores.config.secret, 'uptimefinch/consent-proof');
    this.bindings = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  }

  private digest(label: string, envId: string, pageId: string, value: string) {
    return hmacSha256Hex(this.key, JSON.stringify([label, envId, pageId, value]));
  }

  private contactLabel(envId: string, pageId: string, digest: string) {
    return `uptimefinch/contact/${envId}/${pageId}/${digest}`;
  }

  private encode(binding: Pick<Binding, 'envId' | 'pageId' | 'generation'>, token: string): string {
    return [binding.envId, binding.pageId, String(binding.generation), token].join('.');
  }

  private decode(input: string): Proof | undefined {
    if (input.length > 250) return undefined;
    const [envId, pageId, generation, token, extra] = input.split('.');
    const number = Number(generation);
    if (extra !== undefined || !isContractId(envId) || !isContractId(pageId) ||
        !Number.isSafeInteger(number) || number < 1 || !token || !/^[\w-]{43,64}$/u.test(token)) return undefined;
    return { envId, pageId, generation: number, token };
  }

  private assertPreferences(binding: Pick<Binding, 'envId' | 'pageId'>, value: Preferences): Preferences {
    const { envId, pageId } = binding;
    const options = { ...value, keys: [...new Set(value.keys)].sort(compareIdentifiers) };
    if (!['en', 'tr'].includes(value.lang) || (!value.incidents && !value.maintenance) ||
        (value.pageWide ? options.keys.length !== 0 : options.keys.length === 0 || options.keys.length > 50) ||
        !options.keys.every(isContractId)) {
      throw new AppError(422, 'invalid', 'choose a page scope and approved update types');
    }
    const db = this.stores.environment(envId);
    for (const key of options.keys) {
      if (!db.get(`SELECT id FROM page_items WHERE env_id = ? AND page_id = ? AND public_key = ? AND active = 1
        AND (visible_until IS NULL OR visible_until > ?)`, [envId, pageId, key, this.stores.config.clock()])) {
        throw new AppError(422, 'invalid', 'select an available component');
      }
    }
    return options;
  }

  private activeBinding(binding: Binding): boolean {
    const active = this.bindings.find(binding.hostname);
    return active?.id === binding.id && active.generation === binding.generation &&
      active.envId === binding.envId && active.pageId === binding.pageId &&
      !!this.stores.registry.get(`SELECT 1 FROM host_bindings WHERE id=? AND env_id=? AND page_id=?
        AND hostname=? AND generation=? AND state='active'`,
      [binding.id, binding.envId, binding.pageId, binding.hostname, binding.generation]) &&
      !this.stores.environment(binding.envId).get('SELECT 1 FROM restore_public_holds WHERE page_id=? AND reviewed_at IS NULL', [binding.pageId]);
  }

  enroll(binding: Binding, address: string, preferences: Preferences, network: string): { holdNew: boolean } {
    let email: string;
    try { email = syntheticAddress(address); }
    catch { throw new AppError(422, 'invalid', 'enter a synthetic email address'); }
    if (!this.activeBinding(binding)) throw new AppError(403, 'scope', 'page enrollment unavailable');
    const target = pageFor(this.stores, binding.envId, binding.pageId);
    if (!target) throw new AppError(403, 'scope', 'page enrollment unavailable');
    const { envId, pageId } = binding;
    const options = this.assertPreferences(binding, preferences);
    const db = this.stores.environment(envId);
    const addressDigest = this.digest('address', envId, pageId, addressIdentity(email));
    const now = this.stores.config.clock();
    const networkDigest = hmacSha256Hex(this.key, JSON.stringify(['consent-network', envId, pageId, network]));
    this.stores.registry.transaction(() => {
      const registry = this.stores.registry;
      registry.run('DELETE FROM consent_submit_limits WHERE at <= ?', [now - HOUR_MS]);
      const attempts = registry.get<{ count: number; oldest: number }>('SELECT COUNT(*) AS count,MIN(at) AS oldest FROM consent_submit_limits WHERE network_digest = ?', [networkDigest])!;
      if (attempts.count >= 10) throw new AppError(429, 'throttled', 'too many submissions',
        { retryAfterSeconds: Math.ceil((attempts.oldest + HOUR_MS - now) / 1000) });
      registry.run('INSERT INTO consent_submit_limits VALUES (?,?)', [networkDigest, now]);
    });
    let holdNew = false;
    try { this.admit(this.stores, target.scope.orgId); }
    catch (error) {
      if (!(error instanceof AppError) || (error.status !== 409 && error.status !== 503)) throw error;
      holdNew = true;
    }
    const token = randomToken();
    const id = `verify-${randomUUID()}`;
    const title = options.lang === 'tr' ? target.page.title_tr : target.page.title_en;
    const verificationUrl = this.url('/consent/confirm', this.encode(binding, token)) + `&lang=${options.lang}`;
    const message: SinkMessage = { kind: 'verification', id, to: email,
      subject: options.lang === 'tr' ? `${title} · e-posta doğrulama` : `Verify your subscription · ${title}`,
      text: options.lang === 'tr' ? 'Bu sayfanın güncellemelerini almak için e-posta adresinizi doğrulayın.' : 'Verify your email to receive updates from this page.',
      verificationUrl };
    const prepared = this.stores.registry.transaction(() => db.transaction(() => {
      if (!this.activeBinding(binding) || !this.acceptsAddress(envId, email)) return undefined;
      if (holdNew && !db.get('SELECT id FROM subscriptions WHERE page_id=? AND address_digest=? AND active=1', [pageId, addressDigest])) return undefined;
      db.run('DELETE FROM challenge_attempts WHERE at <= ?', [now - DAY_MS]);
      const attempts = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM challenge_attempts WHERE page_id = ? AND address_digest = ?',
        [pageId, addressDigest])!.count;
      if (attempts >= 3) return undefined;
      db.run('INSERT INTO challenge_attempts VALUES (?,?,?)', [pageId, addressDigest, now]);
      const prior = db.get<{ id: string }>('SELECT id FROM verification_challenges WHERE page_id=? AND address_digest=?', [pageId, addressDigest]);
      db.run(`INSERT INTO verification_challenges VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0)
        ON CONFLICT(page_id,address_digest) DO UPDATE SET id=excluded.id, contact_cipher=excluded.contact_cipher,
        verification_digest=excluded.verification_digest, management_digest=excluded.management_digest, binding_id=excluded.binding_id,
        binding_generation=excluded.binding_generation, options_json=excluded.options_json, submitted_at=excluded.submitted_at, expires_at=excluded.expires_at, outbox_cipher=excluded.outbox_cipher, last_attempt=0`,
      [id, pageId, addressDigest, encryptText(this.stores.config.secret, this.contactLabel(envId, pageId, addressDigest), email),
        this.digest('verify', envId, pageId, token), this.digest('challenge', envId, pageId, token), binding.id, binding.generation,
        JSON.stringify(options), now, now + DAY_MS, encryptText(this.stores.config.secret, `uptimefinch/verify-mail/${id}`, JSON.stringify(message))]);
      if (prior) db.run('INSERT OR IGNORE INTO verification_cleanup VALUES (?)', [prior.id]);
      return true;
    }));
    if (prepared) this.flushVerification(envId);
    return { holdNew };
  }

  private acceptsAddress(envId: string, email: string): boolean {
    try { return this.suppression.allows(envId, email); }
    catch { return false; } // Suppression unavailability never authorizes sending or activation.
  }

  flushVerification(envId: string): void {
    const db = this.stores.environment(envId);
    const now = this.stores.config.clock();
    cleanNotices(db, this.sink);
    this.stores.registry.transaction(() => db.transaction(() => {
      for (const row of db.all<{ id: string }>('SELECT id FROM verification_challenges WHERE expires_at <= ? LIMIT 50', [now])) {
        db.run('INSERT OR IGNORE INTO verification_cleanup VALUES (?)', [row.id]);
        db.run('DELETE FROM verification_challenges WHERE id=? AND expires_at<=?', [row.id, now]);
      }
      for (const row of db.all<{ id: string }>('SELECT id FROM verification_cleanup LIMIT 50')) {
        try {
          this.sink.remove(row.id);
          db.run('DELETE FROM verification_cleanup WHERE id=?', [row.id]);
        } catch {
          db.run('UPDATE verification_cleanup SET rowid=(SELECT MAX(rowid)+1 FROM verification_cleanup) WHERE id=?', [row.id]);
        }
      }
      for (const row of db.all<Challenge & { outbox_cipher: string }>(
        'SELECT * FROM verification_challenges WHERE expires_at>? AND outbox_cipher IS NOT NULL ORDER BY last_attempt,submitted_at,id LIMIT 20', [now])) {
        try {
          // A suspended binding or broken copy must yield its batch slot to later requests.
          db.run('UPDATE verification_challenges SET last_attempt=last_attempt+1 WHERE id=?', [row.id]);
          if (!this.publishedFor(envId, row)) continue;
          const message = JSON.parse(decryptText(this.stores.config.secret, `uptimefinch/verify-mail/${row.id}`, row.outbox_cipher)) as SinkMessage;
          if (!this.suppression.allows(envId, message.to)) {
            db.run('INSERT OR IGNORE INTO verification_cleanup VALUES (?)', [row.id]);
            db.run('DELETE FROM verification_challenges WHERE id=?', [row.id]);
            continue;
          }
          const page = pageFor(this.stores, envId, row.page_id);
          const existingSubscriber = !!db.get('SELECT 1 FROM subscriptions WHERE page_id=? AND address_digest=? AND active=1',
            [row.page_id, row.address_digest]);
          if (!page || !this.reserve(this.stores, page.scope.orgId, row.id, existingSubscriber)) continue;
          this.sink.put(message);
          db.run('UPDATE verification_challenges SET outbox_cipher=NULL WHERE id=?', [row.id]);
        } catch {
          // Keep the encrypted message for a later local sink attempt until challenge expiry.
        }
      }
    }));
  }

  confirm(input: string): { management: string; lang: 'en' | 'tr' } | undefined {
    const proof = this.decode(input);
    if (!proof || !this.stores.getEnvironmentInfo(proof.envId)) return undefined;
    const db = this.stores.environment(proof.envId);
    const result = this.stores.registry.transaction(() => db.transaction(() => {
      const now = this.stores.config.clock();
      const row = db.get<Challenge>(`SELECT * FROM verification_challenges WHERE page_id = ? AND verification_digest = ?
        AND binding_generation = ? AND expires_at > ?`,
      [proof.pageId, this.digest('verify', proof.envId, proof.pageId, proof.token), proof.generation, now]);
      if (!row) return undefined;
      if (!this.publishedFor(proof.envId, row)) return undefined;
      const email = decryptText(this.stores.config.secret, this.contactLabel(proof.envId, proof.pageId, row.address_digest), row.contact_cipher);
      if (!this.acceptsAddress(proof.envId, email)) return undefined;
      const target = pageFor(this.stores, proof.envId, proof.pageId);
      if (!target) return undefined;
      const options = this.assertPreferences(proof, JSON.parse(row.options_json) as Preferences);
      const current = db.get<SubscriptionRow>('SELECT * FROM subscriptions WHERE page_id = ? AND address_digest = ?',
        [proof.pageId, row.address_digest]);
      if (current?.active !== 1) this.admit(this.stores, target.scope.orgId);
      const id = current?.id ?? `subscriber-${randomUUID()}`;
      const generation = (current?.generation ?? 0) + 1;
      const managementToken = this.managementToken(proof.envId, proof.pageId, id, generation);
      const epoch = current ? current.enrollment_epoch + (current.active === 1 ? 0 : 1) : 1;
      const withdrawal = this.withdrawalToken(proof.envId, proof.pageId, id, epoch);
      const digest = this.digest('manage', proof.envId, proof.pageId, managementToken);
      db.run(`INSERT INTO subscriptions (id,page_id,address_digest,contact_cipher,generation,management_digest,active,enrollment_epoch,withdrawal_digest,visible_after_revision)
        VALUES (?,?,?,?,?,?,1,?,?,(SELECT projection_revision FROM pages WHERE id=?)) ON CONFLICT(page_id,address_digest) DO UPDATE SET contact_cipher=excluded.contact_cipher,
        generation=excluded.generation,management_digest=excluded.management_digest,active=1,revoked_at=NULL,purge_at=NULL,
        enrollment_epoch=excluded.enrollment_epoch,withdrawal_digest=excluded.withdrawal_digest,visible_after_revision=excluded.visible_after_revision`,
      [id, proof.pageId, row.address_digest, row.contact_cipher, generation, digest, epoch,
        this.digest('withdrawal-lookup', proof.envId, proof.pageId, withdrawal), proof.pageId]);
      db.run('UPDATE consent_generations SET revoked_at = ? WHERE subscription_id = ? AND revoked_at IS NULL', [now, id]);
      db.run('INSERT INTO consent_generations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)', [
        id, generation, Number(options.pageWide), JSON.stringify(options.keys), Number(options.incidents), Number(options.maintenance),
        options.lang, POLICY, row.binding_id, row.binding_generation, row.submitted_at, now,
      ]);
      if (current?.active) this.recordRemoval(proof.envId, proof.pageId, current.id, current.generation, now);
      db.run('INSERT OR IGNORE INTO verification_cleanup VALUES (?)', [row.id]);
      db.run('DELETE FROM verification_challenges WHERE id = ?', [row.id]);
      this.audit.record({ scope: target.scope, actor: { type: 'subscriber', id }, action: 'consent.verified',
        targetType: 'subscription', targetId: id, outcome: 'allowed', detail: { generation, policy: POLICY } });
      return { management: this.encode(proof, managementToken), lang: options.lang };
    }));
    if (result) this.flushVerification(proof.envId);
    return result;
  }

  private publishedFor(envId: string, row: Challenge): boolean {
    const binding = this.stores.registry.get<{ hostname: string }>(`SELECT hostname FROM host_bindings
      WHERE id=? AND env_id=? AND page_id=? AND generation=? AND state='active'`,
    [row.binding_id, envId, row.page_id, row.binding_generation]);
    const active = binding && this.bindings.find(binding.hostname);
    return Boolean(active && active.id === row.binding_id && active.generation === row.binding_generation &&
      active.envId === envId && active.pageId === row.page_id);
  }

  preview(input: string) {
    const proof = this.decode(input);
    if (!proof || !this.stores.getEnvironmentInfo(proof.envId)) return undefined;
    const row = this.stores.environment(proof.envId).get<Challenge>(`SELECT * FROM verification_challenges
      WHERE page_id=? AND verification_digest=? AND binding_generation=? AND expires_at>?`,
    [proof.pageId, this.digest('verify', proof.envId, proof.pageId, proof.token), proof.generation, this.stores.config.clock()]);
    if (!row || !this.publishedFor(proof.envId, row)) return undefined;
    const target = pageFor(this.stores, proof.envId, proof.pageId);
    if (!target) return undefined;
    const options = JSON.parse(row.options_json) as Preferences;
    return { title: options.lang === 'tr' ? target.page.title_tr : target.page.title_en, options,
      choices: this.componentChoices(proof.envId, proof.pageId, options.lang) };
  }

  private componentChoices(envId: string, pageId: string, lang: 'en' | 'tr') {
    return this.stores.environment(envId).all<{ key: string; label_en: string; label_tr: string }>(`
      SELECT public_key AS key,label_en,label_tr FROM page_items WHERE env_id=? AND page_id=? AND active=1
      AND (visible_until IS NULL OR visible_until>?) ORDER BY sort_order,public_key`, [envId, pageId, this.stores.config.clock()])
      .map((item) => ({ key: item.key, label: lang === 'tr' ? item.label_tr : item.label_en }));
  }

  managementChoices(input: string, lang?: 'en' | 'tr') {
    const proof = this.decode(input);
    const status = this.status(input);
    if (!proof || !status) return [];
    const choices = this.componentChoices(proof.envId, proof.pageId, lang ?? status.lang);
    return status.pageWide ? choices : choices.filter((item) => status.keys.includes(item.key));
  }

  private withdrawalToken(envId: string, pageId: string, id: string, epoch: number): string {
    return this.digest('withdrawal-epoch', envId, pageId, `${id}:${epoch}`);
  }

  withdrawalProof(input: string): string | undefined {
    const found = this.manageProof(input);
    if (!found) return undefined;
    const { proof, row } = found;
    const token = this.withdrawalToken(proof.envId, proof.pageId, row.id, row.enrollment_epoch);
    this.stores.environment(proof.envId).run(`UPDATE subscriptions SET withdrawal_digest=? WHERE id=? AND generation=? AND withdrawal_digest IS NULL`,
      [this.digest('withdrawal-lookup', proof.envId, proof.pageId, token), row.id, row.generation]);
    return this.encode(proof, token);
  }

  private managementToken(envId: string, pageId: string, id: string, generation: number): string {
    return this.digest('generation', envId, pageId, `${id}:${generation}`);
  }

  private manageProof(input: string): { proof: Proof; row: SubscriptionRow } | undefined {
    const proof = this.decode(input);
    if (!proof || !this.stores.getEnvironmentInfo(proof.envId)) return undefined;
    const db = this.stores.environment(proof.envId);
    const row = db.get<SubscriptionRow>(`SELECT s.*,g.binding_generation FROM subscriptions s JOIN consent_generations g
      ON g.subscription_id = s.id AND g.generation = s.generation
      WHERE s.page_id = ? AND s.management_digest = ? AND g.binding_generation = ?`,
    [proof.pageId, this.digest('manage', proof.envId, proof.pageId, proof.token), proof.generation]);
    return row ? { proof, row } : undefined;
  }

  status(input: string) {
    const found = this.manageProof(input);
    if (!found || found.row.active !== 1 || !this.stores.getActiveEnvironmentInfo(found.proof.envId)) return undefined;
    const consent = this.stores.environment(found.proof.envId).get<{
      page_wide: number; keys_json: string; incidents: number; maintenance: number; lang: 'en' | 'tr';
    }>('SELECT * FROM consent_generations WHERE subscription_id = ? AND generation = ?',
    [found.row.id, found.row.generation]);
    if (!consent) return undefined;
    return {
      pageWide: consent.page_wide === 1, keys: JSON.parse(consent.keys_json) as string[],
      incidents: consent.incidents === 1, maintenance: consent.maintenance === 1, lang: consent.lang,
    };
  }

  /** A stale proof can navigate only to the still-published page generation, never to a successor. */
  returnUrl(input: string, lang: 'en' | 'tr'): string | undefined {
    const proof = this.decode(input);
    if (!proof || !this.stores.getActiveEnvironmentInfo(proof.envId)) return undefined;
    const hosts = this.stores.registry.all<{ id: string; hostname: string }>(`SELECT id,hostname FROM host_bindings
      WHERE env_id=? AND page_id=? AND generation=? AND state='active'`, [proof.envId, proof.pageId, proof.generation]);
    for (const host of hosts) {
      const binding = this.bindings.find(host.hostname);
      if (binding && binding.pageId === proof.pageId && binding.envId === proof.envId &&
          binding.id === host.id && binding.generation === proof.generation) {
        return `${publicOrigin(this.stores.config, binding.hostname)}/subscribe?lang=${lang}`;
      }
    }
    return undefined;
  }

  managementPageUrl(input: string, lang: 'en' | 'tr'): string | undefined {
    const found = this.manageProof(input);
    if (!found || found.row.active !== 1) return undefined;
    const { proof, row } = found;
    const generation = this.stores.environment(proof.envId).get<{ binding_id: string }>(
      'SELECT binding_id FROM consent_generations WHERE subscription_id=? AND generation=?', [row.id, row.generation]);
    const host = generation && this.stores.registry.get<{ hostname: string }>(`SELECT hostname FROM host_bindings
      WHERE id=? AND env_id=? AND page_id=? AND generation=? AND state='active'`, [generation.binding_id, proof.envId, proof.pageId, proof.generation]);
    const binding = host && this.bindings.find(host.hostname);
    if (!binding || binding.id !== generation?.binding_id || binding.generation !== proof.generation) return undefined;
    return `${publicOrigin(this.stores.config, binding.hostname)}/subscribe?lang=${lang}`;
  }

  narrow(input: string, requested: Preferences): string | undefined {
    const found = this.manageProof(input);
    if (!found || found.row.active !== 1) return undefined;
    const { proof, row } = found;
    const db = this.stores.environment(proof.envId);
    const options = this.assertPreferences(proof, requested);
    return this.stores.registry.transaction(() => db.transaction(() => {
      const current = this.status(input);
      if (!current) return undefined;
      const binding = db.get<{ binding_id: string }>('SELECT binding_id FROM consent_generations WHERE subscription_id=? AND generation=?',
        [row.id, row.generation]);
      const host = binding && this.stores.registry.get<{ hostname: string }>(`SELECT hostname FROM host_bindings
        WHERE id=? AND page_id=? AND env_id=? AND generation=? AND state='active'`, [binding.binding_id, proof.pageId, proof.envId, proof.generation]);
      const published = host && this.bindings.find(host.hostname);
      if (!published || published.id !== binding?.binding_id || published.generation !== proof.generation) {
        throw new AppError(403, 'scope', 'preference changes require the current page binding');
      }
      if ((options.pageWide && !current.pageWide) || (options.incidents && !current.incidents) ||
          (options.maintenance && !current.maintenance) || (!current.pageWide && options.keys.some((key) => !current.keys.includes(key)))) {
        throw new AppError(422, 'invalid', 'verify expanded preferences through the public page');
      }
      const now = this.stores.config.clock();
      const generation = row.generation + 1;
      const token = this.managementToken(proof.envId, proof.pageId, row.id, generation);
      if (db.run('UPDATE subscriptions SET generation=?,management_digest=?,visible_after_revision=(SELECT projection_revision FROM pages WHERE id=subscriptions.page_id) WHERE id=? AND generation=? AND active=1',
        [generation, this.digest('manage', proof.envId, proof.pageId, token), row.id, row.generation]).changes !== 1) return undefined;
      db.run(`INSERT INTO consent_generations SELECT subscription_id,?,?,?,?,?,?,policy,binding_id,binding_generation,?,?,NULL
        FROM consent_generations WHERE subscription_id=? AND generation=?`,
      [generation, Number(options.pageWide), JSON.stringify(options.keys), Number(options.incidents), Number(options.maintenance),
        options.lang, now, now, row.id, row.generation]);
      db.run('UPDATE consent_generations SET revoked_at=? WHERE subscription_id=? AND generation=?', [now, row.id, row.generation]);
      this.audit.record({ scope: { envId: proof.envId, pageId: proof.pageId }, actor: { type: 'subscriber', id: row.id },
        action: 'consent.narrowed', targetType: 'subscription', targetId: row.id, outcome: 'allowed', detail: { generation } });
      this.recordRemoval(proof.envId, proof.pageId, row.id, row.generation, now);
      return this.encode(proof, token);
    }));
  }

  private withdrawalLookup(input: string) {
    const proofFromLink = this.decode(input);
    const binding = proofFromLink && this.stores.getEnvironmentInfo(proofFromLink.envId);
    const withdrawal = proofFromLink && binding && this.stores.environment(proofFromLink.envId).get<SubscriptionRow>(`
      SELECT * FROM subscriptions WHERE page_id=? AND withdrawal_digest=?`,
    [proofFromLink.pageId, this.digest('withdrawal-lookup', proofFromLink.envId, proofFromLink.pageId, proofFromLink.token)]);
    return withdrawal && proofFromLink ? { proof: proofFromLink, row: withdrawal } : this.manageProof(input);
  }

  private recordRemoval(envId: string, pageId: string, id: string, generation: number, at: number): void {
    this.stores.registry.run('INSERT OR IGNORE INTO consent_removals VALUES (?,?,?,?,?)', [envId, pageId, id, generation, at]);
  }

  requestDeletion(input: string): boolean {
    return this.endSubscription(input, true);
  }

  withdraw(input: string): boolean {
    return this.endSubscription(input, false);
  }

  private endSubscription(input: string, remove: boolean): boolean {
    const envId = this.stores.registry.transaction(() => {
      const found = this.withdrawalLookup(input);
      if (!found) return undefined;
      const { proof, row } = found;
      const at = this.stores.config.clock();
      const db = this.stores.environment(proof.envId);
      db.transaction(() => {
        if (row.active) {
          this.recordRemoval(proof.envId, proof.pageId, row.id, row.generation, at);
          db.run(`UPDATE subscriptions SET active=0,revoked_at=?,purge_at=?,contact_cipher=NULL
            WHERE id=? AND generation=? AND active=1`, [at, remove ? at : at + 90 * DAY_MS, row.id, row.generation]);
          db.run('UPDATE consent_generations SET revoked_at=? WHERE subscription_id=? AND generation=?', [at, row.id, row.generation]);
          db.run(`UPDATE delivery_intents SET state='cancelled',updated_at=?,
            reason=CASE WHEN reason='release-refusal' THEN reason ELSE 'withdrawal' END
            WHERE subscription_id=? AND generation=? AND state='pending'`, [at, row.id, row.generation]);
          this.audit.record({ scope: { envId: proof.envId, pageId: proof.pageId }, actor: { type: 'subscriber', id: row.id },
            action: 'consent.withdrawn', targetType: 'subscription', targetId: row.id, outcome: 'allowed', detail: { generation: row.generation } });
        }
        if (row.active || remove) {
          const pending = db.get<{ id: string }>('SELECT id FROM verification_challenges WHERE page_id=? AND address_digest=?', [proof.pageId, row.address_digest]);
          if (pending) db.run('INSERT OR IGNORE INTO verification_cleanup VALUES (?)', [pending.id]);
          db.run('DELETE FROM verification_challenges WHERE page_id=? AND address_digest=?', [proof.pageId, row.address_digest]);
          db.run(`INSERT OR IGNORE INTO notice_cleanup SELECT id,0 FROM delivery_intents
            WHERE subscription_id=? AND state<>'dispatching'`, [row.id]);
        }
        if (remove) {
          db.run('UPDATE subscriptions SET purge_at=? WHERE id=? AND generation=? AND purge_at>?',[at,row.id,row.generation,at]);
          const requestId = `erasure-${randomUUID()}`;
          if (db.run('INSERT OR IGNORE INTO privacy_requests (id,page_id,subscription_id,generation,requested_at) VALUES (?,?,?,?,?)',
            [requestId, proof.pageId, row.id, row.generation, at]).changes) {
            this.audit.record({ scope: { envId: proof.envId, pageId: proof.pageId }, actor: { type: 'subscriber', id: row.id },
              action: 'consent.deletion-requested', targetType: 'privacy-request', targetId: requestId, outcome: 'allowed' });
          }
        }
      });
      return proof.envId;
    });
    if (!envId) return false;
    this.flushVerification(envId);
    return true;
  }

  address(envId: string, row: SubscriptionRow): string | undefined {
    if (!row.contact_cipher || row.active !== 1 ||
        this.stores.registry.get('SELECT 1 FROM consent_removals WHERE env_id = ? AND page_id = ? AND subscription_id = ? AND generation = ?',
          [envId, row.page_id, row.id, row.generation])) return undefined;
    return syntheticAddress(decryptText(this.stores.config.secret, this.contactLabel(envId, row.page_id, row.address_digest), row.contact_cipher));
  }

  managementUrl(path: string, envId: string, pageId: string, id: string, generation: number, bindingGeneration: number): string {
    const row = this.stores.environment(envId).get<{ enrollment_epoch: number }>('SELECT enrollment_epoch FROM subscriptions WHERE page_id=? AND id=?', [pageId, id]);
    const token = path === '/consent/unsubscribe' && row
      ? this.withdrawalToken(envId, pageId, id, row.enrollment_epoch) : this.managementToken(envId, pageId, id, generation);
    return this.url(path, this.encode({ envId, pageId, generation: bindingGeneration }, token));
  }

  private url(path: string, proof: string): string {
    const config = this.stores.config;
    const url = new URL(path, publicOrigin(config, config.serviceHost));
    url.searchParams.set('proof', proof);
    return url.href;
  }
}
