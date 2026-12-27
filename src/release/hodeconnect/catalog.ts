import { isIPv4 } from 'node:net';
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
}
export type Routes = Partial<Record<Profile, Route>>;
export function validateRoutes(routes: Routes, disposable: boolean) {
  const scopes = new Set<string>();
  check(routes && typeof routes === 'object' && Object.keys(routes).length);
  for (const [p, route] of Object.entries(routes)) {
    check(profiles.includes(p as Profile) && route && ['send', 'drain'].includes(route.mode));
    check(
      Object.keys(route).every((k) =>
        ['scope', 'origin', 'mode', 'ip', 'address', 'policyRevision', 'perMinute', 'perHour'].includes(k)
      )
    );
    check(
      typeof route.scope === 'string' &&
        /^hodetech\/uptimefinch\/[a-z][a-z0-9-]{0,47}\/(development|staging|production)$/u.test(route.scope)
    );
    check(!scopes.has(route.scope));
    scopes.add(route.scope);
    check([route.policyRevision, route.perMinute, route.perHour].every((n) => Number.isSafeInteger(n) && n > 0));
    check(route.perMinute <= 600 && route.perHour <= 1000);
    check(typeof route.address === 'string' && email(route.address) === route.address.toLowerCase());
    const url = new URL(route.origin);
    check(url.origin === route.origin && url.protocol === 'https:');
    if (disposable) check(route.scope.endsWith('/development') && url.hostname === '127.0.0.1' && !route.ip);
    else
      check(
        !route.scope.endsWith('/development') &&
          !url.port &&
          /^[a-z0-9.-]+\.[a-z]+$/u.test(url.hostname) &&
          typeof route.ip === 'string' &&
          isIPv4(route.ip) &&
          /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/u.test(route.ip)
      );
  }
  check(new Set([...scopes].map((s) => s.split('/').at(-1))).size === 1);
}
export interface Capabilities {
  apiVersion: number;
  scope: string;
  policyRevision: number;
  credentialExpiresAt: string;
  rights: string[];
  retentionDays: number;
  quota: { revision: number; mode: string };
  content: string[];
  senders: { profile: string; address: string; class: string; replyProfiles: string[] }[];
  copies: boolean;
  assets: boolean;
  schedule: boolean;
}
export function discover(route: Route, profile: Profile, right: string, cap: Capabilities) {
  check(cap.apiVersion === 2 && cap.scope === route.scope && cap.policyRevision === route.policyRevision);
  check(Array.isArray(cap.rights) && cap.rights.length === 1 && cap.rights[0] === right);
  check(
    Number.isSafeInteger(cap.retentionDays) &&
      cap.retentionDays >= 2 &&
      Number.isSafeInteger(cap.quota.revision) &&
      cap.quota.revision >= 0 &&
      ['off', 'warn', 'enforce'].includes(cap.quota.mode)
  );
  check(
    [cap.assets, cap.schedule, cap.copies].every((flag) => typeof flag === 'boolean') &&
      Array.isArray(cap.content) &&
      Array.isArray(cap.senders)
  );
  if (right === 'messages.write') {
    check(cap.content.includes('direct'));
    const matching = cap.senders.filter((s) => s.profile === profile && s.address === route.address);
    check(
      matching.length === 1 &&
        matching[0]?.class === contracts[profile].class &&
        Array.isArray(matching[0].replyProfiles)
    );
  } else check(!cap.content.length && !cap.senders.length);
}
