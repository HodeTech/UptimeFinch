import { isIPv4 } from 'node:net';
import { templateProfiles, validHeader } from './content.ts';
import { check, email } from '../core.ts';

export const profiles = ['accounts', 'alerts', 'billing', 'operations'] as const;
export type Profile = (typeof profiles)[number];
export type Locale = 'en-US' | 'tr-TR';
export const locale = (lang: 'en' | 'tr'): Locale => (lang === 'tr' ? 'tr-TR' : 'en-US');
export const contracts = {
  accounts: { class: 'identity', minutes: 10 },
  alerts: { class: 'notification', minutes: 15 },
  billing: { class: 'transactional', minutes: 1440 },
  operations: { class: 'transactional', minutes: 1380 },
};
export interface Route {
  scope: string;
  origin: string;
  ip?: string;
  mode: 'send' | 'drain';
  address: string;
  policyRevision: number;
  perMinute: number;
  perHour: number;
  // Sharing requires explicit opt-in by every profile, including the event owner.
  eventOwner?: Profile;
  classify?: string[];
}
export type Routes = Partial<Record<Profile, Route>>;
export const retentionDays = 32;

export function endpoint(route: Route, disposable: boolean) {
  const url = new URL(route.origin);
  check(url.origin === route.origin && url.protocol === 'https:');
  if (disposable) {
    check(route.scope.endsWith('/development') && url.hostname === '127.0.0.1' && route.ip === undefined);
  } else {
    const labels = url.hostname.split('.');
    check(
      !route.scope.endsWith('/development') &&
        !url.port &&
        url.hostname.length <= 253 &&
        labels.length > 1 &&
        /^[a-z]+$/u.test(labels.at(-1)!) &&
        labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)) &&
        typeof route.ip === 'string' &&
        isIPv4(route.ip) &&
        /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/u.test(route.ip)
    );
  }
  return url;
}
export function validateRoutes(routes: Routes, disposable: boolean) {
  const scopes = new Set<string>();
  check(routes && typeof routes === 'object' && Object.keys(routes).length);
  for (const [p, route] of Object.entries(routes)) {
    check(profiles.includes(p as Profile) && route && ['send', 'drain'].includes(route.mode));
    check(
      Object.keys(route).every((k) =>
        ['scope', 'origin', 'mode', 'ip', 'address', 'policyRevision', 'perMinute', 'perHour', 'eventOwner', 'classify'].includes(k)
      )
    );
    check(
      typeof route.scope === 'string' &&
        /^hodetech\/uptimefinch\/[a-z][a-z0-9-]{0,47}\/(development|staging|production)$/u.test(route.scope)
    );
    if (route.classify !== undefined) {
      check(Array.isArray(route.classify) && new Set(route.classify).size === route.classify.length);
      check(route.classify.every((kind) => typeof kind === 'string' && Object.hasOwn(templateProfiles, kind) && templateProfiles[kind as keyof typeof templateProfiles] === p));
    }
    if (route.eventOwner !== undefined) check(profiles.includes(route.eventOwner));
    if (disposable && !route.eventOwner) check(route.scope.split('/')[2] === p);
    scopes.add(route.scope);
    check([route.policyRevision, route.perMinute, route.perHour].every((n) => Number.isSafeInteger(n) && n > 0));
    check(route.perMinute <= 600 && route.perHour <= 1000);
    // Sender spelling, including case, must match the v2 discovery record exactly.
    check(senderAddress(route.address));
    email(route.address);
    endpoint(route, disposable);
  }
  for (const scope of scopes) validateOwnership(routes, scope);
  check(new Set([...scopes].map((s) => s.split('/').at(-1))).size === 1);
}
function validateOwnership(routes: Routes, scope: string) {
  const members = profiles.filter((p) => routes[p]?.scope === scope);
  const first = routes[members[0]!]!;
  if (members.length === 1 && first.eventOwner === undefined) return;
  check(first.eventOwner && members.includes(first.eventOwner));
  for (const p of members) {
    const r = routes[p]!;
    check(r.eventOwner === first.eventOwner && r.origin === first.origin && r.ip === first.ip &&
      r.policyRevision === first.policyRevision);
  }
}

export interface Classification { key: string; version: string }
export interface Capabilities {
  defaultProfile?: string;
  defaultAddress?: string;
  validitySeconds?: number;
  classifications?: Classification[];
  oneClickOrigins?: string[];
  apiVersion: number;
  scope: string;
  policyRevision: number;
  credentialExpiresAt: string;
  rights: string[];
  retentionDays: number;
  quota: { revision: number; mode: string };
  content: string[];
  senders: { profile: string; address: string; name?: string; class: string; replyProfiles: string[] }[];
  copies: boolean;
  assets: boolean;
  schedule: boolean;
}
const capabilityKeys = new Set<string>([
  'apiVersion', 'scope', 'credentialExpiresAt', 'policyRevision', 'rights', 'content', 'senders',
  'copies', 'assets', 'schedule', 'retentionDays', 'quota', 'classifications', 'oneClickOrigins',
  'defaultProfile', 'defaultAddress', 'validitySeconds',
] satisfies (keyof Capabilities)[]);

