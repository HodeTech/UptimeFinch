import {
  PROBE_RESULTS,
  RAW_STATES,
  TRAFFIC_COUNTER_KEYS,
  type ProbeResult,
  type RawState,
  type TrafficCounts,
  type TrafficPerformance,
  type PerformanceStat,
} from './m1/types.ts';
import { isMinuteAligned, parseUtc } from './time.ts';

export type ContractErrorCode = 'invalid' | 'version' | 'expired' | 'map' | 'predecessor' | 'size';

export class ContractError extends Error {
  readonly code: ContractErrorCode;
  readonly field?: string;

  constructor(code: ContractErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'ContractError';
    this.code = code;
    this.field = field;
  }
}

const ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/u;
const MAX_INT = 2_147_483_647;
const PROBE_START_WINDOW_MS = 10_000;
const PROBE_MAX_DURATION_MS = 8_000;
const TRAFFIC_MAX_COUNTER = 1_000_000;

export function isContractId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function fail(message: string, field?: string): never {
  throw new ContractError('invalid', message, field);
}

function plainObject(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${field} must be an object`, field);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail(`${field} must be a plain object`, field);
  }
  return value as Record<string, unknown>;
}

function assertKeys(object: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): void {
  const allowed = new Set([...required, ...optional]);
  for (const key of required) {
    if (!(key in object)) fail(`missing field ${key}`, key);
  }
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) fail(`unknown field ${key}`, key);
  }
}

function stringField(object: Record<string, unknown>, key: string, min: number, max: number): string {
  const value = object[key];
  if (typeof value !== 'string') fail(`${key} must be a string`, key);
  if (value.length < min || value.length > max) fail(`${key} length out of range`, key);
  return value;
}

function noticeText(object: Record<string, unknown>): string {
  const value = stringField(object, 'text', 1, 1000);
  if (/[<>]/u.test(value)) fail('text must be plain text without HTML', 'text');
  if (/(?:\/\/|\b(?:https?|ftp|sftp|file|data|javascript|mailto|tel|sms|blob|ws|wss):\S)/iu.test(value)) fail('text must not contain arbitrary URLs', 'text');
  // eslint-disable-next-line no-control-regex -- Reject control characters except whitespace used in prose.
  if (!value.trim() || /[\p{Cc}\p{Cf}]/u.test(value.replace(/[\t\n\r]/gu, ''))) fail('text contains forbidden control characters', 'text');
  return value;
}

export function compatibleNoticeText(text: unknown) {
  try {
    noticeText({ text });
    return true;
  } catch (error) {
    if (error instanceof ContractError) return false;
    throw error;
  }
}

function idField(object: Record<string, unknown>, key: string): string {
  const value = object[key];
  if (!isContractId(value)) fail(`${key} must be a lowercase opaque id`, key);
  return value;
}

function integerField(
  object: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number {
  const value = object[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`${key} must be an integer in range`, key);
  }
  return value;
}

function booleanField(object: Record<string, unknown>, key: string): boolean {
  const value = object[key];
  if (typeof value !== 'boolean') fail(`${key} must be a boolean`, key);
  return value;
}

function enumField<T extends string>(object: Record<string, unknown>, key: string, values: readonly T[]): T {
  const value = object[key];
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    fail(`${key} is not an allowed value`, key);
  }
  return value as T;
}

function utcField(object: Record<string, unknown>, key: string): { ms: number } {
  const value = stringField(object, key, 20, 20);
  try {
    return { ms: parseUtc(value) };
  } catch {
    fail(`${key} must be RFC 3339 UTC with whole seconds`, key);
  }
}

export interface ValidatedProbeObservationV1 {
  schema: '1.0';
  id: string;
  producer: string;
  series: string;
  map: string;
  release: string;
  startAt: number;
  revision: number;
  kind: 'probe';
  region: 'a' | 'b';
  observedAt: number;
  durationMs: number;
  result: ProbeResult;
  replaces?: string;
}

export interface ValidatedTrafficObservationV1 {
  schema: '1.0';
  id: string;
  producer: string;
  series: string;
  map: string;
  release: string;
  startAt: number;
  revision: number;
  kind: 'traffic';
  region: 'all' | 'a' | 'b';
  observedAt: number;
  complete: boolean;
  counts: TrafficCounts;
  performance?: TrafficPerformance;
  replaces?: string;
}

export type ValidatedObservationV1 = ValidatedProbeObservationV1 | ValidatedTrafficObservationV1;

function validateCounts(value: unknown): TrafficCounts {
  const object = plainObject(value, 'counts');
  assertKeys(object, TRAFFIC_COUNTER_KEYS);
  const counts = {} as TrafficCounts;
  for (const key of TRAFFIC_COUNTER_KEYS) {
    counts[key] = integerField(object, key, 0, TRAFFIC_MAX_COUNTER);
  }
  return counts;
}

function validatePerformanceStat(value: unknown, key: string, eligible: number): PerformanceStat {
  const object = plainObject(value, `performance.${key}`);
  assertKeys(object, ['n', 'p50', 'p95']);
  const n = integerField(object, 'n', 20, MAX_INT);
  if (n > eligible) fail(`performance.${key}.n exceeds eligible population`, `performance.${key}.n`);
  const p50 = integerField(object, 'p50', 0, MAX_INT);
  const p95 = integerField(object, 'p95', 0, MAX_INT);
  if (p50 > p95) fail(`performance.${key}.p50 exceeds p95`, `performance.${key}.p50`);
  return { n, p50, p95 };
}

function validatePerformance(value: unknown, counts: TrafficCounts): TrafficPerformance {
  const object = plainObject(value, 'performance');
  const allowed = ['queueMs', 'firstMs', 'finishMs', 'rateTenths'] as const;
  for (const key of Object.keys(object)) {
    if (!(allowed as readonly string[]).includes(key)) {
      fail(`unknown performance field ${key}`, 'performance');
    }
  }
  if (Object.keys(object).length === 0) fail('performance must not be empty', 'performance');
  const total = TRAFFIC_COUNTER_KEYS.reduce((sum, key) => sum + counts[key], 0);
  const output: TrafficPerformance = {};
  if (object.queueMs !== undefined) output.queueMs = validatePerformanceStat(object.queueMs, 'queueMs', total);
  if (object.firstMs !== undefined) {
    const dispatched = total - counts.limit - counts.balance - counts.invalid;
    output.firstMs = validatePerformanceStat(object.firstMs, 'firstMs', dispatched);
  }
  if (object.finishMs !== undefined) output.finishMs = validatePerformanceStat(object.finishMs, 'finishMs', counts.ok);
  if (object.rateTenths !== undefined) output.rateTenths = validatePerformanceStat(object.rateTenths, 'rateTenths', counts.ok);
  return output;
}

export function validateObservationV1(input: unknown, options: { nowMs?: number } = {}): ValidatedObservationV1 {
  const object = plainObject(input, 'observation');
  if ('schema' in object && object.schema !== '1.0') {
    throw new ContractError('version', 'unsupported schema version', 'schema');
  }
  const kind = enumField(object, 'kind', ['probe', 'traffic'] as const);
  const commonRequired = ['schema', 'id', 'producer', 'series', 'map', 'release', 'start', 'revision', 'kind', 'region', 'observed'];
  if (kind === 'probe') {
    assertKeys(object, [...commonRequired, 'durationMs', 'result'], ['replaces']);
  } else {
    assertKeys(object, [...commonRequired, 'complete', 'counts'], ['performance', 'replaces']);
  }
  if (object.schema !== '1.0') fail('schema must be 1.0', 'schema');
  const id = idField(object, 'id');
  const producer = idField(object, 'producer');
  const series = idField(object, 'series');
  const map = idField(object, 'map');
  const release = idField(object, 'release');
  const start = utcField(object, 'start').ms;
  if (!isMinuteAligned(start)) fail('start must align to an epoch minute', 'start');
  const revision = integerField(object, 'revision', 1, MAX_INT);
  const observed = utcField(object, 'observed').ms;
  if (options.nowMs !== undefined && observed > options.nowMs + 5_000) {
    fail('observed time is more than five seconds in the future', 'observed');
  }
  let replaces: string | undefined;
  if ('replaces' in object) {
    replaces = idField(object, 'replaces');
    if (revision === 1) fail('replaces is not allowed on revision 1', 'replaces');
  } else if (revision > 1) {
    fail('replaces is required for revision greater than 1', 'replaces');
  }

  if (kind === 'probe') {
    const region = enumField(object, 'region', ['a', 'b'] as const);
    const durationMs = integerField(object, 'durationMs', 0, PROBE_MAX_DURATION_MS);
    const result = enumField(object, 'result', PROBE_RESULTS);
    const offset = observed - start;
    if (offset < 0 || offset > PROBE_START_WINDOW_MS) {
      fail('probe start is outside the admitted slot window', 'observed');
    }
    return {
      schema: '1.0',
      id,
      producer,
      series,
      map,
      release,
      startAt: start,
      revision,
      kind,
      region,
      observedAt: observed,
      durationMs,
      result,
      replaces,
    };
  }

  const region = enumField(object, 'region', ['all', 'a', 'b'] as const);
  const complete = booleanField(object, 'complete');
  const counts = validateCounts(object.counts);
  if (observed !== start + 60_000) {
    fail('traffic observation must be exactly at the closed minute end', 'observed');
  }
  if (complete === false) {
    const anyNonzero = TRAFFIC_COUNTER_KEYS.some((key) => counts[key] !== 0);
    if (anyNonzero) fail('incomplete traffic bucket requires zero counts', 'counts');
    if ('performance' in object) fail('incomplete traffic bucket cannot carry performance', 'performance');
  }
  let performance: TrafficPerformance | undefined;
  if ('performance' in object) {
    performance = validatePerformance(object.performance, counts);
  }
  return {
    schema: '1.0',
    id,
    producer,
    series,
    map,
    release,
    startAt: start,
    revision,
    kind,
    region,
    observedAt: observed,
    complete,
    counts,
    performance,
    replaces,
  };
}

export const EDITORIAL_ACTIONS = ['draft', 'publish', 'correct', 'translate'] as const;
export type EditorialAction = (typeof EDITORIAL_ACTIONS)[number];
export const EDITORIAL_STAGES = [
  'investigating',
  'identified',
  'monitoring',
  'resolved',
  'scheduled',
  'active',
  'awaiting-verification',
  'completed',
  'cancelled',
] as const;
export type EditorialStage = (typeof EDITORIAL_STAGES)[number];
export const EDITORIAL_REASONS = [
  'confirmed-impact',
  'uncertain-impact',
  'progress',
  'recovery',
  'correction',
  'maintenance',
] as const;
export type EditorialReason = (typeof EDITORIAL_REASONS)[number];
export type EditorialLang = 'en' | 'tr';

export interface ValidatedEditorialCommandV1 {
  schema: '1.0';
  action: EditorialAction;
  report: string;
  stage: EditorialStage;
  keys: string[];
  lang: EditorialLang;
  text: string;
  notify: boolean;
  reason: EditorialReason;
  nextAt: number | null;
  sourceRevision?: number;
  beginsAt?: number;
  endsAt?: number;
  impact?: RawState;
  untilAt?: number;
}

export function validateEditorialCommandV1(input: unknown): ValidatedEditorialCommandV1 {
  const object = plainObject(input, 'command');
  if ('schema' in object && object.schema !== '1.0') {
    throw new ContractError('version', 'unsupported schema version', 'schema');
  }
  const required = ['schema', 'action', 'report', 'stage', 'keys', 'lang', 'text', 'notify', 'reason', 'next'];
  const optional = ['sourceRevision', 'begins', 'ends', 'impact', 'until'];
  assertKeys(object, required, optional);
  if (object.schema !== '1.0') fail('schema must be 1.0', 'schema');
  const action = enumField(object, 'action', EDITORIAL_ACTIONS);
  const report = idField(object, 'report');
  const stage = enumField(object, 'stage', EDITORIAL_STAGES);
  const rawKeys = object.keys;
  if (!Array.isArray(rawKeys) || rawKeys.length === 0 || rawKeys.length > 50) {
    fail('keys must be a non-empty bounded array', 'keys');
  }
  const keys: string[] = [];
  for (const entry of rawKeys) {
    if (!isContractId(entry)) fail('keys must contain opaque ids', 'keys');
    if (keys.includes(entry)) fail('keys must be distinct', 'keys');
    keys.push(entry);
  }
  const lang = enumField(object, 'lang', ['en', 'tr'] as const);
  const text = noticeText(object).trim().normalize('NFC');
  const notify = booleanField(object, 'notify');
  const reason = enumField(object, 'reason', EDITORIAL_REASONS);
  let nextAt: number | null;
  if (object.next === null) {
    nextAt = null;
  } else {
    nextAt = utcField(object, 'next').ms;
  }
  const requiresNext = stage !== 'scheduled' && stage !== 'resolved' && stage !== 'completed' && stage !== 'cancelled';
  if (requiresNext !== (nextAt !== null)) fail('next must match the update stage', 'next');
  const command: ValidatedEditorialCommandV1 = {
    schema: '1.0',
    action,
    report,
    stage,
    keys,
    lang,
    text,
    notify,
    reason,
    nextAt,
  };
  if ('sourceRevision' in object) {
    command.sourceRevision = integerField(object, 'sourceRevision', 1, MAX_INT);
  }
  if (action === 'correct' || action === 'translate') {
    if (command.sourceRevision === undefined) fail('sourceRevision is required', 'sourceRevision');
  } else if (command.sourceRevision !== undefined) {
    fail('sourceRevision is only allowed for correct or translate', 'sourceRevision');
  }
  if ('begins' in object || 'ends' in object) {
    if (!('begins' in object) || !('ends' in object)) {
      fail('begins and ends must be provided together', 'begins');
    }
    command.beginsAt = utcField(object, 'begins').ms;
    command.endsAt = utcField(object, 'ends').ms;
    if (!isMinuteAligned(command.beginsAt) || !isMinuteAligned(command.endsAt)) {
      fail('maintenance bounds must align to UTC minutes', 'begins');
    }
    if (command.endsAt <= command.beginsAt) fail('ends must be after begins', 'ends');
  }
  if (stage === 'scheduled' && (command.beginsAt === undefined || command.endsAt === undefined)) {
    fail('scheduling requires begins and ends', 'begins');
  }
  if ('impact' in object || 'until' in object) {
    if (!('impact' in object) || !('until' in object)) {
      fail('impact and until must be provided together', 'impact');
    }
    command.impact = enumField(object, 'impact', RAW_STATES);
    command.untilAt = utcField(object, 'until').ms;
  }
  if (action === 'draft' && notify) fail('draft cannot request delivery', 'notify');
  if (action === 'translate' && notify) fail('translation cannot request delivery', 'notify');
  return command;
}

export interface PublicStatusNotice {
  key: string;
  stage: string;
  lang: 'en' | 'tr';
  keys: string[];
  text: string;
  published: string;
  next?: string;
  begins?: string;
  ends?: string;
  impact?: RawState;
  until?: string;
}

export interface PublicStatusComponent {
  key: string;
  label: string;
  state: RawState;
  last: string | null;
}

export interface ValidatedPublicStatusV1 {
  schema: '1.0';
  page: string;
  revision: number;
  lang: 'en' | 'tr';
  generated: string;
  expires: string;
  stale: boolean;
  state: RawState;
  components: PublicStatusComponent[];
  notices: PublicStatusNotice[];
}

export function validatePublicStatusV1(input: unknown): ValidatedPublicStatusV1 {
  const object = plainObject(input, 'status');
  if ('schema' in object && object.schema !== '1.0') {
    throw new ContractError('version', 'unsupported schema version', 'schema');
  }
  assertKeys(object, [
    'schema',
    'page',
    'revision',
    'lang',
    'generated',
    'expires',
    'stale',
    'state',
    'components',
    'notices',
  ]);
  if (object.schema !== '1.0') fail('schema must be 1.0', 'schema');
  const page = idField(object, 'page');
  const revision = integerField(object, 'revision', 0, MAX_INT);
  const lang = enumField(object, 'lang', ['en', 'tr'] as const);
  const generated = utcField(object, 'generated').ms;
  const expires = utcField(object, 'expires').ms;
  const stale = booleanField(object, 'stale');
  if (!stale && expires <= generated) fail('fresh expiry must follow generation', 'expires');
  const state = enumField(object, 'state', RAW_STATES);
  const rawComponents = object.components;
  if (!Array.isArray(rawComponents) || rawComponents.length > 50) fail('components must be a bounded array', 'components');
  const components: PublicStatusComponent[] = rawComponents.map((entry, index) => {
    const item = plainObject(entry, `components[${index}]`);
    assertKeys(item, ['key', 'label', 'state', 'last']);
    const key = idField(item, 'key');
    const label = stringField(item, 'label', 1, 240);
    if (!label.trim() || /[<>\p{Cc}\p{Cf}\p{Cs}\uFFFD\u2028\u2029]/u.test(label)) fail('invalid component label', 'label');
    const itemState = enumField(item, 'state', RAW_STATES);
    let last: string | null;
    if (item.last === null) last = null;
    else {
      utcField(item, 'last');
      last = item.last as string;
    }
    return { key, label, state: itemState, last };
  });
  const publicKeys = new Set(components.map((component) => component.key));
  if (publicKeys.size !== components.length) {
    fail('components must have distinct keys', 'components');
  }
  if (stale && (state !== 'unknown' || components.some((component) => component.state !== 'unknown'))) {
    fail('stale status must be unknown', 'state');
  }
  const rawNotices = object.notices;
  if (!Array.isArray(rawNotices) || rawNotices.length > 20) fail('notices must be a bounded array', 'notices');
  const notices: PublicStatusNotice[] = rawNotices.map((entry, index) => {
    const item = plainObject(entry, `notices[${index}]`);
    assertKeys(item, ['key', 'stage', 'lang', 'keys', 'text', 'published'], ['next', 'begins', 'ends', 'impact', 'until']);
    const key = idField(item, 'key');
    const stage = enumField(item, 'stage', EDITORIAL_STAGES);
    const noticeLang = enumField(item, 'lang', ['en', 'tr'] as const);
    const keysRaw = item.keys;
    if (!Array.isArray(keysRaw) || keysRaw.length === 0 || keysRaw.length > 50 || new Set(keysRaw).size !== keysRaw.length) {
      fail('notice keys must be a bounded distinct list', 'notices.keys');
    }
    const noticeKeys = keysRaw.map((value) => {
      if (!isContractId(value) || !publicKeys.has(value)) fail('notice key must identify a visible component', 'notices.keys');
      return value;
    });
    const text = noticeText(item);
    utcField(item, 'published');
    const notice: PublicStatusNotice = {
      key,
      stage,
      lang: noticeLang,
      keys: noticeKeys,
      text,
      published: item.published as string,
    };
    if ('next' in item) {
      if (stage === 'scheduled' || stage === 'resolved' || stage === 'completed' || stage === 'cancelled') {
        fail('notice stage has no next update deadline', 'notices.next');
      }
      utcField(item, 'next');
      notice.next = item.next as string;
    }
    if ('begins' in item) {
      utcField(item, 'begins');
      notice.begins = item.begins as string;
    }
    if ('ends' in item) {
      utcField(item, 'ends');
      notice.ends = item.ends as string;
    }
    if ((notice.begins === undefined) !== (notice.ends === undefined) ||
        (notice.begins !== undefined && notice.ends !== undefined &&
          (!isMinuteAligned(parseUtc(notice.begins)) || !isMinuteAligned(parseUtc(notice.ends)) || notice.ends <= notice.begins))) {
      fail('notice maintenance requires ordered minute bounds', 'notices.begins');
    }
    if (stage === 'scheduled' && notice.begins === undefined) {
      fail('scheduled notice requires maintenance bounds', 'notices.begins');
    }
    if ('impact' in item) notice.impact = enumField(item, 'impact', RAW_STATES);
    if ('until' in item) {
      utcField(item, 'until');
      notice.until = item.until as string;
    }
    if ((notice.impact === undefined) !== (notice.until === undefined)) {
      fail('notice override requires impact and until', 'notices.impact');
    }
    return notice;
  });
  if (new Set(notices.map((notice) => notice.key)).size !== notices.length) {
    fail('notices must have distinct keys', 'notices');
  }
  return { schema: '1.0', page, revision, lang, generated: object.generated as string, expires: object.expires as string, stale, state, components, notices };
}
