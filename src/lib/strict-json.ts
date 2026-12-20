import { AppError } from './errors.ts';

export function parseStrictJson(text: string, maxBytes: number, maxDepth = 128): unknown {
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > maxBytes) {
    throw new AppError(413, 'size', 'request body exceeds size limit');
  }
  assertNoDuplicateKeys(text, maxDepth);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(400, 'invalid', 'malformed JSON');
  }
}

function assertNoDuplicateKeys(text: string, maxDepth: number): void {
  type Container = { type: 'object' | 'array'; keys: Set<string>; expectKey: boolean };
  const stack: Container[] = [];
  let index = 0;
  const length = text.length;
  while (index < length) {
    const char = text[index];
    if (char === undefined) break;
    if (char === '"') {
      const start = index;
      index += 1;
      let escaped = false;
      while (index < length) {
        const current = text[index];
        if (escaped) {
          escaped = false;
          index += 1;
          continue;
        }
        if (current === '\\') {
          escaped = true;
          index += 1;
          continue;
        }
        if (current === '"') {
          index += 1;
          break;
        }
        index += 1;
      }
      if (index > length) {
        throw new AppError(400, 'invalid', 'unterminated string');
      }
      const top = stack[stack.length - 1];
      if (top?.type === 'object' && top.expectKey) {
        let decoded: string;
        try {
          decoded = JSON.parse(text.slice(start, index)) as string;
        } catch {
          throw new AppError(400, 'invalid', 'malformed JSON string');
        }
        if (top.keys.has(decoded)) {
          throw new AppError(400, 'invalid', 'duplicate JSON key');
        }
        top.keys.add(decoded);
        top.expectKey = false;
      }
      continue;
    }
    if ((char === '{' || char === '[') && stack.length >= maxDepth) {
      throw new AppError(400, 'invalid', 'excessive JSON depth');
    }
    if (char === '{') {
      const parent = stack[stack.length - 1];
      if (parent?.type === 'object') parent.expectKey = false;
      stack.push({ type: 'object', keys: new Set(), expectKey: true });
      index += 1;
      continue;
    }
    if (char === '[') {
      const parent = stack[stack.length - 1];
      if (parent?.type === 'object') parent.expectKey = false;
      stack.push({ type: 'array', keys: new Set(), expectKey: false });
      index += 1;
      continue;
    }
    if (char === '}' || char === ']') {
      stack.pop();
      index += 1;
      continue;
    }
    if (char === ',') {
      const top = stack[stack.length - 1];
      if (top?.type === 'object') top.expectKey = true;
      index += 1;
      continue;
    }
    if (char === ':') {
      const top = stack[stack.length - 1];
      if (top?.type === 'object') top.expectKey = false;
      index += 1;
      continue;
    }
    index += 1;
  }
}