export function discover(route: Route, profile: Profile, right: string, cap: Capabilities) {
  check(Object.keys(cap).every((key) => capabilityKeys.has(key)));
  check(cap.apiVersion === 2 && cap.scope === route.scope && cap.policyRevision === route.policyRevision);
  check(Array.isArray(cap.rights) && cap.rights.length === 1 && cap.rights[0] === right);
  check(
    cap.retentionDays === retentionDays &&
      Object.keys(cap.quota).length === 2 &&
      Number.isSafeInteger(cap.quota.revision) &&
      cap.quota.revision >= 0 &&
      ['off', 'warn', 'enforce'].includes(cap.quota.mode)
  );
  check(
    cap.assets === false &&
      cap.schedule === false &&
      cap.copies === false &&
      Array.isArray(cap.content) &&
      Array.isArray(cap.senders)
  );
  checkSenders(cap);
  if (right === 'messages.write') {
    check(cap.content.includes('direct') && cap.content.every((v) => v === 'direct' || v === 'template'));
    check(new Set(cap.content).size === cap.content.length);
    const matches = cap.senders.filter((s) => s.profile === profile && s.address === route.address);
    const [sender] = matches;
    check(matches.length === 1 && sender?.class === contracts[profile].class &&
      Array.isArray(sender.replyProfiles) && !sender.replyProfiles.length);
    checkCatalog(cap);
  } else check(!cap.content.length && !cap.senders.length && !cap.classifications && !cap.oneClickOrigins);
}

const slug = (value: unknown) => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/u.test(value);
// REST v2 has a separate ASCII grammar for senders. Never normalize the advertised spelling.
function senderAddress(value: unknown) {
  if (typeof value !== 'string') return false;
  const [local, domain, extra] = value.split('@');
  return extra === undefined && !!local && !!domain && value.length <= 254 && local.length <= 64 && !local.endsWith("'") &&
    local.split('.').every((part) => /^[A-Za-z0-9_'+-]+$/u.test(part)) &&
    domain.split('.').every((label) => label.length <= 63 && !label.endsWith('-')) &&
    /^(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/u.test(domain);
}
function checkSenders({ senders, defaultProfile, defaultAddress, validitySeconds }: Capabilities) {
  if (validitySeconds !== undefined)
    check(Number.isSafeInteger(validitySeconds) && validitySeconds > 0 && validitySeconds <= 90 * 86400);
  const seen = new Set<string>();
  for (const sender of senders) {
    check(Object.keys(sender).every((k) => ['profile', 'address', 'class', 'name', 'replyProfiles'].includes(k)));
    check(slug(sender.profile) && senderAddress(sender.address));
    check(sender.name === undefined || validHeader(sender.name));
    const pair = sender.profile + '/' + sender.address.toLowerCase();
    check(!seen.has(pair));
    seen.add(pair);
    check(['identity', 'transactional', 'notification'].includes(sender.class));
    check(Array.isArray(sender.replyProfiles) && sender.replyProfiles.every(slug));
  }
  if (defaultProfile !== undefined || defaultAddress !== undefined)
    check(senders.filter((s) => (defaultProfile === undefined || defaultProfile === s.profile)
      && (defaultAddress === undefined || defaultAddress === s.address)).length === 1);
}

function checkCatalog({ classifications, oneClickOrigins }: Capabilities) {
  if (classifications !== undefined) {
    check(Array.isArray(classifications) && classifications.length > 0 && classifications.length <= 256);
    const pairs = new Set<string>();
    for (const c of classifications) {
      check(slug(c.key) &&
        typeof c.version === 'string' && /^[1-9]\d{0,8}$/u.test(c.version) && Object.keys(c).length === 2);
      pairs.add(c.key + '/' + c.version);
    }
    check(pairs.size === classifications.length);
  }
  if (oneClickOrigins !== undefined) {
    check(Array.isArray(oneClickOrigins) && oneClickOrigins.length > 0 && oneClickOrigins.length <= 16);
    for (const origin of oneClickOrigins) {
      const url = new URL(origin);
      check(url.origin === origin && url.protocol === 'https:' && !url.port && origin.length <= 260 &&
        url.hostname.includes('.') && url.hostname.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label)));
    }
  }
}
