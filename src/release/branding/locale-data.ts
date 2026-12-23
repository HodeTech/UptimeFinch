import type { DatabaseSync } from 'node:sqlite';
import type { Plan } from '../../domain/plans.ts';
import { AppError } from '../../lib/errors.ts';
import { check, day, type Actor, type Store } from '../core.ts';
import { identity, services, type Service } from '../identity.ts';
import { authorized, getPage, oneLine } from '../publication.ts';
import { languages, locales, type Language, type Setup } from '../public.ts';
import { archiveLimit, requireArchiveReady } from '../reader-data/archive.ts';
import { templateDependencies } from '../editorial/template-data.ts';
import { windowDays } from '../reader-data/projection.ts';
import { subscriberBrand } from './model.ts';

export type Labels = Record<string, Partial<Record<Language, string>>>;
export type Draft = Pick<Setup, 'languages' | 'primary'> & { labels: Labels };
interface State {
  revision: number;
  liveRevision: number;
  draft: string | null;
  prior: string | null;
  labels: string;
}

export function displayServices(
  store: Store,
  page: string,
  primary: Language,
  locale: Language,
  catalog = services(store, page)
) {
  const labels = publicLabels(store, page, identity(store, page).binding);
  return catalog.map((item) => ({
    ...item,
    label: labels?.[item.publicKey]?.[locale] ?? labels?.[item.publicKey]?.[primary] ?? item.label,
    value: item.label,
  }));
}

export function publicLabels(store: Store, page: string, binding: number): Labels | undefined {
  const row = store.db.get<{ labels: string }>(
    'SELECT labels FROM page_locale JOIN page_identity USING(page,binding) WHERE page=? AND binding=?',
    [page, binding]
  );
  return row && row.labels !== '{}' ? JSON.parse(row.labels) : undefined;
}

// Preserve names by immutable service key. A service created after the saved
// version has no approved translation there, even if it reuses an old name.
function completeLabels(catalog: Service[], enabled: Language[], labels: Labels, shared: boolean): Labels {
  return Object.fromEntries(
    catalog.map(({ publicKey, label }) => [
      publicKey,
      Object.fromEntries(enabled.map((l) => [l, labels[publicKey]?.[l] ?? (shared ? label : '')])),
    ])
  );
}

export function localePage(store: Store, id: string, user: Actor) {
  const { r, contract, role, settings } = getPage(store, id, user);
  check(
    role === 'owner' &&
      contract?.owner === user.id &&
      settings.plan === contract.plan &&
      contract.until > store.now &&
      r.verified <= store.now &&
      authorized(store, r) &&
      !store.onHold(),
    403
  );
  requireArchiveReady(store);
  const scope = identity(store, id);
  const state = store.db.get<State>('SELECT * FROM page_locale WHERE page=? AND binding=?', [id, scope.binding]);
  const catalog = services(store, id);
  // The v1 setup explicitly presents one common name in every selected language.
  // Only existing languages inherit that choice. Newly enabled labels start blank.
  const live: Draft = {
    languages: settings.languages,
    primary: settings.primary,
    labels: completeLabels(catalog, settings.languages, state ? JSON.parse(state.labels) : {}, true),
  };
  const draft: Draft = state?.draft ? JSON.parse(state.draft) : live;
  const prior: Draft | undefined = state?.prior ? JSON.parse(state.prior) : undefined;
  return {
    r,
    settings,
    plan: contract.plan,
    scope,
    catalog,
    draft,
    live,
    prior,
    saved: !!state?.draft,
    revision: state?.revision ?? 0,
    liveRevision: state?.liveRevision ?? 0,
  };
}
export type LocalePage = ReturnType<typeof localePage>;

export interface LocaleDependency {
  kind: 'report' | 'template' | 'schedule';
  reference: string;
  revision: number;
  field: string;
  translations: Partial<Record<Language, string>>;
  stale: Language[];
}

