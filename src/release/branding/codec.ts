import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Context } from 'hono';
import { AppError } from '../../lib/errors.ts';
import { maxLogoBytes, maxVariantBytes, pngRaster } from './logo-raster.ts';

type Logo = { small: Buffer; large: Buffer };
type Submission = { fields: URLSearchParams; file?: Uint8Array };
const maxFields = 32 * 1024;
const maxMultipart = maxLogoBytes + maxFields;
// Serialize decoding to preserve the process memory budget. Only another
// owner may take the one waiting position behind the running worker.
const decoding = new Map<string, Promise<Logo>>();

function reject(status: number): never {
  throw new AppError(status, status === 413 ? 'size' : 'invalid', 'Invalid logo submission', {
    detail: { key: 'logo' },
  });
}

function ensure(condition: unknown, status = 400): asserts condition {
  if (!condition) reject(status);
}

function busy() {
  return new AppError(429, 'throttled', 'Upload busy', { retryAfterSeconds: 5 });
}

function unavailable() {
  return new AppError(503, 'unavailable', 'Logo processing unavailable', { retryAfterSeconds: 5 });
}

// One disposable process per image. The packaged child has no inherited
// credentials, file access outside its executable, or access to the database.
async function isolated(bytes: Buffer): Promise<Logo> {
  const packaged = import.meta.packagedPortal === true;
  const entry = new URL(packaged ? './logo-worker.mjs' : './logo-worker.ts', import.meta.url);
  const args = packaged ? ['--permission', '--allow-fs-read=' + fileURLToPath(entry)] : ['--import', 'tsx'];
  const child = fork(entry, [], {
    execArgv: [...args, '--max-old-space-size=64', '--wasm-max-mem-pages=2048'],
    env: {},
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    serialization: 'advanced',
  });
  return new Promise((resolve, fail) => {
    let result: Logo | 'invalid' | undefined;
    const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('message', (message: Logo | 'invalid') => {
      result = message;
    });
    child.once('error', () => child.kill('SIGKILL'));
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0 || !result) return fail(unavailable());
      if (result === 'invalid')
        return fail(new AppError(422, 'invalid', 'Invalid logo', { detail: { key: 'logo' } }));
      try {
        for (const [data, limit] of [
          [result.small, 64],
          [result.large, 192],
        ] as const) {
          if (
            !Buffer.isBuffer(data) ||
            data.length > maxVariantBytes ||
            !pngRaster(data, limit).bytes.equals(data)
          )
            return fail(unavailable());
        }
        resolve(result);
      } catch {
        fail(unavailable());
      }
    });
    child.send(bytes);
  });
}

export async function decodeLogo(bytes: Uint8Array, owner: string): Promise<Logo> {
  ensure(bytes.byteLength <= maxLogoBytes, 413);
  ensure(bytes.byteLength > 0, 422);
  if (decoding.has(owner) || decoding.size >= 2) throw busy();
  const running = decoding.values().next().value;
  const decode = () => isolated(Buffer.from(bytes));
  const pending = running ? running.then(decode, decode) : decode();
  decoding.set(owner, pending);
  try {
    return await pending;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unavailable();
  } finally {
    decoding.delete(owner);
  }
}

// Count bytes before parsing parts, including chunked requests with no declared
// length. Cap readers independently of the single decoder and never spool files.
let reading = 0;
const readers = new Map<string, number>();
async function boundedBody(c: Context, actor: string): Promise<Buffer> {
  const declared = c.req.header('content-length');
  if (declared !== undefined) {
    ensure(/^\d+$/u.test(declared));
    ensure(Number(declared) <= maxMultipart, 413);
  }
  const count = readers.get(actor) ?? 0;
  if (reading >= 8 || count >= 2) throw busy();
  const reader = c.req.raw.body?.getReader();
  ensure(reader);
  reading++;
  readers.set(actor, count + 1);
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10_000);
  const bytes = Buffer.alloc(maxMultipart);
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      ensure(!timedOut);
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxMultipart) {
        void reader.cancel().catch(() => {});
        reject(413);
      }
      bytes.set(next.value, size - next.value.byteLength);
    }
    ensure(declared === undefined || Number(declared) === size);
    return bytes.subarray(0, size);
  } catch (error) {
    if (error instanceof AppError) throw error;
    reject(400);
  } finally {
    clearTimeout(deadline);
    reading--;
    const remaining = readers.get(actor)! - 1;
    if (remaining) readers.set(actor, remaining);
    else readers.delete(actor);
    reader.releaseLock();
  }
}

function text(bytes: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    reject(400);
  }
}

function readLogoPart(data: Buffer, filename: string | undefined, headers: string[]) {
  // Undici omits filename="" for an unselected file.
  ensure(filename !== undefined || (!data.length && headers.length === 2));
  ensure(data.length <= maxLogoBytes, 413);
  const media = /^content-type: *(image\/png|image\/webp|application\/octet-stream)$/iu.exec(headers[1] ?? '');
  ensure(media, 415);
  if (filename || data.length) {
    ensure(filename && data.length, 422);
    const type = media[1]!.toLowerCase();
    ensure(
      type === 'application/octet-stream' ||
        (type === 'image/png' ? data[0] === 137 : data.toString('latin1', 0, 4) === 'RIFF'),
      422
    );
    return data;
  }
  return undefined;
}

// Accept only the multipart subset generated by the no-script browser form.
// Reject unknown headers, nested bodies, encoded parts, duplicates and trailers.
export async function readLogoForm(c: Context, actor: string): Promise<Submission> {
  const content = c.req.header('content-type') ?? '';
  const match = /^multipart\/form-data;\s*boundary=(?:"([\w.+-]{1,70})"|([\w.+-]{1,70}))$/iu.exec(content);
  ensure(match && c.req.header('content-encoding') === undefined, 415);
  const delimiter = Buffer.from('--' + (match[1] ?? match[2]));
  const next = Buffer.concat([Buffer.from('\r\n'), delimiter]);
  const bytes = await boundedBody(c, actor);
  ensure(bytes.subarray(0, delimiter.length).equals(delimiter));
  let offset = delimiter.length,
    textBytes = 0;
  const seen = new Set<string>();
  const fields = new URLSearchParams();
  let file: Uint8Array | undefined;
  while (bytes.toString('latin1', offset, offset + 2) === '\r\n') {
    const start = offset + 2;
    const split = bytes.indexOf('\r\n\r\n', start);
    ensure(split >= start && split - start <= 2048);
    const headers = text(bytes.subarray(start, split)).split('\r\n');
    const disposition =
      /^content-disposition: *form-data; *name="([\w.-]{1,64})"(?:; *filename="([^"\r\n\0]*)")?$/iu.exec(
        headers[0]!
      );
    ensure(disposition && headers.length <= 2);
    const name = disposition[1]!,
      filename = disposition[2];
    ensure(!seen.has(name) && seen.size < 256);
    seen.add(name);
    const end = bytes.indexOf(next, split + 4);
    ensure(end >= 0);
    const data = bytes.subarray(split + 4, end);
    if (name === 'logo') {
      file = readLogoPart(data, filename, headers);
    } else {
      ensure(filename === undefined && headers.length === 1);
      textBytes += data.length;
      ensure(textBytes <= maxFields, 413);
      fields.append(name, text(data));
    }
    offset = end + next.length;
  }
  ensure(seen.size && (bytes.length - offset === 2 || bytes.length - offset === 4));
  const ending = bytes.toString('latin1', offset);
  ensure(ending === '--' || ending === '--\r\n');
  return { fields, file };
}
