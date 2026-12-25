import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProbeOutbox } from '../src/collector/outbox.ts';
import { TransientDeliveryError, type Channel } from '../src/collector/channel.ts';

test('Probe receipt retries survive restart, respect Retry-After and stay within the original scope', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'probe-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = 1000;
  const received: unknown[] = [];
  const peer: Channel = {
    producer: 'a',
    async submit(path, body, until) {
      received.push([path, body, until]);
      if (received.length === 1) throw new TransientDeliveryError(12000);
      return { id: 'event', state: 'duplicate' };
    },
  };
  let queue = new ProbeOutbox(dir, () => now);
  await assert.rejects(
    queue.wrap('a', peer, 100000).submit('/v1/observations', { id: 'event' }, 200000),
    /pending/u
  );
  queue.close();
  queue = new ProbeOutbox(dir, () => now);
  t.after(() => queue.close());
  const peers = new Map([['a', peer]]);
  now += 11999;
  await queue.drain(peers);
  now++;
  await queue.drain(new Map([['b', peer]]));
  assert.equal(received.length, 1);
  await Promise.all([queue.drain(peers), queue.drain(peers)]);
  now += 60000;
  await queue.drain(peers);
  assert.equal(received.length, 2);
  assert.deepEqual(received[0], received[1]);
});
test('Expired and permanently rejected observations are discarded and reported', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'probe-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = 1;
  const peer: Channel = {
    producer: 'a',
    async submit() {
      throw new TransientDeliveryError();
    },
  };
  let queue = new ProbeOutbox(dir, () => now);
  const api = queue.wrap('a', peer, 2000000);
  await assert.rejects(api.submit('/v1/observations', { id: 'first' }), /pending/u);
  peer.submit = async () => {
    throw new Error('permanent');
  };
  await assert.rejects(api.submit('/v1/observations', { id: 'second' }), /permanent/u);
  assert.equal(queue.lost, 1);
  queue.close();
  now += 900000;
  queue = new ProbeOutbox(dir, () => now);
  assert.equal(queue.lost, 1);
  assert.equal(await queue.drain(new Map([['a', peer]])), 0);
  queue.close();
});

test('The packaged collector refuses invalid configuration and oversized traffic before delivery', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'uf-monitor-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = join(dir, 'monitor.mjs'),
    job = join(dir, 'jobs.json');
  await build({
    entryPoints: ['scripts/monitor.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: cli,
  });
  const refuse = (command: string, value: unknown, input = '') => {
    writeFileSync(job, JSON.stringify(value));
    const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', cli, command, job], {
      input,
      timeout: 5000,
      encoding: 'utf8',
      env: { STATE_DIRECTORY: dir },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Monitoring task failed/u);
    assert.equal(result.stdout, '');
  };
  refuse('gateway', { listen: '0.0.0.0', socket: '/run/observations.sock' });
  refuse('gateway', { listen: '127.0.0.1', socket: 'relative.sock' });
  refuse('check', [{ region: 'a' }, { region: 'b' }]);
  refuse('retry', []);
  refuse('traffic', { target: { source: { kind: 'traffic' } } }, 'x'.repeat(8193));
});