// Use the retained archive plus every currently displayed report, including
// unresolved incidents beyond retention. A later editorial source contributes
// one dependency per translated field, pinned to its reviewed source revision.
export function localeDependencies(store: Store, page: string, binding: number, plan: Plan): LocaleDependency[] {
  const days = windowDays(store, page, binding, plan);
  const from = (Math.floor(store.now / day) - days + 1) * day;
  const rows = store.db.all<{
    notice: number;
    revision: number;
    service: string;
    translations: string;
    stale: string;
    stage: string | null;
  }>(
    `WITH chosen AS (
      SELECT notice FROM (SELECT notice FROM current_archive WHERE page=? AND published>=?
        ORDER BY published DESC,report DESC LIMIT ?)
      UNION SELECT notice FROM (SELECT notice,published FROM current_archive WHERE page=? ORDER BY published DESC,notice DESC LIMIT 30) WHERE published>=?
      UNION SELECT st.notice FROM archive_state st JOIN notices n ON n.page=st.page AND n.id=st.notice
        WHERE st.page=? AND st.binding=? AND (n.at>=? OR n.kind IN ('incident','maintenance'))
      UNION SELECT notice FROM editorial_event WHERE page=? AND binding=? AND head=1 AND (active=1 OR at>=?)
    )
    SELECT a.notice,a.revision,n.service,n.translations,n.stale,t.stage FROM chosen c
    CROSS JOIN current_archive a ON a.page=? AND a.notice=c.notice
    CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice
    LEFT JOIN editorial_event t ON t.page=a.page AND t.binding=a.binding AND t.notice=a.notice AND t.head=1 ORDER BY a.notice DESC`,
    [page, from, archiveLimit, page, from, page, binding, from, page, binding, from, page]
  );
  return rows
    .map<LocaleDependency>((row) => ({
      kind: row.stage === 'scheduled' ? 'schedule' : 'report',
      reference: '#' + row.notice,
      revision: row.revision,
      field: row.service,
      translations: JSON.parse(row.translations),
      stale: JSON.parse(row.stale),
    }))
    .concat(plan === 'launch' ? [] : templateDependencies(store, page, binding));
}
export function localeBlockers(enabled: Language[], sources: LocaleDependency[]) {
  return sources.flatMap(({ kind, reference, revision, field, stale, translations }) =>
    enabled
      .filter((l) => stale.includes(l) || !translations[l]?.trim())
      .map((locale) => ({ kind, reference, revision, field, locale, stale: stale.includes(locale) }))
  );
}

export function previewId(store: Store, state: LocalePage, sources: LocaleDependency[]) {
  const { scope, plan, catalog, draft, revision, r } = state;
  return store.hash(
    'locale-preview',
    JSON.stringify([
      r.owner,
      r.host,
      r.domain,
      scope.alias,
      scope.binding,
      plan,
      subscriberBrand(store, r.id),
      catalog,
      draft,
      revision,
      sources,
    ])
  );
}

function labelProblem(value: string, names: Set<string>): 'missing' | 'invalid' | 'duplicate' | undefined {
  if (!value.trim()) return 'missing';
  try {
    const label = oneLine(value, 240).toLowerCase();
    if (names.has(label)) return 'duplicate';
    names.add(label);
  } catch (error) {
    if (error instanceof AppError && error.status === 422) return 'invalid';
    throw error;
  }
}

export function labelBlockers(catalog: Service[], draft: Draft) {
  return draft.languages.flatMap((locale) => {
    const names = new Set<string>();
    return catalog.flatMap(({ publicKey, label }) => {
      const problem = labelProblem(draft.labels[publicKey]?.[locale] ?? '', names);
      return problem ? [{ locale, label, problem, field: publicKey + '_' + locale }] : [];
    });
  });
}

// Preserve renames and removals made with existing shared-name forms. Never
// retarget a translation to a newly created service with the same spelling.
export function reconcileCatalog(store: Store, page: string, binding: number, enabled: Language[]) {
  const saved = store.db.get<{ prior: string | null }>('SELECT prior FROM page_locale WHERE page=? AND binding=?', [
    page,
    binding,
  ]);
  const labels = publicLabels(store, page, binding);
  if (!labels && !saved?.prior) return true;
  const catalog = services(store, page);
  if (saved?.prior) {
    const prior = JSON.parse(saved.prior) as Draft;
    prior.labels = completeLabels(catalog, prior.languages, prior.labels, false);
    store.db.run('UPDATE page_locale SET prior=? WHERE page=? AND binding=?', [JSON.stringify(prior), page, binding]);
  }
  if (!labels) return true;
  for (const locale of enabled) {
    const names = new Set<string>();
    if (catalog.some((s) => labelProblem(labels[s.publicKey]?.[locale] ?? s.label, names))) return false;
  }
  const active = new Set(catalog.map((s) => s.publicKey));
  for (const key of Object.keys(labels)) if (!active.has(key)) delete labels[key];
  store.db.run('UPDATE page_locale SET labels=? WHERE page=? AND binding=?', [JSON.stringify(labels), page, binding]);
  return true;
}

