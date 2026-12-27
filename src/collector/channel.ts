import { privateFile } from '../lib/private-file.ts';
import http from 'node:http';
import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import { isContractId } from '../domain/contracts.ts';
import { parseStrictJson } from '../lib/strict-json.ts';

export interface Identity {
  ca: string;
  cert: string;
  key: string;
}
const host = 'ingest.uptimefinch.com';
export function credentials(files: Identity) {
  return {
    ca: privateFile(files.ca, 131072, true),
    key: privateFile(files.key, 32768, true),
    cert: privateFile(files.cert, 131072, true),
  };
}

export class TransientDeliveryError extends Error {
  constructor(readonly retryMs = 500) {
    super('Temporary intake failure');
  }
}
export interface Channel {
  producer: string;
  submit(path: '/v1/checks' | '/v1/observations', body: object, until?: number): Promise<Record<string, unknown>>;
}
export function channel(files: Identity & { bearer: string }, producer: string): Channel {
  const peer = credentials(files);
  const bearer = privateFile(files.bearer, 256, true).toString('utf8').trim();
  if (!isContractId(producer) || !/^[\w-]{43,128}$/u.test(bearer)) throw new Error('Invalid machine credential');
  return {
    producer,
    submit: (path, body, until) =>
      new Promise((resolve, reject) => {
        const data = Buffer.from(JSON.stringify(body));
        if (data.length > 8192) return reject(new Error('Payload too large'));
        const req = https.request(
          {
            ...peer,
            host,
            servername: host,
            path,
            method: 'POST',
            agent: false,
            minVersion: 'TLSv1.3',
            rejectUnauthorized: true,
            signal: AbortSignal.timeout(5000),
            headers: {
              'content-length': data.length,
              'content-type': 'application/json',
              'x-uptimefinch-writer': producer,
              authorization: 'Bearer ' + bearer,
              ...('id' in body ? { 'idempotency-key': String(body.id) } : {}),
              ...(until ? { 'x-uf-certificate-until': String(until) } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            let n = 0;
            res.on('data', (chunk: Buffer) => {
              n += chunk.length;
              if (n > 2048) res.destroy(new Error('Invalid reply'));
              else chunks.push(chunk);
            });
            res.once('error', () => reject(new TransientDeliveryError()));
            res.once('end', () => {
              try {
                if (!res.complete || (res.statusCode ?? 503) >= 500) throw new TransientDeliveryError();
                if (res.statusCode === 429) {
                  const seconds = res.headers['retry-after'];
                  if (seconds && /^\d+$/u.test(seconds)) {
                    throw new TransientDeliveryError(Math.min(900000, Number(seconds) * 1000));
                  }
                  throw new TransientDeliveryError();
                }
                if (![200, 202].includes(res.statusCode ?? 0)) throw new Error('Intake unavailable');
                resolve(parseStrictJson(Buffer.concat(chunks).toString('utf8'), 2048, 4) as Record<string, unknown>);
              } catch (e) {
                reject(e);
              }
            });
          }
        );
        req.once('error', () => reject(new TransientDeliveryError()));
        req.end(data);
      }),
  };
}

// Private listener only. Derive identity from the authenticated peer on each
// connection. Construct a fresh allowlisted request for the writer socket.
export function gateway(files: Identity, socketPath: string) {
  const server = https.createServer(
    {
      ...credentials(files),
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.3',
      maxHeaderSize: 4096,
      requestTimeout: 10000,
      headersTimeout: 5000,
      handshakeTimeout: 5000,
    },
    (req, res) => {
      const fail = (status = 400) => {
        if (res.headersSent) return;
        res.writeHead(status, { 'cache-control': 'no-store', connection: 'close' });
        res.end();
      };
      const peer = req.socket as TLSSocket;
      const h = req.headers;
      const length = Number(h['content-length']);
      const path = req.url === '/v1/checks' ? '/v1/checks' : '/v1/observations';
      if (
        !peer.authorized ||
        req.method !== 'POST' ||
        h.host !== host ||
        req.url !== path ||
        ['origin', 'cookie', 'sec-fetch-site', 'transfer-encoding', 'content-encoding', 'x-uf-client'].some(
          (k) => k in h
        ) ||
        h['content-type'] !== 'application/json' ||
        !Number.isInteger(length) ||
        length < 2 ||
        length > 8192 ||
        !isContractId(h['x-uptimefinch-writer'])
      )
        return fail();
      const certificate = peer.getPeerCertificate()?.fingerprint256?.replaceAll(':', '').toLowerCase();
      if (!certificate || !/^[a-f0-9]{64}$/u.test(certificate)) return fail(403);
      const headers: Record<string, string> = { host, 'x-uf-client': certificate };
      for (const key of [
        'content-length',
        'content-type',
        'authorization',
        'idempotency-key',
        'x-uptimefinch-writer',
        'x-uf-certificate-until',
      ]) {
        const value = h[key];
        if (typeof value === 'string') headers[key] = value;
      }
      const writer = http.request(
        { socketPath, method: 'POST', path, headers, agent: false, signal: AbortSignal.timeout(6000) },
        (reply) => {
          res.writeHead(reply.statusCode ?? 503, {
            'cache-control': 'no-store',
            'content-type': 'application/json',
            ...(reply.headers['retry-after'] ? { 'retry-after': reply.headers['retry-after'] } : {}),
          });
          reply.on('error', () => res.destroy());
          reply.pipe(res);
        }
      );
      writer.once('error', () => fail(503));
      req.once('error', () => writer.destroy());
      req.pipe(writer);
    }
  );
  server.maxConnections = 128;
  server.maxRequestsPerSocket = 1;
  return server;
}
