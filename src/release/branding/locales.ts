import type { Context, Hono } from 'hono';
import { sha256Hex } from '../../lib/crypto.ts';
import { account, body, check, compareEntries, field, t, url, type Actor, type Store } from '../core.ts';
import { locales, type Language } from '../public.ts';
import { oneLine, touch } from '../publication.ts';
import { holdRemovedLocales, invalidateApprovals } from '../subscribers/languages.ts';
import {
  labelBlockers,
  localeBlockers,
  localeDependencies,
  localePage,
  previewId,
  publicLabels,
  type Draft,
  type Labels,
  type LocalePage,
} from './locale-data.ts';
import { localeView } from './locale-view.ts';
export { publicLabels, validateLocales } from './locale-data.ts';

function parseDraft(f: URLSearchParams, state: LocalePage): Draft {
  const languages = locales.filter((l) => field(f, 'show_' + l) === 'on');
  const primary = field(f, 'primary') as Language;
  const labels: Labels = {};
  for (const { publicKey, label } of state.catalog) {
    labels[publicKey] = {};
    for (const l of languages) {
      const name = f.get(publicKey + '_' + l) ?? state.draft.labels[publicKey]?.[l] ?? '';
      const fallback = field(f, 'share_' + l) === 'on' ? state.live.labels[publicKey]?.[state.live.primary] ?? label : '';
      labels[publicKey]![l] = name.trim() ? name : fallback;
    }
  }
  return { languages, primary, labels };
}
function checkFields(f: URLSearchParams, state: LocalePage, action: string) {
  check(['draft', 'apply', 'discard', 'options', 'restore'].includes(action), 400);
  const keys = new Set(['id', 'expectedRevision', 'claim', 'operation', 'csrf', 'action']);
  if (action === 'draft' || action === 'options') {
    keys.add('primary');
    for (const l of locales) {
      keys.add('show_' + l);
      keys.add('share_' + l);
      for (const s of state.catalog) keys.add(s.publicKey + '_' + l);
    }
  }
  if (action === 'apply') {
    keys.add('preview');
    for (const l of locales) keys.add('review_' + l);
  }
  for (const [key, v] of f)
    check(keys.has(key) && f.getAll(key).length === 1 && (!/^(?:show|share|review)_/u.test(key) || v === 'on'), 400);
}

function translatedNames({ draft, catalog }: LocalePage): Labels {
  const labels: Labels = {};
  for (const { publicKey, label } of catalog) {
    for (const l of draft.languages) {
      const translated = draft.labels[publicKey]![l]!;
      if (translated !== label) {
        labels[publicKey] ??= {};
        labels[publicKey][l] = translated;
      }
    }
  }
  return labels;
}

function apply(store: Store, state: LocalePage, user: Actor) {
  const { draft, settings, scope, r, catalog } = state;
  const labels = translatedNames(state);
  const next = { ...settings, languages: draft.languages, primary: draft.primary };
  const removed = settings.languages.some((l) => !draft.languages.includes(l));
  const changedSet = removed || draft.languages.length !== settings.languages.length;
  const prior = publicLabels(store, r.id, scope.binding);
  const changedLabels = catalog.some(({ publicKey }) =>
    draft.languages.some((l) => prior?.[publicKey]?.[l] !== labels[publicKey]?.[l])
  );
  const changed = changedSet || changedLabels || settings.primary !== draft.primary;
  store.db.run('UPDATE pages SET settings=? WHERE id=?', [JSON.stringify(next), r.id]);
  store.db.run(
    `UPDATE page_locale SET liveRevision=liveRevision+1,labels=?,prior=coalesce(?,prior)
     WHERE page=? AND binding=?`,
    [JSON.stringify(labels), changed ? JSON.stringify(state.live) : null, r.id, scope.binding]
  );
  if (removed) holdRemovedLocales(store, scope, draft.languages);
  if (changed) invalidateApprovals(store, scope);
  if (changedSet)
    store.db.run('UPDATE archive_head SET epoch=lower(hex(randomblob(16))) WHERE page=? AND binding=?', [
      r.id,
      scope.binding,
    ]);
  // An addition can leave the last complete projection readable until the atomic switch.
  if (removed) store.invalidateProjection?.(r.host);
  touch(store, r.id, user, 'locale_apply');
}

function checkDraft(c: Context, store: Store, user: Actor, state: LocalePage, input: Draft, action: string) {
  const tr = t(c);
  if (!input.languages.length || (!input.languages.includes(input.primary) && action !== 'options'))
    return localeView(
      c,
      store,
      user,
      state,
      input,
      tr('Choose a default from the selected languages.', 'Seçili dillerden birini varsayılan dil olarak belirleyin.'),
      422
    );
  if (action === 'options') return localeView(c, store, user, state, input);
  if (labelBlockers(state.catalog, input).some((b) => b.problem === 'invalid')) {
    return localeView(
      c,
      store,
      user,
      state,
      input,
      tr('Check the service names.', 'Hizmet adlarını kontrol edin.'),
      422
    );
  }
  for (const names of Object.values(input.labels))
    for (const l of input.languages) if (names[l]) names[l] = oneLine(names[l]!, 240);
}

