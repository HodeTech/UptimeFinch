import { privateFile } from '../src/lib/private-file.ts';
import { BlockList, isIPv4 } from 'node:net';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import { channel, gateway, type Identity } from '../src/collector/channel.ts';
import { fingerprint } from '../src/collector/target.ts';
import { ProbeOutbox } from '../src/collector/outbox.ts';
import { collect, exportTraffic } from '../src/collector/collect.ts';
import type { TargetPolicy } from '../src/release/monitoring/types.ts';

interface Job extends Identity {
  target: TargetPolicy;
  bearer: string;
  address: string;
  region: 'a' | 'b';
}
async function main() {
  const [command, file] = process.argv.slice(2);
  if (!file?.startsWith('/')) throw new Error('Expected an absolute settings path');
  const settings = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(privateFile(file, 131072, true)), 131072, 10);
  if (command === 'gateway') return startGateway(settings as Identity & { listen: string; socket: string });
  if (command === 'traffic') return sendTraffic(settings as Job);
  if (command !== 'check' && command !== 'retry') throw new Error('Invalid command');
  return runJobs(command, settings);
}
function startGateway(s: Identity & { listen: string; socket: string }) {
  const networks = new BlockList();
  networks.addSubnet('10.0.0.0', 8);
  networks.addSubnet('127.0.0.0', 8);
  networks.addSubnet('192.168.0.0', 16);
  networks.addSubnet('172.16.0.0', 12);
  if (
    !isIPv4(s.listen) ||
    !networks.check(s.listen) ||
    !s.socket.startsWith('/') ||
    !s.socket.endsWith('/observations.sock')
  )
    throw new Error('Invalid gateway configuration');
  const server = gateway(s, s.socket);
  server.on('error', fail);
  server.listen(443, s.listen);
}
async function sendTraffic(s: Job) {
  if (s.target.source.kind !== 'traffic') throw new Error('Expected a traffic source');
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 8192) throw new Error('Excessive traffic payload');
  }
  const result = await exportTraffic(
    s.target,
    parseStrictJson(input, 8192, 8),
    channel(s, s.target.source.producer)
  );
  console.log(result);
  if (result !== 'stored' && result !== 'duplicate') process.exitCode = 2;
}
function prepareJobs(settings: unknown) {
  if (!Array.isArray(settings) || !settings.length || settings.length > 20) throw new Error('Invalid job list');
  const jobs = settings as Job[];
  if (new Set(jobs.map((j) => j.region)).size !== 1) throw new Error('Mixed regions');
  const jobsPerProducer = new Map<string, number>();
  for (const job of jobs) {
    const source = job.target.source;
    if (source.kind !== 'probe') throw new Error('Expected a probe');
    const producer = source.producers[job.region];
    const count = (jobsPerProducer.get(producer) ?? 0) + 1;
    if (count > 12) throw new Error('Producer burst budget exceeded');
    jobsPerProducer.set(producer, count);
  }
  const scope = (j: Job) => fingerprint(j.target) + '/' + j.region;
  const peers = new Map(
    jobs.map((j) => {
      const s = j.target.source;
      if (s.kind !== 'probe' || !['a', 'b'].includes(j.region)) throw new Error('Invalid probe');
      return [scope(j), channel(j, s.producers[j.region])] as const;
    })
  );
  if (peers.size !== jobs.length) throw new Error('Duplicate job');
  return { jobs, peers, scope };
}
async function runJobs(command: 'check' | 'retry', settings: unknown) {
  const { jobs, peers, scope } = prepareJobs(settings);
  process.umask(0o077);
  const queue = new ProbeOutbox(process.env.STATE_DIRECTORY ?? '/var/lib/uf-check');
  try {
    if (command === 'retry') {
      const failed = await queue.drain(peers);
      if (failed || queue.lost) {
        console.error(JSON.stringify({ failed, lost: queue.lost }));
        process.exitCode = 1;
      }
      return;
    }
    const results = await Promise.allSettled(
      jobs.map(async (j) => {
        return collect(
          j.target,
          j.region,
          j.address,
          queue.wrap(scope(j), peers.get(scope(j))!, j.target.expires)
        );
      })
    );
    const failed = results.filter(
      (r) => r.status === 'rejected' || (r.value !== 'stored' && r.value !== 'duplicate')
    ).length;
    const diagnostic = results.filter((r) => r.status === 'fulfilled' && r.value === 'diagnostic').length;
    const idle = results.filter((r) => r.status === 'fulfilled' && r.value === 'idle').length;
    console.log(JSON.stringify({ jobs: jobs.length, failed, diagnostic, idle }));
    if (failed || queue.lost) process.exitCode = 1;
  } finally {
    queue.close();
  }
}
function fail() {
  console.error('Monitoring task failed. Check scope, time, private channel and credentials.');
  process.exitCode = 1;
}
await main().catch(fail);
