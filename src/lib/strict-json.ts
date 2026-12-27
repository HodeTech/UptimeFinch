import { AppError } from './errors.ts';

export function parseStrictJson(text: string, maxBytes: number, maxDepth = 128): unknown {
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > maxBytes) {
    throw new AppError(413, 'size', 'request body exceeds size limit');
  }
  assertNoDuplicateKeys(text, maxDepth);
  try {
    return JSON.parse(text, (_key, value: unknown) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError('JSON number is not finite');
      return value;
    }) as unknown;
  } catch {
    throw new AppError(400, 'invalid', 'malformed JSON');
  }
}

type Container = { type: 'object'; keys: Set<string>; expectKey: boolean } | { type: 'array' };

// JSON.parse validates the grammar afterwards. This scan needs the exact string
// boundaries to compare decoded keys, including escaped quotes and Unicode.
function stringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '"') return i + 1;
    if (text[i] === '\\') i++;
  }
  throw new AppError(400, 'invalid', 'unterminated string');
}

function recordKey(top: Container | undefined, text: string, start: number, end: number) {
  if (top?.type !== 'object' || !top.expectKey) return;
  let key: string;
  try {
    key = JSON.parse(text.slice(start, end)) as string;
  } catch {
    throw new AppError(400, 'invalid', 'malformed JSON string');
  }
  if (top.keys.has(key)) throw new AppError(400, 'invalid', 'duplicate JSON key');
  top.keys.add(key);
  top.expectKey = false;
}

function assertNoDuplicateKeys(text: string, maxDepth: number): void {
  const stack: Container[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const top = stack.at(-1);
    if (char === '"') {
      const end = stringEnd(text, index);
      recordKey(top, text, index, end);
      index = end;
      continue;
    }
    if (char === '{' || char === '[') {
      if (stack.length >= maxDepth) throw new AppError(400, 'invalid', 'excessive JSON depth');
      stack.push(char === '{' ? { type: 'object', keys: new Set(), expectKey: true } : { type: 'array' });
    } else if (char === '}' || char === ']') {
      stack.pop();
    } else if (char === ',' && top?.type === 'object') {
      top.expectKey = true;
    }
    index++;
  }
}
