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
  const result = { format: 'statustide-public-v1', hostname, page: view.status.page, language: view.status.lang,
    components: view.status.components.map(({ key, label }) => ({ key, label })),
    updates: view.history.updates.slice(0, MAX_HISTORY).map(({ key, revision, keys, lang, published, text, stage, superseded, correctionOf, begins, ends }) =>
      ({ key, revision, keys, lang, published, text, stage, superseded, correctionOf, begins: begins ?? null, ends: ends ?? null })) };
  const json = JSON.stringify(result);
  if (Buffer.byteLength(json) > MAX_PUBLIC_TRANSFER_BYTES) throw new AppError(413, 'size', 'public transfer exceeds the local size limit');
  return json;
}

export function parsePublicTransfer(raw: string) {
  const value = fields(parseStrictJson(raw, MAX_PUBLIC_TRANSFER_BYTES), ['format', 'hostname', 'page', 'language', 'components', 'updates']);
  if (value.format !== 'statustide-public-v1' || typeof value.hostname !== 'string' || !isContractId(value.page) ||
      (value.language !== 'en' && value.language !== 'tr') || !Array.isArray(value.components) || value.components.length > 50 ||
      !Array.isArray(value.updates) || value.updates.length > MAX_HISTORY) invalid();
  let hostname: string;
  try { hostname = canonicalizeHostname(value.hostname); } catch { invalid(); }
  const components = value.components.map((item: unknown) => {
    const { key, label } = fields(item, ['key', 'label']);
    if (!isContractId(key) || typeof label !== 'string' || label.length < 1 || label.length > 240) invalid();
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
        typeof published !== 'string' || typeof text !== 'string' || !text.length || text.length > 1000 || /[<>]|(?:https?|javascript|data):/iu.test(text) ||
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
  return { hostname, page: value.page, language: value.language, components, updates };
}
