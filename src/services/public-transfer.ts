import { EDITORIAL_STAGES, isContractId, type EditorialStage } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { parseUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import type { ReadStatus } from './snapshots.ts';

export const MAX_PUBLIC_TRANSFER_BYTES = 512 * 1024;
const MAX_HISTORY = 100;

function invalid(): never { throw new AppError(422, 'invalid', 'check the public transfer format, identifiers and history scope'); }

function fields(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== keys.length || keys.some((key) => !Object.hasOwn(record, key))) invalid();
  return record;
}

export function encodePublicTransfer(hostname: string, view: ReadStatus): string {
  const updates = view.history.updates.slice(0, MAX_HISTORY).map(({ key, revision, keys, lang, published, text, stage, superseded, correctionOf, begins, ends }) =>
    ({ key, revision, keys, lang, published, text, stage, superseded, correctionOf, begins: begins ?? null, ends: ends ?? null }));
  const result = { format: 'uptimefinch-public-v1', hostname, page: view.status.page, language: view.status.lang,
    components: view.status.components.map(({ key, label }) => ({ key, label })),
    availableRevisions: view.history.updates.length, updates: [] as typeof updates };
  let remaining = MAX_PUBLIC_TRANSFER_BYTES - Buffer.byteLength(JSON.stringify(result));
  for (const update of updates) {
    const bytes = Buffer.byteLength(JSON.stringify(update)) + 1;
    if (bytes > remaining) break;
    result.updates.push(update);
    remaining -= bytes;
  }
  // A size boundary can cut through a correction chain. Export only self-contained chains.
  const included = new Set<string>();
  for (const update of [...result.updates].sort((a, b) => a.revision - b.revision)) {
    if (update.correctionOf === null || included.has(`${update.key}:${update.correctionOf}`)) {
      included.add(`${update.key}:${update.revision}`);
    }
  }
  result.updates = result.updates.filter((item) => included.has(`${item.key}:${item.revision}`));
  return JSON.stringify(result);
}

export function parsePublicTransfer(raw: string) {
  const value = fields(parseStrictJson(raw, MAX_PUBLIC_TRANSFER_BYTES), ['format', 'hostname', 'page', 'language', 'components', 'availableRevisions', 'updates']);
  if (value.format !== 'uptimefinch-public-v1' || typeof value.hostname !== 'string' || !isContractId(value.page) ||
      (value.language !== 'en' && value.language !== 'tr') || !Array.isArray(value.components) || value.components.length > 50 ||
      !Array.isArray(value.updates) || value.updates.length > MAX_HISTORY || typeof value.availableRevisions !== 'number' ||
      !Number.isSafeInteger(value.availableRevisions) || value.availableRevisions < value.updates.length) invalid();
  let hostname: string;
  try { hostname = canonicalizeHostname(value.hostname); } catch { invalid(); }
  const components = value.components.map((item: unknown) => {
    const { key, label } = fields(item, ['key', 'label']);
    if (!isContractId(key) || typeof label !== 'string' || !label.trim() || /[\p{Cc}\p{Cf}]/u.test(label) || label.length > 240) invalid();
    return { key, label };
  });
  const keys = new Set(components.map(({ key }) => key));
  if (keys.size !== components.length) invalid();
  const revisions = new Set<string>();
  const updates = value.updates.map((item: unknown) => {
    const { key, revision, keys: affected, lang, published, text, stage, superseded, correctionOf, begins, ends } = fields(item,
      ['key', 'revision', 'keys', 'lang', 'published', 'text', 'stage', 'superseded', 'correctionOf', 'begins', 'ends']);
    if (!isContractId(key) || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
        !Array.isArray(affected) || !affected.length || affected.length > 50 || new Set(affected).size !== affected.length ||
        affected.some((entry) => !isContractId(entry) || !keys.has(entry)) || (lang !== 'en' && lang !== 'tr') ||
        typeof published !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 1000 ||
        /[\p{Cc}\p{Cf}]/u.test(text.replace(/[\n\r\t]/gu, '')) || /[<>]|\/\/|\b(?:https?|javascript|data|ftp|mailto):/iu.test(text) ||
        typeof stage !== 'string' || !EDITORIAL_STAGES.includes(stage as EditorialStage) || typeof superseded !== 'boolean' ||
        (correctionOf !== null && (typeof correctionOf !== 'number' || !Number.isSafeInteger(correctionOf) || correctionOf < 1 || correctionOf >= revision))) invalid();
    try {
      parseUtc(published);
      if (!(begins === null && ends === null) && (typeof begins !== 'string' || typeof ends !== 'string' || parseUtc(ends) <= parseUtc(begins))) invalid();
    } catch { invalid(); }
    const identity = `${key}:${revision}`;
    if (revisions.has(identity)) invalid();
    revisions.add(identity);
    return { key, revision, keys: affected as string[], lang, published, text, stage, superseded, correctionOf, begins, ends };
  });
  return { hostname, page: value.page, language: value.language, components, updates, availableRevisions: value.availableRevisions };
}
