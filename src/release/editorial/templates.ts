import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { account, body, check, field, minute, url, type Actor, type Store } from '../core.ts';
import { locales } from '../public.ts';
import { scope } from './access.ts';
import { validateJobs } from './calendar.ts';
import { templates, templateId, templateLimit, validMessage, validName, validateTemplates } from './template-data.ts';
import { path, templateView, type Library } from './template-view.ts';
import type { Template } from './types.ts';

export { templateExists, templates, renderTemplate, templateDependencies } from './template-data.ts';

export function validateCalendar(db: DatabaseSync) {
  validateTemplates(db);
  validateJobs(db);
}

function library(store: Store, id: string, user: Actor) {
  const { r, binding, s, role, generation } = scope(store, id, user);
  check((role === 'owner' || role === 'editor') && (s.plan === 'team' || s.plan === 'scale'), 403);
  const claim = store.hash(
    'template-claim',
    JSON.stringify([id, binding, r.owner, user.id, generation, s.plan, s.languages, s.primary])
  );
  return { id, host: r.host, enabled: s.languages, claim, binding, plan: s.plan, list: templates(store, id, binding) };
}

function parse(f: URLSearchParams) {
  const allowed = new Set([
    'action',
    'csrf',
    'claim',
    'id',
    'template',
    'name',
    'revision',
    'operation',
    'category',
    'review',
    ...locales.map((l) => 'text_' + l),
  ]);
  for (const key of f.keys()) check(allowed.has(key) && f.getAll(key).length === 1, 400);
  const category = field(f, 'category'),
    id = field(f, 'template'),
    revision = field(f, 'revision');
  check(category === 'incident' || category === 'maintenance', 400);
  check(templateId.test(id) && /^(?:0|[1-9]\d{0,14})$/u.test(revision), 400);
  const item: Template = { id, revision: Number(revision), name: field(f, 'name'), category, text: {} };
  for (const l of locales) {
    const text = field(f, 'text_' + l)
      .trim()
      .replaceAll('\r\n', '\n')
      .normalize('NFC');
    if (text) item.text[l] = text;
  }
  return item;
}

function validate(state: Library, item: Template, review: string) {
  const invalid: string[] = [];
  function attempt(key: string, fn: () => void) {
    try {
      fn();
    } catch (e) {
      if (!(e instanceof AppError) || e.status !== 422) throw e;
      invalid.push(key);
    }
  }
  if (!item.revision && state.list.length >= templateLimit) invalid.push('limit');
  attempt('name', () => {
    item.name = validName(item.name);
  });
  for (const l of locales) {
    const value = item.text[l];
    if (value)
      attempt(l, () => {
        item.text[l] = validMessage(value, item.category);
      });
    else if (state.enabled.includes(l)) invalid.push(l);
  }
  if (review !== 'on') invalid.push('review');
  return invalid;
}

function handle(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const state = library(store, field(f, 'id'), user);
  const { id, binding } = state;
  check(field(f, 'claim') === state.claim, 409);
  const item = parse(f);
  const action = field(f, 'action'),
    operation = field(f, 'operation'),
    review = field(f, 'review');
  check((action === 'language' || action === 'save') && /^[\w-]{24}$/u.test(operation), 400);
  const digest = sha256Hex(JSON.stringify([state.claim, action, item, review]));
  const receipt = (version: number) => c.redirect(url(c, path(id, item.id) + '&receipt=' + version), 303);
  const prior = store.db.get<{ digest: string; revision: number }>(
    'SELECT digest,revision FROM template_receipt WHERE page=? AND binding=? AND actor=? AND operation=?',
    [id, binding, user.id, operation]
  );
  if (prior?.digest === digest) return receipt(prior.revision);
  const latest = state.list.find((t) => t.id === item.id)?.revision ?? 0;
  if (prior || latest !== item.revision) return templateView(c, user, state, item, 409);
  if (action === 'language') return templateView(c, user, state, item);
  const invalid = validate(state, item, review);
  if (invalid.length) return templateView(c, user, state, item, 422, invalid);
  const revision = latest + 1;
  const now = store.now;
  store.db.run('INSERT INTO editorial_template VALUES(?,?,?,?,?,?,?,?,?,?)', [
    id,
    binding,
    item.id,
    revision,
    item.name,
    item.category,
    JSON.stringify(item.text),
    user.id,
    state.plan,
    now,
  ]);
  store.db.run('INSERT INTO template_receipt VALUES(?,?,?,?,?,?,?,?)', [
    id,
    binding,
    user.id,
    operation,
    digest,
    item.id,
    revision,
    now,
  ]);
  store.event(user.id, 'template_save', id, 'editorial', { page: id, binding });
  return receipt(revision);
}

export function templateRoutes(management: Hono, store: Store) {
  management.get('/templates', (c) => {
    const user = account(c, store, 'management');
    const state = library(store, c.req.query('id') ?? '', user);
    const id = c.req.query('template');
    const item: Template | undefined = id
      ? state.list.find((t) => t.id === id)
      : { id: 't' + randomToken(18), revision: 0, name: '', category: 'incident', text: {} };
    check(item, 404);
    const version = Number(c.req.query('receipt'));
    const saved =
      Number.isSafeInteger(version) &&
      version > 0 &&
      store.db.get('SELECT 1 FROM template_receipt WHERE page=? AND binding=? AND actor=? AND id=? AND revision=?', [
        state.id,
        state.binding,
        user.id,
        item.id,
        version,
      ]);
    return templateView(c, user, state, item, 200, [], saved ? version : undefined);
  });
  management.post('/templates', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 52000);
    const user = account(c, store, 'management', f);
    store.limit('templates', user.id, 30, minute);
    return store.db.transaction(() => handle(c, store, user, f));
  });
}
