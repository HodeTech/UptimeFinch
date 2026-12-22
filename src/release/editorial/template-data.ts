import type { DatabaseSync } from 'node:sqlite';
import { compatibleNoticeText } from '../../domain/contracts.ts';
import { formatUtc, isWholeSecond } from '../../domain/time.ts';
import { AppError } from '../../lib/errors.ts';
import { publicLabels, type LocaleDependency } from '../branding/locale-data.ts';
import { check, clean, type Store } from '../core.ts';
import { services } from '../identity.ts';
import { oneLine } from '../publication.ts';
import { languages, locales, type Language } from '../public.ts';
import type { Candidate, Copy, Template } from './types.ts';

type Reference = NonNullable<Candidate['template']>;
type Row = Omit<Template, 'text'> & { translations: string };
export const templateLimit = 50;
export const templateId = /^t[\w-]{24}$/u;
const variables = /\{(service|start|next)\}/gu;

function invalid(key: string): never {
  throw new AppError(422, 'invalid', 'Invalid template', { detail: { key } });
}

export function validName(value: string) {
  const name = oneLine(value);
  check(compatibleNoticeText(name));
  return name;
}

export function validMessage(value: string, category: Template['category']) {
  const message = clean(value.replaceAll('\r\n', '\n'), 1000);
  check(compatibleNoticeText(message) && !/[{}]/u.test(message.replace(variables, '')) && !message.includes('${'));
  check(category === 'maintenance' || !message.includes('{start}'));
  return message;
}

// Recheck the live claim and current offer even for a pinned, older revision.
// The publisher's grant is checked separately by the command or form handler.
function eligible(store: Store, page: string, binding: number) {
  return !!store.db.get(
    `SELECT 1 FROM page_identity i JOIN pages p ON i.page=p.id
    JOIN platforms f ON f.domain=p.domain AND f.owner=p.owner
    WHERE i.page=? AND i.binding=? AND p.state='active' AND f.until>?
    AND f.plan IN ('team','scale') AND f.plan=json_extract(p.settings,'$.plan')`,
    [page, binding, store.now]
  );
}

function decode(row: Row): Template {
  const { translations, ...template } = row;
  return { ...template, text: JSON.parse(translations) };
}

export function templates(store: Store, page: string, binding: number): Template[] {
  if (!eligible(store, page, binding)) return [];
  return store.db
    .all<Row>(
      `SELECT id,revision,name,category,translations FROM editorial_template t
 WHERE page=? AND binding=? AND revision=(SELECT max(revision) FROM editorial_template
 WHERE page=t.page AND binding=t.binding AND id=t.id)
 ORDER BY name,id LIMIT ?`,
      [page, binding, templateLimit]
    )
    .map(decode);
}

export function templateDependencies(store: Store, page: string, binding: number): LocaleDependency[] {
  return templates(store, page, binding).map((t) => ({
    kind: 'template',
    reference: t.name,
    revision: t.revision,
    field: t.id,
    translations: t.text,
    stale: [],
  }));
}

function find(store: Store, page: string, binding: number, ref: Reference) {
  if (!ref || typeof ref.id !== 'string' || !templateId.test(ref.id) || !Number.isSafeInteger(ref.revision)) return;
  const row = store.db.get<Row>(
    `SELECT id,revision,name,category,translations FROM editorial_template
    WHERE page=? AND binding=? AND id=? AND revision=?`,
    [page, binding, ref.id, ref.revision]
  );
  return row && decode(row);
}

export function templateExists(
  store: Store,
  page: string,
  binding: number,
  ref: Reference,
  category?: Template['category']
): boolean {
  if (!eligible(store, page, binding)) return false;
  const item = find(store, page, binding, ref);
  return !!item && (!category || item.category === category);
}

function time(value: number | null, key: string) {
  if (value === null || !isWholeSecond(value) || value < 0 || value > Date.UTC(9999, 11, 31, 23, 59, 59)) invalid(key);
  return formatUtc(value);
}

// Single pass over trusted token names. Service names are data and never
// reinterpreted as tokens or replacement strings.
export function renderTemplate(
  store: Store,
  page: string,
  binding: number,
  ref: Reference,
  keys: string[],
  start: number | null,
  next: number | null
): Copy {
  check(eligible(store, page, binding), 403);
  const template = find(store, page, binding, ref);
  if (!template) invalid('template');
  const catalog = new Map(services(store, page).map((s) => [s.publicKey, s.label]));
  if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length || keys.some((k) => !catalog.has(k)))
    invalid('keys');
  const labels = publicLabels(store, page, binding);
  const copy: Copy = {};
  for (const locale of locales) {
    const text = template.text[locale];
    if (!text) continue;
    const names = keys.map((k) => labels?.[k]?.[locale] ?? catalog.get(k)!).join(', ');
    if (text.includes('{service}') && !compatibleNoticeText(names)) invalid('templateService');
    const result = text.replace(variables, (_, token: string) => {
      if (token === 'service') return names;
      if (token === 'next') return time(next, 'templateNext');
      return time(start, 'start');
    });
    if (!compatibleNoticeText(result)) invalid('template');
    copy[locale] = result;
  }
  return copy;
}

function validateCopy(value: Copy, category: Template['category']) {
  check(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length);
  for (const l of Object.keys(value)) {
    const message = value[l as Language];
    check(Object.hasOwn(languages, l) && typeof message === 'string' && validMessage(message, category) === message);
  }
}

export function validateTemplates(db: DatabaseSync) {
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_template t LEFT JOIN page_identity i USING(page,binding)
  GROUP BY page,binding,id HAVING count(*)<>max(revision) OR count(i.page)=0 LIMIT 1`
      )
      .get()
  );
  check(
    !db
      .prepare('SELECT 1 FROM editorial_template GROUP BY page,binding HAVING count(distinct id)>? LIMIT 1')
      .get(templateLimit)
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM template_receipt r JOIN editorial_template t USING(page,binding,id,revision)
  WHERE t.actor<>r.actor OR length(operation)<>24 OR operation GLOB '*[^A-Za-z0-9_-]*'
  OR length(digest)<>64 OR digest GLOB '*[^a-f0-9]*' LIMIT 1`
      )
      .get()
  );
  for (const row of db.prepare('SELECT id,name,category,translations FROM editorial_template').iterate()) {
    check(templateId.test(String(row.id)) && validName(String(row.name)) === row.name);
    validateCopy(JSON.parse(String(row.translations)), row.category as Template['category']);
  }
}
