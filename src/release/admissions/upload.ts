import type { Context } from 'hono';
import { MAX_MANIFEST_BYTES } from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { check } from '../core.ts';

// Bound the request independently from the file. Once a part starts, retain
// only the final possible partial delimiter as look-behind between chunks.
async function readMultipart(c: Context, delimiter: string) {
  const limit = 170000;
  const declared = c.req.header('content-length');
  check(declared === undefined || (/^\d+$/u.test(declared) && Number(declared) <= limit), 413);
  const stream = c.req.raw.body?.getReader();
  check(stream, 400);
  const data = Buffer.alloc(limit),
    marker = Buffer.from('\r\n' + delimiter);
  let size = 0,
    offset = delimiter.length + 2,
    start = 0,
    cap = 0;
  try {
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      check(size + chunk.value.byteLength <= limit, 413);
      data.set(chunk.value, size);
      size += chunk.value.byteLength;
      const current = data.subarray(0, size);
      while (offset < size) {
        if (!start) {
          const headerEnd = current.indexOf('\r\n\r\n', offset);
          if (headerEnd < 0) {
            check(size - offset <= 2051, 400);
            break;
          }
          check(headerEnd - offset <= 2048, 400);
          cap = /; *name="manifest"/iu.test(current.toString('latin1', offset, headerEnd)) ? MAX_MANIFEST_BYTES : limit;
          start = offset = headerEnd + 4;
        }
        const end = current.indexOf(marker, offset);
        if (end < 0) {
          offset = Math.max(start, size - marker.length + 1);
          check(offset - start <= cap, 413);
          break;
        }
        check(end - start <= cap, 413);
        start = 0;
        offset = end + marker.length + 2;
      }
    }
    check(declared === undefined || Number(declared) === size, 400);
    return new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, size));
  } catch (error) {
    void stream.cancel().catch(() => {});
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'invalid', 'Malformed UTF-8 form');
  } finally {
    stream.releaseLock();
  }
}

// Browser-generated form subset, UTF-8 only, no nested bodies, encoding or extra files.
// Cap the entire stream before decoding, independently of any Content-Length.
export async function multipart(c: Context) {
  const match = /^multipart\/form-data;\s*boundary=(?:"([\w.+-]{1,70})"|([\w.+-]{1,70}))$/iu.exec(
    c.req.header('content-type') ?? ''
  );
  check(match && !c.req.header('content-encoding'), 415);
  const delimiter = '--' + (match[1] ?? match[2]);
  const raw = await readMultipart(c, delimiter);
  const parts = raw.split(delimiter);
  check(parts.shift() === '' && parts.length <= 275, 400);
  const end = parts.pop();
  check(end === '--' || end === '--\r\n', 400);
  const f = new URLSearchParams();
  const seen = new Set<string>();
  for (const part of parts) {
    const split = part.indexOf('\r\n\r\n');
    check(split > 0 && split <= 2048 && part.startsWith('\r\n') && part.endsWith('\r\n'), 400);
    const headers = part.slice(2, split).split('\r\n');
    const disposition =
      /^content-disposition: *form-data; *name="([\w.-]{1,64})"(?:; *filename="([^"\r\n\0]*)")?$/iu.exec(headers[0]!);
    check(disposition, 400);
    const name = disposition[1]!,
      data = part.slice(split + 4, -2);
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
          /^content-type: *application\/(?:json|octet-stream)$/iu.test(headers[1]!),
        415
      );
      check(data && Buffer.byteLength(data) <= MAX_MANIFEST_BYTES, data ? 413 : 400);
    } else check(headers.length === 1 && disposition[2] === undefined, 400);
    f.set(name, data);
  }
  return f;
}
