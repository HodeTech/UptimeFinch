import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check } from '../core.ts';
import { discover, sender, type Profile, type Route } from './catalog.ts';

export const rights = ['messages.write', 'events.read', 'messages.read', 'messages.cancel'] as const;
export type Right = (typeof rights)[number];
export interface Identity {
  token: string;
  ca: Buffer;
  cert: Buffer;
  key: Buffer;
  bindingEnd: number;
}
export type Identities = Record<Right, Identity>;
export interface Message {
  id: string;
  state: string;
  revision: number;
  reference?: string;
  acceptedAt: string;
  updatedAt: string;
  expiresAt: string;
}
export interface MailEvent {
  eventId: string;
  kind: string;
  recordedAt: string;
  message: Message;
}
export interface Page {
  items: MailEvent[];
  nextCursor: string;
}
export interface Limits {
  end: number;
  perMinute: number;
  perHour: number;
}
export interface Client {
  discovery: () => Promise<Limits>;
  submit: (key: string, body: string) => Promise<Message>;
  status: (id: string) => Promise<Message>;
  cancel: (id: string) => Promise<Message>;
  events: (after?: string) => Promise<Page>;
}
export class MailError extends Error {
  constructor(
    readonly status = 0,
    readonly code = 'unconfirmed',
    readonly retry = 0
  ) {
    super('HodeConnect ' + code);
  }
}
const safeCodes: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'missing',
  410: 'cursor_expired',
  413: 'oversized',
  415: 'unsupported_media',
  422: 'invalid_message',
  429: 'throttled',
  503: 'unavailable',
};
const valid = (x: unknown, re: RegExp): x is string => typeof x === 'string' && re.test(x);
const idPattern = /^msg_[\w-]{16,64}$/u;
const cursor = /^[\w-]{16,512}$/u;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
export const utc = (value: number) =>
  new Date(Math.floor(value / 1000) * 1000).toISOString().replace('.000Z', 'Z');
