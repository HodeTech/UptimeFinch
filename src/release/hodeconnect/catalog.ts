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
        ['scope', 'origin', 'mode', 'ip', 'address', 'policyRevision', 'perMinute', 'perHour'].includes(k)
      )
    );
    check(
      typeof route.scope === 'string' &&
        /^hodetech\/uptimefinch\/[a-z][a-z0-9-]{0,47}\/(development|staging|production)$/u.test(route.scope)
    );
    check(!scopes.has(route.scope));
    if (disposable) check(route.scope.split('/')[2] === p);
    scopes.add(route.scope);
    check([route.policyRevision, route.perMinute, route.perHour].every((n) => Number.isSafeInteger(n) && n > 0));
    check(route.perMinute <= 600 && route.perHour <= 1000);
    // Sender spelling, including case, must match the v2 discovery record exactly.
    check(typeof route.address === 'string' && route.address === route.address.trim());
    email(route.address);
    endpoint(route, disposable);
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
    cap.retentionDays === retentionDays &&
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
  if (right === 'messages.write') {
    check(cap.content.length === 1 && cap.content[0] === 'direct');
    const [sender] = cap.senders;
    check(
      cap.senders.length === 1 &&
        sender?.profile === profile &&
        sender.address === route.address &&
        sender.class === contracts[profile].class &&
        Array.isArray(sender.replyProfiles) &&
        !sender.replyProfiles.length
    );
  } else check(!cap.content.length && !cap.senders.length);
}
