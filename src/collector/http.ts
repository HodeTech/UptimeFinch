import dns from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { TLSSocket } from 'node:tls';
import { canonicalizeHostname } from '../domain/domains.ts';
import { PROBE_MAX_DURATION_MS } from '../domain/m1/slot.ts';
import { classify, type Sample } from './sample.ts';
import type { TargetPolicy } from '../release/monitoring/types.ts';

const reserved = new BlockList();
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
]) {
  const [address, bits] = range.split('/');
  reserved.addSubnet(address!, Number(bits));
}
export function approvedEndpoint(target: TargetPolicy, address: string) {
  if (target.source.kind !== 'probe' || !isIPv4(address) || reserved.check(address))
    throw new Error('Expected an approved public IPv4 address');
  const u = new URL(target.source.url);
  if (
    u.href !== target.source.url ||
    u.port ||
    u.username ||
    u.password ||
    !/^\/[A-Za-z0-9_./-]{0,239}$/u.test(u.pathname) ||
    /[?#]/u.test(u.href) ||
    canonicalizeHostname(u.hostname) !== u.hostname ||
    /(^|\.)(uptimefinch\.com|local|localhost|internal|home|lan|localdomain)$/u.test(u.hostname) ||
    !(u.protocol === 'https:' || (u.protocol === 'http:' && target.allowHttp === true))
  )
    throw new Error('Invalid monitoring endpoint');
  return u;
}

// Connect only to the operator pin returned by this lookup. Never forward
// machine credentials, follow a redirect or retain the response payload.
export function healthCheck(target: TargetPolicy, address: string, clock = Date.now) {
  const u = approvedEndpoint(target, address);
  const started = performance.now();
  const secure = u.protocol === 'https:';
  return new Promise<{ result: ReturnType<typeof classify>; durationMs: number; until?: number }>((resolve) => {
    let negotiating = false;
    let closed = false;
    let until: number | undefined;
    let request: ReturnType<typeof http.request> | undefined;
    function finish(result: ReturnType<typeof classify>) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      request?.destroy();
      const elapsed = Math.round(performance.now() - started);
      if (elapsed > PROBE_MAX_DURATION_MS || result === 'timeout')
        return resolve({ result: 'timeout', durationMs: PROBE_MAX_DURATION_MS });
      resolve({ result, durationMs: elapsed, until });
    }
    const timer = setTimeout(() => finish('timeout'), PROBE_MAX_DURATION_MS);
    void dns
      .resolve4(u.hostname)
      .then((ips) => {
        if (closed) return;
        if (!ips.includes(address)) return finish('runner');
        if (target.expires <= clock()) return finish('runner');
        request = (secure ? https.request : http.request)(
          {
            hostname: address,
            port: secure ? 443 : 80,
            path: u.pathname,
            servername: u.hostname,
            agent: false,
            rejectUnauthorized: true,
            maxHeaderSize: 8192,
            headers: { Host: u.hostname, Accept: 'application/json, text/plain', 'Accept-Encoding': 'identity' },
          },
          (res) => {
            res.once('error', () => finish('response'));
            if (res.statusCode !== 200) return finish('response');
            const parts: Buffer[] = [];
            let bytes = 0;
            res.on('data', (chunk: Buffer) => {
              bytes += chunk.length;
              if (bytes >= 1024) return finish('response');
              parts.push(chunk);
            });
            res.once('end', () => {
              const sample: Sample = { status: 200, body: Buffer.concat(parts).toString('utf8'), durationMs: 0 };
              finish(res.complete ? classify(sample, target.marker) : 'response');
            });
          }
        );
        request.once('socket', (socket) => {
          if (socket instanceof TLSSocket) {
            socket.once('connect', () => {
              negotiating = true;
            });
            socket.once('secureConnect', () => {
              negotiating = false;
              until = Date.parse(socket.getPeerCertificate().valid_to);
              if (!socket.authorized || !Number.isSafeInteger(until) || until <= clock()) finish('tls');
            });
          }
        });
        request.once('error', (error: NodeJS.ErrnoException) => {
          const code = error.code ?? '';
          finish(
            secure && (negotiating || /TLS|CERT|SSL|ISSUER|SELF_SIGNED|VERIFY|EPROTO/u.test(code))
              ? 'tls'
              : 'connect'
          );
        });
        request.end();
      })
      .catch(() => finish('dns'));
  });
}
