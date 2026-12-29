import { defaultDesign, isDesign, type Design } from './design.ts';
import { AppError } from '../../lib/errors.ts';
import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import type { Plan } from '../../domain/plans.ts';
import { check, clean, field, minute, type Actor, type Store } from '../core.ts';
import { identity, services } from '../identity.ts';
import { authorized, getPage, oneLine, touch, type PageRecord } from '../publication.ts';
import { colors, languages, type Setup, type Snapshot } from '../public.ts';
import { requireArchiveReady } from '../reader-data/archive.ts';
import { randomToken } from '../../lib/crypto.ts';
import { stageLogo, type Variants } from './files.ts';
import { checkPng } from './variant.ts';

type Palette = { design?: Design; color: keyof typeof colors; hideBadge: boolean; alt: string; asset: string | null };
type Settings = Palette & {
  defaultPalette?: true;
  related?: string;
  sharedOnly?: true;
  rollback?: true;
  title: string;
  mode: 'page' | 'shared' | 'inherit';
  order: string[];
  groups: Record<string, string>;
  plan: Plan;
};
type Revision = { revision: number; settings: string; asset: string | null };
type Preview = Revision & { token: string; base: string; expires: number };
const hex = /^[0-9a-f]{64}$/u;
const keyPattern = /^s[a-f0-9]{32}$/u;
function fingerprint(owner: string, domain: string, v: Variants) {
  return createHash('sha256')
    .update(JSON.stringify([owner, domain, v.small.length]))
    .update(v.small)
    .update(v.large)
    .digest('hex');
}
function parse(row: Pick<Revision, 'settings' | 'asset'>): Settings {
  const v = JSON.parse(row.settings) as Settings;
  check(
    v &&
      (v.defaultPalette === undefined || v.defaultPalette === true) &&
      (v.sharedOnly === undefined || v.sharedOnly === true) &&
      ['launch', 'team', 'scale'].includes(v.plan) &&
      ['page', 'shared', 'inherit'].includes(v.mode) &&
      Object.hasOwn(colors, v.color) &&
      (v.design === undefined || isDesign(v.design)) &&
      typeof v.hideBadge === 'boolean' &&
      typeof v.alt === 'string' &&
      clean(v.alt, 120, 0) === v.alt &&
      v.asset === row.asset &&
      (v.asset === null || hex.test(v.asset)) &&
      oneLine(v.title) === v.title &&
      Array.isArray(v.order) &&
      v.order.length <= 50 &&
      new Set(v.order).size === v.order.length &&
      v.order.every((k) => keyPattern.test(k)) &&
      Object.keys(v.groups).every((k) => v.order.includes(k) && oneLine(v.groups[k]!, 48) === v.groups[k]),
    503
  );
  return v;
}
export function validateBrand(db: DatabaseSync) {
  for (const row of db.prepare('SELECT * FROM brand_asset').iterate()) {
    const image = { small: checkPng(row.small as Uint8Array, 64), large: checkPng(row.large as Uint8Array, 192) };
    check(fingerprint(String(row.owner), String(row.domain), image) === row.asset, 503);
  }
  validateVisibleBrands(db);
  validateThemes(db);
}
function validateVisibleBrands(db: DatabaseSync) {
  for (const row of db.prepare('SELECT * FROM brand_visible').iterate()) {
    const { brand, labels, catalog: items, languages: enabled, primary } = JSON.parse(String(row.appearance));
    check(
      (row.pending === 0 || row.pending === 1) &&
        db.prepare('SELECT 1 FROM page_identity WHERE page=? AND binding=?').get(row.page!, row.binding!),
      503
    );
    if (row.pending === 1 && row.appearance === '{}') continue;
    check(
      typeof brand?.title === 'string' &&
        oneLine(brand.title) === brand.title &&
        typeof brand.hideBadge === 'boolean' &&
        Object.hasOwn(colors, brand.color) &&
        (brand.design === undefined || isDesign(brand.design)),
      503
    );
    check(
      Array.isArray(enabled) &&
        enabled.includes(primary) &&
        enabled.every((l) => Object.hasOwn(languages, l)) &&
        Array.isArray(items),
      503
    );
    {
      const catalog = new Set(
        db
          .prepare('SELECT publicKey FROM service WHERE page=?')
          .all(row.page!)
          .map((x) => x.publicKey)
      );
      check(
        items.every((x) => catalog.has(x.publicKey) && oneLine(x.label) === x.label),
        503
      );
      for (const [key, values] of Object.entries((labels ?? {}) as Record<string, Record<string, string>>)) {
        check(catalog.has(key), 503);
        for (const [code, text] of Object.entries(values))
          check(Object.hasOwn(languages, code) && oneLine(text, 240) === text, 503);
      }
    }
  }
}
function validateThemes(db: DatabaseSync) {
  for (const table of ['brand_preview', 'brand_revision']) {
    const lookup = db.prepare(
      'SELECT p.id FROM page_identity i JOIN pages p ON p.id=i.page WHERE i.binding=? AND p.owner=? AND p.domain=?'
    );
    const names = db.prepare('SELECT publicKey FROM service WHERE page=?');
    for (const row of db.prepare('SELECT * FROM ' + table).iterate()) {
      const theme = parse(row as Pick<Revision, 'settings' | 'asset'>);
      if (!row.binding) {
        check(
          !theme.order.length &&
            theme.mode === 'shared' &&
            db.prepare('SELECT 1 FROM platforms WHERE domain=? AND owner=?').get(row.domain!, row.owner!),
          503
        );
        continue;
      }
      const page = lookup.get(row.binding, row.owner!, row.domain!)?.id;
      check(page && (table !== 'brand_preview' || row.page === page), 503);
      const keys = new Set(names.all(page).map((k) => k.publicKey));
      check(
        theme.order.every((k) => keys.has(k)),
        503
      );
    }
  }
}
function revisions(store: Store, r: PageRecord, binding: number) {
  return store.db.all<Revision>(
    'SELECT revision,settings,asset FROM brand_revision WHERE domain=? AND owner=? AND binding=? ORDER BY revision DESC LIMIT 2',
    [r.domain, r.owner, binding]
  );
}
function style(v: Palette): Palette {
  return { design: v.design ?? defaultDesign, asset: v.asset, alt: v.alt, hideBadge: v.hideBadge, color: v.color };
}
function effective(store: Store, r: PageRecord, s: Setup, binding: number) {
  const local = revisions(store, r, binding);
  const shared = s.plan === 'launch' ? [] : revisions(store, r, 0);
  const current = local[0] && parse(local[0]);
  const last = shared[0] && parse(shared[0]);
  const sharedTheme = last?.defaultPalette ? undefined : last;
  const inherit = s.plan !== 'launch' && !(s.plan === 'scale' && current?.plan === 'scale' && current.mode === 'page');
  const pageTheme = current?.plan === s.plan ? current : undefined;
  const source = inherit ? sharedTheme : pageTheme;
  const v: Settings = {
    mode: inherit ? 'shared' : 'page',
    title: s.title,
    plan: s.plan,
    order: current?.order ?? [],
    groups: current?.groups ?? {},
    ...style(source ?? { asset: null, alt: '', color: s.color, hideBadge: false }),
  };
  if (s.plan === 'launch') v.hideBadge = false;
  return { local, shared, v, sharedTheme };
}
export function subscriberBrand(store: Store, page: string) {
  const { r, settings, contract } = getPage(store, page);
  const { v } = effective(store, r, { ...settings, plan: contract?.plan ?? 'launch' }, identity(store, page).binding);
  return { title: v.title, color: v.color, hideBadge: v.hideBadge, design: v.design };
}

