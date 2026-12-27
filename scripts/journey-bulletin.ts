import { referenceStyles } from '../src/web/styles.ts';
import { createAdaptorServer } from '@hono/node-server';
import { existsSync, lstatSync, readFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { atomicFile, fsyncDirectory } from '../src/lib/atomic-file.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';

function readCustody(file: string): { token: string; version: number } {
  const stat = lstatSync(file);
  if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.size > 4096)
    throw new Error('Custody requires a regular file with mode 0600');
  const row = JSON.parse(readFileSync(file, 'utf8'));
  if (!Number.isSafeInteger(row.version) || row.version < 1 || typeof row.token !== 'string' || !row.token)
    throw new Error('Invalid bulletin custody record');
  return row;
}

const privateJourney = import.meta.privateJourney === true;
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
        ['/', '/reference.css'].includes(url.pathname) &&
        url.port === '8900' &&
        url.hostname.endsWith('-bulletin.localhost')
      ) {
        const response = reader.read(url.hostname);
        if (response) return url.pathname === '/reference.css' ? referenceStyles() : response;
      }
      return new Response(null, { status: 404 });
    },
  });
  if (privateJourney) {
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
  const reader = new URL('http://localhost:8899/');
  reader.hostname = 'env-' + id + '.localhost';
  const service = new BulletinPublisher(dir, Date.now);
  try {
    if (action === 'enroll')
      service.provision(hostname, publisher, 'UptimeFinch · ' + id, reader.href, (token) =>
        atomicFile(file, JSON.stringify({ token, version: 1 }))
      );
    else {
      const current = readCustody(file);
      const pending = file + '.next';
      let recovered = false;
      if (existsSync(pending)) {
        const staged = readCustody(pending);
        if (staged.version !== current.version + 1) throw new Error('Review the staged custody version');
        recovered = service.recoverReplacement({
          hostname, publisher, oldToken: current.token, nextToken: staged.token, version: staged.version,
        });
      }
      if (!recovered) service.publish(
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
        (replacement) => atomicFile(pending, JSON.stringify(replacement))
      );
      renameSync(pending, file);
      fsyncDirectory(join(dir, 'custody'));
    }
    console.log('Check the local bulletin at ' + hostname + ' on port 8900.');
  } finally {
    service.close();
  }
}
