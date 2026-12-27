import { masterSecret } from './lib/crypto.ts';
import path from 'node:path';
import { canonicalizeHostname, isLoopbackOrigin } from './domain/domains.ts';

export type Clock = () => number;

export interface AppConfig {
  bindHost: string;
  trustedProxy: boolean;
  port: number;
  dataDir: string;
  registryDbPath: string;
  snapshotDir: string;
  publicBindingsDir: string;
  archiveDir: string;
  mailDir: string;
  suppressionDbPath: string;
  bulletinDir: string;
  serviceHost: string;
  staffOrigin: string;
  platformHostname: string;
  secret: string;
  clock: Clock;
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
  freshVerificationMs: number;
  approvalTtlMs: number;
  hostProofTtlMs: number;
  hostReproveMs: number;
  maxBodyBytes: number;
  maxEditorialBytes: number;
  cookieSecure: boolean;
}

export const DEFAULT_SESSION_IDLE_MS = 15 * 60_000;
export const DEFAULT_SESSION_ABSOLUTE_MS = 8 * 60 * 60_000;
export const DEFAULT_FRESH_VERIFICATION_MS = 5 * 60_000;
export const DEFAULT_APPROVAL_TTL_MS = 15 * 60_000;
export const DEFAULT_HOST_PROOF_TTL_MS = 24 * 60 * 60_000;
export const DEFAULT_HOST_REPROVE_MS = 90 * 24 * 60 * 60_000;

export interface ConfigOverrides {
  bindHost?: string;
  trustedProxy?: boolean;
  port?: number;
  dataDir?: string;
  bulletinDir?: string;
  serviceHost?: string;
  staffOrigin?: string;
  platformHostname?: string;
  secret?: string;
  clock?: Clock;
  cookieSecure?: boolean;
}

function configuredPath(value: string): string {
  if (!value.trim()) throw new Error('empty storage path');
  return path.resolve(value);
}

function proxySetting(value: string | undefined) {
  if (value === undefined || value === '0') return false;
  if (value !== '1') throw new Error('invalid trusted proxy setting');
  return true;
}

/** Only pass the configured service host or a resolved, active binding. */
export function publicOrigin(config: Pick<AppConfig, 'port' | 'trustedProxy'>, hostname: string): string {
  const host = canonicalizeHostname(hostname);
  if (config.trustedProxy || !host.endsWith('.localhost')) return `https://${host}`;
  const local = new URL('http://localhost');
  local.hostname = host;
  local.port = String(config.port);
  return local.origin;
}