export function validateLocales(db: DatabaseSync) {
  check(
    !db
      .prepare(
        `SELECT 1 FROM page_locale s WHERE NOT EXISTS(
    SELECT 1 FROM page_identity i WHERE i.page=s.page AND i.binding=s.binding AND s.boundary BETWEEN 0 AND i.allocated) LIMIT 1`
      )
      .get()
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM enrollment m JOIN page_identity i USING(page,binding)
    JOIN pages p ON p.id=m.page JOIN preference v USING(generation)
    WHERE m.withdrawn IS NULL AND v.version=(SELECT max(version) FROM preference WHERE generation=m.generation)
    AND NOT EXISTS(SELECT 1 FROM json_each(p.settings,'$.languages') WHERE value=json_extract(v.choices,'$.locale'))
    AND NOT EXISTS(SELECT 1 FROM locale_hold h WHERE h.generation=m.generation AND h.version>0) LIMIT 1`
      )
      .get()
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM locale_hold h JOIN enrollment m USING(generation)
    JOIN page_identity i ON i.page=m.page
    WHERE h.boundary>i.allocated OR (h.version>0 AND NOT EXISTS(
      SELECT 1 FROM preference p WHERE p.generation=h.generation AND p.version=h.version)) LIMIT 1`
      )
      .get()
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM locale_receipt r JOIN page_locale p USING(page,binding)
    WHERE r.revision>p.revision OR r.revision<1 OR length(r.operation)<>24
      OR length(r.digest)<>64 OR r.digest GLOB '*[^a-f0-9]*' LIMIT 1`
      )
      .get()
  );
  const catalog = db.prepare('SELECT label,publicKey FROM service WHERE page=? AND retiredAt IS NULL');
  for (const row of db
    .prepare(
      `SELECT s.*,p.settings FROM page_locale s JOIN page_identity i USING(page,binding)
    JOIN pages p ON p.id=s.page`
    )
    .iterate()) {
    const settings = JSON.parse(String(row.settings)) as Setup;
    const labels = JSON.parse(String(row.labels)) as Labels;
    const active = catalog.all(row.page!) as unknown as Service[];
    validateLabels(labels, settings.languages, active, false);
    for (const l of settings.languages) {
      const names = new Set<string>();
      for (const s of active) check(!labelProblem(labels[s.publicKey]?.[l] ?? s.label, names));
    }
    for (const value of [row.draft, row.prior]) {
      if (value === null) continue;
      const draft = JSON.parse(String(value)) as Draft;
      check(Array.isArray(draft.languages) && draft.languages.every((l) => locales.includes(l)));
      check(new Set(draft.languages).size === draft.languages.length && draft.languages.includes(draft.primary));
      validateLabels(draft.labels, draft.languages, active, true);
    }
  }
}

function validateLabels(labels: Labels, enabled: Language[], active: Service[], draft: boolean) {
  check(labels && typeof labels === 'object' && !Array.isArray(labels));
  if (draft) check(active.every((s) => Object.hasOwn(labels, s.publicKey)));
  for (const [key, values] of Object.entries(labels)) {
    check(active.some((s) => s.publicKey === key));
    check(values && typeof values === 'object' && !Array.isArray(values));
    if (draft) check(enabled.every((l) => Object.hasOwn(values, l)));
    for (const [l, label] of Object.entries(values)) {
      check(Object.hasOwn(languages, l) && enabled.includes(l as Language));
      check(typeof label === 'string' && ((draft && !label) || oneLine(label, 240) === label));
    }
  }
}
