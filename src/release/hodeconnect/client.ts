import { request } from 'node:https';
import { promises as dns } from 'node:dns';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync, type Stats } from 'node:fs';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check } from '../core.ts';
import {
  discover, endpoint, retentionDays as supportedRetention,
  type Capabilities, type Profile, type Route,
} from './catalog.ts';

export const rights = ['messages.write', 'events.read', 'messages.read', 'messages.cancel'] as const;
export type Right = (typeof rights)[number];
export interface Identity {
  token: string;
  ca: Buffer;
  cert: Buffer;
  key: Buffer;
  bindingEnd: number;
}
type TrustFault =
  | 'missing' | 'mode' | 'symlink' | 'file' | 'invalid' | 'expired'
  | 'tls' | 'dns' | 'capabilities' | 'retry_after';
export type Identities = Partial<Record<Right, Identity>> & { faults?: Partial<Record<Right, TrustFault>> };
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
export interface Delivery {
  id: string;
  state: string;
  cancellationRequested: boolean;
  providerAcceptedAt?: string;
  deliveredAt?: string;
}
export interface Limits {
  classifications?: NonNullable<Capabilities['classifications']>;
  oneClickOrigins?: string[];
  end: number;
  perMinute: number;
  perHour: number;
  retentionDays: number;
  quota: { revision: number; mode: string };
}
export interface Selection {
  mode: 'direct';
  senderProfile: string;
  resolvedLocale: string;
  policyRevision: number;
}
export interface Receipt {
  id: string;
  acceptedAt: string;
  expiresAt: string;
  selection: Selection;
  recipients: [{ role: 'to'; index: 0; messageId: string; state: 'queued' | 'suppressed'; revision: 1 }];
}
export type Blocked = { cancelled: true };
export type Cancellation = Blocked | { id: string; recipientCount: 1; results: [Message] };
type Expected = string | { purpose: Profile; locale: string; expires: number };
export interface Client {
  discovery: (part?: 'read' | 'write' | 'all' | 'status' | 'events' | 'cancel') => Promise<Limits>;
  validate: (body: string) => Promise<{ valid: true; selection: Selection; recipientCount: 1 }>;
  lookup: (key: string, body: Expected) => Promise<Receipt | Blocked>;
  cancelSubmission: (key: string) => Promise<Cancellation>;
  submit: (key: string, body: string) => Promise<Receipt>;
  status: (id: string) => Promise<Message>;
  delivery: (id: string) => Promise<Delivery>;
  cancel: (id: string) => Promise<Message>;
  events: (after?: string) => Promise<Page>;
}
export class MailError extends Error {
  constructor(
    readonly status = 0,
    readonly code = 'unconfirmed',
    readonly retry = 0,
    readonly detail?: TrustFault
  ) {
    super('HodeConnect ' + code);
  }
}
// Cancellation or replay can supersede a row while its request is in flight.
// A withdrawn grant or server-wide pause still applies to the session.
export function sessionFailure(error: unknown): error is MailError {
  return error instanceof MailError &&
    (error.status === 401 || error.status === 403 || error.status === 429 || error.code === 'trust' || error.retry > 0);
}
function trust(detail: TrustFault, status = 0) {
  return new MailError(status, 'trust', 0, detail);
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
const messageState = /^(scheduled|queued|dispatching|retry_wait|unknown|submitted|delayed|delivered|bounced|complained|suppressed|failed|expired|cancelled)$/u;
function evidenceTime(value: string) {
  if (time(value)) return true;
  return valid(value, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function deliveryProof(id: string, value: Delivery) {
  check(value.id === id && valid(value.state, messageState) && typeof value.cancellationRequested === 'boolean');
  check(value.state !== 'cancelled' || value.cancellationRequested);
  check(Object.keys(value).every((k) =>
    ['id', 'state', 'cancellationRequested', 'providerAcceptedAt', 'deliveredAt'].includes(k)));
  if (value.providerAcceptedAt !== undefined) check(evidenceTime(value.providerAcceptedAt));
  if (value.deliveredAt !== undefined) check(evidenceTime(value.deliveredAt));
  return value;
}
function message(m: Message) {
  check(
    valid(m.id, idPattern) &&
      positive(m.revision) &&
      valid(m.state, messageState) &&
      [m.acceptedAt, m.updatedAt, m.expiresAt].every(time) &&
      m.updatedAt >= m.acceptedAt &&
      m.expiresAt > m.acceptedAt &&
      (m.reference === undefined || valid(m.reference, /^[\w-]{1,96}$/u))
  );
  check(
    Object.keys(m).every((k) =>
      ['id', 'revision', 'state', 'acceptedAt', 'updatedAt', 'expiresAt', 'reference'].includes(k)
    )
  );
  return m;
}
function checkSelection(selection: Selection, body: Expected) {
  const original = typeof body === 'string' ? JSON.parse(body) : undefined;
  check(
    selection.mode === 'direct' &&
      selection.senderProfile === (typeof body === 'string' ? original.sender.profile : body.purpose) &&
      selection.resolvedLocale === (typeof body === 'string' ? original.content.locale : body.locale) &&
      positive(selection.policyRevision) &&
      Object.keys(selection).length === 4
  );
}
const submission = /^sub_[\w-]{24}$/u;
export function receipt(r: Receipt, body: Expected) {
  check(
    valid(r.id, submission) &&
      time(r.acceptedAt) &&
      time(r.expiresAt) &&
      r.expiresAt === (typeof body === 'string' ? JSON.parse(body).expiresAt : utc(body.expires)) &&
      r.acceptedAt < r.expiresAt &&
      Array.isArray(r.recipients) &&
      r.recipients.length === 1 &&
      Object.keys(r).length === 5
  );
  checkSelection(r.selection, body);
  const item = r.recipients[0];
  check(
    item.role === 'to' &&
      item.index === 0 &&
      valid(item.messageId, idPattern) &&
      ['queued', 'suppressed'].includes(item.state) &&
      item.revision === 1 &&
      Object.keys(item).length === 5
  );
  return r;
}
function barrier(x: Blocked | Receipt | Cancellation): x is Blocked {
  if (!('cancelled' in x)) return false;
  check(x.cancelled === true && Object.keys(x).length === 1);
  return true;
}
function page(data: Page) {
  check(Object.keys(data).length === 2 && Array.isArray(data.items) && data.items.length <= 50 && valid(data.nextCursor, cursor));
  for (const event of data.items) {
    check(
      valid(event.eventId, /^evt_[\w-]{16,64}$/u) &&
        time(event.recordedAt) &&
        valid(event.kind, /^(admission|dispatch|feedback|cancellation|expiry|policy|reconciliation)$/u)
    );
    check(Object.keys(event).length === 4);
    message(event.message);
  }
  return data;
}
const readOnly = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
function owned(stat: Stats) {
  return stat.uid === process.getuid?.() || stat.uid === 0;
}
// LoadCredential may give the service a named ACL. The group bits then show
// the ACL mask. Trust this layout only on the writer's root-managed directory.
function writerAcl(dir: string, parent: Stats) {
  return (
    process.platform === 'linux' &&
    dir === '/run/credentials/uf-writer.service' &&
    dir === process.env.CREDENTIALS_DIRECTORY &&
    parent.uid === 0 && parent.gid === 0 &&
    (parent.mode & 0o7777) === 0o550 &&
    (process.getuid?.() ?? 0) !== 0 &&
    (process.getgid?.() ?? 0) !== 0 &&
    process.getgroups?.().includes(0) === false
  );
}
function fileError(error: unknown) {
  if (error instanceof MailError) return error;
  switch ((error as NodeJS.ErrnoException)?.code) {
    case 'ENOENT':
      return trust('missing');
    case 'EACCES':
    case 'EPERM':
      return trust('mode');
    case 'ELOOP':
      return trust('symlink');
    default:
      return trust('file');
  }
}
function identityFiles(prefix: string, acl: boolean): Identity {
  const file = (suffix: string) => {
    const fd = openSync(prefix + '-' + suffix, readOnly);
    try {
      const stat = fstatSync(fd);
      const mode = stat.mode & 0o7777;
      const permitted = acl ? stat.uid === 0 && stat.gid === 0 && mode === 0o440
        : owned(stat) && (mode === 0o400 || mode === 0o600);
      if (!permitted) throw trust('mode');
      if (!stat.isFile() || stat.size <= 0 || stat.size > (suffix === 'token' ? 256 : 65536)) throw trust('file');
      return readFileSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  const token = file('token').toString('utf8');
  const expires = file('expires').toString('utf8').trim();
  if (!time(expires)) throw trust('invalid');
  return {
    token,
    ca: file('ca.pem'),
    cert: file('client.pem'),
    key: file('client-key.pem'),
    bindingEnd: Date.parse(expires),
  };
}
export function loadIdentities(profile: Profile, dir = process.env.CREDENTIALS_DIRECTORY) {
  if (!dir?.startsWith('/')) throw trust('missing');
  try {
    if (realpathSync.native(dir) !== dir) throw trust('symlink');
    const fd = openSync(dir, readOnly | constants.O_DIRECTORY);
    try {
      const parent = fstatSync(fd);
      const acl = writerAcl(dir, parent);
      if (!acl && (!owned(parent) || ![0o500, 0o700].includes(parent.mode & 0o7777))) throw trust('mode');
      // Pin the directory on the systemd host. Check the full path again before returning any identity.
      const base = process.platform === 'linux' ? '/proc/self/fd/' + fd : dir;
      const ids: Identities = {};
      for (const r of rights) {
        try {
          ids[r] = identityFiles(base + '/hc-' + profile + '-' + r, acl);
        } catch (error) {
          // One unavailable grant must not disable independent status or cancellation rights.
          ids.faults ??= {};
          ids.faults[r] = fileError(error).detail;
        }
      }
      const current = lstatSync(dir);
      if (realpathSync.native(dir) !== dir || parent.dev !== current.dev || parent.ino !== current.ino)
        throw trust('symlink');
      return ids;
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    throw fileError(error);
  }
}
function identityExpiry(identity: Identity) {
  const cert = new X509Certificate(identity.cert);
  const until = Date.parse(cert.validTo),
    start = Date.parse(cert.validFrom);
  check(
    valid(identity.token, /^[\w-]{43}$/u) &&
      identity.ca.length &&
      cert.checkPrivateKey(createPrivateKey(identity.key)) &&
      until - start <= 86400000 &&
      Number.isFinite(identity.bindingEnd)
  );
  if (start > Date.now() || Math.min(identity.bindingEnd, until) <= Date.now() + 5000) throw trust('expired');
  return Math.min(until, identity.bindingEnd);
}
type Span = (operation: string, status: number, ms: number, requestId?: string) => void;
const limit = 1024 * 1024;
const maxRetrySeconds = supportedRetention * 86400;
function problem(status: number, body: unknown, wait: number, id?: string) {
  const { code, requestId } = body as { code: string; requestId: string };
  if (
    valid(requestId, /^req_[\w-]{1,92}$/u) &&
    id === requestId &&
    ((safeCodes[status] === code && !!code) ||
      (status === 409 && ['conflict', 'too_late', 'cancelled', 'contract_changed'].includes(code)) ||
      (status === 429 && code === 'quota_exceeded') ||
      (status === 422 &&
        [
          'quota_request_too_large',
          'sender_unavailable',
          'template_unavailable',
          'locale_unavailable',
          'invalid_asset',
          'asset_unavailable',
        ].includes(code)))
  )
    return new MailError(status, code, wait);
  return new MailError(status, 'unconfirmed', wait);
}
function operationName(path: string, right: Right) {
  if (path.endsWith('/delivery')) return 'delivery';
  return path.startsWith('messages/msg_') ? right : path.split('?')[0]!.replace('/', '_');
}
export function connect(profile: Profile, route: Route, ids: Identities, trace?: Span) {
  const url = endpoint(route, route.scope.endsWith('/development'));
  const ip = route.ip;
  const expiry = new Map<Right, number>();
  async function call<T>(
    right: Right,
    path: string,
    validate: (value: T) => T,
    body?: string,
    key?: string
  ): Promise<T> {
    const started = performance.now();
    let status = 0,
      requestId: string | undefined,
      wait = 0;
    const operation = path.endsWith('/delivery') ? 'delivery' : operationName(path, right);
    try {
      const identity = ids[right];
      if (!identity) throw trust(ids.faults?.[right] ?? 'missing');
      if (path !== 'capabilities' && Date.now() + 5000 >= (expiry.get(right) ?? 0)) throw trust('expired');
      return await new Promise<T>((resolve, reject) => {
        const fail = () => reject(new MailError(status, 'unconfirmed', wait));
        const req = request(
          new URL('/v2/' + path, url),
          {
            method: body || path.endsWith('/cancel') ? 'POST' : 'GET',
            agent: false,
            signal: AbortSignal.timeout(5000),
            family: 4,
            ...(ip ? { lookup: (_host, _options, cb) => cb(null, ip, 4) } : {}),
            ca: identity.ca,
            cert: identity.cert,
            key: identity.key,
            minVersion: 'TLSv1.3',
            rejectUnauthorized: true,
            headers: {
              Authorization: 'Bearer ' + identity.token,
              'X-HodeConnect-Expected-Scope': route.scope,
              ...(key ? { 'Idempotency-Key': key } : {}),
              ...(body
                ? {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                  }
                : {}),
            },
          },
          (res) => {
            status = res.statusCode ?? 0;
            const retry = res.headers['retry-after'];
            if (status >= 400 && retry && /^\d+$/u.test(retry)) {
              // Retry-After is a minimum. A delay beyond receipt retention requires operator review.
              if (Number(retry) > maxRetrySeconds) {
                res.destroy();
                return reject(trust('retry_after', status));
              }
              wait = Number(retry) * 1000;
            }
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
                if (status !== (path === 'messages' ? 202 : 200))
                  return reject(problem(status, data, wait, requestId));
                check(requestId);
                resolve(validate(data as T));
              } catch (error) {
                if (error instanceof MailError) reject(error);
                else fail();
              }
            });
          }
        );
        req.on('error', (err: NodeJS.ErrnoException) => {
          if (/CERT|TLS|SSL|ISSUER|SELF_SIGNED/u.test(err.code ?? '')) reject(trust('tls'));
          else fail();
        });
        req.end(body);
      });
    } catch (e) {
      if (e instanceof MailError) {
        if (e.code === 'trust') expiry.delete(right);
        throw e;
      }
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
  async function checkPrivateAddress() {
    const results = await Promise.race([
      dns.lookup(url.hostname, { all: true }).catch(() => { throw new MailError(); }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new MailError()), 5000).unref();
      }),
    ]);
    if (!results.length || !results.every((r) => r.family === 4 && r.address === ip)) {
      expiry.clear();
      throw trust('dns');
    }
  }
  async function discoverRight(right: Right) {
    const identity = ids[right];
    expiry.delete(right);
    if (!identity) throw trust(ids.faults?.[right] ?? 'missing');
    let until: number;
    try {
      check(rights.every((r) => r === right || ids[r]?.token !== identity.token));
      until = identityExpiry(identity);
    } catch (error) {
      throw error instanceof MailError ? error : trust('invalid');
    }
    const cap = await call<Capabilities>(right, 'capabilities', (cap) => {
      try {
        discover(route, profile, right, cap);
        // M4f returns the configured grant expiry verbatim, including ISO fractions.
        check(time(cap.credentialExpiresAt.replace(/\.\d+Z$/u, 'Z')) && Number.isFinite(Date.parse(cap.credentialExpiresAt)));
      } catch {
        throw trust('capabilities', 200);
      }
      if (Date.parse(cap.credentialExpiresAt) <= Date.now() + 5000) throw trust('expired', 200);
      return cap;
    });
    expiry.set(right, Math.min(until, Date.parse(cap.credentialExpiresAt)));
    return cap;
  }
  return {
    async discovery(part: 'read' | 'write' | 'all' | 'status' | 'events' | 'cancel' = 'all') {
      if (ip) await checkPrivateAddress();
      let writer: Capabilities | undefined;
      let end = Infinity,
        retentionDays = Infinity,
        quota: Capabilities['quota'] | undefined;
      for (const right of rights) {
        const selected = {
          write: 'messages.write',
          events: 'events.read',
          cancel: 'messages.cancel',
          status: 'messages.read',
        };
        if (part === 'read' ? !right.endsWith('.read') : part !== 'all' && selected[part] !== right) continue;
        const cap = await discoverRight(right);
        end = Math.min(end, expiry.get(right)!);
        retentionDays = Math.min(retentionDays, cap.retentionDays);
        if (right === 'messages.write') writer = cap;
        if (!quota || cap.quota.revision >= quota.revision) quota = cap.quota;
      }
      check(quota);
      return {
        end, perMinute: route.perMinute, perHour: route.perHour, retentionDays, quota,
        ...(writer?.classifications && { classifications: writer.classifications }),
        ...(writer?.oneClickOrigins && { oneClickOrigins: writer.oneClickOrigins }),
      };
    },
    validate(body: string) {
      check(body && Buffer.byteLength(body) <= 32768);
      return call<{ valid: true; recipientCount: 1; selection: Selection }>(
        'messages.write',
        'messages/validate',
        (x) => {
          check(Object.keys(x).length === 3 && x.valid === true && x.recipientCount === 1);
          checkSelection(x.selection, body);
          check(x.selection.policyRevision === route.policyRevision);
          return x;
        },
        body
      );
    },
    submit(key: string, body: string) {
      check(valid(key, /^[\w-]{16,96}$/u) && body && Buffer.byteLength(body) <= 32768);
      return call<Receipt>('messages.write', 'messages', (m) => receipt(m, body), body, key);
    },
    lookup(key: string, body: Expected) {
      check(valid(key, /^[\w-]{16,96}$/u));
      return call<Receipt | Blocked>(
        'messages.read',
        'submissions/lookup',
        (x) => (barrier(x) ? x : receipt(x, body)),
        JSON.stringify({ key })
      );
    },
    cancelSubmission(key: string) {
      check(valid(key, /^[\w-]{16,96}$/u));
      return call<Cancellation>(
        'messages.cancel',
        'submissions/cancel',
        (x) => {
          if (barrier(x)) return x;
          check(Object.keys(x).length === 3);
          check(
            valid(x.id, submission) && x.recipientCount === 1 && Array.isArray(x.results) && x.results.length === 1
          );
          return { id: x.id, recipientCount: 1, results: [message(x.results[0])] };
        },
        JSON.stringify({ key })
      );
    },
    status: (id: string) => byId(id, false),
    delivery(id: string) {
      check(valid(id, idPattern));
      return call<Delivery>('messages.read', 'messages/' + id + '/delivery', (data) => deliveryProof(id, data));
    },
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
