import { PLANS } from '../../domain/plans.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { check, compareText, day, email, field, minute, type Store } from '../core.ts';
import { identity, services } from '../identity.ts';
import { authorized, getPage } from '../publication.ts';
import type { Language } from '../public.ts';
import { available, cancel, guarded, proof, type Journal } from './journal.ts';
import { subscriberBrand, visibleBrand } from '../branding/model.ts';
import { publicLabels } from '../branding/locale-data.ts';
import { releaseHold, replacement } from './languages.ts';

export const origin = 'https://subscribe.uptimefinch.com';
// The generation binds both recipient and list. Locale and alias are display hints only.
export function oneClickUrl(store: Store, generation: string, locale: Language, alias: string) {
  const query = new URLSearchParams({ proof: proof(store, 'one-click', generation), lang: locale, page: alias });
  return origin + '/unsubscribe?' + query.toString();
}

export interface Choices {
  all: boolean;
  keys: string[];
  incident: boolean;
  maintenance: boolean;
  locale: Language;
  policy: '1';
}
export interface Challenge {
  id: string;
  page: string;
  binding: number;
  lookup: string;
  destination: string;
  choices: string;
  submitted: number;
  expires: number;
  previous: string | null;
}
export interface Member {
  id: number;
  generation: string;
  page: string;
  binding: number;
  lookup: string;
  verified: number;
  withdrawn: number | null;
}
export interface Preference {
  generation: string;
  version: number;
  boundary: number;
  choices: string;
  at: number;
}
export function activePage(store: Store, page: string, binding: number) {
  const { r, settings, contract } = getPage(store, page);
  const scope = identity(store, page);
  check(contract && contract.until > store.now && authorized(store, r) && scope.binding === binding, 404);
  return { r, settings, contract, scope };
}
export function pageInfo(store: Store, page: string, binding: number) {
  const { r, settings, contract, scope } = activePage(store, page, binding);
  const visible = visibleBrand(store, page, binding);
  // An applied first theme is still private until reader readback.
  const brand = visible?.brand ?? (r.dirty
    ? { title: 'UptimeFinch', color: 'forest' as const, hideBadge: false, design: undefined }
    : subscriberBrand(store, page));
  const labels = visible || r.dirty ? visible?.labels : publicLabels(store, page, binding);
  const current = services(store, page);
  if (!r.dirty) return { r, settings, contract, scope, brand, labels, catalog: current };
  // Until readback, keep each name paired with its published key. Retirements
  // take effect immediately, but additions must wait for the same projection.
  const active = new Set(current.map((s) => s.publicKey));
  const catalog = visible?.catalog.filter((s) => active.has(s.publicKey)) ?? [];
  const languages = visible?.languages.filter((l) => settings.languages.includes(l)) ?? [];
  const primary =
    languages.find((l) => l === visible?.primary) ??
    languages.find((l) => l === settings.primary) ??
    languages[0] ??
    settings.primary;
  return { r, settings: { ...settings, primary, languages }, contract, scope, brand, labels, catalog };
}
export type PageInfo = ReturnType<typeof pageInfo>;
export function displayName(info: PageInfo, service: PageInfo['catalog'][number], locale: Language) {
  return info.labels?.[service.publicKey]?.[locale] ?? service.label;
}
export function resolve(store: Store, alias: string, binding: string) {
  const row = store.db.get<{ page: string; binding: number }>('SELECT page,binding FROM page_identity WHERE alias=?', [
    alias,
  ]);
  check(row && String(row.binding) === binding, 404);
  const info = pageInfo(store, row.page, row.binding);
  // No common language or service means there is no valid enrollment form.
  // Independent withdrawal does not depend on the subscription projection.
  check(info.settings.languages.length && info.catalog.length, 503);
  return info;
}
export function choices(info: PageInfo, f: URLSearchParams): Choices {
  const mode = field(f, 'mode'),
    locale = field(f, 'locale') as Language;
  check(['incident', 'maintenance'].every((key) => !f.has(key) || field(f, key) === 'on'));
  const keys = f.getAll('key'),
    incident = field(f, 'incident') === 'on',
    maintenance = field(f, 'maintenance') === 'on';
  check(field(f, 'policy') === '1' && info.settings.languages.includes(locale) && (incident || maintenance));
  check(
    (mode === 'all' || (mode === 'selected' && keys.length > 0)) &&
      keys.length <= 50 &&
      new Set(keys).size === keys.length &&
      keys.every((key) => info.catalog.some((x) => x.publicKey === key))
  );
  return {
    all: mode === 'all',
    keys: mode === 'all' ? [] : keys.sort(compareText),
    incident,
    maintenance,
    locale,
    policy: '1',
  };
}
export function checkConfirmation(info: PageInfo, c: Choices) {
  check(!info.r.dirty || info.settings.languages.length > 0, 503);
  check(validChoices(info, c), 410);
}
export function validChoices(info: PageInfo, c: Choices) {
  return (
    c.policy === '1' &&
    info.settings.languages.includes(c.locale) &&
    (c.all || c.keys.every((k) => info.catalog.some((x) => x.publicKey === k)))
  );
}
export function preference(store: Store, generation: string) {
  return store.db.get<Preference>('SELECT * FROM preference WHERE generation=? ORDER BY version DESC LIMIT 1', [
    generation,
  ])!;
}
export function target(store: Store, address: string) {
  const scope =
    store.db.get<{ suppression_scope: string }>('SELECT suppression_scope FROM sender_control')?.suppression_scope ??
    'subscriber';
  return store.hash('suppression/' + scope, email(address));
}
export function qualified(store: Store, address: string) {
  const cfg = store.config.subscribers;
  return (
    cfg?.mode === 'qualification' && address.endsWith('.invalid') && cfg.recipients.includes(sha256Hex(email(address)))
  );
}
export function slot(store: Store, info: PageInfo) {
  const used = store.db.get<{ n: number }>(
    `SELECT count(*) n FROM pages p JOIN page_identity i ON i.page=p.id JOIN enrollment m ON m.page=i.page AND m.binding=i.binding
 WHERE p.domain=? AND p.state='active' AND m.withdrawn IS NULL`,
    [info.r.domain]
  )!.n;
  return { used, limit: PLANS[info.contract.plan].subscribers };
}
function throttle(store: Store, key: string, max: number, period: number) {
  const bucket = store.hash('subscriber-rate', key);
  const n = store.db.get<{ n: number }>('SELECT count(*) n FROM subscriber_limit WHERE bucket=? AND at>?', [
    bucket,
    store.now - period,
  ])!.n;
  if (n >= max) return false;
  store.db.run('INSERT INTO subscriber_limit VALUES(?,?)', [bucket, store.now]);
  return true;
}
export function networkLimit(store: Store, ip: string) {
  check(throttle(store, 'network/' + ip, 10, 60 * minute), 429);
}
function reserveChallenge(
  store: Store,
  journal: Journal,
  info: PageInfo,
  address: string,
  c: Choices,
  previous: string | null
) {
  const { db, now } = store;
  const { r, scope } = info;
  check(available(store), 503);
  const lookup = store.hash('address/' + r.id, email(address));
  if (
    !qualified(store, address) ||
    journal.blocked(target(store, address)) ||
    !throttle(store, 'page/' + lookup, 3, day)
  )
    return;
  previous ??=
    db.get<{ generation: string }>(
      'SELECT generation FROM enrollment WHERE page=? AND binding=? AND lookup=? AND withdrawn IS NULL',
      [r.id, scope.binding, lookup]
    )?.generation ?? null;
  const prior = db.get<{ id: string }>('DELETE FROM challenge WHERE page=? AND lookup=? RETURNING id', [r.id, lookup]);
  if (prior) cancel(store, 'challenge', prior.id, 'replaced');
  const id = randomToken(),
    expires = now + day;
  db.run('INSERT INTO challenge VALUES(?,?,?,?,?,?,?,?,?,?)', [
    id,
    r.id,
    scope.binding,
    lookup,
    store.seal('challenge/' + id, address),
    sha256Hex(proof(store, 'confirm', id)),
    JSON.stringify(c),
    now,
    expires,
    previous,
  ]);
  db.run('INSERT INTO delivery_intent(id,domain,page,binding,challenge,due,created,expires) VALUES(?,?,?,?,?,?,?,?)', [
    randomToken(),
    r.domain,
    r.id,
    scope.binding,
    id,
    now,
    now,
    expires,
  ]);
}
export function envelopeAddress(raw: string) {
  const normalized = email(raw);
  return raw.trim().split('@')[0] + '@' + normalized.split('@')[1];
}
export function requestProof(store: Store, journal: Journal, info: PageInfo, address: string, c: Choices) {
  guarded(store, journal, () => reserveChallenge(store, journal, info, address, c, null));
}
export function pending(store: Store, digest: string) {
  const row = store.db.get<Challenge>('SELECT * FROM challenge WHERE digest=? AND expires>?', [digest, store.now]);
  check(row, 410);
  return row;
}
export function intendedGeneration(store: Store, row: Challenge) {
  return row.previous ?? store.hash('generation', row.id);
}
function revision(store: Store, info: PageInfo, generation: string, choices: Choices, submitted: number) {
  check(!store.db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [info.r.id]), 503);
  const previous = preference(store, generation);
  store.db.run('INSERT INTO preference VALUES(?,?,?,?,?,?)', [
    generation,
    (previous?.version ?? 0) + 1,
    info.scope.visible,
    JSON.stringify(choices),
    submitted,
    store.now,
  ]);
  if (previous) {
    store.db.run(
      `UPDATE delivery_intent SET state='withheld',canceled=?,reason='preferences'
   WHERE generation=? AND state IN ('pending','leased','held') AND NOT EXISTS(
   SELECT 1 FROM publication_event e WHERE e.page=delivery_intent.page AND e.seq=delivery_intent.seq AND
   (CASE e.category WHEN 'maintenance' THEN ? ELSE ? END)=1 AND (? OR EXISTS(SELECT 1 FROM json_each(delivery_intent.eligibleKeys) WHERE value IN (SELECT value FROM json_each(?)))))`,
      [
        store.now,
        generation,
        Number(choices.maintenance),
        Number(choices.incident),
        Number(choices.all),
        JSON.stringify(choices.keys),
      ]
    );
  }
}
export function confirm(store: Store, journal: Journal, digest: string, landing?: (generation: string) => void) {
  return guarded(store, journal, () => {
    const { db, now } = store;
    const row = pending(store, digest);
    const info = pageInfo(store, row.page, row.binding);
    const address = store.open('challenge/' + row.id, row.destination);
    const c = JSON.parse(row.choices) as Choices;
    check(!db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [row.page]), 503);
    checkConfirmation(info, c);
    check(qualified(store, address) && !journal.blocked(target(store, address)), 410);
    const current = db.get<Member>('SELECT * FROM enrollment WHERE page=? AND lookup=? AND withdrawn IS NULL', [
      row.page,
      row.lookup,
    ]);
    const existing = current?.binding === row.binding ? current : undefined;
    if (row.previous) check(existing?.generation === row.previous, 410);
    const capacity = slot(store, info);
    check(existing || capacity.used < capacity.limit, 409);
    const generation = intendedGeneration(store, row);
    check(!existing || existing.generation === generation, 410);
    check(available(store), 503);
    journal.register(store, generation, info.r.domain, info.r.id);
    check(journal.removable(store, generation), 410);
    if (!existing) {
      if (current) {
        cancel(store, 'generation', current.generation, 'binding');
        db.run('UPDATE enrollment SET lookup=NULL,withdrawn=?,manage=NULL WHERE generation=?', [
          now,
          current.generation,
        ]);
        db.run('DELETE FROM destination WHERE generation=?', [current.generation]);
      }
      db.run('INSERT INTO enrollment(page,binding,generation,lookup,verified,manage) VALUES(?,?,?,?,?,?)', [
        row.page,
        row.binding,
        generation,
        row.lookup,
        now,
        sha256Hex(proof(store, 'preferences', generation)),
      ]);
      db.run('INSERT INTO destination VALUES(?,?)', [generation, store.seal('destination/' + generation, address)]);
    }
    revision(store, info, generation, c, row.submitted);
    releaseHold(store, generation, info.scope);
    db.run('DELETE FROM challenge WHERE id=?', [row.id]);
    db.run(
      "UPDATE delivery_intent SET state='withheld',reason='confirmed' WHERE challenge=? AND state IN ('pending','leased','held')",
      [row.id]
    );
    landing?.(generation);
    return generation;
  });
}
export function managed(store: Store, digest: string) {
  const row = store.db.get<Member>('SELECT * FROM enrollment WHERE manage=? AND withdrawn IS NULL', [digest]);
  check(row, 410);
  const info = pageInfo(store, row.page, row.binding);
  const latest = preference(store, row.generation);
  return { row, info, latest, c: JSON.parse(latest.choices) as Choices };
}
export function change(store: Store, journal: Journal, digest: string, f: URLSearchParams) {
  return guarded(
    store,
    journal,
    () => {
      const { row, info, latest, c } = managed(store, digest);
      check(field(f, 'version') === String(latest.version), 409);
      check((f.get('replacement') ?? undefined) === replacement(store, row.generation), 409);
      const next = choices(info, f);
      const expands =
        (!c.all && (next.all || next.keys.some((x) => !c.keys.includes(x)))) ||
        (!c.incident && next.incident) ||
        (!c.maintenance && next.maintenance);
      const { sealed } = store.db.get<{ sealed: string }>('SELECT * FROM destination WHERE generation=?', [
        row.generation,
      ])!;
      const address = store.open('destination/' + row.generation, sealed);
      function invalidate() {
        const prior = store.db.get<{ id: string }>('DELETE FROM challenge WHERE page=? AND lookup=? RETURNING id', [
          row.page,
          row.lookup,
        ]);
        if (prior) cancel(store, 'challenge', prior.id, 'preferences');
      }
      if (expands) {
        const reduced: Choices = {
          ...next,
          locale: c.locale,
          all: c.all && next.all,
          keys: next.all ? c.keys : next.keys.filter((x) => c.all || c.keys.includes(x)),
          incident: c.incident && next.incident,
          maintenance: c.maintenance && next.maintenance,
        };
        if (JSON.stringify(c) !== JSON.stringify(reduced)) {
          invalidate();
          revision(store, info, row.generation, reduced, store.now);
        }
        if (!available(store)) return 'paused';
        reserveChallenge(store, journal, info, address, next, row.generation);
        return 'check';
      }
      invalidate();
      revision(store, info, row.generation, next, store.now);
      releaseHold(store, row.generation, info.scope);
      return 'updated';
    },
    'preferences'
  );
}
