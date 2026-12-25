import type { Context } from 'hono';
import { MAX_MANIFEST_BYTES } from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { check } from '../core.ts';

const limit = 768 * 1024;
const headerLimit = 2048 - 2; // The opening CRLF was consumed with the preceding delimiter.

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

async function readMultipart(c: Context, delimiter: string) {
  const declared = c.req.header('content-length');
  check(declared === undefined || (/^\d+$/u.test(declared) && Number(declared) <= limit), 413);
  const stream = c.req.raw.body?.getReader();
  check(stream, 400);
  const data = Buffer.alloc(limit);
  const scan = multipartReader(delimiter);
  let size = 0;
  try {
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      check(size + chunk.value.byteLength <= limit, 413);
      data.set(chunk.value, size);
      size += chunk.value.byteLength;
      scan(data.subarray(0, size), false);
    }
    check(declared === undefined || Number(declared) === size, 400);
    return scan(data.subarray(0, size), true);
  } catch (error) {
    void stream.cancel().catch(() => {});
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'invalid', 'Malformed UTF-8 form');
  } finally {
    stream.releaseLock();
  }
}

// Browser-generated form subset, UTF-8 only, no nested bodies, encoding or extra files.
// Bound the stream independently of any Content-Length.
export async function multipart(c: Context) {
  const match = /^multipart\/form-data;\s*boundary=(?:"([\w.+-]{1,70})"|([\w.+-]{1,70}))$/iu.exec(
    c.req.header('content-type') ?? ''
  );
  check(match && !c.req.header('content-encoding'), 415);
  const delimiter = '--' + (match[1] ?? match[2]);
  const parts = await readMultipart(c, delimiter);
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
      if (
        !disposition[2] &&
        !data &&
        headers.length === 2 &&
        /^content-type: *application\/octet-stream$/iu.test(headers[1]!)
      )
        continue;
      check(
        disposition[2] &&
          /\.json$/iu.test(disposition[2]) &&
          headers.length === 2 &&
          /^content-type: *application\/(?:json(?:; *charset=(?:utf-8|"utf-8"))?|octet-stream)$/iu.test(headers[1]!),
        415
      );
      check(data && Buffer.byteLength(data) <= MAX_MANIFEST_BYTES, data ? 413 : 400);
    } else check(headers.length === 1 && disposition[2] === undefined, 400);
    f.set(name, data);
  }
  return f;
}
