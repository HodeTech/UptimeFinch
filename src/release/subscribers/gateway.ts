import { request } from 'node:http';
import { parseStrictJson } from '../../lib/strict-json.ts';
import type { Sender } from './schema.ts';
import type { Transport } from './worker.ts';
import type { Result } from './ledger.ts';

// Dedicated local gateway. No customer delivery adapter or account API key is available here.
export function gateway(sender: Sender): Transport {
  return (mail) =>
    new Promise((resolve) => {
      const unknown = () => resolve({ result: 'unknown' });
      const req = request(
        {
          socketPath: '/run/uf-subscriber/gateway.sock',
          method: 'POST',
          path: '/v1/email',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + sender.key,
            'Idempotency-Key': mail.intent,
          },
          signal: AbortSignal.timeout(10000),
        },
        (res) => {
          let value = '';
          res.on('error', unknown);
          res.on('data', (chunk) => {
            value += chunk;
            if (value.length > 2048) res.destroy();
          });
          res.on('close', () => {
            if (!res.complete) unknown();
          });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) return unknown();
              const answer = parseStrictJson(value, 2048, 2) as Result;
              if (answer.result === 'refused' || answer.result === 'accepted') return resolve(answer);
              if (
                answer.result === 'temporary' &&
                (answer.retryAfter === undefined || (Number.isSafeInteger(answer.retryAfter) && answer.retryAfter >= 0))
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