export function brandScope(store: Store, page: string, actor: Actor) {
  const { r, settings: s, contract, role } = getPage(store, page, actor);
  check(
    role === 'owner' &&
      contract?.owner === actor.id &&
      s.plan === contract.plan &&
      contract.until > store.now &&
      authorized(store, r) &&
      r.verified <= store.now &&
      !store.onHold(),
    403
  );
  const { binding } = identity(store, page);
  const active = services(store, page).sort((a, b) => s.services.indexOf(a.label) - s.services.indexOf(b.label));
  const state = effective(store, r, s, binding);
  const pages = store.db.all<{
    id: string;
    host: string;
    binding: number;
    custom: number;
    settings: string;
    verified: number;
    locale: number;
    theme: number;
  }>(
    `SELECT p.id,p.host,p.settings,p.verified,i.binding,(SELECT liveRevision FROM page_locale WHERE page=p.id AND binding=i.binding) locale,(SELECT max(revision) FROM brand_revision WHERE binding=i.binding AND domain=p.domain AND owner=p.owner) theme,coalesce((SELECT json_extract(b.settings,'$.mode')='page' AND json_extract(b.settings,'$.plan')='scale'
     FROM brand_revision b WHERE b.binding=i.binding AND b.domain=p.domain AND b.owner=p.owner ORDER BY revision DESC LIMIT 1),0) custom
     FROM pages p JOIN page_identity i ON i.page=p.id WHERE p.owner=? AND p.domain=? AND p.state='active' ORDER BY p.id`,
    [actor.id, r.domain]
  );
  const affected = pages.filter((x) => x.id === page || s.plan !== 'scale' || !x.custom);
  const locale = store.db.get('SELECT liveRevision FROM page_locale WHERE page=? AND binding=?', [page, binding]);
  const base = store.hash(
    'brand',
    JSON.stringify([
      actor.id,
      r.domain,
      r.host,
      binding,
      s,
      locale,
      active,
      state.shared[0]?.revision,
      state.local[0]?.revision,
    ])
  );
  const related = store.hash('brand-related', JSON.stringify(affected.map(({ verified: _verified, ...x }) => x)));
  const blocked = affected.filter((x) => !authorized(store, x) || x.verified > store.now).map((x) => x.id);
  return { ...state, s, r, binding, active, affected, base, related, blocked };
}
export type Scope = ReturnType<typeof brandScope>;
export function orderServices(scope: Scope, theme: Settings) {
  const rank = (key: string) => {
    const i = theme.order.indexOf(key);
    return i === -1 ? Infinity : i;
  };
  return scope.active.toSorted((a, b) => rank(a.publicKey) - rank(b.publicKey));
}
function candidate(scope: Scope, f: URLSearchParams, asset: string | null): Settings {
  const { v, s, active, sharedTheme } = scope;
  const mode = field(f, 'mode');
  check(
    (mode === 'shared' && s.plan !== 'launch') ||
      (mode === 'page' && s.plan !== 'team') ||
      (mode === 'inherit' && s.plan === 'scale' && sharedTheme)
  );
  // Pre-selector forms can only preserve the current layout.
  const design = f.has('design') ? field(f, 'design') : v.design;
  check(isDesign(design), 422);
  const color = field(f, 'color') as keyof typeof colors;
  check(Object.hasOwn(colors, color));
  const hideBadge = field(f, 'hide') === 'on';
  check(s.plan !== 'launch' || !hideBadge);
  const title = oneLine(field(f, 'title'));
  const order = active.map(({ publicKey: key }) => ({ key, index: Number(field(f, 'order_' + key)) }));
  check(
    order.every((x) => Number.isInteger(x.index) && x.index >= 1 && x.index <= active.length) &&
      new Set(order.map((x) => x.index)).size === order.length
  );
  const groups: Record<string, string> = {};
  for (const { key } of order) {
    const group = field(f, 'group_' + key).trim();
    if (group) groups[key] = oneLine(group, 48);
  }
  const alt = field(f, 'alt').trim();
  if (
    mode === 'inherit' &&
    (field(f, 'remove') === 'on' || design !== v.design || color !== v.color || hideBadge !== v.hideBadge || alt !== v.alt)
  )
    throw new AppError(422, 'invalid', 'Shared theme controls conflict', { detail: { key: 'inherit' } });
  const chosen =
    mode === 'inherit'
      ? style(sharedTheme!)
      : { design, asset, color, hideBadge, alt: asset && alt && alt !== title ? oneLine(alt, 120) : '' };
  return { ...v, ...chosen, title, mode, groups, order: order.toSorted((a, b) => a.index - b.index).map((x) => x.key) };
}
export function loadAsset(store: Store, r: PageRecord, asset: string) {
  const bytes = store.db.get<Variants>('SELECT small,large FROM brand_asset WHERE domain=? AND owner=? AND asset=?', [
    r.domain,
    r.owner,
    asset,
  ]);
  check(bytes && fingerprint(r.owner, r.domain, bytes) === asset, 503);
  return bytes;
}
function previous(scope: Scope, shared: boolean) {
  const source = shared ? scope.shared : scope.local;
  const prior = source[1] && parse(source[1]);
  check(prior?.plan === scope.s.plan, 409);
  if (shared)
    return {
      ...scope.v,
      sharedOnly: true as const,
      ...style(prior.defaultPalette ? { ...prior, color: scope.s.color } : prior),
      ...(prior.defaultPalette ? { defaultPalette: true as const } : {}),
      mode: 'shared' as const,
    };
  if (prior.mode !== 'page' && scope.s.plan !== 'launch') {
    return {
      ...prior,
      ...style(scope.sharedTheme ?? { color: scope.s.color, alt: '', asset: null, hideBadge: false }),
      mode: 'inherit' as const,
    };
  }
  return prior;
}
export function savePreview(store: Store, scope: Scope, f: URLSearchParams, image?: Variants) {
  const { r, v, base, binding } = scope;
  check(field(f, 'base') === base, 409);
  const action = field(f, 'action');
  check(['preview', 'undo', 'undoShared'].includes(action));
  const remove = field(f, 'remove') === 'on';
  check(!image || (!remove && field(f, 'mode') !== 'inherit' && action === 'preview'));
  const retained = remove ? null : v.asset;
  const asset = image ? fingerprint(r.owner, r.domain, image) : retained;
  const theme: Settings =
    action === 'preview' ? candidate(scope, f, asset) : { ...previous(scope, action === 'undoShared'), rollback: true };
  if (
    theme.mode === 'shared' &&
    !theme.sharedOnly &&
    !scope.sharedTheme &&
    scope.v.mode === 'shared' &&
    samePalette(scope.v, theme)
  )
    theme.mode = 'inherit';
  if (theme.mode === 'shared') theme.related = scope.related;
  if (image)
    store.db.run('INSERT OR IGNORE INTO brand_asset VALUES(?,?,?,?,?)', [
      r.domain,
      r.owner,
      asset,
      image.small,
      image.large,
    ]);
  const token = randomToken(18);
  store.db.run('INSERT OR REPLACE INTO brand_preview VALUES(?,?,?,?,?,?,?,?,?)', [
    r.id,
    binding,
    r.owner,
    r.domain,
    token,
    base,
    JSON.stringify(theme),
    theme.asset,
    store.now + 30 * minute,
  ]);
  return token;
}
export function draftTheme(store: Store, scope: Scope, token: string) {
  const { r, binding, base } = scope;
  const preview = store.db.get<Preview>(
    'SELECT * FROM brand_preview WHERE page=? AND binding=? AND owner=? AND domain=? AND token=? AND expires>?',
    [r.id, binding, r.owner, r.domain, token, store.now]
  );
  check(preview?.base === base, 409);
  const theme = parse(preview);
  check(!theme.related || theme.related === scope.related, 409);
  return theme;
}
function remember(store: Store, r: PageRecord, binding: number, settings: Settings, revision: number) {
  const args = [r.domain, r.owner, binding];
  store.db.run('INSERT INTO brand_revision VALUES(?,?,?,?,?,?,?)', [
    ...args,
    revision,
    JSON.stringify(settings),
    settings.asset,
    store.now,
  ]);
  store.db.run('DELETE FROM brand_revision WHERE domain=? AND owner=? AND binding=? AND revision<?', [
    ...args,
    revision - 1,
  ]);
}
function samePalette(a: Palette, b: Palette) {
  return JSON.stringify(style(a)) === JSON.stringify(style(b));
}
export function affectedHosts(scope: Scope, theme: Settings) {
  if (theme.mode !== 'shared' || (!theme.sharedOnly && scope.sharedTheme && samePalette(scope.sharedTheme, theme)))
    return scope.affected.filter((x) => x.id === scope.r.id);
  return scope.affected.filter((x) => !(theme.sharedOnly && scope.s.plan === 'scale' && x.custom));
}
function localIdentity(v: Settings) {
  return JSON.stringify([
    v.title,
    v.plan,
    v.order,
    v.order.map((k) => v.groups[k]),
    v.mode === 'page' ? style(v) : null,
  ]);
}
export function siblingTheme(v: Settings, theme: Settings, color: keyof typeof colors) {
  return { ...v, ...style(theme.defaultPalette ? { ...theme, color } : theme) };
}
function changesSharedTheme(scope: Scope, theme: Settings) {
  return theme.mode === 'shared' && (theme.sharedOnly || !scope.sharedTheme || !samePalette(scope.sharedTheme, theme));
}
export function applyTheme(store: Store, scope: Scope, actor: Actor, token: string, base: string) {
  requireArchiveReady(store);
  const { r, binding, s } = scope;
  const receipt = store.db.get<{ base: string }>(
    'SELECT base FROM brand_receipt WHERE page=? AND binding=? AND owner=? AND token=?',
    [r.id, binding, actor.id, token]
  );
  check(base === (receipt?.base ?? scope.base), 409);
  if (receipt) return;
  const theme = draftTheme(store, scope, token);
  if (theme.asset) loadAsset(store, r, theme.asset);
  const shared = changesSharedTheme(scope, theme);
  const targets = affectedHosts(scope, theme);
  for (const target of targets)
    check(!store.db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [target.id]), 409);
  for (const target of targets) {
    check(authorized(store, target) && target.verified <= store.now, 403);
    const current = store.db.get<{ pending: number }>('SELECT pending FROM brand_visible WHERE page=? AND binding=?', [
      target.id,
      target.binding,
    ]);
    check(!current?.pending || theme.rollback, 409);
    store.db.run("INSERT INTO brand_visible VALUES(?,?,1,'{}') ON CONFLICT(page) DO UPDATE SET pending=1", [
      target.id,
      target.binding,
    ]);
  }
  if (shared) {
    if (!scope.shared.length)
      remember(
        store,
        r,
        0,
        {
          ...scope.v,
          color: s.color,
          asset: null,
          alt: '',
          hideBadge: false,
          design: defaultDesign,
          defaultPalette: true,
          order: [],
          groups: {},
          mode: 'shared',
        },
        1
      );
    remember(store, r, 0, { ...theme, order: [], groups: {} }, (scope.shared[0]?.revision ?? 1) + 1);
  }
  if (!theme.sharedOnly && localIdentity(scope.v) !== localIdentity(theme)) {
    if (!scope.local.length) remember(store, r, binding, scope.v, 1);
    remember(store, r, binding, theme, (scope.local[0]?.revision ?? 1) + 1);
    store.db.run('UPDATE pages SET settings=? WHERE id=?', [
      JSON.stringify({ ...s, title: theme.title, color: s.plan === 'launch' ? theme.color : s.color }),
      r.id,
    ]);
  }
  store.db.run('INSERT INTO brand_receipt VALUES(?,?,?,?,?,?)', [r.id, binding, actor.id, token, base, store.now]);
  store.db.run('DELETE FROM brand_preview WHERE page=?', [r.id]);
  for (const target of targets) touch(store, target.id, actor, 'apply_brand');
}
export function recordVisibleBrand(store: Store, page: string, s: Snapshot) {
  const value = JSON.stringify({
    brand: { title: s.title, color: s.color, design: s.brand?.design ?? defaultDesign, hideBadge: s.brand?.hideBadge ?? false },
    primary: s.primary,
    languages: s.languages,
    catalog: s.data!.components.map((x) => ({ publicKey: x.key, label: x.label })),
    labels: s.labels,
  });
  store.db.run(
    `INSERT INTO brand_visible VALUES(?,?,0,?) ON CONFLICT(page) DO UPDATE SET
    appearance=excluded.appearance,pending=0 WHERE pending=1 OR appearance<>excluded.appearance`,
    [page, s.binding!, value]
  );
}
export function visibleBrand(store: Store, page: string, binding: number) {
  const last = store.db.get<{ appearance: string }>('SELECT appearance FROM brand_visible WHERE page=? AND binding=?', [
    page,
    binding,
  ]);
  if (!last || last.appearance === '{}') return;
  return JSON.parse(last.appearance) as {
    brand: ReturnType<typeof subscriberBrand>;
    labels: Snapshot['labels'];
    catalog: ReturnType<typeof services>;
    primary: Setup['primary'];
    languages: Setup['languages'];
  };
}
export function presentBrand(store: Store, r: PageRecord, s: Setup, payload: Snapshot, dir: string) {
  const { v } = effective(store, r, s, payload.binding!);
  if (!payload.data) return;
  const components = payload.data.components;
  const rank = (key: string) => {
    const i = v.order.indexOf(key);
    return i === -1 ? Infinity : i;
  };
  if (v.order.length) {
    components.sort((a, b) => rank(a.key) - rank(b.key) || s.services.indexOf(a.label) - s.services.indexOf(b.label));
    payload.services = components.map((x) => x.label);
  }
  const groups = Object.fromEntries(components.flatMap((x) => (v.groups[x.key] ? [[x.key, v.groups[x.key]!]] : [])));
  payload.color = v.color;
  const design = v.design === defaultDesign ? undefined : v.design;
  if (design || v.asset || v.hideBadge || v.order.length || Object.keys(groups).length)
    payload.brand = {
      ...(design ? { design } : {}),
      alt: v.alt === s.title ? '' : v.alt,
      hideBadge: v.hideBadge,
      groups,
      ordered: !!v.order.length,
      ...(v.asset ? { logo: stageLogo(dir, payload, loadAsset(store, r, v.asset)) } : {}),
    };
}

export function cleanBrands(store: Store) {
  store.db.run('DELETE FROM brand_preview WHERE page IN (SELECT page FROM brand_preview WHERE expires<=? LIMIT 50)', [
    store.now,
  ]);
  store.db.run(`DELETE FROM brand_asset WHERE rowid IN (SELECT a.rowid FROM brand_asset a
    WHERE NOT EXISTS(SELECT 1 FROM brand_revision r WHERE r.domain=a.domain AND r.owner=a.owner AND r.asset=a.asset)
    AND NOT EXISTS(SELECT 1 FROM brand_preview p WHERE p.domain=a.domain AND p.owner=a.owner AND p.asset=a.asset) LIMIT 50)`);
}
