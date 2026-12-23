import { createServer } from 'node:http';
import { chmodSync, lstatSync, readFileSync } from 'node:fs';
import { apply, authority, initialize, inspect, render } from '../src/continuity/bulletin.ts';

function bytes(file: string) {
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 8192) throw new Error('Invalid input');
  return readFileSync(file);
}
function text(file: string) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes(file));
}
try {
  const [action, config, file, extra, publisher, reviewer, ...rest] = process.argv.slice(2);
  if (!config || !file || rest.length || process.argv.slice(2).some((arg) => arg.length === 0)) throw new Error();
  const policy = authority(text(config), config + '.witness');
  if (action === 'init' && !extra) initialize(file, policy);
  else if (action === 'rebuild' && !extra) initialize(file, policy, true);
  else if (action === 'inspect' && !extra) console.log(JSON.stringify(inspect(policy, text(file)), null, 2));
  else if ((action === 'apply' || action === 'replay') && extra && publisher && reviewer) {
    console.log(
      JSON.stringify(
        apply(
          file,
          policy,
          { raw: text(extra), publisher: bytes(publisher), reviewer: bytes(reviewer) },
          Date.now,
          action === 'replay'
        )
      )
    );
  } else if (action === 'serve' && extra?.startsWith('/') && !publisher) {
    // Private socket behind the independently controlled HTTPS origin. No publication endpoint.
    const server = createServer((req, res) => {
      const result =
        req.method === 'GET' || req.method === 'HEAD'
          ? render(policy, file, req.headers.host ?? '', req.url ?? '')
          : { status: 405, body: '' };
      res.writeHead(result.status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      });
      res.end(result.body);
    });
    server.requestTimeout = 5000;
    server.maxConnections = 64;
    server.listen(extra, () => chmodSync(extra, 0o660));
    process.on('SIGTERM', () => server.close());
  } else throw new Error();
} catch {
  console.error('Emergency operation refused. Check authority, origin, revision, expiry and both approvals.');
  process.exitCode = 1;
}