function time(x: unknown) {
  return (
    valid(x, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u) && Number.isFinite(Date.parse(x)) && utc(Date.parse(x)) === x
  );
}
function message(m: Message, admission = false) {
  check(
    valid(m.id, idPattern) &&
      positive(m.revision) &&
      valid(
        m.state,
        /^(scheduled|queued|dispatching|retry_wait|unknown|submitted|delayed|delivered|bounced|complained|suppressed|failed|expired|cancelled)$/u
      ) &&
      [m.acceptedAt, m.updatedAt, m.expiresAt].every(time) &&
      m.updatedAt >= m.acceptedAt &&
      m.expiresAt > m.acceptedAt &&
      (m.reference === undefined || valid(m.reference, /^[\w-]{1,96}$/u))
  );
  const { copies, ...plain } = m as Message & { copies?: { cc: unknown[]; bcc: unknown[] } };
  check(
    Object.keys(plain).every((k) =>
      ['id', 'revision', 'state', 'acceptedAt', 'updatedAt', 'expiresAt', 'reference'].includes(k)
    )
  );
  if (copies !== undefined)
    check(
      admission &&
        Object.keys(copies).length === 2 &&
        [copies.cc, copies.bcc].every((list) => Array.isArray(list) && !list.length)
    );
  return plain;
}
function page(data: Page) {
  check(Array.isArray(data.items) && data.items.length <= 50 && valid(data.nextCursor, cursor));
  for (const event of data.items) {
    check(
      valid(event.eventId, /^evt_[\w-]{16,64}$/u) &&
        time(event.recordedAt) &&
        valid(event.kind, /^(admission|dispatch|feedback|cancellation|expiry|policy|reconciliation)$/u)
    );
    message(event.message);
  }
  return data;
}
function identityFiles(prefix: string): Identity {
  const file = (suffix: string) => {
    const path = prefix + '-' + suffix;
    const stat = lstatSync(path);
    check(
      stat.isFile() &&
        stat.uid === process.getuid?.() &&
        !(stat.mode & 0o077) &&
        stat.size > 0 &&
        stat.size <= 65536
    );
    return readFileSync(path);
  };
  return {
    token: file('token').toString('utf8'),
    ca: file('ca.pem'),
    cert: file('client.pem'),
    key: file('client-key.pem'),
    bindingEnd: Date.parse(file('expires').toString('utf8').trim()),
  };
}
export function loadIdentities(profile: Profile, dir = process.env.CREDENTIALS_DIRECTORY) {
  check(dir?.startsWith('/'));
  return Object.fromEntries(
    rights.map((right) => [right, identityFiles(dir + '/hc-' + profile + '-' + right)])
  ) as Identities;
}
function identityExpiry(identity: Identity) {
  const cert = new X509Certificate(identity.cert);
  const until = Date.parse(cert.validTo),
    start = Date.parse(cert.validFrom);
  check(
    valid(identity.token, /^[\w-]{43}$/u) &&
      identity.ca.length &&
      cert.checkPrivateKey(createPrivateKey(identity.key)) &&
      start <= Date.now() &&
      until - start <= 86400000 &&
      Math.min(identity.bindingEnd, until) > Date.now() + 5000
  );
  return Math.min(until, identity.bindingEnd);
}
type Span = (operation: string, status: number, ms: number, requestId?: string) => void;
const limit = 1024 * 1024;
function retryAfter(raw?: string) {
  return raw && /^[1-9]\d{0,9}$/u.test(raw) ? Number(raw) * 1000 : 0;
}
function problem(status: number, body: unknown, wait: number) {
  const { code, requestId } = body as { code: string; requestId: string };
  if (
    valid(requestId, /^req_[\w-]{1,92}$/u) &&
    (status === 409 ? ['conflict', 'too_late'].includes(code) : safeCodes[status] === code && !!code)
  )
    return new MailError(status, code, wait);
  return new MailError(status, 'unconfirmed', wait);
}
export function connect(profile: Profile, route: Route, ids: Identities, trace?: Span) {
  const url = new URL(route.origin);
  check(
    url.protocol === 'https:' &&
      url.origin === route.origin &&
      (route.ip || (url.hostname === '127.0.0.1' && route.scope.endsWith('/development')))
  );
  check(new Set(rights.map((r) => ids[r].token)).size === rights.length);
  let end = Math.min(...rights.map((r) => identityExpiry(ids[r])));
  async function call<T>(
    right: Right,
    path: string,
    validate: (value: T, location?: string) => T,
    body?: string,
    key?: string
  ): Promise<T> {
    const started = performance.now();
    let status = 0,
      requestId: string | undefined,
      wait = 0;
    const operation = path.startsWith('messages/') ? right : path.split('?')[0]!;
    try {
      check(Date.now() + 5000 < end);
      const identity = ids[right];
      return await new Promise<T>((resolve, reject) => {
        const fail = () => reject(new MailError(status, 'unconfirmed', wait));
        const req = request(
          new URL('/v1/' + path, url),
          {
            method: body || path.endsWith('/cancel') ? 'POST' : 'GET',
            agent: false,
            signal: AbortSignal.timeout(5000),
            family: 4,
            ...(route.ip ? { lookup: (_host, _options, cb) => cb(null, route.ip!, 4) } : {}),
            ca: identity.ca,
            cert: identity.cert,
            key: identity.key,
            minVersion: 'TLSv1.3',
            rejectUnauthorized: true,
            headers: {
              Authorization: 'Bearer ' + identity.token,
              'X-HodeConnect-Expected-Scope': route.scope,
              ...(body && key
                ? {
                    'Idempotency-Key': key,
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                  }
                : {}),
            },
          },
          (res) => {
            status = res.statusCode ?? 0;
            wait = retryAfter(res.headers['retry-after']);
            const id = res.headers['x-request-id'];
            if (valid(id, /^req_[\w-]{1,92}$/u)) requestId = id;
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('error', fail);
            res.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > limit) {
                res.destroy();
                fail();
              } else chunks.push(chunk);
            });
            res.on('end', () => {
              try {
                check(res.complete && /^application\/json(?:;|$)/iu.test(res.headers['content-type'] ?? ''));
                const data = parseStrictJson(
                  new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
                  limit,
                  20
                );
                if (status !== (body ? 202 : 200)) return reject(problem(status, data, wait));
                resolve(validate(data as T, res.headers.location));
              } catch {
                fail();
              }
            });
          }
        );
        req.on('error', (err: NodeJS.ErrnoException) => {
          if (/CERT|TLS|SSL|ISSUER|SELF_SIGNED/u.test(err.code ?? '')) reject(new MailError(0, 'trust'));
          else fail();
        });
        req.end(body);
      });
    } catch (e) {
      if (e instanceof MailError) throw e;
      throw new MailError();
    } finally {
      trace?.(operation, status, performance.now() - started, requestId);
    }
  }
  function byId(id: string, cancel: boolean) {
    check(idPattern.test(id));
    return call<Message>(
      cancel ? 'messages.cancel' : 'messages.read',
      'messages/' + id + (cancel ? '/cancel' : ''),
      (m) => {
        check(m.id === id && (!cancel || m.state === 'cancelled'));
        return message(m);
      }
    );
  }
  return {
    async discovery() {
      if (route.ip) {
        const results = await lookup(url.hostname, { all: true });
        check(results.length && results.every((r) => r.address === route.ip));
      }
      let perMinute = Infinity,
        perHour = Infinity;
      const expected = sender(route, profile);
      for (const right of rights) {
        const cap = await call<
          typeof expected & {
            scopes: string[];
            credentialExpiresAt: string;
            limitPerMinute: number;
            recipientLimitPerHour: number;
            templates: unknown[];
          }
        >(right, 'capabilities', (x) => {
          check(
            x.organization === expected.organization &&
              x.project === expected.project &&
              x.application === expected.application &&
              x.environment === expected.environment &&
              Array.isArray(x.scopes) &&
              x.scopes.length === 1 &&
              x.scopes[0] === right &&
              time(x.credentialExpiresAt) &&
              Date.parse(x.credentialExpiresAt) > Date.now() + 5000 &&
              positive(x.limitPerMinute) &&
              positive(x.recipientLimitPerHour) &&
              Array.isArray(x.templates)
          );
          return x;
        });
        end = Math.min(end, Date.parse(cap.credentialExpiresAt));
        perMinute = Math.min(perMinute, cap.limitPerMinute);
        perHour = Math.min(perHour, cap.recipientLimitPerHour);
      }
      if (route.mode === 'send')
        await call('messages.write', 'templates', (data) => {
          discover(route, profile, data);
          return data;
        });
      return { end, perMinute, perHour };
    },
    submit(key: string, body: string) {
      check(valid(key, /^[\w-]{16,96}$/u) && body && Buffer.byteLength(body) <= 32768);
      return call<Message>(
        'messages.write',
        'messages',
        (m, location) => {
          check(location === '/v1/messages/' + m.id);
          return message(m, true);
        },
        body,
        key
      );
    },
    status: (id: string) => byId(id, false),
    cancel: (id: string) => byId(id, true),
    events(after?: string) {
      check(after === undefined || valid(after, cursor));
      return call<Page>(
        'events.read',
        'events?limit=50' + (after ? '&after=' + encodeURIComponent(after) : ''),
        page
      );
    },
  } satisfies Client;
}
