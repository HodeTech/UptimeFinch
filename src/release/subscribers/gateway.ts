import { request } from 'node:http';
import { parseStrictJson } from '../../lib/strict-json.ts';
import type { Sender } from './schema.ts';
import type { Transport } from './worker.ts';
import type { Result } from './ledger.ts';

// Dedicated local gateway. No customer delivery adapter or account API key is available here.
export function gateway(sender: Sender, socketPath = '/run/uf-subscriber/gateway.sock', timeout = 10000): Transport {
  return (mail) =>
    new Promise((resolve) => {
      const unknown = () => resolve({ result: 'unknown' });
      const req = request(
        {
          socketPath,
          method: 'POST',
          path: '/v1/email',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + sender.key,
            'Idempotency-Key': mail.intent,
          },
          signal: AbortSignal.timeout(timeout),
        },
        (res) => {
          let value = '';
          res.on('error', unknown);
          res.on('data', (chunk) => {
            value += chunk;
            if (Buffer.byteLength(value) > 2048) {
              unknown();
              res.destroy();
            }
          });
          res.on('close', () => {
            if (!res.complete) unknown();
          });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) return unknown();
              const answer = parseStrictJson(value, 2048, 2) as Result;
              const n = Object.keys(answer).length;
              if (
                answer.result === 'accepted' &&
                n === 3 &&
                typeof answer.message === 'string' &&
                /^[a-zA-Z0-9_-]{1,128}$/u.test(answer.message) &&
                Number.isSafeInteger(answer.at) &&
                answer.at > 0
              )
                return resolve(answer);
              if (answer.result === 'refused' && n === 1) return resolve(answer);
              if (
                answer.result === 'temporary' &&
                ((answer.retryAfter === undefined && n === 1) ||
                  (n === 2 &&
                    Number.isSafeInteger(answer.retryAfter) &&
                    answer.retryAfter !== undefined &&
                    answer.retryAfter >= 0 &&
                    answer.retryAfter <= 86400000))
              )
                return resolve(answer);
            } catch {
              /* Ambiguous handoff is never retried. */
            }
            unknown();
          });
        }
      );
      req.on('error', unknown);
      req.end(JSON.stringify({ account: sender.account, region: sender.region, ...mail }));
    });
}