export function createConfig(overrides: ConfigOverrides = {}): AppConfig {
  const dataDir = configuredPath(overrides.dataDir ?? './data');
  const staffOrigin = overrides.staffOrigin ?? 'http://localhost:8787';
  const platformHostname = overrides.platformHostname ?? '127.0.0.1';
  const secret = overrides.secret;
  if (!masterSecret(secret)) {
    throw new Error('UPTIMEFINCH_SECRET requires a random base64 or base64url value from at least 32 bytes');
  }
  if (/change-me|replace-me|example-secret|local-synthetic-secret/iu.test(secret)) {
    throw new Error('UPTIMEFINCH_SECRET must not use a documented example value');
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(staffOrigin);
  } catch {
    throw new Error('UPTIMEFINCH_STAFF_ORIGIN must be an absolute URL');
  }
  if (parsedOrigin.origin !== staffOrigin || !['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new Error('UPTIMEFINCH_STAFF_ORIGIN must be an HTTP origin');
  }
  const loopbackHttp = isLoopbackOrigin(staffOrigin);
  if (!loopbackHttp && parsedOrigin.protocol !== 'https:') throw new Error('staff origin requires HTTPS');
  if (overrides.cookieSecure === false && !loopbackHttp) throw new Error('insecure staff cookie requires loopback');
  const bindHost = overrides.bindHost ?? '127.0.0.1';
  const port = overrides.port ?? 8787;
  if (bindHost !== '127.0.0.1' && bindHost !== '::1') throw new Error('reference runtime binds only to loopback');
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new Error('invalid listen port');
  const cookieSecure = overrides.cookieSecure ?? !loopbackHttp;
  return {
    bindHost,
    trustedProxy: overrides.trustedProxy ?? false,
    port,
    dataDir,
    registryDbPath: path.join(dataDir, 'registry.sqlite'),
    snapshotDir: path.join(dataDir, 'snapshots'),
    publicBindingsDir: path.join(dataDir, 'public-bindings'),
    archiveDir: path.join(dataDir, 'archive'),
    mailDir: path.join(dataDir, 'mail'),
    suppressionDbPath: path.join(dataDir, 'suppression.sqlite'),
    bulletinDir: configuredPath(overrides.bulletinDir ?? path.join(dataDir, 'bulletin')),
    serviceHost: canonicalizeHostname(overrides.serviceHost ?? 'status-service.localhost'),
    staffOrigin,
    platformHostname,
    secret,
    clock: overrides.clock ?? Date.now,
    sessionIdleMs: DEFAULT_SESSION_IDLE_MS,
    sessionAbsoluteMs: DEFAULT_SESSION_ABSOLUTE_MS,
    freshVerificationMs: DEFAULT_FRESH_VERIFICATION_MS,
    approvalTtlMs: DEFAULT_APPROVAL_TTL_MS,
    hostProofTtlMs: DEFAULT_HOST_PROOF_TTL_MS,
    hostReproveMs: DEFAULT_HOST_REPROVE_MS,
    maxBodyBytes: 8 * 1024,
    maxEditorialBytes: 8 * 1024,
    cookieSecure,
  };
}

export function loadConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return createConfig({
    bindHost: env.UPTIMEFINCH_BIND_HOST,
    trustedProxy: proxySetting(env.UPTIMEFINCH_TRUSTED_PROXY),
    port: env.UPTIMEFINCH_PORT !== undefined ? Number(env.UPTIMEFINCH_PORT) : undefined,
    dataDir: env.UPTIMEFINCH_DATA_DIR,
    bulletinDir: env.UPTIMEFINCH_BULLETIN_DIR,
    serviceHost: env.UPTIMEFINCH_SERVICE_HOST,
    staffOrigin: env.UPTIMEFINCH_STAFF_ORIGIN,
    platformHostname: env.UPTIMEFINCH_PLATFORM_ORIGIN ? new URL(env.UPTIMEFINCH_PLATFORM_ORIGIN).hostname : undefined,
    secret: env.UPTIMEFINCH_SECRET,
  });
}

export function envDatabasePath(config: AppConfig, envId: string): string {
  if (!/^[a-z][a-z0-9-]{0,50}$/u.test(envId)) {
    throw new Error('invalid environment identifier for storage path');
  }
  return path.join(config.dataDir, 'environments', `${envId}.sqlite`);
}

export function loadReaderConfig(env: NodeJS.ProcessEnv = process.env) {
  const dataDir = configuredPath(env.UPTIMEFINCH_DATA_DIR ?? './data');
  const bindHost = env.UPTIMEFINCH_BIND_HOST ?? '127.0.0.1';
  const port = env.UPTIMEFINCH_PORT !== undefined ? Number(env.UPTIMEFINCH_PORT) : 8787;
  if (bindHost !== '127.0.0.1' && bindHost !== '::1') throw new Error('reference runtime binds only to loopback');
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new Error('invalid listen port');
  return { bindHost, port, trustedProxy: proxySetting(env.UPTIMEFINCH_TRUSTED_PROXY), snapshotDir: path.join(dataDir, 'snapshots'),
    publicBindingsDir: path.join(dataDir, 'public-bindings'),
    bulletinDir: configuredPath(env.UPTIMEFINCH_BULLETIN_DIR ?? path.join(dataDir, 'bulletin')), clock: Date.now };
}