function checkPreview(
  c: Context,
  store: Store,
  user: Actor,
  state: LocalePage,
  f: URLSearchParams,
  conflict: () => Response
) {
  const tr = t(c);
  const { r, scope } = state;
  const dependencies = localeDependencies(store, r.id, scope.binding, state.plan);
  if (!state.saved || field(f, 'preview') !== previewId(store, state, dependencies)) return conflict();
  if (
    labelBlockers(state.catalog, state.draft).length ||
    localeBlockers(state.draft.languages, dependencies).length ||
    state.draft.languages.some((l) => field(f, 'review_' + l) !== 'on')
  )
    return localeView(
      c,
      store,
      user,
      state,
      undefined,
      tr(
        'Resolve all issues and review every language before publishing.',
        'Yayımlamadan önce tüm eksikleri giderip her dili kontrol edin.'
      ),
      422
    );
  if (store.db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [r.id]))
    return localeView(
      c,
      store,
      user,
      state,
      undefined,
      tr(
        'A publication is pending. Check again after it completes.',
        'Bekleyen bir yayın var. Tamamlandığında yeniden kontrol edin.'
      ),
      409
    );
}

function requestedDraft(action: string, f: URLSearchParams, state: LocalePage) {
  if (action === 'restore') return state.saved ? undefined : state.prior;
  if (action === 'draft' || action === 'options') return parseDraft(f, state);
}

function saveLocale(store: Store, state: LocalePage, user: Actor, action: string, input?: Draft) {
  const { r, scope, revision } = state;
  store.db.run(
    `INSERT INTO page_locale(page,binding,revision,liveRevision,draft,labels,updated)
      VALUES(?,?,?,0,?,'{}',?) ON CONFLICT(page,binding) DO UPDATE SET
      revision=excluded.revision,draft=excluded.draft,updated=excluded.updated`,
    [r.id, scope.binding, revision + 1, input ? JSON.stringify(input) : null, store.now]
  );
  if (action === 'apply') apply(store, state, user);
  else store.event(user.id, 'locale_' + action, r.id, 'branding', { page: r.id });
}

function handle(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const state = localePage(store, field(f, 'id'), user);
  const { r, scope, revision } = state;
  check(field(f, 'claim') === scope.alias, 409);
  const action = field(f, 'action'),
    operation = field(f, 'operation');
  check(/^[\w-]{24}$/u.test(operation), 400);
  const canonical = [...f]
    .filter(([k]) => k !== 'csrf')
    .map(([k, v]) => [k, /^s[a-f0-9]{32}_/u.test(k) ? v.trim().normalize('NFC') : v]);
  const digest = sha256Hex(JSON.stringify(canonical.toSorted(compareEntries)));
  const redirect = (receipt: number) =>
    c.redirect(url(c, '/languages?id=' + encodeURIComponent(r.id) + '&receipt=' + receipt), 303);
  const saved = store.db.get<{ digest: string; revision: number }>(
    'SELECT digest,revision FROM locale_receipt WHERE page=? AND binding=? AND actor=? AND operation=?',
    [r.id, scope.binding, user.id, operation]
  );
  const tr = t(c);
  if (saved?.digest === digest) return redirect(saved.revision);
  const input = requestedDraft(action, f, state);
  const conflict = () =>
    localeView(
      c,
      store,
      user,
      state,
      action === 'restore' ? undefined : input,
      tr(
        'This version has changed. Compare your entries with the saved draft before retrying.',
        'Sürüm değişti. Yeniden denemeden önce girdilerinizi kayıtlı taslakla karşılaştırın.'
      ),
      409
    );
  if (saved || String(revision) !== field(f, 'expectedRevision')) return conflict();
  checkFields(f, state, action);
  if (action === 'restore' && !input) return conflict();
  if (input) {
    const issue = checkDraft(c, store, user, state, input, action);
    if (issue) return issue;
  }
  if (action === 'apply') {
    const issue = checkPreview(c, store, user, state, f, conflict);
    if (issue) return issue;
  }
  if (action === 'discard' && !state.saved) return conflict();
  saveLocale(store, state, user, action, input);
  store.db.run('INSERT INTO locale_receipt VALUES(?,?,?,?,?,?,?)', [
    r.id,
    scope.binding,
    user.id,
    operation,
    digest,
    revision + 1,
    store.now,
  ]);
  return redirect(revision + 1);
}

export function localeRoutes(management: Hono, store: Store) {
  management.get('/languages', (c) => {
    const user = account(c, store, 'management');
    const state = localePage(store, c.req.query('id') ?? '', user);
    return localeView(c, store, user, state);
  });
  management.post('/languages', async (c) => {
    account(c, store, 'management');
    // At most 50 services × 5 languages × 240 characters (up to 9 encoded bytes per code unit) plus encoded form keys.
    const f = await body(c, 573440);
    const user = account(c, store, 'management', f);
    store.limit('locales', user.id, 120);
    return store.db.transaction(() => handle(c, store, user, f));
  });
}
