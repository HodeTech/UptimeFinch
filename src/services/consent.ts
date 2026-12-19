import { randomUUID } from 'node:crypto';
import type { StoreManager } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { DAY_MS, HOUR_MS } from '../domain/time.ts';
import { decryptText, deriveKey, encryptText, hmacSha256Hex, randomToken } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { syntheticAddress, type LocalMailSink } from './mail.ts';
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
  binding_generation?: number;
}

interface Proof {
  envId: string;
  pageId: string;
  generation: number;
  token: string;
}

export class Consent {
  private readonly key: Buffer;
  private readonly bindings: PublishedBindings;

  constructor(readonly stores: StoreManager, private readonly audit: AuditService, private readonly sink: LocalMailSink) {
    this.key = deriveKey(stores.config.secret, 'statustide/consent-proof');
    this.bindings = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  }

  private digest(label: string, envId: string, pageId: string, value: string) {
    return hmacSha256Hex(this.key, JSON.stringify([label, envId, pageId, value]));
  }

  private contactLabel(envId: string, pageId: string, digest: string) {
    return `statustide/contact/${envId}/${pageId}/${digest}`;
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
    const options = { ...value, keys: [...new Set(value.keys)].sort() };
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
      active.envId === binding.envId && active.pageId === binding.pageId;
  }

