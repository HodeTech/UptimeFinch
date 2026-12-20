import { createAdaptorServer } from '@hono/node-server';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { atomicFile } from '../src/lib/atomic-file.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';

declare const PRIVATE_JOURNEY: boolean;
process.umask(0o077);
const dir = resolve('data/journey/customer/bulletin');
const [action, id, ...rest] = process.argv.slice(2);
if (!action) {
  const reader = new BulletinReader(join(dir, 'public'), Date.now);
  const server = createAdaptorServer({
    fetch(req) {
      const url = new URL(req.url);
      if (
        req.method === 'GET' &&
        url.pathname === '/' &&
        url.port === '8900' &&
        url.hostname.endsWith('-bulletin.localhost')
      ) {
        const response = reader.read(url.hostname);
        if (response) return response;
      }
      return new Response(null, { status: 404 });
    },
  });
  if (typeof PRIVATE_JOURNEY !== 'undefined' && PRIVATE_JOURNEY) {
    server.listen('/run/uptimefinch-journey-bulletin/bulletin.sock');
  } else {
    server.listen(8900, '127.0.0.1');
    console.log('Independent fixture bulletin reader on loopback port 8900.');
  }
  process.once('SIGTERM', () => server.close());
} else {
  if (!id || !/^f-[a-f0-9]{32}$/u.test(id) || rest.length || !['enroll', 'withdraw'].includes(action))
    throw new Error('Specify enroll or withdraw and the fixture application id');
  const publisher = 'fixture-custodian';
  const hostname = 'env-' + id + '-bulletin.localhost';
  const file = join(dir, 'custody', id + '.json');
  const service = new BulletinPublisher(dir, Date.now);
  try {
    if (action === 'enroll')
      service.provision(hostname, publisher, 'UptimeFinch · ' + id, 'http://env-' + id + '.localhost:8899/', (token) =>
        atomicFile(file, JSON.stringify({ token, version: 1 }))
      );
    else {
      const current = JSON.parse(readFileSync(file, 'utf8'));
      service.publish(
        {
          hostname,
          publisher,
          token: current.token,
          expected: current.version,
          lang: 'tr',
          nextCheck: Math.floor(Date.now() / 1000) * 1000 + 86400000,
          text: 'Bu test sayfası kapatıldı. This test page has been withdrawn.',
          withdraw: true,
        },
        (replacement) => atomicFile(file + '.next', JSON.stringify(replacement))
      );
    }
    console.log('Check http://' + hostname + ':8900/');
  } finally {
    service.close();
  }
}
