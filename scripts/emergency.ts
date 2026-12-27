import { createServer } from 'node:http';
import { chmodSync, openSync, closeSync, fstatSync, constants, readFileSync } from 'node:fs';
import { apply, authority, initialize, inspect, render } from '../src/continuity/bulletin.ts';

function bytes(file: string) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 8192 || info.nlink !== 1 || info.mode & 0o077)
      throw new Error('Invalid input');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
function text(file: string) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes(file));
}
try {
  const [action, config, file, extra, publisher, reviewer, ...rest] = process.argv.slice(2);
  if (!config || !file || rest.length || process.argv.slice(2).some((arg) => arg.length === 0)) throw new Error('Invalid argument count or empty input');
  const policy = authority(text(config), config + '.witness');
  if (action === 'init' && !extra) initialize(file, policy);
  else if (action === 'rebuild' && !extra) initialize(file, policy, true);
  else if (action === 'inspect' && !extra) console.log(JSON.stringify(inspect(policy, text(file)), null, 2));
  else if ((action === 'apply' || action === 'replay') && extra && publisher && reviewer) {
    const result = apply(
      file,
      policy,
      { raw: text(extra), publisher: bytes(publisher), reviewer: bytes(reviewer) },
      Date.now,
      action === 'replay'
    );
    console.log(JSON.stringify(result));
    if (!result.caughtUp) process.exitCode = 2;
  } else if (action === 'serve' && extra?.startsWith('/') && !publisher) {
    // Private socket behind the independently controlled HTTPS origin. No publication endpoint.
    const server = createServer((req, res) => {
      const result =
        req.method === 'GET' || req.method === 'HEAD'
          ? render(policy, file, req.headers.host ?? '', req.url ?? '')
          : { status: 405, body: '' };
      res.writeHead(result.status, {
        'Content-Type': req.url === '/bulletin.css' && result.status === 200 ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      });
      res.end(result.body);
    });
    server.requestTimeout = 5000;
    server.maxConnections = 64;
    process.umask(0o177);
    server.headersTimeout = 5000;
    const stop = () => {
      server.close();
      server.closeAllConnections();
    };
    const failed = () => {
      console.error('Emergency socket unavailable');
      process.exitCode = 1;
      stop();
    };
    server.on('error', failed);
    server.listen(extra, () => {
      try {
        chmodSync(extra, 0o660);
      } catch {
        failed();
      }
    });
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  } else throw new Error('Unexpected bulletin command');
} catch {
  console.error('Emergency operation refused. Check authority, origin, revision, expiry and both approvals.');
  process.exitCode = 1;
}
