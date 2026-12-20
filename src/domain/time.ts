export const SECOND_MS = 1_000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

const RFC3339_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;

export class TimeFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeFormatError';
  }
}

/** Parse a strict RFC 3339 UTC timestamp with whole seconds and trailing Z. */
export function parseUtc(value: string): number {
  if (typeof value !== 'string') {
    throw new TimeFormatError('timestamp must be a string');
  }
  const match = RFC3339_UTC.exec(value);
  if (!match) {
    throw new TimeFormatError('timestamp must be RFC 3339 UTC with whole seconds');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    throw new TimeFormatError('timestamp field out of range');
  }
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  check.setUTCHours(hour, minute, second, 0);
  const ms = check.getTime();
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    throw new TimeFormatError('timestamp is not a valid calendar instant');
  }
  return ms;
}

/** Format an epoch millisecond value as whole-second RFC 3339 UTC. */
export function formatUtc(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs % SECOND_MS !== 0) {
    throw new TimeFormatError('UTC output requires whole seconds');
  }
  const check = new Date(epochMs);
  const year = check.getUTCFullYear();
  if (year < 0 || year > 9999) {
    throw new TimeFormatError('UTC output requires a four-digit year');
  }
  const date = new Date(epochMs);
  date.setUTCFullYear(year);
  return date.toISOString().replace('.000Z', 'Z');
}

export function isWholeSecond(epochMs: number): boolean {
  return Number.isFinite(epochMs) && Number.isInteger(epochMs) && epochMs % SECOND_MS === 0;
}

export function minuteStartOf(epochMs: number): number {
  return Math.floor(epochMs / MINUTE_MS) * MINUTE_MS;
}

export function minuteEndOf(minuteStart: number): number {
  if (!Number.isFinite(minuteStart) || minuteStart % MINUTE_MS !== 0) {
    throw new TimeFormatError('minute start must be aligned to an epoch minute');
  }
  return minuteStart + MINUTE_MS;
}

export function isMinuteAligned(epochMs: number): boolean {
  return Number.isFinite(epochMs) && epochMs % MINUTE_MS === 0;
}

export function addMinutes(minuteStart: number, count: number): number {
  return minuteStart + count * MINUTE_MS;
}

export function addSeconds(epochMs: number, count: number): number {
  return epochMs + count * SECOND_MS;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (typeof timeZone !== 'string' || timeZone.length === 0 || timeZone.length > 64 || /^[+-]/u.test(timeZone)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(epochMs: number, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    era: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(epochMs));
  const values = new Map<string, number>();
  for (const part of parts) {
    if (part.type !== 'literal') {
      values.set(part.type, Number(part.value));
    }
  }
  const yearOfEra = values.get('year');
  const month = values.get('month');
  const day = values.get('day');
  const hour = values.get('hour');
  const minute = values.get('minute');
  const second = values.get('second');
  if (
    yearOfEra === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    throw new TimeFormatError('unable to format zoned time');
  }
  const year = parts.some((part) => part.type === 'era' && part.value === 'BC') ? 1 - yearOfEra : yearOfEra;
  return { year, month, day, hour, minute, second };
}

export function timeZoneOffsetMinutes(epochMs: number, timeZone: string): number {
  const parts = zonedParts(epochMs, timeZone);
  const asUtc = new Date(0);
  asUtc.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  asUtc.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  const truncated = Math.floor(epochMs / SECOND_MS) * SECOND_MS;
  return Math.round((asUtc.getTime() - truncated) / MINUTE_MS);
}

export function formatOffset(minutes: number): string {
  if (minutes === 0) {
    return 'UTC';
  }
  const sign = minutes > 0 ? '+' : '-';
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const mins = absolute % 60;
  return `UTC${sign}${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Format an absolute instant in a named time zone with an explicit offset.
 * The displayed offset changes across daylight transitions because each instant
 * is formatted independently.
 */
export function formatZonedDateTime(
  epochMs: number,
  timeZone = 'UTC',
  options: { seconds?: boolean; includeDate?: boolean } = {},
): string {
  if (!isValidTimeZone(timeZone)) {
    throw new TimeFormatError('unknown time zone');
  }
  const parts = zonedParts(epochMs, timeZone);
  const offset = timeZoneOffsetMinutes(epochMs, timeZone);
  const time = options.seconds
    ? `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}:${String(parts.second).padStart(2, '0')}`
    : `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
  const date = `${parts.day} ${MONTHS[parts.month - 1]} ${parts.year}`;
  const offsetLabel = formatOffset(offset);
  const prefix = options.includeDate === false ? '' : `${date}, `;
  return offsetLabel === 'UTC'
    ? `${prefix}${time} UTC`
    : `${prefix}${time} (${offsetLabel})`;
}

export function isoDateOf(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

/** UTC half-open bounds for a calendar month (monthIndex 0-11). */
export function utcMonthBounds(year: number, monthIndex: number): { start: number; end: number } {
  if (!Number.isInteger(year) || year < 0 || year > 9999 || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    throw new TimeFormatError('invalid UTC month');
  }
  const start = new Date(0);
  start.setUTCFullYear(year, monthIndex, 1);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(0);
  end.setUTCFullYear(year, monthIndex + 1, 1);
  end.setUTCHours(0, 0, 0, 0);
  return { start: start.getTime(), end: end.getTime() };
}

/**
 * A full-month objective requires the scope to be active from the month start
 * and the UTC month to have elapsed.
 */
export function isFullMonthElapsed(input: { monthStart: number; scopeActiveFrom: number; scopeRetiredAt?: number; now: number }): boolean {
  if (!isMinuteAligned(input.monthStart)) return false;
  const date = new Date(input.monthStart);
  if (date.getUTCDate() !== 1 || date.getUTCHours() !== 0 || date.getUTCMinutes() !== 0 || date.getUTCSeconds() !== 0) {
    return false;
  }
  const monthEndDate = new Date(0);
  monthEndDate.setUTCFullYear(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  monthEndDate.setUTCHours(0, 0, 0, 0);
  const monthEnd = monthEndDate.getTime();
  return input.scopeActiveFrom <= input.monthStart && input.now >= monthEnd &&
    (input.scopeRetiredAt === undefined || input.scopeRetiredAt >= monthEnd);
}

export function monthRevisionSealedAt(monthEnd: number): number {
  return monthEnd + DAY_MS;
}

export function isMonthRevisionSealed(monthEnd: number, now: number): boolean {
  return now >= monthRevisionSealedAt(monthEnd);
}
