import { isDeepStrictEqual } from 'node:util';
import { isIPv4 } from 'node:net';
import { check, email } from '../core.ts';
import schemas from './variables.json' with { type: 'json' };

export const profiles = ['accounts', 'alerts', 'billing'] as const;
export type Profile = (typeof profiles)[number];
export type Locale = 'en-US' | 'tr-TR';
export const locale = (lang: 'en' | 'tr'): Locale => (lang === 'tr' ? 'tr-TR' : 'en-US');
export const contracts = {
  accounts: { key: 'sign-in-code', version: 1, minutes: 10 },
  alerts: { key: 'monitor-change', version: 1, minutes: 15 },
  billing: { key: 'renewal-reminder', version: 2, minutes: 1440 },
};
export interface Route {
  scope: string;
  origin: string;
  ip?: string;
  mode: 'send' | 'drain';
  address?: string;
  content: { id: string; version: number };
}
export type Routes = Partial<Record<Profile, Route>>;
export function validateRoutes(routes: Routes, disposable: boolean) {
  const scopes = new Set<string>();
  check(routes && typeof routes === 'object' && Object.keys(routes).length);
  for (const [p, route] of Object.entries(routes)) {
    check(profiles.includes(p as Profile) && route && ['send', 'drain'].includes(route.mode));
    check(Object.keys(route).every((k) => ['scope', 'origin', 'mode', 'ip', 'content', 'address'].includes(k)));
    check(
      typeof route.scope === 'string' &&
        /^hodetech\/uptimefinch\/[a-z][a-z0-9-]{0,47}\/(development|staging|production)$/u.test(route.scope)
    );
    check(!scopes.has(route.scope));
    scopes.add(route.scope);
    check(
      route.content &&
        Object.keys(route.content).length === 2 &&
        typeof route.content.id === 'string' &&
        /^(custom\.)?[a-z][a-z0-9-]{0,47}$/u.test(route.content.id) &&
        Number.isSafeInteger(route.content.version) &&
        route.content.version > 0
    );
    if (route.address !== undefined) check(email(route.address) === route.address);
    const url = new URL(route.origin);
    check(url.origin === route.origin && url.protocol === 'https:');
    if (disposable) check(route.scope.endsWith('/development') && url.hostname === '127.0.0.1' && !route.ip);
    else
      check(
        !route.scope.endsWith('/development') &&
          /^[a-z0-9.-]+\.[a-z]+$/u.test(url.hostname) &&
          typeof route.ip === 'string' &&
          isIPv4(route.ip) &&
          /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/u.test(route.ip)
      );
  }
}
export function sender(route: Route, profile: Profile) {
  const [organization, project, application, environment] = route.scope.split('/');
  return { organization, project, application, environment, profile };
}
interface Publication {
  owner: string;
  sender: object;
  senderAddresses?: string[];
  content?: object;
  locale: string;
  version: number;
  key: string;
  variables: unknown;
  schedule: boolean;
  replyProfiles: string[];
  maxCopiesPerList: number;
  revision: string;
  placeholders: unknown[];
}
// Discovery must exactly match the locally validated subset of 0.7.0. Never execute remote regexes.
export function discover(route: Route, profile: Profile, value: unknown) {
  const { templates } = value as { templates: Publication[] };
  const expected = sender(route, profile);
  check(
    Array.isArray(templates) &&
      templates.every(
        (t) =>
          t.owner === route.scope &&
          isDeepStrictEqual(t.sender, expected) &&
          t.key === contracts[profile].key &&
          t.version === contracts[profile].version
      )
  );
  for (const lang of ['en-US', 'tr-TR']) {
    const matches = templates.filter((t) => t.locale === lang && isDeepStrictEqual(t.content, route.content));
    const row = matches[0];
    check(
      matches.length === 1 &&
        row &&
        Array.isArray(row.placeholders) &&
        typeof row.revision === 'string' &&
        row.revision.length &&
        Array.isArray(row.replyProfiles) &&
        typeof row.schedule === 'boolean' &&
        [0, 4].includes(row.maxCopiesPerList) &&
        isDeepStrictEqual(row.variables, schemas[profile])
    );
    const choices = row.senderAddresses;
    if (choices === undefined) check(route.address === undefined);
    else
      check(
        Array.isArray(choices) &&
          choices.length >= 2 &&
          choices.length <= 16 &&
          new Set(choices.map((x) => email(x))).size === choices.length &&
          route.address &&
          choices.includes(route.address)
      );
  }
}
export type Variables =
  | { code: string; validMinutes: 10 }
  | { monitor: string; state: 'degraded' | 'down' | 'recovered'; incidentId: string }
  | { plan: string; renewalDate: string; accountPage: 'billing' };
export function validateVariables(profile: Profile, variables: Variables) {
  const schema = schemas[profile];
  check(
    Object.keys(variables).length === schema.required.length &&
      schema.required.every((name) => Object.hasOwn(variables, name))
  );
  for (const [key, definition] of Object.entries(schema.properties)) {
    const v = variables[key as keyof Variables] as string | number;
    if ('const' in definition) check(v === definition.const);
    else if (definition.type === 'integer') check(v === 10);
    else {
      check(typeof v === 'string');
      if ('maxLength' in definition) check(v.trim() && v.length <= definition.maxLength);
      if ('pattern' in definition) check(new RegExp(definition.pattern, 'u').test(v));
      if ('enum' in definition) check(definition.enum.includes(v));
      if ('format' in definition) check(/^\d{4}-\d{2}-\d{2}$/u.test(v) && new Date(v).toISOString().startsWith(v));
    }
  }
}
