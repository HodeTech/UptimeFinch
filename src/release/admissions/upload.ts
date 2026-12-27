import type { Context } from 'hono';
import { MAX_MANIFEST_BYTES } from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { check } from '../core.ts';

const limit = 768 * 1024;
const headerLimit = 2048 - 2; // The opening CRLF was consumed with the preceding delimiter.

// Bound concurrent form readers and slow uploads independently of the total
// account budget, matching the logo reader's resource discipline.
let reading = 0;
const readers = new Map<string, number>();
function busy() {
  throw new AppError(429, 'throttled', 'Upload busy', { retryAfterSeconds: 5 });
}
function reserve(actor: string) {
  const count = readers.get(actor) ?? 0;
  if (reading >= 8 || count >= 2) busy();
  reading += 1;
  readers.set(actor, count + 1);
  return () => {
    reading -= 1;
    const remaining = readers.get(actor)! - 1;
    if (remaining) readers.set(actor, remaining);
    else readers.delete(actor);
  };
}
async function readBounded(c: Context, actor: string, maxBytes: number): Promise<Buffer> {
  const declared = c.req.header('content-length');
  check(declared === undefined || (/^\d+$/u.test(declared) && Number(declared) <= maxBytes), 413);
  const body = c.req.raw.body;
  check(body && !body.locked, 400);
  const release = reserve(actor);
  const stream = body.getReader();
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void stream.cancel().catch(() => {});
  }, 10_000);
  let data = Buffer.alloc(0);
  let size = 0;
  try {
    for (;;) {
      const chunk = await stream.read();
      check(!timedOut, 408);
      if (chunk.done) break;
      check(size + chunk.value.byteLength <= maxBytes, 413);
      const required = size + chunk.value.byteLength;
      if (required > data.length) {
        const grown = Buffer.alloc(Math.min(maxBytes, Math.max(required, data.length * 2, 1024)));
        data.copy(grown, 0, 0, size);
        data = grown;
      }
      data.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
    check(declared === undefined || Number(declared) === size, 400);
    return data.subarray(0, size);
  } catch (error) {
    void stream.cancel().catch(() => {});
    if (error instanceof AppError) throw error;
    throw new AppError(timedOut ? 408 : 400, 'invalid', timedOut ? 'Upload timed out' : 'Malformed UTF-8 form');
  } finally {
    clearTimeout(deadline);
    stream.releaseLock();
    release();
  }
}

// Only a complete boundary line terminates a part. A closing line can also end at EOF.
function boundary(data: Buffer, marker: Buffer, offset: number, eof: boolean) {
  for (let end = data.indexOf(marker, offset); end >= 0; end = data.indexOf(marker, end + 1)) {
    const suffix = end + marker.length;
    const line = data.toString('latin1', suffix, suffix + 4);
    if (line.startsWith('\r\n')) return { end, next: suffix + 2, closed: false };
    if (line === '--\r\n' || (eof && line === '--')) return { end, next: suffix + line.length, closed: true };
  }
}

// The streaming byte limit and UTF-8 decoding use the same part boundaries.
function multipartReader(delimiter: string) {
  const initial = Buffer.from(delimiter + '\r\n');
  const marker = Buffer.from('\r\n' + delimiter);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const parts: string[] = [];
  let header = initial.length,
    start = 0,
    offset = 0,
    cap = 0,
    closed = false;
  function begin(data: Buffer) {
    const end = data.indexOf('\r\n\r\n', header);
    if (end < 0) {
      check(data.length - header <= headerLimit + 3, 400);
      return false;
    }
    // Up to 50 services with 11 controls each, plus page and review fields.
    check(end > header && end - header <= headerLimit && parts.length < 576, 400);
    cap = /; *name="manifest"/iu.test(data.toString('latin1', header, end)) ? MAX_MANIFEST_BYTES : limit;
    start = offset = end + 4;
    return true;
  }
  return (data: Buffer, eof: boolean) => {
    if (data.length >= initial.length) check(data.subarray(0, initial.length).equals(initial), 400);
    while (!closed && header < data.length) {
      if (!start && !begin(data)) break;
      const match = boundary(data, marker, offset, eof);
      if (!match) {
        // Keep a partial marker and up to three bytes of its suffix across chunks.
        offset = Math.max(start, data.length - marker.length - 3);
        check(offset - start <= cap, 413);
        break;
      }
      check(match.end - start <= cap, 413);
      parts.push(decoder.decode(data.subarray(header, match.end)));
      header = match.next;
      closed = match.closed;
      start = 0;
    }
    if (eof) check(closed && header === data.length, 400);
    return parts;
  };
}

function hasManifest(filename: string | undefined, headers: string[], data: string) {
  if (
    !filename &&
    !data &&
    headers.length === 2 &&
    /^content-type: *application\/octet-stream$/iu.test(headers[1]!)
  )
    return false;
  check(
    filename &&
      /\.json$/iu.test(filename) &&
      headers.length === 2 &&
      /^content-type: *application\/(?:json(?:; *charset=(?:utf-8|"utf-8"))?|octet-stream)$/iu.test(headers[1]!),
    415
  );
  check(data && Buffer.byteLength(data) <= MAX_MANIFEST_BYTES, data ? 413 : 400);
  return true;
}

// Browser-generated form subset, UTF-8 only, no nested bodies, encoding or extra files.
// Bound the stream independently of any Content-Length.
export async function multipart(c: Context, actor: string) {
  const match = /^multipart\/form-data;\s*boundary=(?:"([\w.+-]{1,70})"|([\w.+-]{1,70}))$/iu.exec(
    c.req.header('content-type') ?? ''
  );
  check(match && !c.req.header('content-encoding'), 415);
  const delimiter = '--' + (match[1] ?? match[2]);
  const data = await readBounded(c, actor, limit);
  let parts: string[];
  try {
    parts = multipartReader(delimiter)(data, true);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'invalid', 'Malformed UTF-8 form');
  }
  const f = new URLSearchParams();
  const seen = new Set<string>();
  for (const part of parts) {
    const split = part.indexOf('\r\n\r\n');
    const headers = part.slice(0, split).split('\r\n');
    const disposition =
      /^content-disposition: *form-data; *name="([\w.-]{1,64})"(?:; *filename="([^"\r\n\0]*)")?$/iu.exec(headers[0]!);
    check(disposition, 400);
    const name = disposition[1]!,
      data = part.slice(split + 4);
    check(!seen.has(name), 400);
    seen.add(name);
    if (name === 'manifest') {
      if (!hasManifest(disposition[2], headers, data)) continue;
    } else check(headers.length === 1 && disposition[2] === undefined, 400);
    f.set(name, data);
  }
  return f;
}

export async function admissionForm(c: Context, actor: string) {
  check(
    !c.req.header('content-encoding') &&
      /^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/iu.test(c.req.header('content-type') ?? ''),
    415
  );
  const data = await readBounded(c, actor, limit);
  try {
    return new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    throw new AppError(400, 'invalid', 'Malformed UTF-8 form');
  }
}
