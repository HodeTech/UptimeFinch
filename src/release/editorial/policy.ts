import { EDITORIAL_REASONS, EDITORIAL_STAGES, type EditorialStage } from '../../domain/contracts.ts';
import { AppError } from '../../lib/errors.ts';
import { check, clean, minute } from '../core.ts';
import { locales, type Setup } from '../public.ts';
import type { Service } from '../identity.ts';
import { interval } from './calendar.ts';
import type { Candidate, Entry } from './types.ts';

const transitions: Partial<Record<EditorialStage, EditorialStage[]>> = {
  investigating: ['investigating', 'identified', 'monitoring'],
  identified: ['identified', 'monitoring'],
  monitoring: ['investigating', 'monitoring', 'resolved'],
  resolved: ['investigating'],
  scheduled: ['scheduled', 'cancelled'],
  active: ['active'],
  'awaiting-verification': ['awaiting-verification', 'completed'],
};
export const work = (stage: EditorialStage) =>
  ['scheduled', 'active', 'awaiting-verification', 'completed', 'cancelled'].includes(stage);
const closed = (stage: EditorialStage) => ['resolved', 'completed', 'cancelled'].includes(stage);
function valid(value: unknown, key: string): asserts value {
  if (!value) throw new AppError(422, 'invalid', 'Check the proposed update', { detail: { key } });
}
const instant = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 253402300799000 && n % 1000 === 0;
export function plain(text: string, max: number) {
  valid(
    typeof text === 'string' &&
      !/[<>]|\/\/|\b(?:https?|ftp|sftp|file|data|javascript|mailto|tel|sms|blob|ws|wss):\S/iu.test(text),
    'text'
  );
  return clean(text, max);
}
// Incomplete drafts can be recovered before there is a full translation set,
// a verification or a confirmed time. Never accept an off-page service key.
export function draft(c: Candidate, catalog: Service[]) {
  valid(c && EDITORIAL_STAGES.includes(c.stage) && EDITORIAL_REASONS.includes(c.reason), 'stage');
  valid(['update', 'correction', 'translation', 'analysis'].includes(c.change), 'change');
  valid(typeof c.notify === 'boolean' && (c.verified === undefined || typeof c.verified === 'boolean'), 'notify');
  valid(
    c.sourceRevision === undefined || (Number.isSafeInteger(c.sourceRevision) && c.sourceRevision > 0),
    'sourceRevision'
  );
  valid(c.next === null || instant(c.next), 'next');
  valid(c.until === undefined || instant(c.until), 'until');
  valid(c.impact === undefined || ['degraded', 'down', 'unknown'].includes(c.impact), 'impact');
  valid(
    Array.isArray(c.keys) &&
      c.keys.length <= 50 &&
      new Set(c.keys).size === c.keys.length &&
      c.keys.every((k) => catalog.some((x) => x.publicKey === k)),
    'keys'
  );
  draftTranslations(c);
  draftInterval(c);
}
function draftTranslations(c: Candidate) {
  const supported: readonly string[] = locales;
  valid(
    c.text &&
      typeof c.text === 'object' &&
      !Array.isArray(c.text) &&
      Object.keys(c.text).every((l) => supported.includes(l)),
    'text'
  );
  for (const l of locales) {
    const value = c.text[l];
    if (value === undefined) continue;
    valid(typeof value === 'string', 'text_' + l);
    if (!value.trim()) delete c.text[l];
    else c.text[l] = plain(value, 1500);
  }
}
function draftInterval(c: Candidate) {
  const w = c.interval;
  if (c.draftWindow) {
    const { zone, start, end, startOffset, endOffset } = c.draftWindow;
    valid(!w && work(c.stage) && (!start || !end), 'interval');
    valid(typeof zone === 'string' && zone.length <= 64, 'zone');
    for (const v of [start, end])
      valid(typeof v === 'string' && (!v || /^\d{4}-\d\d-\d\dT\d\d:\d\d$/u.test(v)), 'interval');
    for (const v of [startOffset, endOffset]) valid(typeof v === 'string' && v.length <= 6, 'interval');
  }
  if (w) {
    const resolved = interval(w.zone, w.start, w.end, w.startOffset, w.endOffset);
    valid(w.begins === resolved.begins && w.ends === resolved.ends, 'interval');
    c.interval = resolved;
  }
}
function schedule(c: Candidate, previous: Candidate | undefined, now: number) {
  const w = c.interval;
  valid(w, 'interval');
  if (c.stage === 'scheduled') valid(w.begins > now, 'start');
  if (!previous) return;
  const old = previous.interval;
  check(old, 409);
  if (previous.stage === 'scheduled') check(now < old.begins, 409);
  if (previous.stage === 'active') check(now < old.ends, 409);
  if (c.stage === 'active' && c.change === 'update') {
    check(w.begins === old.begins && w.ends >= old.ends && sameKeys(c, previous), 409);
  } else if (c.stage !== 'scheduled' || c.change !== 'update') {
    check(JSON.stringify(w) === JSON.stringify(old), 409);
    if (c.change === 'update') check(sameKeys(c, previous), 409);
  }
}
export function sameKeys(c: Candidate, old: Candidate) {
  return c.keys.length === old.keys.length && c.keys.every((k) => old.keys.includes(k));
}
function changedImpactOrTiming(c: Candidate, old: Candidate, now: number) {
  const removedExpired = old.until !== undefined && old.until <= now && c.until === undefined;
  return (
    !sameKeys(c, old) ||
    (!removedExpired && (c.impact !== old.impact || c.until !== old.until)) ||
    c.next !== old.next ||
    c.interval?.begins !== old.interval?.begins ||
    c.interval?.ends !== old.interval?.ends
  );
}
function revision(c: Candidate, live: Entry | undefined, s: Setup, now: number) {
  check(live && c.sourceRevision === live.revision, 412);
  const old = live.candidate;
  check(c.stage === old.stage, 409);
  const material = changedImpactOrTiming(c, old, now);
  if (c.change === 'translation') {
    valid(!material && !c.notify && old.text[s.primary] === c.text[s.primary], 'notify');
    valid(
      locales.some((l) => l !== s.primary && c.text[l] && c.text[l] !== old.text[l]),
      'text'
    );
  } else {
    valid(c.reason === 'correction', 'reason');
    check(!material || c.notify, 409);
    // Require human verification for both structured changes and changed
    // visitor instructions. A correction to secondary copy alone stays silent.
    if (c.notify) valid(c.verified && (material || old.text[s.primary] !== c.text[s.primary]), 'verified');
  }
}
function checkTiming(c: Candidate, old: Candidate | undefined, now: number, silent: boolean) {
  valid(
    c.stage === 'scheduled' || closed(c.stage)
      ? c.next === null
      : c.next !== null && (c.next > now || (silent && c.next === old?.next)),
    'next'
  );
  valid(c.reason !== 'uncertain-impact' || (c.stage === 'investigating' && c.impact !== 'down'), 'reason');
  valid((c.impact === undefined) === (c.until === undefined), 'until');
  if (c.until !== undefined) {
    const unchanged = silent && c.until === old?.until && c.impact === old.impact;
    valid(!closed(c.stage) && (c.until > now || unchanged) && c.until <= now + 60 * minute, 'until');
  }
}
export function ready(
  c: Candidate,
  live: Entry | undefined,
  s: Setup,
  now: number,
  resolvedAt: number | null,
  recovery: boolean
) {
  const old = live?.candidate;
  valid(!c.draftWindow, 'interval');
  valid(c.keys.length > 0, 'keys');
  for (const l of s.languages) valid(c.text[l], 'text_' + l);
  // A silent edit can retain an overdue checkpoint or an already expired
  // emphasis. The source revision check below still binds both to the live copy.
  const editing = c.change === 'correction' || c.change === 'translation';
  checkTiming(c, old, now, editing && !c.notify);
  if (recovery && old?.interval && now >= old.interval.begins) {
    // A held clock cannot borrow a renewed grant. A fresh decision can move
    // only to the current phase of this exact window, without belated mail.
    const w = old.interval;
    check(sameKeys(c, old) && JSON.stringify(c.interval) === JSON.stringify(w), 409);
    check(
      c.stage === (now < w.ends ? 'active' : 'awaiting-verification') &&
        c.change === 'update' &&
        !c.notify &&
        c.sourceRevision === undefined,
      409
    );
    return;
  }
  if (work(c.stage)) schedule(c, old, now);
  else valid(!c.interval, 'interval');
  if (editing) return revision(c, live, s, now);
  return checkTransition(c, old, s, now, resolvedAt);
}
function checkTransition(c: Candidate, old: Candidate | undefined, s: Setup, now: number, resolvedAt: number | null) {
  // A rewritten secondary locale needs a source-bound review even if the
  // author left the revision type at Update. This also preserves the pending
  // delivery guard for silent translations.
  if (
    c.stage === old?.stage &&
    !changedImpactOrTiming(c, old, now) &&
    c.text[s.primary] === old.text[s.primary] &&
    !(c.reason === 'confirmed-impact' && old.reason !== 'confirmed-impact')
  ) {
    valid(!locales.some((l) => c.text[l] !== old.text[l]) && !c.notify, 'translation');
  }
  valid(c.sourceRevision === undefined, 'sourceRevision');
  if (c.change === 'analysis') {
    check(old?.stage === 'resolved' && c.stage === 'resolved' && sameKeys(c, old), 409);
    return;
  }
  check(old ? transitions[old.stage]?.includes(c.stage) : ['investigating', 'scheduled'].includes(c.stage), 409);
  if (old?.stage === 'resolved') check(resolvedAt !== null && now - resolvedAt <= 30 * minute && sameKeys(c, old), 409);
  if (['resolved', 'identified', 'completed'].includes(c.stage)) valid(c.verified, 'verified');
}