  enroll(binding: Binding, address: string, preferences: Preferences, network: string): void {
    let email: string;
    try { email = syntheticAddress(address); }
    catch { throw new AppError(422, 'invalid', 'enter a synthetic email address'); }
    if (!this.activeBinding(binding)) throw new AppError(403, 'scope', 'page enrollment unavailable');
    const target = pageFor(this.stores, binding.envId, binding.pageId);
    if (!target) throw new AppError(403, 'scope', 'page enrollment unavailable');
    const { envId, pageId } = binding;
    const options = this.assertPreferences(binding, preferences);
    const now = this.stores.config.clock();
    const networkDigest = hmacSha256Hex(this.key, `consent-network:${network}`);
    this.stores.registry.transaction(() => {
      const db = this.stores.registry;
      db.run('DELETE FROM consent_submit_limits WHERE at <= ?', [now - HOUR_MS]);
      const attempts = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM consent_submit_limits WHERE network_digest = ?', [networkDigest])!.count;
      if (attempts >= 10) throw new AppError(429, 'throttled', 'too many submissions', { retryAfterSeconds: 3600 });
      db.run('INSERT INTO consent_submit_limits VALUES (?,?)', [networkDigest, now]);
    });
    const db = this.stores.environment(envId);
    const addressDigest = this.digest('address', envId, pageId, email);
    const token = randomToken();
    const id = `verify-${randomUUID()}`;
    const prepared = db.transaction(() => {
      if (!this.activeBinding(binding)) return false;
      db.run('DELETE FROM challenge_attempts WHERE at <= ?', [now - DAY_MS]);
      const attempts = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM challenge_attempts WHERE page_id = ? AND address_digest = ?',
        [pageId, addressDigest])!.count;
      if (attempts >= 3) return false;
      db.run('INSERT INTO challenge_attempts VALUES (?,?,?)', [pageId, addressDigest, now]);
      db.run(`INSERT INTO verification_challenges VALUES (?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(page_id,address_digest) DO UPDATE SET id=excluded.id, contact_cipher=excluded.contact_cipher,
        verification_digest=excluded.verification_digest, management_digest=excluded.management_digest, binding_id=excluded.binding_id,
        binding_generation=excluded.binding_generation, options_json=excluded.options_json, submitted_at=excluded.submitted_at, expires_at=excluded.expires_at`,
      [id, pageId, addressDigest, encryptText(this.stores.config.secret, this.contactLabel(envId, pageId, addressDigest), email),
        this.digest('verify', envId, pageId, token), this.digest('challenge', envId, pageId, token), binding.id, binding.generation,
        JSON.stringify(options), now, now + DAY_MS]);
      return true;
    });
    if (prepared) {
      const verificationUrl = this.url('/consent/confirm', this.encode(binding, token));
      const title = options.lang === 'tr' ? target.page.title_tr : target.page.title_en;
      this.sink.put({ kind: 'verification', id, to: email,
        subject: options.lang === 'tr' ? `${title} · e-posta doğrulama` : `Verify your subscription · ${title}`,
        text: options.lang === 'tr' ? 'Bu sayfanın güncellemelerini almak için e-posta adresinizi doğrulayın.' : 'Verify your email to receive updates from this page.',
        verificationUrl });
    }
  }

  confirm(input: string): { management: string; lang: 'en' | 'tr' } | undefined {
    const proof = this.decode(input);
    if (!proof || !this.stores.getEnvironmentInfo(proof.envId)) return undefined;
    const db = this.stores.environment(proof.envId);
    const now = this.stores.config.clock();
    return db.transaction(() => {
      const row = db.get<Challenge>(`SELECT * FROM verification_challenges WHERE page_id = ? AND verification_digest = ?
        AND binding_generation = ? AND expires_at > ?`,
      [proof.pageId, this.digest('verify', proof.envId, proof.pageId, proof.token), proof.generation, now]);
      if (!row) return undefined;
      const binding = this.stores.registry.get<{ hostname: string }>(`SELECT hostname FROM host_bindings
        WHERE id = ? AND env_id = ? AND page_id = ? AND generation = ? AND state = 'active'`,
      [row.binding_id, proof.envId, proof.pageId, proof.generation]);
      if (!binding || this.bindings.find(binding.hostname)?.id !== row.binding_id) return undefined;
      const target = pageFor(this.stores, proof.envId, proof.pageId);
      if (!target) return undefined;
      const options = this.assertPreferences(proof, JSON.parse(row.options_json) as Preferences);
      const current = db.get<SubscriptionRow>('SELECT * FROM subscriptions WHERE page_id = ? AND address_digest = ?',
        [proof.pageId, row.address_digest]);
      const id = current?.id ?? `subscriber-${randomUUID()}`;
      const generation = (current?.generation ?? 0) + 1;
      const managementToken = this.managementToken(proof.envId, proof.pageId, id, generation);
      const digest = this.digest('manage', proof.envId, proof.pageId, managementToken);
      db.run(`INSERT INTO subscriptions (id,page_id,address_digest,contact_cipher,generation,management_digest,active)
        VALUES (?,?,?,?,?,?,1) ON CONFLICT(page_id,address_digest) DO UPDATE SET contact_cipher=excluded.contact_cipher,
        generation=excluded.generation,management_digest=excluded.management_digest,active=1,revoked_at=NULL,purge_at=NULL`,
      [id, proof.pageId, row.address_digest, row.contact_cipher, generation, digest]);
      db.run('UPDATE consent_generations SET revoked_at = ? WHERE subscription_id = ? AND revoked_at IS NULL', [now, id]);
      db.run('INSERT INTO consent_generations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)', [
        id, generation, Number(options.pageWide), JSON.stringify(options.keys), Number(options.incidents), Number(options.maintenance),
        options.lang, POLICY, row.binding_id, row.binding_generation, row.submitted_at, now,
      ]);
      db.run('DELETE FROM verification_challenges WHERE id = ?', [row.id]);
      this.audit.record({ scope: target.scope, actor: { type: 'subscriber', id }, action: 'consent.verified',
        targetType: 'subscription', targetId: id, outcome: 'allowed', detail: { generation, policy: POLICY } });
      return { management: this.encode(proof, managementToken), lang: options.lang };
    });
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
    if (!found || found.row.active !== 1) return undefined;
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

  narrow(input: string, requested: Preferences): string | undefined {
    const found = this.manageProof(input);
    if (!found || found.row.active !== 1) return undefined;
    const { proof, row } = found;
    const db = this.stores.environment(proof.envId);
    const options = this.assertPreferences(proof, requested);
    return db.transaction(() => {
      const current = this.status(input);
      if (!current) return undefined;
      if ((options.pageWide && !current.pageWide) || (options.incidents && !current.incidents) ||
          (options.maintenance && !current.maintenance) || (!current.pageWide && options.keys.some((key) => !current.keys.includes(key)))) {
        throw new AppError(422, 'invalid', 'verify expanded preferences through the public page');
      }
      const now = this.stores.config.clock();
      const generation = row.generation + 1;
      const token = this.managementToken(proof.envId, proof.pageId, row.id, generation);
      if (db.run('UPDATE subscriptions SET generation=?,management_digest=? WHERE id=? AND generation=? AND active=1',
        [generation, this.digest('manage', proof.envId, proof.pageId, token), row.id, row.generation]).changes !== 1) return undefined;
      db.run(`INSERT INTO consent_generations SELECT subscription_id,?,?,?,?,?,?,policy,binding_id,binding_generation,?,?,NULL
        FROM consent_generations WHERE subscription_id=? AND generation=?`,
      [generation, Number(options.pageWide), JSON.stringify(options.keys), Number(options.incidents), Number(options.maintenance),
        options.lang, now, now, row.id, row.generation]);
      db.run('UPDATE consent_generations SET revoked_at=? WHERE subscription_id=? AND generation=?', [now, row.id, row.generation]);
      this.audit.record({ scope: { envId: proof.envId, pageId: proof.pageId }, actor: { type: 'subscriber', id: row.id },
        action: 'consent.narrowed', targetType: 'subscription', targetId: row.id, outcome: 'allowed', detail: { generation } });
      return this.encode(proof, token);
    });
  }

  withdraw(input: string): void {
    const found = this.manageProof(input);
    if (!found || !found.row.active) return;
    const { proof, row } = found;
    const at = this.stores.config.clock();
    this.stores.registry.run('INSERT OR IGNORE INTO consent_removals VALUES (?,?,?,?,?)',
      [proof.envId, proof.pageId, row.id, row.generation, at]);
    const db = this.stores.environment(proof.envId);
    db.transaction(() => {
      if (db.run(`UPDATE subscriptions SET active=0,revoked_at=?,purge_at=?,contact_cipher=NULL
        WHERE id=? AND generation=? AND active=1`, [at, at, row.id, row.generation]).changes !== 1) return;
      db.run('UPDATE consent_generations SET revoked_at = ? WHERE subscription_id = ? AND generation = ?', [at, row.id, row.generation]);
      db.run('DELETE FROM verification_challenges WHERE page_id = ? AND address_digest = ?', [proof.pageId, row.address_digest]);
      this.audit.record({ scope: { envId: proof.envId, pageId: proof.pageId }, actor: { type: 'subscriber', id: row.id },
        action: 'consent.withdrawn', targetType: 'subscription', targetId: row.id, outcome: 'allowed', detail: { generation: row.generation } });
    });
  }

  address(envId: string, row: SubscriptionRow): string | undefined {
    if (!row.contact_cipher || row.active !== 1 ||
        this.stores.registry.get('SELECT 1 FROM consent_removals WHERE env_id = ? AND page_id = ? AND subscription_id = ? AND generation = ?',
          [envId, row.page_id, row.id, row.generation])) return undefined;
    return syntheticAddress(decryptText(this.stores.config.secret, this.contactLabel(envId, row.page_id, row.address_digest), row.contact_cipher));
  }

  managementUrl(path: string, envId: string, pageId: string, id: string, generation: number, bindingGeneration: number): string {
    return this.url(path, this.encode({ envId, pageId, generation: bindingGeneration }, this.managementToken(envId, pageId, id, generation)));
  }

  private url(path: string, proof: string): string {
    const config = this.stores.config;
    const url = new URL(path, `http://${config.serviceHost}:${config.port}`);
    url.searchParams.set('proof', proof);
    return url.href;
  }
}
